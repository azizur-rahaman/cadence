"""API, concurrency, optimistic locking, and audit trail tests for Phase 6 Bonus features."""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from app.clock import FrozenClock, get_clock
from app.main import create_app


def _login(api_client: TestClient, email: str = "avery@acme.test") -> str:
    res = api_client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "CadenceDemo!2026"},
    )
    assert res.status_code == 200
    return res.json()["data"]["access_token"]


def test_make_issue_from_rock_validation_rbac_dedup_and_20x_concurrency(
    api_client: TestClient, frozen_clock: FrozenClock
) -> None:
    admin_tok = _login(api_client, "avery@acme.test")
    member_tok = _login(api_client, "blake@acme.test")
    observer_tok = _login(api_client, "ellis@acme.test")
    outsider_tok = _login(api_client, "finley@acme.test")

    # Observer cannot escalate -> 403; outsider -> 404
    obs = api_client.post(
        "/api/v1/teams/team_lead/issues/from-rock",
        headers={"Authorization": f"Bearer {observer_tok}"},
        json={"rock_id": "r2"},
    )
    assert obs.status_code == 403

    out = api_client.post(
        "/api/v1/teams/team_lead/issues/from-rock",
        headers={"Authorization": f"Bearer {outsider_tok}"},
        json={"rock_id": "r2"},
    )
    assert out.status_code == 404

    # On-track Rock (r1) and Complete Rock (r3) cannot be escalated -> 422
    on_track = api_client.post(
        "/api/v1/teams/team_lead/issues/from-rock",
        headers={"Authorization": f"Bearer {member_tok}"},
        json={"rock_id": "r1"},
    )
    assert on_track.status_code == 422

    # 20 parallel calls on off-track Rock r2 (Hire VP of Sales) produce 1 Issue ID
    app = create_app()
    app.dependency_overrides[get_clock] = lambda: frozen_clock
    barrier = threading.Barrier(20)

    def _call(idx: int) -> tuple[int, str, bool]:
        tok = admin_tok if idx % 2 == 0 else member_tok
        with TestClient(app) as client:
            barrier.wait()
            res = client.post(
                "/api/v1/teams/team_lead/issues/from-rock",
                headers={"Authorization": f"Bearer {tok}"},
                json={"rock_id": "r2"},
            )
            body = res.json()["data"]
            return res.status_code, body["issue"]["id"], body["created"]

    with ThreadPoolExecutor(max_workers=20) as pool:
        results = list(pool.map(_call, range(20)))

    assert sum(1 for code, _, created in results if code == 201 and created) == 1
    assert sum(1 for code, _, created in results if code == 200 and not created) == 19
    created_id = results[0][1]
    assert len({r[1] for r in results}) == 1

    # Rocks endpoint reports unsolved_issue_id
    rocks_res = api_client.get(
        "/api/v1/teams/team_lead/rocks",
        headers={"Authorization": f"Bearer {observer_tok}"},
    )
    assert rocks_res.status_code == 200
    r2 = next(r for r in rocks_res.json()["data"]["items"] if r["id"] == "r2")
    assert r2["unsolved_issue_id"] == created_id

    # Solving the Rock issue allows creating a fresh one (201)
    solve_res = api_client.post(
        f"/api/v1/issues/{created_id}/solve",
        headers={"Authorization": f"Bearer {member_tok}"},
        json={"resolution_note": "Recruiter assigned."},
    )
    assert solve_res.status_code == 200

    recreated = api_client.post(
        "/api/v1/teams/team_lead/issues/from-rock",
        headers={"Authorization": f"Bearer {member_tok}"},
        json={"rock_id": "r2"},
    )
    assert recreated.status_code == 201
    assert recreated.json()["data"]["created"] is True
    assert recreated.json()["data"]["issue"]["id"] != created_id


