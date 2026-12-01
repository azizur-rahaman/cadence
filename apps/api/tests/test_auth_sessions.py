"""Production auth tests: JWT expiry, refresh rotation, reuse, CSRF, lockout, and sessions."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.clock import FrozenClock
from app.models import AuthSession, User

CSRF_HEADERS = {"X-Requested-With": "XMLHttpRequest"}


def _login(
    client: TestClient,
    *,
    email: str = "blake@acme.test",
    password: str = "CadenceDemo!2026",
    user_agent: str = "CadenceTestBrowser/1.0",
) -> tuple[str, str, str]:
    res = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
        headers={"User-Agent": user_agent},
    )
    assert res.status_code == 200, res.text
    refresh_cookie = res.cookies.get("cadence_refresh_token")
    hint_cookie = res.cookies.get("cadence_session")
    assert refresh_cookie
    assert hint_cookie == "1"
    data = res.json()["data"]
    return str(data["access_token"]), str(refresh_cookie), str(data["session_id"])


def test_access_token_expires_and_refresh_rotates_deterministically(
    api_client: TestClient, frozen_clock: FrozenClock
) -> None:
    access_1, refresh_1, ses_1 = _login(api_client)

    # Access token valid before 15m TTL
    ok_res = api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {access_1}"})
    assert ok_res.status_code == 200
    assert ok_res.json()["data"]["id"] == "u2"

    # Advance clock past 15m access token TTL -> 401 UNAUTHORIZED
    frozen_clock.advance(seconds=15 * 60 + 1)
    expired_res = api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {access_1}"})
    assert expired_res.status_code == 401

    # Rotate refresh cookie -> returns fresh access token & new refresh cookie
    api_client.cookies.set("cadence_refresh_token", refresh_1)
    ref_res = api_client.post("/api/v1/auth/refresh", headers=CSRF_HEADERS)
    assert ref_res.status_code == 200, ref_res.text
    refresh_2 = ref_res.cookies.get("cadence_refresh_token")
    assert refresh_2 and refresh_2 != refresh_1

    access_2 = ref_res.json()["data"]["access_token"]
    ses_2 = ref_res.json()["data"]["session_id"]
    assert ses_2 != ses_1

    # New access token works immediately
    me_2 = api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {access_2}"})
    assert me_2.status_code == 200
    assert me_2.json()["data"]["id"] == "u2"


def test_refresh_token_reuse_detection_revokes_entire_family(
    api_client: TestClient, frozen_clock: FrozenClock, seeded_db: Session
) -> None:
    _access_1, refresh_1, _ses_1 = _login(api_client)

    # Legitimate refresh: refresh_1 -> refresh_2
    api_client.cookies.set("cadence_refresh_token", refresh_1)
    rot_res = api_client.post("/api/v1/auth/refresh", headers=CSRF_HEADERS)
    assert rot_res.status_code == 200
    access_2 = rot_res.json()["data"]["access_token"]
    refresh_2 = rot_res.cookies.get("cadence_refresh_token")
    assert refresh_2 and refresh_2 != refresh_1

    # Attacker replays already-rotated refresh_1 -> 401 TOKEN_REUSE_DETECTED + revokes family
    frozen_clock.advance(seconds=10)
    api_client.cookies.set("cadence_refresh_token", refresh_1)
    reuse_res = api_client.post("/api/v1/auth/refresh", headers=CSRF_HEADERS)
    assert reuse_res.status_code == 401
    assert reuse_res.json()["error"]["code"] == "TOKEN_REUSE_DETECTED"

    # Both the legitimate active access_2 and refresh_2 are now invalidated
    assert (
        api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {access_2}"}).status_code
        == 401
    )
    api_client.cookies.set("cadence_refresh_token", refresh_2)
    victim_retry = api_client.post("/api/v1/auth/refresh", headers=CSRF_HEADERS)
    assert victim_retry.status_code == 401

    seeded_db.expire_all()
    rows = seeded_db.query(AuthSession).filter(AuthSession.user_id == "u2").all()
    assert len(rows) == 2
    assert all(r.revoked_at is not None for r in rows)
    assert any(r.revoked_reason == "rotated" for r in rows)
    assert any(r.revoked_reason == "token_reuse_detected" for r in rows)


def test_sliding_and_absolute_refresh_expiry(
    api_client: TestClient, frozen_clock: FrozenClock
) -> None:
    _access, refresh_1, _ = _login(api_client)

    # Advance 6 days and refresh repeatedly across 30 days until absolute TTL hits
    current_refresh = refresh_1
    for _ in range(4):
        frozen_clock.advance(seconds=6 * 24 * 3600)
        api_client.cookies.set("cadence_refresh_token", current_refresh)
        res = api_client.post("/api/v1/auth/refresh", headers=CSRF_HEADERS)
        assert res.status_code == 200
        current_refresh = str(res.cookies.get("cadence_refresh_token"))

    # Day 24 -> advance another 6 days to hit day 30 absolute ceiling
    frozen_clock.advance(seconds=6 * 24 * 3600 + 1)
    api_client.cookies.set("cadence_refresh_token", current_refresh)
    expired = api_client.post("/api/v1/auth/refresh", headers=CSRF_HEADERS)
    assert expired.status_code == 401
    assert expired.json()["error"]["code"] == "REFRESH_TOKEN_EXPIRED"


def test_csrf_protection_on_cookie_endpoints(api_client: TestClient) -> None:
    _, refresh_1, _ = _login(api_client)
    api_client.cookies.set("cadence_refresh_token", refresh_1)

    # Missing X-Requested-With header -> 403 CSRF_REJECTED
    no_hdr = api_client.post("/api/v1/auth/refresh")
    assert no_hdr.status_code == 403
    assert no_hdr.json()["error"]["code"] == "CSRF_REJECTED"

    # Disallowed Origin -> 403 CSRF_REJECTED
    bad_origin = api_client.post(
        "/api/v1/auth/refresh",
        headers={**CSRF_HEADERS, "Origin": "https://evil.attacker.test"},
    )
    assert bad_origin.status_code == 403
    assert bad_origin.json()["error"]["code"] == "CSRF_REJECTED"

    # Missing CSRF header on logout -> 403 CSRF_REJECTED
    no_hdr_logout = api_client.post("/api/v1/auth/logout")
    assert no_hdr_logout.status_code == 403


def test_logout_active_sessions_revocation_and_change_password(
    api_client: TestClient, frozen_clock: FrozenClock
) -> None:
    acc_dev1, ref_dev1, ses_dev1 = _login(api_client, user_agent="Laptop Chrome")
    frozen_clock.advance(seconds=5)
    acc_dev2, _ref_dev2, ses_dev2 = _login(api_client, user_agent="Phone Safari")

    # Device 1 lists both active sessions
    list_res = api_client.get(
        "/api/v1/auth/sessions", headers={"Authorization": f"Bearer {acc_dev1}"}
    )
    assert list_res.status_code == 200
    items = list_res.json()["data"]["items"]
    assert len(items) == 2
    by_id = {s["id"]: s for s in items}
    assert by_id[ses_dev1]["is_current"] is True
    assert by_id[ses_dev2]["is_current"] is False

    # Revoke Device 2 session from Device 1 -> Device 2 access token immediately rejected
    del_res = api_client.delete(
        f"/api/v1/auth/sessions/{ses_dev2}",
        headers={"Authorization": f"Bearer {acc_dev1}"},
    )
    assert del_res.status_code == 200
    assert (
        api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {acc_dev2}"}).status_code
        == 401
    )

    # Change password revokes any other active sessions and requires new password on next login
    frozen_clock.advance(seconds=5)
    acc_dev3, _, _ = _login(api_client, user_agent="Tablet")
    cp_res = api_client.post(
        "/api/v1/auth/change-password",
        headers={"Authorization": f"Bearer {acc_dev1}"},
        json={
            "current_password": "CadenceDemo!2026",
            "new_password": "NewStrongPassword!99",
        },
    )
    assert cp_res.status_code == 200
    assert cp_res.json()["data"]["revoked_other_sessions"] == 1
    assert (
        api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {acc_dev3}"}).status_code
        == 401
    )

    # Old password fails; new password succeeds
    assert (
        api_client.post(
            "/api/v1/auth/login",
            json={"email": "blake@acme.test", "password": "CadenceDemo!2026"},
        ).status_code
        == 401
    )
    new_acc, _, _ = _login(api_client, password="NewStrongPassword!99")

    # Logout Device 1 revokes its session and invalidates acc_dev1
    api_client.cookies.set("cadence_refresh_token", ref_dev1)
    out_res = api_client.post("/api/v1/auth/logout", headers=CSRF_HEADERS)
    assert out_res.status_code == 200
    assert (
        api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {acc_dev1}"}).status_code
        == 401
    )

    # Logout-all revokes remaining sessions
    all_res = api_client.post(
        "/api/v1/auth/logout-all", headers={"Authorization": f"Bearer {new_acc}"}
    )
    assert all_res.status_code == 200
    assert (
        api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {new_acc}"}).status_code
        == 401
    )


def test_account_lockout_disabled_account_and_rate_limit(
    api_client: TestClient, frozen_clock: FrozenClock, seeded_db: Session
) -> None:
    # 5 bad passwords lock the account (429 ACCOUNT_LOCKED)
    for _ in range(5):
        res = api_client.post(
            "/api/v1/auth/login",
            json={"email": "blake@acme.test", "password": "wrong-password"},
        )
        assert res.status_code == 401

    locked = api_client.post(
        "/api/v1/auth/login",
        json={"email": "blake@acme.test", "password": "CadenceDemo!2026"},
    )
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "ACCOUNT_LOCKED"
    assert "Retry-After" in locked.headers

    # Advance 5 minutes -> lock clears and valid password succeeds
    frozen_clock.advance(seconds=301)
    ok_res = api_client.post(
        "/api/v1/auth/login",
        json={"email": "blake@acme.test", "password": "CadenceDemo!2026"},
    )
    assert ok_res.status_code == 200

    # Disabled user rejected on login & existing sessions
    acc, _, _ = _login(api_client, email="casey@acme.test")
    u3 = seeded_db.get(User, "u3")
    assert u3 is not None
    u3.is_active = False
    seeded_db.commit()

    me_disabled = api_client.get("/api/v1/me", headers={"Authorization": f"Bearer {acc}"})
    assert me_disabled.status_code == 401
    dis_res = api_client.post(
        "/api/v1/auth/login",
        json={"email": "casey@acme.test", "password": "CadenceDemo!2026"},
    )
    assert dis_res.status_code == 401
    assert dis_res.json()["error"]["code"] == "ACCOUNT_DISABLED"


def test_ws_ticket_expiry(api_client: TestClient, frozen_clock: FrozenClock) -> None:
    acc, _, _ = _login(api_client)
    started = api_client.post(
        "/api/v1/teams/team_lead/meetings",
        headers={"Authorization": f"Bearer {acc}"},
    )
    mt_id = started.json()["data"]["id"]

    t_res = api_client.post(
        "/api/v1/auth/ws-ticket",
        headers={"Authorization": f"Bearer {acc}"},
        json={"meeting_id": mt_id},
    )
    assert t_res.status_code == 200
    ticket = t_res.json()["data"]["ticket"]

    # Advance past 30s ticket TTL -> WebSocket handshake rejected (4401)
    frozen_clock.advance(seconds=31)
    from starlette.websockets import WebSocketDisconnect

    with (
        pytest.raises(WebSocketDisconnect) as exc,
        api_client.websocket_connect(f"/api/v1/meetings/{mt_id}/ws?ticket={ticket}"),
    ):
        pass
    assert exc.value.code == 4401
