"""Shared Issue DTO hydration and atomic source escalation helpers."""

from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from fastapi import Request
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.audit import record_audit_log
from app.clock import Clock
from app.dto import IssueDto, IssueRockSourceDto, IssueSourceDto, IssueTodoSourceDto
from app.models import Issue, Measurable, Rock, Team, Todo, User


def build_issue_dto(
    issue: Issue,
    owner_name: str,
    *,
    measurable_name: str | None = None,
    rock: Rock | None = None,
    todo: Todo | None = None,
) -> IssueDto:
    """Serialize an `Issue` ORM row into `IssueDto` with source metadata and OCC version."""
    source = (
        IssueSourceDto(
            measurable_id=issue.source_measurable_id,
            measurable_name=measurable_name,
            week_start=issue.source_week_start,
        )
        if issue.source_measurable_id is not None and issue.source_week_start is not None
        else None
    )
    source_rock = (
        IssueRockSourceDto(
            rock_id=issue.source_rock_id,
            rock_title=rock.title if rock is not None else None,
            quarter=rock.quarter if rock is not None else None,
        )
        if issue.source_rock_id is not None
        else None
    )
    source_todo = (
        IssueTodoSourceDto(
            todo_id=issue.source_todo_id,
            todo_title=todo.title if todo is not None else None,
            due_date=todo.due_date if todo is not None else None,
        )
        if issue.source_todo_id is not None
        else None
    )
    return IssueDto(
        id=issue.id,
        team_id=issue.team_id,
        title=issue.title,
        owner_id=issue.owner_id,
        owner_name=owner_name,
        priority=issue.priority,
        version=issue.version,
        created_at=issue.created_at,
        solved_at=issue.solved_at,
        resolution_note=issue.resolution_note,
        source=source,
        source_rock=source_rock,
        source_todo=source_todo,
    )


def hydrate_issue_dtos(db: Session, issues: list[Issue]) -> list[IssueDto]:
    """Batch-hydrate `Issue` rows into `IssueDto` objects without N+1 queries."""
    if not issues:
        return []
    owner_ids = {i.owner_id for i in issues}
    measurable_ids = {i.source_measurable_id for i in issues if i.source_measurable_id is not None}
    rock_ids = {i.source_rock_id for i in issues if i.source_rock_id is not None}
    todo_ids = {i.source_todo_id for i in issues if i.source_todo_id is not None}

    owners = (
        {
            u.id: u.name
            for u in db.execute(select(User).where(User.id.in_(owner_ids))).scalars().all()
        }
        if owner_ids
        else {}
    )
    measurable_names = (
        {
            m.id: m.name
            for m in db.execute(select(Measurable).where(Measurable.id.in_(measurable_ids)))
            .scalars()
            .all()
        }
        if measurable_ids
        else {}
    )
    rocks = (
        {r.id: r for r in db.execute(select(Rock).where(Rock.id.in_(rock_ids))).scalars().all()}
        if rock_ids
        else {}
    )
    todos = (
        {t.id: t for t in db.execute(select(Todo).where(Todo.id.in_(todo_ids))).scalars().all()}
        if todo_ids
        else {}
    )

    return [
        build_issue_dto(
            i,
            owners.get(i.owner_id, i.owner_id),
            measurable_name=(
                measurable_names.get(i.source_measurable_id)
                if i.source_measurable_id is not None
                else None
            ),
            rock=rocks.get(i.source_rock_id) if i.source_rock_id is not None else None,
            todo=todos.get(i.source_todo_id) if i.source_todo_id is not None else None,
        )
        for i in issues
    ]


def atomic_escalate_issue(
    db: Session,
    *,
    team: Team,
    actor: User,
    title: str,
    audit_action: str,
    request: Request,
    clock: Clock,
    source_measurable_id: str | None = None,
    source_week_start: date | None = None,
    source_rock_id: str | None = None,
    source_todo_id: str | None = None,
    audit_after_extra: dict[str, Any] | None = None,
) -> tuple[bool, Issue]:
    """Atomically insert or fetch existing unsolved Issue using partial unique indexes."""
    now = clock.now()
    new_issue_id = f"iss_{uuid.uuid4().hex[:12]}"

    if source_measurable_id is not None and source_week_start is not None:
        conflict_cols = ["source_measurable_id", "source_week_start"]
        conflict_where = text("solved_at IS NULL AND source_measurable_id IS NOT NULL")
        lookup_filters = [
            Issue.source_measurable_id == source_measurable_id,
            Issue.source_week_start == source_week_start,
            Issue.solved_at.is_(None),
        ]
    elif source_rock_id is not None:
        conflict_cols = ["source_rock_id"]
        conflict_where = text("solved_at IS NULL AND source_rock_id IS NOT NULL")
        lookup_filters = [
            Issue.source_rock_id == source_rock_id,
            Issue.solved_at.is_(None),
        ]
    elif source_todo_id is not None:
        conflict_cols = ["source_todo_id"]
        conflict_where = text("solved_at IS NULL AND source_todo_id IS NOT NULL")
        lookup_filters = [
            Issue.source_todo_id == source_todo_id,
            Issue.solved_at.is_(None),
        ]
    else:
        raise ValueError("One escalation source must be provided")

    insert_stmt = (
        pg_insert(Issue)
        .values(
            id=new_issue_id,
            team_id=team.id,
            title=title,
            owner_id=actor.id,
            priority=None,
            version=1,
            created_at=now,
            solved_at=None,
            resolution_note=None,
            source_measurable_id=source_measurable_id,
            source_week_start=source_week_start,
            source_rock_id=source_rock_id,
            source_todo_id=source_todo_id,
        )
        .on_conflict_do_nothing(
            index_elements=conflict_cols,
            index_where=conflict_where,
        )
        .returning(Issue.id)
    )
    inserted_id = db.execute(insert_stmt).scalar_one_or_none()

    if inserted_id is not None:
        created = True
        after_state: dict[str, Any] = {
            "title": title,
            "owner_id": actor.id,
            "priority": None,
            "version": 1,
        }
        if audit_after_extra:
            after_state.update(audit_after_extra)
        record_audit_log(
            db,
            company_id=team.company_id,
            team_id=team.id,
            actor_id=actor.id,
            action=audit_action,
            entity_type="issue",
            entity_id=inserted_id,
            before_state=None,
            after_state=after_state,
            request=request,
            clock=clock,
        )
        db.commit()
        issue = db.get(Issue, inserted_id)
    else:
        created = False
        db.commit()
        issue = db.execute(select(Issue).where(*lookup_filters)).scalar_one()

    assert issue is not None
    return created, issue
