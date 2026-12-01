"""Transactional audit logging and optimistic-concurrency version helpers."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import Request, status
from sqlalchemy.orm import Session

from app.clock import Clock
from app.errors import AppError
from app.middleware import get_request_id
from app.models import AuditLog


def record_audit_log(
    db: Session,
    *,
    company_id: str,
    team_id: str,
    actor_id: str,
    action: str,
    entity_type: str,
    entity_id: str,
    before_state: dict[str, Any] | None,
    after_state: dict[str, Any],
    request: Request | None,
    clock: Clock,
) -> AuditLog:
    """Append an immutable audit log row inside the caller's active DB transaction."""
    entry = AuditLog(
        id=f"aud_{uuid.uuid4().hex[:12]}",
        company_id=company_id,
        team_id=team_id,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        before_state=before_state,
        after_state=after_state,
        request_id=get_request_id(request) if request is not None else None,
        created_at=clock.now(),
    )
    db.add(entry)
    return entry


def parse_if_match_header(request: Request, *, min_version: int = 1) -> int | None:
    """Parse an HTTP `If-Match` version token (`"3"`, `W/"3"`, or `3`)."""
    raw = request.headers.get("If-Match")
    if raw is None:
        return None
    cleaned = raw.strip()
    if cleaned.startswith("W/"):
        cleaned = cleaned[2:].strip()
    if len(cleaned) >= 2 and cleaned.startswith('"') and cleaned.endswith('"'):
        cleaned = cleaned[1:-1].strip()
    if not cleaned.isdigit():
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "VALIDATION_ERROR",
            "If-Match header must contain an integer version.",
            fields={"If-Match": "Expected integer ETag version (e.g. \"1\")"},
        )
    parsed = int(cleaned)
    if parsed < min_version:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "VALIDATION_ERROR",
            f"If-Match version must be >= {min_version}.",
            fields={"If-Match": f"Must be >= {min_version}"},
        )
    return parsed


def resolve_expected_version(
    request: Request, body_expected: int | None, *, min_version: int = 1
) -> int | None:
    """Resolve optional OCC version from `If-Match` header and/or request body."""
    header_expected = parse_if_match_header(request, min_version=min_version)
    if (
        header_expected is not None
        and body_expected is not None
        and header_expected != body_expected
    ):
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "VALIDATION_ERROR",
            "If-Match header does not match expected_version in request body.",
            fields={"expected_version": "Must match If-Match header"},
        )
    return header_expected if header_expected is not None else body_expected