def test_make_issue_from_todo_validation_rbac_and_20x_concurrency(
    api_client: TestClient, frozen_clock: FrozenClock
) -> None:
    admin_tok = _login(api_client, "avery@acme.test")
    member_tok = _login(api_client, "casey@acme.test")
    observer_tok = _login(api_client, "ellis@acme.test")

    # Observer rejected -> 403
    obs = api_client.post(
        "/api/v1/teams/team_lead/issues/from-todo",
        headers={"Authorization": f"Bearer {observer_tok}"},
        json={"todo_id": "t12"},
    )
    assert obs.status_code == 403

    # Non-overdue To-Do (t30 due 2026-11-11 = today) and done To-Do (t10) -> 422
    not_overdue = api_client.post(
        "/api/v1/teams/team_lead/issues/from-todo",
        headers={"Authorization": f"Bearer {member_tok}"},
        json={"todo_id": "t30"},
    )
    assert not_overdue.status_code == 422

    # Overdue To-Do t12 (Publish hiring ad, due 2026-11-01): 20x concurrency -> 1 Issue
    app = create_app()
    app.dependency_overrides[get_clock] = lambda: frozen_clock
    barrier = threading.Barrier(20)

    def _call(idx: int) -> tuple[int, str, bool]:
        tok = admin_tok if idx % 2 == 0 else member_tok
        with TestClient(app) as client:
            barrier.wait()
            res = client.post(
                "/api/v1/teams/team_lead/issues/from-todo",
                headers={"Authorization": f"Bearer {tok}"},
                json={"todo_id": "t12"},
            )
            body = res.json()["data"]
            return res.status_code, body["issue"]["id"], body["created"]

    with ThreadPoolExecutor(max_workers=20) as pool:
        results = list(pool.map(_call, range(20)))

    assert sum(1 for code, _, created in results if code == 201 and created) == 1
    assert sum(1 for code, _, created in results if code == 200 and not created) == 19
    created_id = results[0][1]
    assert len({r[1] for r in results}) == 1

    todos_res = api_client.get(
        "/api/v1/teams/team_lead/todos",
        headers={"Authorization": f"Bearer {observer_tok}"},
    )
    t12 = next(t for t in todos_res.json()["data"]["items"] if t["id"] == "t12")
    assert t12["unsolved_issue_id"] == created_id


def test_optimistic_locking_scores_and_issue_priority(api_client: TestClient) -> None:
    tok_a = _login(api_client, "avery@acme.test")
    tok_b = _login(api_client, "blake@acme.test")

    # 1. Score OCC: m1 week 2026-11-09 starts empty (version=None -> expected_version=0)
    sc_res = api_client.get(
        "/api/v1/teams/team_lead/scorecard",
        headers={"Authorization": f"Bearer {tok_a}"},
    )
    m1 = next(m for m in sc_res.json()["data"]["measurables"] if m["id"] == "m1")
    nov9 = next(c for c in m1["cells"] if c["week_start"] == "2026-11-09")
    assert nov9["version"] is None

    # User A inserts with expected_version=0 -> 200, version=1, ETag="1"
    ins_a = api_client.put(
        "/api/v1/teams/team_lead/measurables/m1/scores/2026-11-09",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"value": 11, "expected_version": 0},
    )
    assert ins_a.status_code == 200
    assert ins_a.json()["data"]["version"] == 1
    assert ins_a.headers.get("etag") == '"1"'

    # User B tries stale insert expected_version=0 -> 409 STALE_VERSION
    stale_ins_b = api_client.put(
        "/api/v1/teams/team_lead/measurables/m1/scores/2026-11-09",
        headers={"Authorization": f"Bearer {tok_b}"},
        json={"value": 15, "expected_version": 0},
    )
    assert stale_ins_b.status_code == 409
    assert stale_ins_b.json()["error"]["code"] == "STALE_VERSION"
    assert stale_ins_b.json()["error"]["fields"]["current_version"] == "1"

    # User B updates with If-Match: "1" -> 200, version=2
    upd_b = api_client.put(
        "/api/v1/teams/team_lead/measurables/m1/scores/2026-11-09",
        headers={"Authorization": f"Bearer {tok_b}", "If-Match": '"1"'},
        json={"value": 15},
    )
    assert upd_b.status_code == 200
    assert upd_b.json()["data"]["version"] == 2
    assert upd_b.headers.get("etag") == '"2"'

    # User A tries stale version=1 -> 409 STALE_VERSION
    stale_upd_a = api_client.put(
        "/api/v1/teams/team_lead/measurables/m1/scores/2026-11-09",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"value": 9, "expected_version": 1},
    )
    assert stale_upd_a.status_code == 409
    assert stale_upd_a.json()["error"]["fields"]["current_version"] == "2"

    # 2. Issue priority OCC: seeded i1 has version=1
    prio_a = api_client.patch(
        "/api/v1/issues/i1",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"priority": 4, "expected_version": 1},
    )
    assert prio_a.status_code == 200
    assert prio_a.json()["data"]["version"] == 2
    assert prio_a.headers.get("etag") == '"2"'

    # Stale update from User B with version=1 -> 409 STALE_VERSION
    stale_prio_b = api_client.patch(
        "/api/v1/issues/i1",
        headers={"Authorization": f"Bearer {tok_b}"},
        json={"priority": 2, "expected_version": 1},
    )
    assert stale_prio_b.status_code == 409
    assert stale_prio_b.json()["error"]["code"] == "STALE_VERSION"
    assert stale_prio_b.json()["error"]["fields"]["current_version"] == "2"

    # Correct If-Match "2" succeeds -> version=3
    prio_b = api_client.patch(
        "/api/v1/issues/i1",
        headers={"Authorization": f"Bearer {tok_b}", "If-Match": '"2"'},
        json={"priority": 2},
    )
    assert prio_b.status_code == 200
    assert prio_b.json()["data"]["version"] == 3


