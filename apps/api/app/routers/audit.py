"""Team-scoped append-only Audit Trail endpoint."""

from __future__ import annotations

from typing import cast

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.deps import TeamAccessContext, require_team_read
from app.clock import Clock, get_clock
from app.db import get_db
from app.dto import (
    ApiErrorResponse,
    ApiResponse,
    AuditActionType,
    AuditEntityType,
    AuditLogDto,
    AuditLogListDto,
    RoleType,
    ok,
)
from app.models import AuditLog, User

router = APIRouter(prefix="/teams/{team_id}", tags=["Audit Trail"])


@router.get(
    "/audit-logs",
    response_model=ApiResponse[AuditLogListDto],
    responses={401: {"model": ApiErrorResponse}, 404: {"model": ApiErrorResponse}},
)
def list_team_audit_logs(
    request: Request,
    entity_type: AuditEntityType | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    ctx: TeamAccessContext = Depends(require_team_read),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[AuditLogListDto]:
    """Return newest-first append-only audit log entries for `team_id`."""
    filters = [AuditLog.team_id == ctx.team.id]
    if entity_type is not None:
        filters.append(AuditLog.entity_type == entity_type)

    total = int(db.execute(select(func.count()).select_from(AuditLog).where(*filters)).scalar_one())
    rows = (
        db.execute(
            select(AuditLog)
            .where(*filters)
            .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
            .limit(limit)
            .offset(offset)
        )
        .scalars()
        .all()
    )

    actor_ids = {r.actor_id for r in rows}
    actors = (
        {u.id: u for u in db.execute(select(User).where(User.id.in_(actor_ids))).scalars().all()}
        if actor_ids
        else {}
    )

    items = [
        AuditLogDto(
            id=r.id,
            team_id=r.team_id,
            actor_id=r.actor_id,
            actor_name=actors[r.actor_id].name if r.actor_id in actors else r.actor_id,
            actor_role=cast(
                RoleType, actors[r.actor_id].role if r.actor_id in actors else "team_member"
            ),
            action=cast(AuditActionType, r.action),
            entity_type=cast(AuditEntityType, r.entity_type),
            entity_id=r.entity_id,
            before_state=r.before_state,
            after_state=r.after_state,
            request_id=r.request_id,
            created_at=r.created_at,
        )
        for r in rows
    ]

    return ok(
        AuditLogListDto(
            team_id=ctx.team.id,
            total=total,
            limit=limit,
            offset=offset,
            items=items,
        ),
        request=request,
        clock=clock,
    )
