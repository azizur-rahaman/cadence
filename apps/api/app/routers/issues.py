"""Issues CRUD, priority update, solve, and create-To-Do-from-Issue endpoints."""

from __future__ import annotations

import uuid
from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.audit import record_audit_log, resolve_expected_version
from app.auth.deps import (
    TeamAccessContext,
    assert_eligible_team_owner,
    assert_team_write,
    get_current_user,
    require_team_read,
    require_team_write,
)
from app.clock import Clock, get_clock
from app.db import get_db
from app.dto import (
    ApiErrorResponse,
    ApiResponse,
    CreateIssueRequestDto,
    CreateTodoRequestDto,
    IssueDto,
    IssueListDto,
    SolveIssueRequestDto,
    TodoDto,
    UpdateIssuePriorityRequestDto,
    ok,
)
from app.errors import AppError
from app.issue_helpers import build_issue_dto, hydrate_issue_dtos
from app.models import Company, Issue, Meeting, Todo, User
from app.realtime.hub import notify_team_workspace_change
from app.rules import (
    IssueRecord,
    TodoRecord,
    get_company_tz,
    is_todo_overdue,
    order_unsolved_issues,
    today_in_tz,
)

router = APIRouter(tags=["Issues"])


def _load_issue_or_404(issue_id: str, db: Session) -> Issue:
    issue = db.get(Issue, issue_id)
    if issue is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Issue not found.")
    return issue


