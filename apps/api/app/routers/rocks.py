"""Read-only current-quarter Rocks and Milestones endpoint."""

from __future__ import annotations

from collections import defaultdict
from typing import cast

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.deps import TeamAccessContext, require_team_read, require_team_write
from app.clock import Clock, get_clock
from app.db import get_db
from app.dto import (
    ApiErrorResponse,
    ApiResponse,
    MakeIssueFromRockRequestDto,
    MakeIssueResponseDto,
    MilestoneDto,
    RockDto,
    RockListDto,
    ok,
)
from app.errors import AppError
from app.issue_helpers import atomic_escalate_issue, build_issue_dto
from app.models import Company, Issue, Milestone, Rock, User
from app.realtime.hub import notify_team_workspace_change
from app.rules import (
    MilestoneRecord,
    RockRecord,
    RockStatus,
    evaluate_rock,
    format_issue_title_from_rock,
    get_company_tz,
    is_milestone_past_due,
    quarter_of,
    today_in_tz,
)

router = APIRouter(prefix="/teams/{team_id}", tags=["Rocks"])


@router.get(
    "/rocks",
    response_model=ApiResponse[RockListDto],
    responses={401: {"model": ApiErrorResponse}, 404: {"model": ApiErrorResponse}},
)
def list_team_rocks(
    request: Request,
    ctx: TeamAccessContext = Depends(require_team_read),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[RockListDto]:
    """Return current-quarter Rocks with server-computed status, progress %, and Milestones."""
    company = db.get(Company, ctx.team.company_id)
    tz = get_company_tz(company.timezone if company is not None else None)
    today = today_in_tz(clock.now(), tz)
    current_quarter = quarter_of(today)

    rocks = (
        db.execute(
            select(Rock)
            .where(Rock.team_id == ctx.team.id, Rock.quarter == current_quarter)
            .order_by(Rock.id)
        )
        .scalars()
        .all()
    )
    rock_ids = [r.id for r in rocks]
    owner_ids = {r.owner_id for r in rocks}
    owners = (
        {
            u.id: u.name
            for u in db.execute(select(User).where(User.id.in_(owner_ids))).scalars().all()
        }
        if owner_ids
        else {}
    )

    milestones_by_rock: dict[str, list[Milestone]] = defaultdict(list)
    unsolved_issue_by_rock: dict[str, str] = {}
    if rock_ids:
        ms_rows = (
            db.execute(
                select(Milestone)
                .where(Milestone.rock_id.in_(rock_ids))
                .order_by(Milestone.due_date.asc(), Milestone.id.asc())
            )
            .scalars()
            .all()
        )
        for ms in ms_rows:
            milestones_by_rock[ms.rock_id].append(ms)

        linked_issues = db.execute(
            select(Issue.id, Issue.source_rock_id).where(
                Issue.team_id == ctx.team.id,
                Issue.solved_at.is_(None),
                Issue.source_rock_id.in_(rock_ids),
            )
        ).all()
        for iss_id, src_rid in linked_issues:
            if src_rid is not None:
                unsolved_issue_by_rock[src_rid] = iss_id

    items: list[RockDto] = []
    for r in rocks:
        ms_models = milestones_by_rock.get(r.id, [])
        ms_records = [
            MilestoneRecord(id=ms.id, due_date=ms.due_date, done=ms.done) for ms in ms_models
        ]
        ev = evaluate_rock(
            RockRecord(
                id=r.id,
                quarter=r.quarter,
                seeded_status=cast(RockStatus, r.seeded_status),
                milestones=ms_records,
            ),
            today=today,
        )
        ms_dtos = [
            MilestoneDto(
                id=ms.id,
                title=ms.title,
                due_date=ms.due_date,
                done=ms.done,
                is_past_due=is_milestone_past_due(
                    MilestoneRecord(id=ms.id, due_date=ms.due_date, done=ms.done),
                    today=today,
                ),
            )
            for ms in ms_models
        ]
        items.append(
            RockDto(
                id=r.id,
                team_id=r.team_id,
                title=r.title,
                owner_id=r.owner_id,
                owner_name=owners.get(r.owner_id, r.owner_id),
                quarter=r.quarter,
                status=ev.status,
                progress_percent=ev.progress_percent,
                unsolved_issue_id=unsolved_issue_by_rock.get(r.id),
                milestones=ms_dtos,
            )
        )

    payload = RockListDto(
        team_id=ctx.team.id,
        quarter=current_quarter,
        today=today.isoformat(),
        items=items,
    )
    return ok(payload, request=request, clock=clock)


@router.post(
    "/issues/from-rock",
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
def make_issue_from_rock(
    body: MakeIssueFromRockRequestDto,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    ctx: TeamAccessContext = Depends(require_team_write),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[MakeIssueResponseDto]:
    """Atomically create (201) or return existing unsolved (200) Issue for an off-track Rock."""
    rock = db.execute(
        select(Rock).where(Rock.id == body.rock_id, Rock.team_id == ctx.team.id)
    ).scalar_one_or_none()
    if rock is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Rock not found.")

    company = db.get(Company, ctx.team.company_id)
    tz = get_company_tz(company.timezone if company is not None else None)
    today = today_in_tz(clock.now(), tz)

    ms_rows = db.execute(select(Milestone).where(Milestone.rock_id == rock.id)).scalars().all()
    ev = evaluate_rock(
        RockRecord(
            id=rock.id,
            quarter=rock.quarter,
            seeded_status=cast(RockStatus, rock.seeded_status),
            milestones=[
                MilestoneRecord(id=ms.id, due_date=ms.due_date, done=ms.done) for ms in ms_rows
            ],
        ),
        today=today,
    )
    if ev.status != "off_track":
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="VALIDATION_ERROR",
            message="Only off-track Rocks can be turned into an Issue.",
            fields={"rock_id": f"Rock status is '{ev.status}', not 'off_track'."},
        )

    title = format_issue_title_from_rock(rock.title, rock.quarter)
    created, issue = atomic_escalate_issue(
        db,
        team=ctx.team,
        actor=ctx.user,
        title=title,
        audit_action="issue.escalated_from_rock",
        request=request,
        clock=clock,
        source_rock_id=rock.id,
        audit_after_extra={"source_rock_id": rock.id, "quarter": rock.quarter},
    )
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK

    owner = db.get(User, issue.owner_id)
    owner_name = owner.name if owner is not None else issue.owner_id
    payload = MakeIssueResponseDto(
        created=created,
        issue=build_issue_dto(issue, owner_name, rock=rock),
    )
    notify_team_workspace_change(background_tasks, ctx.team.id, "issues", db)
    return ok(payload, request=request, clock=clock)
