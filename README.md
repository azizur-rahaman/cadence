# Cadence (Level 10) — Weekly Team Meeting Platform

**Measure. Commit. Resolve.**  
Cadence is an EOS / Level 10 workspace where leadership teams track weekly **Measurables** (13-week Scorecard), quarterly **Rocks & Milestones**, weekly **To-Dos**, and prioritized **Issues**, and run timed, real-time synchronized **Level 10 Meetings** across browsers.

> **[Walkthrough Video (Author Narration)](https://youtu.be/Xn5zg1R5U10)** · [AI-Narrated Version](https://youtu.be/160t-aMIayI) · **[Annotated Walkthrough & Engineering Deep-Dive → `docs/WALKTHROUGH.md`](./docs/WALKTHROUGH.md)**

### Visual Tour (`screenshots/`)

<table>
  <tr>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#1-authentication--seeded-rbac-personas-login">
        <img src="./screenshots/01-login-rbac.png" alt="Login and RBAC Personas" width="100%" />
      </a>
      <br /><sub><b>1. Sign-In &amp; RBAC Personas</b></sub>
    </td>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#2-team-workspace--13-week-scorecard-">
        <img src="./screenshots/02-team-scorecard.png" alt="Team Workspace and 13-Week Scorecard" width="100%" />
      </a>
      <br /><sub><b>2. Team Page &amp; 13-Week Scorecard</b></sub>
    </td>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#3-prioritized-issues-ids--follow-up-to-dos">
        <img src="./screenshots/03-issues-ids.png" alt="Prioritized Issues IDS and Source Traceability" width="100%" />
      </a>
      <br /><sub><b>3. Issues (IDS) &amp; Source Links</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#4-weekly-to-dos-90-target--overdue-escalation-bonus">
        <img src="./screenshots/04-todos.png" alt="Weekly To-Dos and Overdue Escalation" width="100%" />
      </a>
      <br /><sub><b>4. To-Dos (90% Target) &amp; Escalation</b></sub>
    </td>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#5-quarterly-rocks-2026-q4-milestones--rock-escalation-bonus">
        <img src="./screenshots/05-rocks-milestones.png" alt="Quarterly Rocks and Expandable Milestones" width="100%" />
      </a>
      <br /><sub><b>5. 2026-Q4 Rocks &amp; Milestones</b></sub>
    </td>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#6-live-two-browser-level-10-meeting-sync-meetingsid">
        <img src="./screenshots/06-live-meeting-sync.png" alt="Two-Browser Live Level 10 Meeting Sync" width="100%" />
      </a>
      <br /><sub><b>6. Live Two-Browser Meeting Sync</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#7-immutable-meeting-summary">
        <img src="./screenshots/07-meeting-summary.png" alt="Immutable Level 10 Meeting Summary" width="100%" />
      </a>
      <br /><sub><b>7. Immutable Meeting Summary</b></sub>
    </td>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#8-append-only-team-audit-trail-bonus">
        <img src="./screenshots/08-audit-trail-drawer.png" alt="Activity and Audit Trail Drawer" width="100%" />
      </a>
      <br /><sub><b>8. Activity &amp; Audit Trail Drawer</b></sub>
    </td>
    <td align="center" width="33%">
      <a href="./docs/WALKTHROUGH.md#9-cross-device-responsiveness-360px--1280px">
        <img src="./screenshots/09-mobile-responsive.png" alt="Mobile Responsive 375px Scorecard and Rocks" width="100%" />
      </a>
      <br /><sub><b>9. Mobile Responsive (375px)</b></sub>
    </td>
  </tr>
</table>

### Why Cadence Stands Out
- **Deterministic Pure-Python Rules Engine:** All status/target math lives in `apps/api/app/rules/` (0 FastAPI/SQLAlchemy imports), using `Decimal` `ROUND_HALF_UP`, `America/Chicago` calendar boundaries (Nov 1 DST tested), and an AST-enforced clock abstraction (`FrozenClock` vs. `LiveClock(APP_NOW)`).
- **Lock-Free Atomic Deduplication & Lost-Update Protection:** PostgreSQL partial unique indexes (`uq_issues_unsolved_source*`) + `INSERT ... ON CONFLICT DO NOTHING` make Measurable, Rock, and To-Do escalations race-free under 20x concurrency, while `ETag`/`version` optimistic locking guards scores and priorities (`409 STALE_VERSION`).
- **Production Auth, Server RBAC & Real-Time Sync:** Argon2id passwords, in-memory 15m JWTs, rotating `HttpOnly` refresh cookies with family reuse detection, `BroadcastChannel` multi-tab sync, ticket-auth WebSockets + 2s fallback, immutable JSONB `meeting_summaries`, and an append-only `audit_logs` Activity drawer.

---

## 1. Quick Start & Commands

**Prerequisites:** Docker & Docker Compose (Node 20+ / Python 3.12+ only needed if running host tools outside containers).

```bash
cp .env.example .env          # Defaults APP_NOW=2026-11-11T15:00:00Z (Wed Nov 11, 2026 09:00 America/Chicago)
docker compose up --build     # Starts Postgres 16, runs Alembic migrations + idempotent seed, serves API & Web
```

| Service | URL | Operations (`Makefile`) |
| --- | --- | --- |
| **Web App** (`apps/web`) | `http://localhost:3000` | `make up` / `make down` — Start or stop full Docker stack |
| **API & OpenAPI Docs** (`apps/api`) | `http://localhost:8000/docs` | `make report` (`APP_NOW=... make report`) — Unwrapped `rules_report` JSON |
| **Verification Suite** | `make test` | Runs `ruff`, `tsc --noEmit`, `pytest` (67 tests), `rules_report.json` parity, & 2-browser Playwright E2E |
| **Fast Pre-Commit Gate** | `make verify` | Runs `ruff` + `tsc --noEmit` + `make test-api` |

---

## 2. Authentication, Seeded Personas & Server RBAC

Sign in at **`/login`** (`CadenceDemo!2026` local default, or toggle **Local Demo Accounts** when `NEXT_PUBLIC_DEMO_HINTS=true`). Permissions are strictly enforced server-side (`401` unauthenticated, `403` Observer write/facilitate/rate, `404` non-member team IDs).

| Role | Seeded Users | Teams (`seed.json`) | Capabilities |
| --- | --- | --- | --- |
| **Admin** | `u1` (`avery@acme.test`) | All 3 teams | Full read/write, own items, start/facilitate/rate meetings in every team |
| **Team Member** | `u2`, `u3`, `u4`, `u6`, `u8`, `u9` | `u2` Lead+Sales; `u4` Lead+Ops; `u3` Lead; `u6` Sales; `u8`/`u9` Ops | Full read/write, own items, start/facilitate/rate in own teams only |
| **Observer** | `u5` (Lead), `u7` (Sales) | Own team only | Read-only team data & join meetings; blocked (`403`) from edits/ratings |

---

## 3. Repository Layout, Tests & Clock/Fixture Strategy

```text
cadence/
├── DECISIONS.md              # 1-page ADR: schema, API, WS sync, concurrency, immutable summaries, auth, 1,000-company scale
├── AGENTS.md                 # Engineering invariants & compulsory verification gates
├── rules_report.json         # Ground-truth `make report` output at default APP_NOW
├── screenshots/              # 9 annotated desktop, 2-browser live sync & mobile screenshots
├── apps/api/                 # FastAPI, Alembic (0001–0003), seed.json, pure app/rules/, 67 pytest tests
├── apps/web/                 # Next.js 15 App Router, shared ScorecardSection & IssuesSection, responsive 360px–1280px+
├── e2e/ & artifacts/         # Two-browser Playwright E2E suite & failure-trace.zip
└── docs/                     # WALKTHROUGH.md, PRD.md, DESIGN_SYSTEM.md, postman.json, docs/test/
```

- **Clock & Fixture Strategy:** Tests truncate and re-seed PostgreSQL 16 per test using `FrozenClock(APP_NOW)` (zero drift, `.advance()` for timer overruns), while the live API uses `LiveClock(APP_NOW)`. See [`docs/test/README.md`](./docs/test/README.md).
- **Failure Trace Artifact:** `npx playwright show-trace artifacts/failure-trace.zip`.

---

## 4. Assumptions & Known Limitations

- **Assumptions:** Weeks run Mon `00:00:00`–Sun `23:59:59` (`America/Chicago`; closed week `2026-11-02`, current `2026-11-09` at default `APP_NOW`). Only unsolved linked Issues block duplicate escalation (`i5` → `200`, solved `i6` → allows new `201`). Eligible To-Do owners are `(Admins) ∪ (team's Team Members)`. Current-quarter Rocks filter by `quarter_of(APP_NOW)`. Historical `mt1`/`mt2` summaries resolve via `started_at..ended_at`.
- **Known Limitations:** Single-instance in-process WebSocket `MeetingHub` (2s polling fallback; Redis Pub/Sub plan in [`DECISIONS.md`](./DECISIONS.md)); no permanent facilitator handoff; out of scope per spec: self-signup, billing, email, integrations, Private To-Dos, Long-Term Issues, team/user/Measurable/Rock CRUD, and meeting history page.

---

## 5. AI Tools Used & Human Verification

| Area | AI Tool Used | How Used | Verified / Engineered by Hand |
| --- | --- | --- | --- |
| **Architecture & Specs** | Antigravity (Gemini) | Cross-checked brief, PRD, seed traps & scaling notes | Locked 2-page scope, partial unique indexes & `DECISIONS.md` tradeoffs |
| **Rules, Auth & Concurrency** | Antigravity (Gemini) | Drafted `app/rules/*`, Argon2id/refresh rotation, audit & pytest suites | Hand-verified Nov 1 DST, `Decimal` half-up (`12.5%→13%`, `8.25→8.3`), exact 90%, 20x concurrency |
| **API, Realtime & Responsive UI** | Antigravity (Gemini) | Built FastAPI routers, WS hub, Next.js sections & responsive layout | Verified RBAC `401`/`403`/`404`, sticky Scorecard, 2-browser E2E & `360px`–`1280px` UI |

**Docs Index:** [`docs/WALKTHROUGH.md`](./docs/WALKTHROUGH.md) · [`DECISIONS.md`](./DECISIONS.md) · [`docs/PRD.md`](./docs/PRD.md) · [`docs/DESIGN_SYSTEM.md`](./docs/DESIGN_SYSTEM.md) · [`docs/test/README.md`](./docs/test/README.md) · [`docs/postman.json`](./docs/postman.json)
