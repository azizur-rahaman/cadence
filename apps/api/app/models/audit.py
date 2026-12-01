"""Append-only AuditLog ORM model recording domain mutations across teams."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

AUDIT_ACTION_SQL = (
    "action IN ("
    "'score.upserted', "
    "'issue.created', 'issue.escalated_from_measurable', "
    "'issue.escalated_from_rock', 'issue.escalated_from_todo', "
    "'issue.priority_updated', 'issue.solved', "
    "'todo.created', 'todo.completed', 'todo.reopened', "
    "'meeting.started', 'meeting.advanced', 'meeting.ended', 'meeting.rated'"
    ")"
)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (
        CheckConstraint(AUDIT_ACTION_SQL, name="audit_logs_action_valid"),
        CheckConstraint(
            "entity_type IN ('score', 'issue', 'todo', 'meeting')",
            name="audit_logs_entity_type_valid",
        ),
        CheckConstraint(
            "length(btrim(entity_id)) > 0",
            name="audit_logs_entity_id_non_empty",
        ),
        Index(
            "ix_audit_logs_team_created_at",
            "team_id",
            text("created_at DESC"),
            text("id DESC"),
        ),
        Index(
            "ix_audit_logs_entity",
            "team_id",
            "entity_type",
            "entity_id",
            text("created_at DESC"),
        ),
        Index(
            "ix_audit_logs_company_created_at",
            "company_id",
            text("created_at DESC"),
        ),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    company_id: Mapped[str] = mapped_column(
        Text, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False
    )
    team_id: Mapped[str] = mapped_column(
        Text, ForeignKey("teams.id", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[str] = mapped_column(
        Text, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    action: Mapped[str] = mapped_column(Text, nullable=False)
    entity_type: Mapped[str] = mapped_column(Text, nullable=False)
    entity_id: Mapped[str] = mapped_column(Text, nullable=False)
    before_state: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    after_state: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    request_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
