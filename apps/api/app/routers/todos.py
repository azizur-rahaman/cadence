"""To-Dos listing (with weekly 90% completion & overdue flags) and done/undo toggle endpoints."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import record_audit_log
from app.auth.deps import (
    TeamAccessContext,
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
    MakeIssueFromTodoRequestDto,
    MakeIssueResponseDto,
    TodoDto,
    TodoListDto,
    TodoWeekCompletionDto,
    ToggleTodoDoneRequestDto,
    ok,
)
from app.errors import AppError
from app.issue_helpers import atomic_escalate_issue, build_issue_dto
from app.models import Company, Issue, Todo, User
from app.realtime.hub import notify_team_workspace_change
from app.rules import (
    TodoRecord,
    compute_todo_completion_for_week,
    format_issue_title_from_todo,
    get_company_tz,
    is_todo_overdue,
    last_13_weeks,
    last_closed_week,
    today_in_tz,
)

router = APIRouter(tags=["To-Dos"])


def _todo_to_dto(
    todo: Todo,
    owner_name: str,
    *,
    overdue: bool,
    source_issue_title: str | None = None,
    unsolved_issue_id: str | None = None,
) -> TodoDto:
    return TodoDto(
        id=todo.id,
        team_id=todo.team_id,
        title=todo.title,
        owner_id=todo.owner_id,
        owner_name=owner_name,
        due_date=todo.due_date,
        done_at=todo.done_at,
        is_overdue=overdue,
        source_issue_id=todo.source_issue_id,
        source_issue_title=source_issue_title,
        unsolved_issue_id=unsolved_issue_id,
        created_at=todo.created_at,
        meeting_id=todo.meeting_id,
    )


@router.get(
    "/teams/{team_id}/todos",
    response_model=ApiResponse[TodoListDto],
    responses={401: {"model": ApiErrorResponse}, 404: {"model": ApiErrorResponse}},
)
def list_team_todos(
    request: Request,
    ctx: TeamAccessContext = Depends(require_team_read),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[TodoListDto]:
    """List team To-Dos with server-computed overdue flags and 13-week 90% completion metrics."""
    company = db.get(Company, ctx.team.company_id)
    tz = get_company_tz(company.timezone if company is not None else None)
    now = clock.now()
    today = today_in_tz(now, tz)
    weeks = last_13_weeks(now, tz)
    current_week = weeks[-1]
    closed_week = last_closed_week(now, tz)

    rows = db.execute(select(Todo).where(Todo.team_id == ctx.team.id)).scalars().all()
    owner_ids = {t.owner_id for t in rows}
    owners = (
        {
            u.id: u.name
            for u in db.execute(select(User).where(User.id.in_(owner_ids))).scalars().all()
        }
        if owner_ids
        else {}
    )
    source_issue_ids = {t.source_issue_id for t in rows if t.source_issue_id is not None}
    issue_titles = (
        {
            i.id: i.title
            for i in db.execute(select(Issue).where(Issue.id.in_(source_issue_ids))).scalars().all()
        }
        if source_issue_ids
        else {}
    )
    todo_ids = [t.id for t in rows]
    unsolved_issue_by_todo: dict[str, str] = {}
    if todo_ids:
        linked = db.execute(
            select(Issue.id, Issue.source_todo_id).where(
                Issue.team_id == ctx.team.id,
                Issue.solved_at.is_(None),
                Issue.source_todo_id.in_(todo_ids),
            )
        ).all()
        for iss_id, src_tid in linked:
            if src_tid is not None:
                unsolved_issue_by_todo[src_tid] = iss_id

    records = [TodoRecord(id=t.id, due_date=t.due_date, done_at=t.done_at) for t in rows]

    weekly_completion: dict[str, TodoWeekCompletionDto | None] = {}
    for w in weeks:
        comp = compute_todo_completion_for_week(records, w, tz=tz)
        weekly_completion[w.isoformat()] = (
            TodoWeekCompletionDto(
                week_start=w.isoformat(),
                due=comp.due,
                done=comp.done,
                rate_percent=comp.rate_percent,
                meets_target=comp.meets_target,
            )
            if comp is not None
            else None
        )

    open_rows = sorted(
        (t for t in rows if t.done_at is None),
        key=lambda t: (t.due_date, t.id),
    )
    done_rows = sorted(
        (t for t in rows if t.done_at is not None),
        key=lambda t: (t.done_at, t.id),
        reverse=True,
    )

    items: list[TodoDto] = []
    overdue_count = 0
    for t in open_rows + done_rows:
        overdue = is_todo_overdue(
            TodoRecord(id=t.id, due_date=t.due_date, done_at=t.done_at),
            today=today,
        )
        if overdue:
            overdue_count += 1
        items.append(
            _todo_to_dto(
                t,
                owners.get(t.owner_id, t.owner_id),
                overdue=overdue,
                source_issue_title=(
                    issue_titles.get(t.source_issue_id)
                    if t.source_issue_id is not None
                    else None
                ),
                unsolved_issue_id=unsolved_issue_by_todo.get(t.id),
            )
        )

    payload = TodoListDto(
        team_id=ctx.team.id,
        today=today.isoformat(),
        current_week_start=current_week.isoformat(),
        last_closed_week_start=closed_week.isoformat(),
        overdue_count=overdue_count,
        current_week_completion=weekly_completion.get(current_week.isoformat()),
        last_closed_week_completion=weekly_completion.get(closed_week.isoformat()),
        weekly_completion=weekly_completion,
        items=items,
    )
    return ok(payload, request=request, clock=clock)


@router.patch(
    "/todos/{todo_id}",
    response_model=ApiResponse[TodoDto],
    responses={
        401: {"model": ApiErrorResponse},
        403: {"model": ApiErrorResponse},
        404: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
    },
)
def toggle_todo_done(
    todo_id: str,
    body: ToggleTodoDoneRequestDto,
    request: Request,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[TodoDto]:
    """Mark a To-Do done (sets `done_at = clock.now()`) or undo (`done_at = None`)."""
    todo = db.get(Todo, todo_id)
    if todo is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "To-Do not found.")

    team = assert_team_write(user, todo.team_id, db)
    prev_done_at = todo.done_at.isoformat() if todo.done_at is not None else None

    if body.done:
        if todo.done_at is None:
            todo.done_at = clock.now()
    else:
        todo.done_at = None

    next_done_at = todo.done_at.isoformat() if todo.done_at is not None else None
    if prev_done_at != next_done_at:
        record_audit_log(
            db,
            company_id=team.company_id,
            team_id=team.id,
            actor_id=user.id,
            action="todo.completed" if body.done else "todo.reopened",
            entity_type="todo",
            entity_id=todo.id,
            before_state={"done_at": prev_done_at},
            after_state={"done_at": next_done_at, "title": todo.title},
            request=request,
            clock=clock,
        )

    db.commit()
    db.refresh(todo)

    company = db.get(Company, team.company_id)
    tz = get_company_tz(company.timezone if company is not None else None)
    today = today_in_tz(clock.now(), tz)
    overdue = is_todo_overdue(
        TodoRecord(id=todo.id, due_date=todo.due_date, done_at=todo.done_at),
        today=today,
    )

    owner = db.get(User, todo.owner_id)
    owner_name = owner.name if owner is not None else todo.owner_id
    source_issue = db.get(Issue, todo.source_issue_id) if todo.source_issue_id is not None else None
    source_issue_title = source_issue.title if source_issue is not None else None
    unsolved_issue_id = db.execute(
        select(Issue.id).where(Issue.source_todo_id == todo.id, Issue.solved_at.is_(None))
    ).scalar_one_or_none()
    notify_team_workspace_change(background_tasks, team.id, "todos", db)
    return ok(
        _todo_to_dto(
            todo,
            owner_name,
            overdue=overdue,
            source_issue_title=source_issue_title,
            unsolved_issue_id=unsolved_issue_id,
        ),
        request=request,
        clock=clock,
    )


@router.post(
    "/teams/{team_id}/issues/from-todo",
    response_model=ApiResponse[MakeIssueResponseDto],
    status_code=status.HTTP_201_CREATED,
    responses={
        200: {"model": ApiResponse[MakeIssueResponseDto]},
        401: {"model": ApiErrorResponse},
        403: {"model": ApiErrorResponse},
        404: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
    },
)
def make_issue_from_todo(
    body: MakeIssueFromTodoRequestDto,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    ctx: TeamAccessContext = Depends(require_team_write),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[MakeIssueResponseDto]:
    """Atomically create (201) or return existing unsolved (200) Issue for an overdue To-Do."""
    todo = db.execute(
        select(Todo).where(Todo.id == body.todo_id, Todo.team_id == ctx.team.id)
    ).scalar_one_or_none()
    if todo is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "To-Do not found.")

    company = db.get(Company, ctx.team.company_id)
    tz = get_company_tz(company.timezone if company is not None else None)
    today = today_in_tz(clock.now(), tz)
    overdue = is_todo_overdue(
        TodoRecord(id=todo.id, due_date=todo.due_date, done_at=todo.done_at),
        today=today,
    )
    if not overdue:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="VALIDATION_ERROR",
            message="Only overdue To-Dos can be turned into an Issue.",
            fields={"todo_id": "To-Do is either done or not overdue."},
        )

    title = format_issue_title_from_todo(todo.title, todo.due_date)
    created, issue = atomic_escalate_issue(
        db,
        team=ctx.team,
        actor=ctx.user,
        title=title,
        audit_action="issue.escalated_from_todo",
        request=request,
        clock=clock,
        source_todo_id=todo.id,
        audit_after_extra={"source_todo_id": todo.id, "due_date": todo.due_date.isoformat()},
    )
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK

    owner = db.get(User, issue.owner_id)
    owner_name = owner.name if owner is not None else issue.owner_id
    payload = MakeIssueResponseDto(
        created=created,
        issue=build_issue_dto(issue, owner_name, todo=todo),
    )
    notify_team_workspace_change(background_tasks, ctx.team.id, "issues", db)
    return ok(payload, request=request, clock=clock)