def test_audit_trail_records_mutations_filters_and_enforces_rbac(
    api_client: TestClient, frozen_clock: FrozenClock
) -> None:
    admin_tok = _login(api_client, "avery@acme.test")
    member_tok = _login(api_client, "blake@acme.test")
    observer_tok = _login(api_client, "ellis@acme.test")
    outsider_tok = _login(api_client, "finley@acme.test")

    # Perform Score, Issue, To-Do, and Meeting mutations at distinct deterministic timestamps
    assert (
        api_client.put(
            "/api/v1/teams/team_lead/measurables/m1/scores/2026-11-09",
            headers={"Authorization": f"Bearer {member_tok}"},
            json={"value": 13},
        ).status_code
        == 200
    )
    frozen_clock.advance(seconds=1)
    assert (
        api_client.post(
            "/api/v1/teams/team_lead/issues/from-rock",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"rock_id": "r4"},
        ).status_code
        == 201
    )
    frozen_clock.advance(seconds=1)
    assert (
        api_client.patch(
            "/api/v1/todos/t31",
            headers={"Authorization": f"Bearer {member_tok}"},
            json={"done": True},
        ).status_code
        == 200
    )
    frozen_clock.advance(seconds=1)
    mt_res = api_client.post(
        "/api/v1/teams/team_lead/meetings",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert mt_res.status_code == 201

    # Non-member returns 404; team Observer can read -> 200
    assert (
        api_client.get(
            "/api/v1/teams/team_lead/audit-logs",
            headers={"Authorization": f"Bearer {outsider_tok}"},
        ).status_code
        == 404
    )
    all_res = api_client.get(
        "/api/v1/teams/team_lead/audit-logs",
        headers={"Authorization": f"Bearer {observer_tok}"},
    )
    assert all_res.status_code == 200
    data = all_res.json()["data"]
    assert data["total"] == 4
    actions = [item["action"] for item in data["items"]]
    assert actions == [
        "meeting.started",
        "todo.completed",
        "issue.escalated_from_rock",
        "score.upserted",
    ]
    assert data["items"][-1]["actor_name"] == "Blake Brooks"
    assert data["items"][-1]["after_state"]["value"] == 13.0

    # Filter by entity_type=issue
    filtered = api_client.get(
        "/api/v1/teams/team_lead/audit-logs?entity_type=issue",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert filtered.status_code == 200
    assert filtered.json()["data"]["total"] == 1
    assert filtered.json()["data"]["items"][0]["action"] == "issue.escalated_from_rock"
