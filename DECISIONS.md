# Architecture Decisions (`DECISIONS.md`)

Key architectural choices for **Cadence (Level 10)**, covering the core design areas and their explicit tradeoffs.

---

## 1. Data Model & Source Traceability (`Measurable → Issue → To-Do`)
- **Decision:** Model `companies`, `teams`, `users`, `memberships`, `measurables`, `scores`, `rocks`, `milestones`, `issues`, `todos`, `meetings`, `meeting_attendees`, `meeting_ratings`, and `meeting_summaries` in PostgreSQL 16 with `NUMERIC(18, 4)` for Measurable values/goals and UTC `TIMESTAMPTZ` for all timestamps. Enforce domain invariants via SQL `CHECK` constraints (roles, priority `1..5`, rating `1..10`, goal shapes, non-empty titles/resolution notes).
- **Source Links:**
  - **Measurable → Issue:** `issues` stores nullable `(source_measurable_id, source_week_start)` paired by `CHECK ((source_measurable_id IS NULL) = (source_week_start IS NULL))` and FK to `measurables.id`, with API DTOs enriching `source.measurable_name`.
  - **Issue → To-Do:** `todos` stores nullable `source_issue_id` (FK to `issues.id`) and optional `meeting_id`, with API DTOs enriching `source_issue_title`.
- **Tradeoff:** Storing normalized FK links instead of copying source text avoids stale renames on active lists, while requiring a lightweight lookup/join when assembling `IssueDto` and `TodoDto`.

## 2. API Design & Pure Business Rules Boundary
- **Decision:** Expose resource-oriented REST endpoints under `/api/v1` with explicit Pydantic v2 request/response DTOs (`apps/api/app/dto/`), standardized `ApiResponse[T]` (`{success, data, meta}`) and `ApiErrorResponse` envelopes, and real HTTP status codes (`200`, `201`, `401`, `403`, `404`, `409`, `422`). Isolate 100% of domain math and status rules in `apps/api/app/rules/` (zero FastAPI or SQLAlchemy imports, `Decimal` + `ROUND_HALF_UP`, `ZoneInfo("America/Chicago")` calendar boundaries, exact integer To-Do ratio `done * 10 >= due * 9`) so the API, live meeting engine, and `make report` CLI call the exact same functions.
- **Authorization & Clock:** Centralized dependencies in `apps/api/app/auth/deps.py` return `404` for non-member team access (preventing ID enumeration) and `403` for Observer mutations. Wall-clock calls are banned outside `apps/api/app/clock.py` (`LiveClock(APP_NOW)` in API; `FrozenClock(APP_NOW)` in tests/`make report`).
- **Tradeoff:** Thin explicit mappers between SQLAlchemy ORM models and pure rule dataclasses add modest boilerplate compared to ORM-coupled helpers, repaid in deterministic CLI/API parity and fast framework-free rule tests.

## 3. Real-Time Transport, State Ownership & Recovery
- **Decision:** Native FastAPI WebSockets (`WS /api/v1/meetings/{id}/ws?ticket=...`, authenticated via single-use 30-second opaque tickets from `POST /api/v1/auth/ws-ticket`) backed by an in-process `MeetingHub` push an authoritative `snapshot` on connect/reconnect and broadcast `state_updated`, `attendee_joined`, `presence_updated`, and `workspace_updated` events, paired with a 2-second TanStack Query polling fallback while disconnected.
- **State Ownership & Timers:** PostgreSQL owns all meeting state (`section`, `section_started_at`, attendees, ratings) under a partial unique index (`uq_meetings_one_active_per_team`). Clients compute smooth 1-second local countdowns anchored to server `section_started_at` and `server_now`, flagging `over_time` without auto-advancing sections; any reload or disconnect recovers immediately from the REST/WS snapshot.
- **Tradeoff:** An in-process hub avoids extra broker infrastructure (Redis) for local/single-replica runs; scaling horizontally across multiple API workers would require replacing the hub fan-out with Redis Pub/Sub or PostgreSQL `LISTEN/NOTIFY` while keeping the snapshot protocol unchanged.

## 4. Duplicate-Free Concurrent "Make it an Issue"
- **Decision:** Back `(source_measurable_id, source_week_start)` with a PostgreSQL partial unique index: `CREATE UNIQUE INDEX uq_issues_unsolved_source ON issues (source_measurable_id, source_week_start) WHERE solved_at IS NULL AND source_measurable_id IS NOT NULL`. The endpoint executes `INSERT INTO issues ... ON CONFLICT DO NOTHING RETURNING id`, returning `201 Created` when inserted or `SELECT`ing and returning the existing unsolved Issue with `200 OK` on conflict, setting `owner_id` to the clicking user (`ctx.user.id`).
- **Why & Tradeoff:** Eliminates check-then-insert TOCTOU races under 20+ simultaneous clicks with zero Python locks while allowing a new Issue if an earlier linked Issue (e.g., `i6`) was already solved. Relies on PostgreSQL partial-index `ON CONFLICT ... WHERE` semantics rather than portable ORM locking.

## 5. Keeping Past Meeting Summaries Unchanged After Later Edits
- **Decision:** Store concluded summaries in `meeting_summaries(meeting_id PK, created_at, snapshot JSONB)` written once atomically when the facilitator clicks **End Meeting**. The JSONB `snapshot` materializes the exact end-of-meeting scorecard week and statuses, Rock statuses/progress at that moment, Issues solved during the meeting window (plus resolution notes), To-Dos created, attendee roster, and rounded team rating. Reads of an `ended` meeting serve `meeting_summaries.snapshot` verbatim instead of recomputing from live tables.
- **Historical & Seeded Meetings (`mt1`, `mt2`):** Ended meetings without a pre-computed row (e.g., seeded historical records) reconstruct and lazily persist their snapshot using time-bounded windows (`started_at`..`ended_at`) so later Measurable, Rock, Issue, or To-Do edits never mutate a past meeting record.
- **Tradeoff:** Snapshots duplicate display data (`snapshot` JSONB) and do not reflect typo fixes made after a meeting ends — an intentional audit-trail guarantee for historical Level 10 meetings.

## 6. Production Authentication, Rotating Sessions & Frontend Route Protection
- **Decision:** Authenticate via Argon2id password verification (`argon2-cffi`, constant-time dummy verification on unknown emails, 5-failure lockout + sliding-window rate limits), short-lived 15-minute HS256 JWT access tokens (`PyJWT`, stored exclusively in JS memory), and rotating 256-bit `HttpOnly` refresh cookies (`cadence_refresh_token` hashed with SHA-256 in PostgreSQL `auth_sessions`, 7d sliding / 30d absolute expiry). Every refresh locks the row (`SELECT ... FOR UPDATE`), rotates into a child session row, and revokes the entire `family_id` (`401 TOKEN_REUSE_DETECTED`) if an old token is replayed. Next.js proxies `/api/v1/*` first-party so `middleware.ts` + `<AuthGuard>` protect `/` and `/meetings/[id]`, while `apiFetch` enforces single-flight `401` refresh rotation and `BroadcastChannel` syncs sign-out across tabs.
- **Tradeoff:** Checking `auth_sessions` on access-token verification and proxying REST via Next.js adds one primary-key lookup per authenticated call, repaid with instant session revocation, CSRF-hardened first-party cookies, and zero tokens stored in `localStorage`/`sessionStorage`.
