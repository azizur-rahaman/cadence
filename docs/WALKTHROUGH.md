# Cadence (Level 10) — Visual Walkthrough & Engineering Deep-Dive

This walkthrough showcases every core workflow, Bonus capability, responsive layout, and underlying engineering architecture of **Cadence**, verified live at `APP_NOW=2026-11-11T15:00:00Z` (Wednesday, November 11, 2026, 9:00 AM `America/Chicago`). All annotated screenshots live in [`screenshots/`](../screenshots/).

---

## Visual Walkthrough (Annotated Screens)

### 1. Authentication & Seeded RBAC Personas (`/login`)

![Login and Seeded RBAC Personas](../screenshots/01-login-rbac.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Production Sign-In Card** | Email + password login backed by **Argon2id** verification (`constant-time` dummy check on unknown emails), 5-failure lockout, sliding-window rate limiting, 15-minute in-memory JWT access tokens, and rotating 256-bit `HttpOnly` refresh cookies (`cadence_refresh_token` SHA-256 hashed in `auth_sessions`). |
| **2** | **Local Demo Accounts (`Dev Only`)** | Env-gated (`NEXT_PUBLIC_DEMO_HINTS=true`) quick-fill helper displaying all three company/team roles: **Admin** (`avery@acme.test`), **Team Member** (`blake@acme.test`, `casey@acme.test`, etc.), and **Observer** (`ellis@acme.test`, `gray@acme.test`). |

---

### 2. Team Workspace & 13-Week Scorecard (`/`)

![Team Workspace and 13-Week Scorecard](../screenshots/02-team-scorecard.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Global Top Bar & Primary CTA** | Custom `Cadence` brand mark, server-scoped `#team-switcher` (showing only authorized teams; Admins see all 3 teams), and **Start Level 10** action (disabled for Observers). |
| **2** | **Focused `Operating Rhythm` Sidebar** | Clean navigation across **Scorecard**, **Issues**, **To-Dos**, and **Rocks** without redundant workspace chrome. |
| **3** | **Deterministic Clock & Audit Trigger** | Displays the server clock (`2026-11-11T15:38:37Z` via `LiveClock(APP_NOW)`), active RBAC persona badge, and the **Activity** drawer trigger. |
| **4** | **Last Closed Week vs. Current Week** | Automatically highlights `Nov 2` (`2026-11-02`, last closed Mon–Sun week in `America/Chicago`) alongside `Nov 9 CURRENT`. Past unentered cells evaluate to `OFF TRACK`, while current unentered cells evaluate to `PENDING`. |
| **5** | **Linked Unsolved Issue Lozenge (`ISSUE`)** | `New deals closed` (`Nov 2`, score `8` vs. `≥ 10`) already has unsolved Issue `I5`; clicking returns `200 OK` with `I5` instead of creating a duplicate. |
| **6** | **Atomic `Make Issue` Escalation** | `Avg first response` (`Nov 2`, score `4.5` vs. `2–4 hours`) is off-track with no unsolved Issue yet; clicking creates a deduplicated Issue owned by the clicking user (`201 Created`). |

---

### 3. Prioritized Issues (IDS) & Follow-Up To-Dos

![Issues IDS Backlog and Solved History](../screenshots/03-issues-ids.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Canonical Server Ordering** | Unsolved Issues ordered strictly by `priority DESC` (`5 → 1`), `NULLS LAST`, then oldest `created_at ASC` (`I2` Oct 14 before `I1` Oct 20 on `P5` ties). |
| **2** | **Normalized Source Traceability** | Enriched source lozenge (`New deals closed · 2026-11-02`) backed by mutually-exclusive FK links (`Measurable + week`, `Rock`, or `To-Do`) in `issues`. |
| **3** | **Optimistic Priority Locking (`ETag` / `version`)** | Changing priority sends `expected_version` and validates `UPDATE ... WHERE version = :expected`, returning `409 STALE_VERSION` and refreshing UI state if a teammate edited concurrently. |
| **4** | **Action Workflow (`Add To-Do` & `Solve`)** | **Add To-Do** restricts owners to `(all company Admins) ∪ (team's Team Members)` with a default 7-day company-timezone due date; **Solve** requires a non-empty resolution note (enforced in DB `CHECK` constraint + API). |
| **5** | **Collapsible `Solved Issues`** | Displays solved timestamp (`America/Chicago`), resolution note, and source badge (`I6` solved allows re-escalating a new unsolved Issue for the same Measurable/week). |

---

### 4. Weekly To-Dos, 90% Target & Overdue Escalation (Bonus)

![Weekly To-Dos and Overdue Escalation](../screenshots/04-todos.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Exact 90% Target Calculation** | `Last week (2026-11-02): 9/10 (90%) · 90% Target Met` computed via exact integer ratio (`done * 10 >= due * 9`), never rounded percent, and bounded to Sunday `23:59:59 America/Chicago` across the Nov 1 DST fallback. |
| **2** | **Server-Computed `OVERDUE` Flag** | Unfinished To-Dos with `due_date < today` (date of `APP_NOW` in `America/Chicago`) are flagged `OVERDUE`. |
| **3** | **Bonus: Overdue To-Do → Issue** | One-click `Make Issue` escalates an overdue To-Do (`POST /api/v1/teams/{team_id}/issues/from-todo`) guarded by partial unique index `uq_issues_unsolved_source_todo`. |
| **4** | **Completed To-Do Auditability** | Preserves `done_at` timestamps and allows reopening (`undo`), recomputing weekly completion rates immediately. |

---

### 5. Quarterly Rocks (`2026-Q4`), Milestones & Rock Escalation (Bonus)

![Quarterly Rocks and Expandable Milestones](../screenshots/05-rocks-milestones.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Current Calendar Quarter Scope** | Filters read-only 90-day Rocks by `quarter_of(today)` (`2026-Q4`) in `America/Chicago` per the seeded spec. |
| **2** | **`Decimal` Half-Up Progress & Status** | `R2 Hire VP of Sales` shows `13%` (`1 / 8` = `12.5%` rounded `ROUND_HALF_UP` → `13%`) and `OFF TRACK` status. |
| **3** | **Bonus: Off-Track Rock → Issue** | One-click `Make Issue` escalates `R2` (`POST /api/v1/teams/{team_id}/issues/from-rock`) with partial unique deduplication (`uq_issues_unsolved_source_rock`). |
| **4** | **Past-Due Milestone Rule** | `Shortlist of 5` (`Due 2026-11-10 < 2026-11-11`) is marked `PAST DUE`, automatically flipping `R2` from `ON TRACK` to `OFF TRACK` server-side. |

---

### 6. Live Two-Browser Level 10 Meeting Sync (`/meetings/[id]`)

![Two-Browser Live WebSocket Sync in Level 10 Meeting](../screenshots/06-live-meeting-sync.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Shared Agenda Bar** | Progresses `Scorecard (5m)` → `IDS (60m)` → `Conclude (10m)`. Reuses the exact same `ScorecardSection` and `IssuesSection` components from the Team Page. |
| **2** | **Server-Owned Countdown Timer** | Anchored to server `section_started_at` and `server_now`. Sections never auto-advance when hitting `00:00`, switching smoothly to `+MM:SS` **Over time** indicator. |
| **3** | **Facilitator-Only Controls** | Only **Blake Brooks** (Facilitator) sees `Next: Conclude →` and `End`; non-facilitators (**Casey Cho**, Browser 2) and Observers cannot advance or end (`403` on server). |
| **4** | **Live Attendee Roster & Presence** | Tracks joined teammates with `Facilitator` badge and live WebSocket connection status dots. |
| **5** | **Ticket-Authenticated WebSocket + Fallback** | Browser 2 authenticates `WS /api/v1/meetings/{id}/ws?ticket=...` using a single-use 30-second opaque ticket (`POST /api/v1/auth/ws-ticket`), maintaining `Live sync` with automatic 2-second polling fallback if disconnected. |
| **6** | **Sub-Second State Recovery** | Advancing sections, adding/solving Issues, creating To-Dos, and submitting ratings synchronize across browsers within ~1s and recover immediately on full reload. |

---

### 7. Immutable Meeting Summary

![Immutable Level 10 Meeting Summary](../screenshots/07-meeting-summary.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Half-Up Team Rating (`8.5 / 10`)** | Averages submitted attendee ratings (`9` + `8` = `8.5`, `ROUND_HALF_UP` to 1 decimal), excluding non-rating attendees and rejecting Observer ratings (`403`). |
| **2** | **Point-in-Time Scorecard Snapshot** | Captures last closed week (`2026-11-02`) statuses atomically into `meeting_summaries.snapshot` (`JSONB`) when the meeting ends. |
| **3** | **Outcomes (`Issues Solved` & `To-Dos Created`)** | Lists `I2 Two key accounts at risk` (with resolution note) and `Audit Q4 enterprise response SLA` (`Due 2026-11-18`) frozen in the immutable summary so future edits never rewrite history. |
| **4** | **Final Attendee Roster** | Persists attending users (`Blake Brooks`, `Casey Cho`); the two historical seeded meetings (`mt1`, `mt2`) are also served identically via lazy time-bounded snapshotting. |

---

### 8. Append-Only Team Audit Trail (Bonus)

![Activity and Audit Trail Drawer](../screenshots/08-audit-trail-drawer.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Scoped Team Activity Drawer** | `GET /api/v1/teams/{team_id}/audit-logs` behind `require_team_read` (`404` for non-members), showing total recorded events for `Leadership`. |
| **2** | **Entity Filter Bar** | Instant filtering across `All`, `Scores`, `Issues`, `To-Dos`, and `Meetings`. |
| **3** | **Before/After Diff & Request Correlation** | Records actor, domain action (`issue.escalated_from_rock`, `meeting.ended`, `meeting.rated`, `issue.solved`, `todo.created`), state summary, `America/Chicago` timestamp, and HTTP `request_id` (`req_*`) in the same DB transaction. |

---

### 9. Cross-Device Responsiveness (`360px` – `1280px+`)

![Mobile 375px Scorecard and Stacked Rocks](../screenshots/09-mobile-responsive.png)

| # | Area Highlighted | What It Demonstrates |
| :-: | --- | --- |
| **1** | **Single-Row Mobile Header (`360px`/`375px`)** | Compact `Cadence` icon mark, `#team-switcher`, single-line `Start L10` CTA, and account menu fit on one `56px` row with zero vertical clipping or horizontal overflow. |
| **2** | **Full-Visibility Section Tabs** | All four sections (`Scorecard`, `Issues`, `To-Dos`, `Rocks`) fit cleanly across mobile viewports below `lg:`. |
| **3** | **Opaque Sticky Scorecard Column** | Uses `border-separate border-spacing-0` with `z-30`/`z-20` opaque cells (`132px` on mobile, `190px` on desktop) and subtle right shadow so horizontally scrolled weeks never bleed through `MEASURABLE`. |
| **4** | **Mobile-Stacked Rows & Inline Forms** | Issues, Rocks, and Milestones stack metadata above action controls on `< sm` (`flex-col sm:flex-row`) so priority selects, status lozenges, and `Make Issue` buttons never overlap owner names. |

---

## Engineering Deep-Dive: What Makes This Project Stand Out

1. **Zero-Drift Deterministic Time & Pure Python Rules Engine (`apps/api/app/rules/`, `apps/api/app/clock.py`):**
   - Calling `datetime.now()`, `datetime.utcnow()`, or `date.today()` anywhere outside `clock.py` is blocked by an **AST static check test** (`tests/test_clock.py`).
   - All domain calculations (`Decimal` + `ROUND_HALF_UP`, `ZoneInfo("America/Chicago")` Monday `00:00:00` → Sunday `23:59:59` week boundaries across the Nov 1, 2026 DST transition, exact integer `done * 10 >= due * 9` target checks, Rock/Milestone overdue checks, canonical Issue sorting) live in `apps/api/app/rules/` with **zero FastAPI or SQLAlchemy imports** (enforced by test). Both the REST API and `make report` execute the exact same pure functions.
2. **PostgreSQL-Enforced Invariants & Lock-Free Atomic Deduplication (`apps/api/app/issue_helpers.py`):**
   - Domain constraints live in PostgreSQL migrations (`0001`–`0003`): `CHECK` constraints for roles, priority `1..5`, rating `1..10`, goal shapes, mutually exclusive Issue sources, non-negative `version` counters, and non-empty titles/resolution notes.
   - All three **"Make it an Issue"** escalation paths (off-track Measurable+week, off-track Rock, overdue To-Do) use partial unique indexes (`WHERE solved_at IS NULL`) paired with `INSERT INTO issues ... ON CONFLICT DO NOTHING RETURNING id` + `SELECT` (`atomic_escalate_issue`), proving zero duplicates under **20 concurrent threads** (`threading.Barrier(20)`) while allowing a fresh Issue once the prior one is solved (`i6`).
3. **Optimistic Concurrency Control (`409 STALE_VERSION`) + Audit Trail (`apps/api/app/audit.py`):**
   - `scores` and `issues` expose `ETag` / `version` counters; concurrent edits submit `expected_version` / `If-Match` and run atomic conditional `UPDATE ... WHERE version = :expected`, returning `409 STALE_VERSION` so clients refresh safely instead of silently overwriting teammates.
   - Every domain write appends a structured before/after row to `audit_logs` via `record_audit_log` inside the **same database transaction** with HTTP `X-Request-Id` correlation.
4. **Hardened Auth, Rotating Refresh Families & Server-Side RBAC (`apps/api/app/auth/`):**
   - Passwords verify via Argon2id (with constant-time dummy verification on unknown emails), 5-attempt lockout, and sliding-window rate limits.
   - 15-minute in-memory JWT access tokens pair with rotating 256-bit `HttpOnly` refresh cookies (`SELECT ... FOR UPDATE` row locking + full `family_id` revocation on `401 TOKEN_REUSE_DETECTED`), `BroadcastChannel` cross-tab session/sign-out sync, Next.js Edge `middleware.ts` + `<AuthGuard>` route protection, and centralized server dependencies (`require_team_read` → `404` non-member, `require_team_write` → `403` Observer).
5. **Authoritative Real-Time State & Immutable Summaries (`apps/api/app/realtime/hub.py`, `apps/api/app/routers/meetings.py`):**
   - `MeetingHub` broadcasts `snapshot`, `state_updated`, `attendee_joined`, `presence_updated`, and `workspace_updated` over ticket-authenticated WebSockets (`WS /api/v1/meetings/{id}/ws`), while Postgres remains authoritative so reconnects, late joins, and refreshes recover state immediately and ended meetings freeze permanently inside `meeting_summaries.snapshot`.
6. **1,000-Company Multi-Tenant Scaling Blueprint ([`DECISIONS.md`](../DECISIONS.md)):**
   - Explicitly documents denormalized `company_id` PostgreSQL RLS (`SET LOCAL app.current_company_id`), composite `(company_id, team_id)` indexing, monthly range-partitioning for `audit_logs`, PgBouncer pooling + read replicas, and Redis Pub/Sub for multi-worker `MeetingHub` and rate limiting.
7. **Unattended End-to-End Quality Gate (`make test`, `docs/postman.json`, `artifacts/failure-trace.zip`):**
   - `make test` automatically boots/waits on the stack, runs `ruff`, `tsc --noEmit`, **67** real-Postgres `pytest` tests, `rules_report.json` CLI parity, and the **Playwright two-browser E2E test**, plus commits a reproducible failure trace (`artifacts/failure-trace.zip`) and Postman collection (`docs/postman.json`).
