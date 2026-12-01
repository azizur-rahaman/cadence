"""PostgreSQL-backed session management, refresh rotation with reuse detection, and WS tickets."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.auth.tokens import generate_opaque_token, hash_opaque_token
from app.config import get_settings
from app.errors import AppError
from app.models import AuthSession, User, WsTicket


def create_session(
    db: Session,
    *,
    user: User,
    now: datetime,
    user_agent: str | None,
    ip_address: str | None,
) -> tuple[AuthSession, str]:
    """Create a new login session family and return (AuthSession, raw_refresh_token)."""
    settings = get_settings()
    raw_refresh = generate_opaque_token()
    session_id = f"ses_{uuid.uuid4().hex[:12]}"
    family_id = f"fam_{uuid.uuid4().hex[:12]}"
    sliding_exp = now + timedelta(days=settings.refresh_token_ttl_days)
    abs_exp = now + timedelta(days=settings.refresh_token_absolute_ttl_days)
    if sliding_exp > abs_exp:
        sliding_exp = abs_exp

    session = AuthSession(
        id=session_id,
        family_id=family_id,
        user_id=user.id,
        refresh_token_hash=hash_opaque_token(raw_refresh),
        parent_session_id=None,
        replaced_by_session_id=None,
        user_agent=user_agent,
        ip_address=ip_address,
        created_at=now,
        last_used_at=now,
        expires_at=sliding_exp,
        absolute_expires_at=abs_exp,
        revoked_at=None,
        revoked_reason=None,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session, raw_refresh


def revoke_session_family(
    db: Session,
    *,
    family_id: str,
    now: datetime,
    reason: str,
) -> int:
    """Revoke every active session in `family_id`."""
    stmt = (
        update(AuthSession)
        .where(AuthSession.family_id == family_id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=now, revoked_reason=reason)
    )
    res = db.execute(stmt)
    return int(res.rowcount or 0)


def rotate_refresh_session(
    db: Session,
    *,
    raw_refresh_token: str | None,
    now: datetime,
    user_agent: str | None,
    ip_address: str | None,
) -> tuple[User, AuthSession, str]:
    """Atomically validate & rotate a refresh token, detecting token reuse theft."""
    if not raw_refresh_token:
        raise AppError(401, "UNAUTHORIZED", "Refresh token cookie is missing.")

    token_hash = hash_opaque_token(raw_refresh_token)
    session = db.execute(
        select(AuthSession)
        .where(AuthSession.refresh_token_hash == token_hash)
        .with_for_update()
    ).scalar_one_or_none()

    if session is None:
        raise AppError(401, "INVALID_REFRESH_TOKEN", "Invalid or expired session.")

    if session.revoked_at is not None:
        if session.revoked_reason in {"rotated", "token_reuse_detected"}:
            # Refresh token replay detected: invalidate the entire family immediately.
            revoke_session_family(
                db, family_id=session.family_id, now=now, reason="token_reuse_detected"
            )
            db.commit()
            raise AppError(
                401,
                "TOKEN_REUSE_DETECTED",
                "Session security alert: refresh token reuse detected. Please sign in again.",
            )
        raise AppError(401, "SESSION_REVOKED", "Session has been revoked.")

    if now >= session.expires_at or now >= session.absolute_expires_at:
        session.revoked_at = now
        session.revoked_reason = "expired"
        db.commit()
        raise AppError(401, "REFRESH_TOKEN_EXPIRED", "Session expired. Please sign in again.")

    user = db.get(User, session.user_id)
    if user is None or not user.is_active:
        revoke_session_family(db, family_id=session.family_id, now=now, reason="account_disabled")
        db.commit()
        raise AppError(401, "UNAUTHORIZED", "User account is inactive or no longer exists.")

    settings = get_settings()
    next_raw_refresh = generate_opaque_token()
    next_session_id = f"ses_{uuid.uuid4().hex[:12]}"
    next_sliding_exp = min(
        now + timedelta(days=settings.refresh_token_ttl_days),
        session.absolute_expires_at,
    )

    next_session = AuthSession(
        id=next_session_id,
        family_id=session.family_id,
        user_id=user.id,
        refresh_token_hash=hash_opaque_token(next_raw_refresh),
        parent_session_id=session.id,
        replaced_by_session_id=None,
        user_agent=user_agent or session.user_agent,
        ip_address=ip_address or session.ip_address,
        created_at=now,
        last_used_at=now,
        expires_at=next_sliding_exp,
        absolute_expires_at=session.absolute_expires_at,
        revoked_at=None,
        revoked_reason=None,
    )
    db.add(next_session)
    db.flush()

    session.revoked_at = now
    session.revoked_reason = "rotated"
    session.replaced_by_session_id = next_session.id
    session.last_used_at = now
    db.commit()
    db.refresh(next_session)

    return user, next_session, next_raw_refresh


def revoke_by_refresh_token(db: Session, *, raw_refresh_token: str | None, now: datetime) -> None:
    """Revoke the session family identified by `raw_refresh_token` if present."""
    if not raw_refresh_token:
        return
    token_hash = hash_opaque_token(raw_refresh_token)
    session = db.execute(
        select(AuthSession).where(AuthSession.refresh_token_hash == token_hash)
    ).scalar_one_or_none()
    if session is None:
        return
    revoke_session_family(db, family_id=session.family_id, now=now, reason="logout")
    db.commit()


def revoke_all_user_sessions(
    db: Session,
    *,
    user_id: str,
    now: datetime,
    reason: str,
    except_session_id: str | None = None,
) -> int:
    """Revoke all active sessions belonging to `user_id`."""
    stmt = update(AuthSession).where(
        AuthSession.user_id == user_id,
        AuthSession.revoked_at.is_(None),
    )
    if except_session_id is not None:
        stmt = stmt.where(AuthSession.id != except_session_id)
    res = db.execute(stmt.values(revoked_at=now, revoked_reason=reason))
    db.commit()
    return int(res.rowcount or 0)


def revoke_user_session(
    db: Session,
    *,
    session_id: str,
    user_id: str,
    now: datetime,
) -> bool:
    """Revoke a specific session belonging to `user_id` (returns False if not found)."""
    session = db.execute(
        select(AuthSession).where(AuthSession.id == session_id, AuthSession.user_id == user_id)
    ).scalar_one_or_none()
    if session is None:
        return False
    if session.revoked_at is None:
        revoke_session_family(
            db, family_id=session.family_id, now=now, reason="session_revoked"
        )
        db.commit()
    return True


def list_active_sessions(db: Session, *, user_id: str, now: datetime) -> list[AuthSession]:
    """Return active non-expired sessions for `user_id` ordered most-recent first."""
    stmt = (
        select(AuthSession)
        .where(
            AuthSession.user_id == user_id,
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > now,
            AuthSession.absolute_expires_at > now,
        )
        .order_by(AuthSession.last_used_at.desc(), AuthSession.created_at.desc())
    )
    return list(db.execute(stmt).scalars().all())


def issue_ws_ticket(
    db: Session,
    *,
    user_id: str,
    meeting_id: str,
    now: datetime,
    ttl_seconds: int,
) -> tuple[WsTicket, str]:
    """Create a single-use short-lived WebSocket handshake ticket bound to user & meeting."""
    raw_ticket = generate_opaque_token()
    ticket = WsTicket(
        id=f"wst_{uuid.uuid4().hex[:12]}",
        ticket_hash=hash_opaque_token(raw_ticket),
        user_id=user_id,
        meeting_id=meeting_id,
        created_at=now,
        expires_at=now + timedelta(seconds=ttl_seconds),
        consumed_at=None,
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return ticket, raw_ticket


def consume_ws_ticket(
    db: Session,
    *,
    raw_ticket: str | None,
    meeting_id: str,
    now: datetime,
) -> User | None:
    """Atomically consume a single-use WS ticket and return its active User, or None."""
    if not raw_ticket:
        return None
    ticket_hash = hash_opaque_token(raw_ticket)
    user_id = db.execute(
        update(WsTicket)
        .where(
            WsTicket.ticket_hash == ticket_hash,
            WsTicket.meeting_id == meeting_id,
            WsTicket.consumed_at.is_(None),
            WsTicket.expires_at > now,
        )
        .values(consumed_at=now)
        .returning(WsTicket.user_id)
    ).scalar_one_or_none()
    if user_id is None:
        return None
    db.commit()
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        return None
    return user
