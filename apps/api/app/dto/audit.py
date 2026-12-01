"""Audit Trail Data Transfer Objects (DTOs)."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

from app.dto.auth import RoleType

AuditEntityType = Literal["score", "issue", "todo", "meeting"]
AuditActionType = Literal[
    "score.upserted",
    "issue.created",
    "issue.escalated_from_measurable",
    "issue.escalated_from_rock",
    "issue.escalated_from_todo",
    "issue.priority_updated",
    "issue.solved",
    "todo.created",
    "todo.completed",
    "todo.reopened",
    "meeting.started",
    "meeting.advanced",
    "meeting.ended",
    "meeting.rated",
]


class AuditLogDto(BaseModel):
    id: str
    team_id: str
    actor_id: str
    actor_name: str
    actor_role: RoleType
    action: AuditActionType
    entity_type: AuditEntityType
    entity_id: str
    before_state: dict[str, Any] | None = None
    after_state: dict[str, Any]
    request_id: str | None = None
    created_at: datetime


class AuditLogListDto(BaseModel):
    team_id: str
    total: int
    limit: int
    offset: int
    items: list[AuditLogDto]