@router.get(
    "/teams/{team_id}/issues",
    response_model=ApiResponse[IssueListDto],
    responses={401: {"model": ApiErrorResponse}, 404: {"model": ApiErrorResponse}},
)
def list_team_issues(
    request: Request,
    ctx: TeamAccessContext = Depends(require_team_read),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[IssueListDto]:
    """List unsolved (in canonical Issue order) and solved Issues for `team_id`."""
    rows = db.execute(select(Issue).where(Issue.team_id == ctx.team.id)).scalars().all()
    by_id = {i.id: i for i in rows}

    ordered_records = order_unsolved_issues(
        [
            IssueRecord(
                id=i.id,
                priority=i.priority,
                created_at=i.created_at,
                solved_at=i.solved_at,
            )
            for i in rows
        ]
    )
    unsolved_rows = [by_id[r.id] for r in ordered_records]
    solved_rows = sorted(
        (i for i in rows if i.solved_at is not None),
        key=lambda i: (i.solved_at, i.id),
        reverse=True,
    )

    all_dtos = hydrate_issue_dtos(db, unsolved_rows + solved_rows)
    split_at = len(unsolved_rows)
    return ok(
        IssueListDto(unsolved=all_dtos[:split_at], solved=all_dtos[split_at:]),
        request=request,
        clock=clock,
    )


@router.post(
    "/teams/{team_id}/issues",
    response_model=ApiResponse[IssueDto],
    status_code=status.HTTP_201_CREATED,
    responses={
        401: {"model": ApiErrorResponse},
        403: {"model": ApiErrorResponse},
        404: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
    },
)
def create_issue(
    body: CreateIssueRequestDto,
    request: Request,
    background_tasks: BackgroundTasks,
    ctx: TeamAccessContext = Depends(require_team_write),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[IssueDto]:
    """Create a new unsolved Issue for `team_id`."""
    owner_id = body.owner_id or ctx.user.id
    owner = assert_eligible_team_owner(owner_id, ctx.team.id, ctx.team.company_id, db)

    issue = Issue(
        id=f"iss_{uuid.uuid4().hex[:12]}",
        team_id=ctx.team.id,
        title=body.title,
        owner_id=owner.id,
        priority=body.priority,
        version=1,
        created_at=clock.now(),
        solved_at=None,
        resolution_note=None,
        source_measurable_id=None,
        source_week_start=None,
    )
    db.add(issue)
    record_audit_log(
        db,
        company_id=ctx.team.company_id,
        team_id=ctx.team.id,
        actor_id=ctx.user.id,
        action="issue.created",
        entity_type="issue",
        entity_id=issue.id,
        before_state=None,
        after_state={
            "title": issue.title,
            "owner_id": issue.owner_id,
            "priority": issue.priority,
            "version": 1,
        },
        request=request,
        clock=clock,
    )
    db.commit()
    db.refresh(issue)

    notify_team_workspace_change(background_tasks, ctx.team.id, "issues", db)
    return ok(build_issue_dto(issue, owner.name), request=request, clock=clock)


@router.patch(
    "/issues/{issue_id}",
    response_model=ApiResponse[IssueDto],
    responses={
        401: {"model": ApiErrorResponse},
        403: {"model": ApiErrorResponse},
        404: {"model": ApiErrorResponse},
        409: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
    },
)
def update_issue_priority(
    issue_id: str,
    body: UpdateIssuePriorityRequestDto,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[IssueDto]:
    """Update an unsolved Issue's priority (1..5 or null) with optional optimistic locking."""
    expected_version = resolve_expected_version(request, body.expected_version, min_version=1)
    issue = _load_issue_or_404(issue_id, db)
    team = assert_team_write(user, issue.team_id, db)

    if issue.solved_at is not None:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "CONFLICT",
            "Cannot change priority of an already solved issue.",
        )

    before_priority = issue.priority
    before_version = issue.version

    where_clauses = [Issue.id == issue.id, Issue.solved_at.is_(None)]
    if expected_version is not None:
        where_clauses.append(Issue.version == expected_version)

    new_version = db.execute(
        update(Issue)
        .where(*where_clauses)
        .values(priority=body.priority, version=Issue.version + 1)
        .returning(Issue.version)
    ).scalar_one_or_none()

    if new_version is None:
        fresh = _load_issue_or_404(issue_id, db)
        if fresh.solved_at is not None:
            raise AppError(
                status.HTTP_409_CONFLICT,
                "CONFLICT",
                "Cannot change priority of an already solved issue.",
            )
        raise AppError(
            status.HTTP_409_CONFLICT,
            "STALE_VERSION",
            "This issue was modified by another teammate. Refresh and retry.",
            fields={"current_version": str(fresh.version)},
        )

    record_audit_log(
        db,
        company_id=team.company_id,
        team_id=team.id,
        actor_id=user.id,
        action="issue.priority_updated",
        entity_type="issue",
        entity_id=issue.id,
        before_state={"priority": before_priority, "version": before_version},
        after_state={"priority": body.priority, "version": new_version, "title": issue.title},
        request=request,
        clock=clock,
    )
    db.commit()
    db.expire_all()
    updated_issue = _load_issue_or_404(issue_id, db)
    response.headers["ETag"] = f'"{updated_issue.version}"'

    notify_team_workspace_change(background_tasks, updated_issue.team_id, "issues", db)
    return ok(hydrate_issue_dtos(db, [updated_issue])[0], request=request, clock=clock)


@router.post(
    "/issues/{issue_id}/solve",
    response_model=ApiResponse[IssueDto],
    responses={
        401: {"model": ApiErrorResponse},
        403: {"model": ApiErrorResponse},
        404: {"model": ApiErrorResponse},
        409: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
    },
)
def solve_issue(
    issue_id: str,
    body: SolveIssueRequestDto,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[IssueDto]:
    """Mark an Issue as solved with a mandatory resolution note."""
    issue = _load_issue_or_404(issue_id, db)
    team = assert_team_write(user, issue.team_id, db)

    if issue.solved_at is not None:
        raise AppError(status.HTTP_409_CONFLICT, "CONFLICT", "Issue is already solved.")

    before_version = issue.version
    solved_at = clock.now()
    issue.solved_at = solved_at
    issue.resolution_note = body.resolution_note
    issue.version = before_version + 1
    record_audit_log(
        db,
        company_id=team.company_id,
        team_id=team.id,
        actor_id=user.id,
        action="issue.solved",
        entity_type="issue",
        entity_id=issue.id,
        before_state={"solved_at": None, "version": before_version},
        after_state={
            "solved_at": solved_at.isoformat(),
            "resolution_note": body.resolution_note,
            "version": issue.version,
            "title": issue.title,
        },
        request=request,
        clock=clock,
    )
    db.commit()
    db.refresh(issue)
    response.headers["ETag"] = f'"{issue.version}"'

    notify_team_workspace_change(background_tasks, issue.team_id, "issues", db)
    return ok(hydrate_issue_dtos(db, [issue])[0], request=request, clock=clock)


@router.post(
    "/issues/{issue_id}/todos",
    response_model=ApiResponse[TodoDto],
    status_code=status.HTTP_201_CREATED,
    responses={
        401: {"model": ApiErrorResponse},
        403: {"model": ApiErrorResponse},
        404: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
    },
)
def create_todo_from_issue(
    issue_id: str,
    body: CreateTodoRequestDto,
    request: Request,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[TodoDto]:
    """Create a To-Do linked to an Issue, validating owner eligibility and defaulting due +7d."""
    issue = _load_issue_or_404(issue_id, db)
    team = assert_team_write(user, issue.team_id, db)
    owner = assert_eligible_team_owner(body.owner_id, team.id, team.company_id, db)

    if body.meeting_id is not None:
        meeting = db.get(Meeting, body.meeting_id)
        if meeting is None or meeting.team_id != team.id:
            raise AppError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Meeting not found.")

    company = db.get(Company, team.company_id)
    tz = get_company_tz(company.timezone if company is not None else None)
    now = clock.now()
    today = today_in_tz(now, tz)
    due_date = body.due_date if body.due_date is not None else today + timedelta(days=7)

    todo = Todo(
        id=f"td_{uuid.uuid4().hex[:12]}",
        team_id=team.id,
        title=body.title,
        owner_id=owner.id,
        due_date=due_date,
        done_at=None,
        source_issue_id=issue.id,
        created_at=now,
        meeting_id=body.meeting_id,
    )
    db.add(todo)
    record_audit_log(
        db,
        company_id=team.company_id,
        team_id=team.id,
        actor_id=user.id,
        action="todo.created",
        entity_type="todo",
        entity_id=todo.id,
        before_state=None,
        after_state={
            "title": todo.title,
            "owner_id": todo.owner_id,
            "due_date": todo.due_date.isoformat(),
            "source_issue_id": todo.source_issue_id,
        },
        request=request,
        clock=clock,
    )
    db.commit()
    db.refresh(todo)

    overdue = is_todo_overdue(
        TodoRecord(id=todo.id, due_date=todo.due_date, done_at=todo.done_at),
        today=today,
    )
    dto = TodoDto(
        id=todo.id,
        team_id=todo.team_id,
        title=todo.title,
        owner_id=todo.owner_id,
        owner_name=owner.name,
        due_date=todo.due_date,
        done_at=todo.done_at,
        is_overdue=overdue,
        source_issue_id=todo.source_issue_id,
        source_issue_title=issue.title,
        created_at=todo.created_at,
        meeting_id=todo.meeting_id,
    )
    notify_team_workspace_change(background_tasks, team.id, "todos", db)
    return ok(dto, request=request, clock=clock)
