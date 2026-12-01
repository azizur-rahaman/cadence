"""Authentication, refresh-token rotation, session management, and WS ticket endpoints."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.deps import (
    assert_team_read,
    get_current_session,
    get_current_user,
    list_accessible_teams,
)
from app.auth.passwords import (
    hash_password,
    password_needs_rehash,
    verify_dummy_password,
    verify_password,
)
from app.auth.rate_limit import (
    enforce_cookie_csrf,
    extract_client_ip,
    extract_user_agent,
    login_rate_limiter,
)
from app.auth.sessions import (
    create_session,
    issue_ws_ticket,
    list_active_sessions,
    revoke_all_user_sessions,
    revoke_by_refresh_token,
    revoke_user_session,
    rotate_refresh_session,
)
from app.auth.tokens import create_access_token
from app.clock import Clock, get_clock
from app.config import get_settings
from app.db import get_db
from app.dto import (
    ApiErrorResponse,
    ApiResponse,
    AuthSessionDto,
    ChangePasswordRequestDto,
    ChangePasswordResponseDto,
    LoginRequestDto,
    LoginResponseDto,
    LogoutResponseDto,
    SessionListDto,
    TeamDto,
    UserDto,
    UserListDto,
    UserWithTeamsDto,
    WsTicketRequestDto,
    WsTicketResponseDto,
    ok,
)
from app.errors import AppError
from app.models import AuthSession, Meeting, User

router = APIRouter(tags=["Auth"])

SESSION_HINT_COOKIE = "cadence_session"


def _build_user_with_teams(user: User, db: Session) -> UserWithTeamsDto:
    teams = list_accessible_teams(user, db)
    return UserWithTeamsDto(
        id=user.id,
        name=user.name,
        email=user.email,
        role=user.role,  # type: ignore[arg-type]
        teams=[TeamDto.model_validate(t) for t in teams],
    )


def _set_auth_cookies(response: Response, *, raw_refresh_token: str) -> None:
    settings = get_settings()
    max_age = settings.refresh_token_ttl_days * 24 * 3600
    response.set_cookie(
        key=settings.auth_cookie_name,
        value=raw_refresh_token,
        max_age=max_age,
        path="/api/v1/auth",
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )
    response.set_cookie(
        key=SESSION_HINT_COOKIE,
        value="1",
        max_age=max_age,
        path="/",
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )


def _clear_auth_cookies(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=settings.auth_cookie_name,
        path="/api/v1/auth",
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )
    response.delete_cookie(
        key=SESSION_HINT_COOKIE,
        path="/",
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )


def _build_token_response(
    *,
    user: User,
    session: AuthSession,
    now,
    db: Session,
) -> LoginResponseDto:
    settings = get_settings()
    access_token = create_access_token(
        user_id=user.id,
        role=user.role,
        session_id=session.id,
        secret=settings.auth_secret,
        issuer=settings.auth_jwt_issuer,
        audience=settings.auth_jwt_audience,
        issued_at=now,
        ttl_minutes=settings.access_token_ttl_minutes,
    )
    return LoginResponseDto(
        access_token=access_token,
        expires_in=settings.access_token_ttl_minutes * 60,
        session_id=session.id,
        user=_build_user_with_teams(user, db),
    )


@router.get("/auth/users", response_model=ApiResponse[UserListDto])
def list_demo_users(
    request: Request,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[UserListDto]:
    """List seeded personas ONLY when `AUTH_EXPOSE_DEMO_USERS=true` in local/dev environments."""
    if not get_settings().auth_expose_demo_users:
        raise AppError(404, "NOT_FOUND", "Endpoint not available.")
    users = (
        db.execute(select(User).where(User.is_active.is_(True)).order_by(User.id.asc()))
        .scalars()
        .all()
    )
    payload = UserListDto(items=[UserDto.model_validate(u) for u in users])
    return ok(payload, request=request, clock=clock)


@router.post(
    "/auth/login",
    response_model=ApiResponse[LoginResponseDto],
    responses={
        401: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
        429: {"model": ApiErrorResponse},
    },
)
def login(
    request: Request,
    response: Response,
    body: LoginRequestDto,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[LoginResponseDto]:
    """Authenticate by email + password, issue JWT access token & HttpOnly refresh cookie."""
    settings = get_settings()
    now = clock.now()
    ip_address = extract_client_ip(request)
    rate_key = f"login:{ip_address}:{body.email}"
    login_rate_limiter.check_and_record(
        rate_key,
        now=now,
        max_attempts=settings.login_rate_limit_max_attempts,
        window_seconds=settings.login_rate_limit_window_seconds,
    )

    user = db.execute(
        select(User).where(func.lower(User.email) == body.email)
    ).scalar_one_or_none()

    if user is None:
        verify_dummy_password(body.password)
        raise AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.")

    if not user.is_active:
        verify_dummy_password(body.password)
        raise AppError(401, "ACCOUNT_DISABLED", "This account is disabled.")

    if user.locked_until is not None and now < user.locked_until:
        verify_dummy_password(body.password)
        retry_after = max(1, int((user.locked_until - now).total_seconds()))
        raise AppError(
            429,
            "ACCOUNT_LOCKED",
            "Account temporarily locked due to repeated failed sign-in attempts.",
            headers={"Retry-After": str(retry_after)},
        )

    if not verify_password(body.password, user.password_hash):
        user.failed_login_count += 1
        if user.failed_login_count >= 5:
            user.locked_until = now + timedelta(minutes=5)
        db.commit()
        raise AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.")

    user.failed_login_count = 0
    user.locked_until = None
    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
    db.commit()

    session, raw_refresh = create_session(
        db,
        user=user,
        now=now,
        user_agent=extract_user_agent(request),
        ip_address=ip_address,
    )
    _set_auth_cookies(response, raw_refresh_token=raw_refresh)
    payload = _build_token_response(user=user, session=session, now=now, db=db)
    return ok(payload, request=request, clock=clock)


@router.post(
    "/auth/refresh",
    response_model=ApiResponse[LoginResponseDto],
    responses={401: {"model": ApiErrorResponse}, 403: {"model": ApiErrorResponse}},
)
def refresh_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[LoginResponseDto]:
    """Rotate HttpOnly refresh cookie and return a fresh short-lived JWT access token."""
    enforce_cookie_csrf(request)
    settings = get_settings()
    raw_refresh = request.cookies.get(settings.auth_cookie_name)
    now = clock.now()

    try:
        user, new_session, next_raw_refresh = rotate_refresh_session(
            db,
            raw_refresh_token=raw_refresh,
            now=now,
            user_agent=extract_user_agent(request),
            ip_address=extract_client_ip(request),
        )
    except AppError:
        _clear_auth_cookies(response)
        raise

    _set_auth_cookies(response, raw_refresh_token=next_raw_refresh)
    payload = _build_token_response(user=user, session=new_session, now=now, db=db)
    return ok(payload, request=request, clock=clock)


@router.post(
    "/auth/logout",
    response_model=ApiResponse[LogoutResponseDto],
    responses={403: {"model": ApiErrorResponse}},
)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[LogoutResponseDto]:
    """Revoke the current refresh token family and clear authentication cookies."""
    enforce_cookie_csrf(request)
    settings = get_settings()
    raw_refresh = request.cookies.get(settings.auth_cookie_name)
    revoke_by_refresh_token(db, raw_refresh_token=raw_refresh, now=clock.now())
    _clear_auth_cookies(response)
    return ok(LogoutResponseDto(revoked=True, revoked_count=1), request=request, clock=clock)


@router.post(
    "/auth/logout-all",
    response_model=ApiResponse[LogoutResponseDto],
    responses={401: {"model": ApiErrorResponse}},
)
def logout_all_sessions(
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[LogoutResponseDto]:
    """Revoke all active sessions for the authenticated user across every device."""
    revoked_count = revoke_all_user_sessions(
        db, user_id=user.id, now=clock.now(), reason="logout_all"
    )
    _clear_auth_cookies(response)
    return ok(
        LogoutResponseDto(revoked=True, revoked_count=revoked_count),
        request=request,
        clock=clock,
    )


@router.get(
    "/auth/sessions",
    response_model=ApiResponse[SessionListDto],
    responses={401: {"model": ApiErrorResponse}},
)
def get_sessions(
    request: Request,
    session_ctx: tuple[User, AuthSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[SessionListDto]:
    """List active sessions for the authenticated user."""
    user, current_session = session_ctx
    rows = list_active_sessions(db, user_id=user.id, now=clock.now())
    items = [
        AuthSessionDto(
            id=row.id,
            user_agent=row.user_agent,
            ip_address=row.ip_address,
            created_at=row.created_at,
            last_used_at=row.last_used_at,
            expires_at=row.expires_at,
            is_current=row.id == current_session.id,
        )
        for row in rows
    ]
    return ok(SessionListDto(items=items), request=request, clock=clock)


@router.delete(
    "/auth/sessions/{session_id}",
    response_model=ApiResponse[LogoutResponseDto],
    responses={401: {"model": ApiErrorResponse}, 404: {"model": ApiErrorResponse}},
)
def delete_session(
    session_id: str,
    request: Request,
    response: Response,
    session_ctx: tuple[User, AuthSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[LogoutResponseDto]:
    """Revoke a specific active session owned by the authenticated user."""
    user, current_session = session_ctx
    ok_revoked = revoke_user_session(
        db, session_id=session_id, user_id=user.id, now=clock.now()
    )
    if not ok_revoked:
        raise AppError(404, "NOT_FOUND", "Session not found.")
    if session_id == current_session.id:
        _clear_auth_cookies(response)
    return ok(LogoutResponseDto(revoked=True, revoked_count=1), request=request, clock=clock)


@router.post(
    "/auth/change-password",
    response_model=ApiResponse[ChangePasswordResponseDto],
    responses={401: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse}},
)
def change_password(
    request: Request,
    body: ChangePasswordRequestDto,
    session_ctx: tuple[User, AuthSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[ChangePasswordResponseDto]:
    """Update password for the current user and revoke all other active sessions."""
    user, current_session = session_ctx
    if not verify_password(body.current_password, user.password_hash):
        raise AppError(401, "INVALID_CREDENTIALS", "Current password is incorrect.")
    now = clock.now()
    user.password_hash = hash_password(body.new_password)
    user.password_updated_at = now
    db.commit()
    revoked_others = revoke_all_user_sessions(
        db,
        user_id=user.id,
        now=now,
        reason="password_changed",
        except_session_id=current_session.id,
    )
    return ok(
        ChangePasswordResponseDto(changed=True, revoked_other_sessions=revoked_others),
        request=request,
        clock=clock,
    )


@router.post(
    "/auth/ws-ticket",
    response_model=ApiResponse[WsTicketResponseDto],
    responses={401: {"model": ApiErrorResponse}, 404: {"model": ApiErrorResponse}},
)
def create_ws_ticket(
    request: Request,
    body: WsTicketRequestDto,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[WsTicketResponseDto]:
    """Issue a single-use short-lived WebSocket handshake ticket for `meeting_id`."""
    meeting = db.get(Meeting, body.meeting_id)
    if meeting is None:
        raise AppError(404, "NOT_FOUND", "Meeting not found.")
    assert_team_read(user, meeting.team_id, db)

    ttl = get_settings().ws_ticket_ttl_seconds
    _, raw_ticket = issue_ws_ticket(
        db,
        user_id=user.id,
        meeting_id=meeting.id,
        now=clock.now(),
        ttl_seconds=ttl,
    )
    return ok(WsTicketResponseDto(ticket=raw_ticket, expires_in=ttl), request=request, clock=clock)


@router.get(
    "/me",
    response_model=ApiResponse[UserWithTeamsDto],
    responses={401: {"model": ApiErrorResponse}},
)
def get_me(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ApiResponse[UserWithTeamsDto]:
    """Return the authenticated user's profile, role, and accessible teams."""
    return ok(_build_user_with_teams(user, db), request=request, clock=clock)
