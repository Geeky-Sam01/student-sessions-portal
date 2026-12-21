# Student Sessions Portal

A small server-rendered portal where an admin shares class sessions with individual students. Each session can include a presentation link and a material link, and students only see the sessions assigned to them.

Built with **Next.js 16 (App Router)**, **React 19**, **Tailwind CSS 4**, and a compact data layer that runs on **SQLite locally** and **Neon Postgres in production** with no code changes.

## Documentation map

| File | Purpose |
| --- | --- |
| `README.md` | Setup, architecture, deployment, troubleshooting (this file) |
| [`AGENTS.md`](AGENTS.md) | Handoff guide for the next coding agent: rules, file map, recipes, gotchas |
| [`CHANGELOG.md`](CHANGELOG.md) | Project status, milestones, and the index for the two changelogs |
| [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md) | Dated front-end history: UI, styling, motion, layout |
| [`CHANGELOG.backend.md`](CHANGELOG.backend.md) | Dated back-end history: database, auth, server actions, CI, deployment |

## Features

- Username/password login with bcrypt hashes and either a 30-day remembered session or a 12-hour browser-session token. Password changes invalidate existing sessions through a per-user token version.
- Admin-only management pages for students and sessions.
- Per-session access list: students see only sessions assigned to them.
- Persistent login throttling: repeated attempts for a username/IP pair trigger a 15-minute cooldown; an IP is also cooled down after 30 failed logins.
- Admin Students overview with compact access, AI Interview, and session-count columns plus per-student action buttons.
- Students can mark assigned Basic sessions complete and see progress toward the fixed 8-session Basic curriculum; admins can mark or unmark attendance per session. The 3-session Advance curriculum is tracked separately.
- Student track chooser: Basic is available; admins can activate/deactivate the Advance preview for everyone. At 100% Advance progress, students with active access can open their assigned Advance sessions.
- Students can join the Advance wait-list from the preview; admins can see **Joined / Not joined** per student in the Students table.
- On phones, students get a floating Tracks/AI Interview/Resources/logout shortcut bar; the desktop sidebar remains unchanged.
- Shared Resources page for links and uploaded PNG/SVG files, with in-app image previews and admin-controlled ordering.
- Student access lasts 45 days from invite acceptance; admins can add 90 days after confirming renewal payment.
- **AI Interview (Phase 1):** students with admin-activated access can start a live AI voice mock interview (LiveKit Cloud transport; Deepgram STT/TTS and DeepSeek via OpenRouter run in the separate `agent/` worker). Levels are Early career, Mid-level, and Senior. A live transcript is shown and persisted in `interview_messages`; interviews wrap up around 25:00 with a 30:00 hard cap, a silence watchdog, a 60-second reconnect grace window, and a rolling 7-day cap of 3 counted attempts (network-error attempts with `end_reason='error'` do not count). The sidebar entry is always visible to students but locked until an admin uses **Actions → Activate AI Interview** on `/admin/students`. The interviewer says up front that answers are transcribed and stored for team review, keeps replies short, does not promise scores or feedback, and can end early via its `end_interview` tool when asked. Admin-triggered grading is available in the per-student Details modal; student-facing results/coaching and worker hosting are later phases.
- **Admin-authored interview questions:** `/admin/interview-questions` defines the exact questions (with follow-ups) Maya asks at each level. The first question by sort order opens the interview; each question is a checkpoint that must be covered before a natural completion, and previously used questions are skipped on later attempts. A level with no active questions cannot start (`503 not_configured`).
- Session fields: number, title, date, presentation URL, and material URL.
- Optional session descriptions give students context about what each class covered.
- Basic and Advance tracks show a top-right "Book next session" button. Each opens its Cal.com event in an embedded modal; booking links are not managed per session or by admins.
- Admin can add students, reset passwords, and delete students.
- Server-side validation with friendly error messages.
- Custom error and 404 pages.
- Automatic SQLite (local) / Postgres (production) database selection.
- Read-only smoke test for auth, redirects, admin pages, and the 404 page.

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16.5 (App Router, Server Components, Server Actions) |
| UI | React 19 + Tailwind CSS 4 |
| Auth | `jose` HS256 JWT in an HttpOnly cookie; `bcryptjs` for passwords |
| Local DB | Built-in `node:sqlite` (`DatabaseSync`), file at `data/student-portal.db` |
| Production DB | Neon Postgres via `@neondatabase/serverless` |
| AI Interview agent | Separate Node/TypeScript worker in `agent/` (`@livekit/agents`, LiveKit Cloud, Deepgram STT/TTS, OpenRouter LLM) |
| Language | TypeScript (strict mode off, matching the original project) |

## Quick start

### Prerequisites

- **Node.js 22.5 or newer** — required for the built-in `node:sqlite` module.
- npm 10 or newer.

### Setup

```powershell
npm install
npm ci --prefix agent   # only needed for the AI Interview worker
Copy-Item .env.example .env.local
# Edit .env.local: set AUTH_SECRET and ADMIN_PASSWORD (plus AI Interview keys below for the worker)
npm run seed
npm run dev
```

### AI Interview local testing (Phase 1)

1. Install worker dependencies once: `npm ci --prefix agent`.
2. Fill these keys in `.env.local` (never commit them; rotate any key that has been shared in chat):
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` from the LiveKit Cloud project (`wss://<project>.livekit.cloud`).
   - `DEEPGRAM_API_KEY`. STT defaults to `nova-2`; TTS defaults to the newer Aura-2 voice `aura-2-juno-en` (set `DEEPGRAM_TTS_MODEL` to compare `aura-2-andromeda-en`, `aura-2-helena-en`, `aura-2-vesta-en`, or `aura-2-thalia-en`). `DEEPGRAM_TTS_SPEED=0.95` slows the pace slightly for a more natural interviewer; valid range is `0.7`–`1.5`.
   - `OPENROUTER_API_KEY`. The LLM defaults to `deepseek/deepseek-v4.1-flash-1214` via `https://openrouter.ai/api/v1`.
3. Run `npm run seed` so the existing local SQLite database gets the new user columns and interview tables.
4. Sign in as admin → **Interview questions** and add at least one active question for each level you want to test. The first question by sort order opens the interview; no generic questions are used, and a level with none cannot start.
5. Start the portal with `npm run dev`, then start the agent worker with `npm run agent:dev` in a second terminal. The worker registers with LiveKit as `ai-interviewer`; the token endpoint explicitly dispatches that agent into each interview room. The worker runs locally and is **not** hosted on Vercel.
6. Sign in as admin → **Students** → use **Activate AI Interview** in the student's **Actions** column. Sign in as that student and open **AI Interview** in the sidebar.
7. Optional faster local timers in `.env.local` (restart both processes after changing): `INTERVIEW_MAX_SECONDS=180`, `INTERVIEW_WRAPUP_SECONDS=120`, `INTERVIEW_SILENCE_PROMPT_SECONDS=30`, `INTERVIEW_SILENCE_END_SECONDS=75`. `WEEKLY_ATTEMPT_CAP=3` is the default.

The worker loads the repo-root `.env.local` (without overriding variables already set in the shell) and switches to the repo root before touching SQLite. All five keys are configured in this machine's `.env.local` (never commit them); a headless live worker↔student call with synthesized student speech was verified on 2026-12-21. A browser microphone/playback walkthrough on `/interview` is still the recommended manual pass.

On macOS/Linux use `cp .env.example .env.local`.

Generate a secret:

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))"
```

Open <http://localhost:3000> and log in with the admin account from `.env.local`.

`npm run seed` creates the SQLite file, creates the tables, and upserts the admin user. Running it again is safe but **resets the admin password** to `ADMIN_PASSWORD`.

### This machine's demo state

The local database (not committed) currently contains:

| Role | Username | Password | Notes |
| --- | --- | --- | --- |
| Admin | `admin` | `admin` | Seeded account |
| Student | `student` | `student123` | Demo student |
| — | — | — | One session: “Welcome Session”, 15 Dec 2026, assigned to Demo Student |

A fresh clone only has the admin account after seeding. Delete the demo student/session from the admin pages when you no longer need them.

## Environment variables

| Variable | Required | Used by | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | App + seed | `file:./data/student-portal.db` for SQLite, or a `postgres://` / `postgresql://` Neon URL for production. |
| `AUTH_SECRET` | Yes | App + middleware | JWT signing key. Minimum 32 characters. Changing it invalidates all existing sessions. |
| `ADMIN_USERNAME` | No | Seed only | Admin username; defaults to `admin`, lowercased. |
| `ADMIN_PASSWORD` | Yes, for seed | Seed only | Admin password written by the seed. Also updates the password on re-seed. |
| `LIVEKIT_URL` | For AI Interview | Token route + agent worker | LiveKit Cloud WebSocket URL (`wss://<project>.livekit.cloud`). Missing values make `/api/interview/token` return `503 not_configured`. |
| `LIVEKIT_API_KEY` | For AI Interview | Token route + agent worker | LiveKit API key used to mint student room tokens and run the worker. |
| `LIVEKIT_API_SECRET` | For AI Interview | Token route + agent worker | LiveKit API secret. Never expose it to the browser. |
| `DEEPGRAM_API_KEY` | For AI Interview worker | Agent worker | Deepgram key for STT and TTS. Rotate any key that was shared in chat. |
| `DEEPGRAM_STT_MODEL` | No | Agent worker | Deepgram STT model; default `nova-2`. |
| `DEEPGRAM_TTS_MODEL` | No | Agent worker | Deepgram TTS voice; default `aura-2-juno-en` (Aura-2 is newer/more natural; `nova-2` is STT). |
| `DEEPGRAM_TTS_SPEED` | No | Agent worker | Aura-2 speaking rate; default `0.95`, clamped to `0.7`–`1.5`. Ignored for Aura-1 voices (Deepgram rejects `speed` on them). |
| `OPENROUTER_API_KEY` | For AI Interview worker | Agent worker | OpenRouter key used by the OpenAI-compatible LLM plugin. |
| `OPENROUTER_BASE_URL` | No | Agent worker | Default `https://openrouter.ai/api/v1`. |
| `OPENROUTER_MODEL` | No | Agent worker | Default `deepseek/deepseek-v4.1-flash-1214`. |
| `INTERVIEW_MAX_SECONDS` | No | Token route + worker | Hard cap; default `1800` (30 min). |
| `INTERVIEW_WRAPUP_SECONDS` | No | Token route + worker | Wrap-up trigger; default `1500` (25:00). |
| `INTERVIEW_SILENCE_PROMPT_SECONDS` | No | Token route + worker | First silence check-in; default `90`. |
| `INTERVIEW_SILENCE_END_SECONDS` | No | Token route + worker | Silence end; default `180`. |
| `WEEKLY_ATTEMPT_CAP` | No | Token route + worker | Counted attempts per rolling 7 days; default `3`. Non-`error` attempts count. |
| `INTERVIEW_MAX_OUTPUT_TOKENS` | No | Agent worker | Hard backstop for each interviewer reply; default `150`, clamped to `40`–`800`. Sent to OpenRouter as `max_completion_tokens`. |
| `INTERVIEW_LLM_INPUT_USD_PER_M`, `INTERVIEW_LLM_OUTPUT_USD_PER_M`, `INTERVIEW_STT_USD_PER_MIN`, `INTERVIEW_TTS_USD_PER_1K_CHARS` | No | Agent worker | Approximate USD rates used only for the `interview_attempts.est_cost_usd` visibility estimate. |

The worker reads the same repo-root `.env.local` as the Next.js app.

`ADMIN_USERNAME` and `ADMIN_PASSWORD` are **not read at runtime**. Login reads the bcrypt hash from the database, so they are only needed where you run the seed (usually locally).

Never commit `.env.local`. `.gitignore` excludes `.env`, `.env.*`, `data/`, SQLite files, and build output.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js dev server on port 3000. |
| `npm run build` | Production build (also type-checks). |
| `npm start` | Serve the production build. Run `npm run build` first. |
| `npm run seed` | Create missing tables and upsert the admin account, using `.env.local`. |
| `npm run smoke` | Read-only HTTP smoke test against a running server. Requires `.env.local` with admin credentials. |
| `npm run security-check` | CI-only integration checks for student access isolation, completion/invite flows, login throttling, and AI Interview token/admin gates. Requires the disposable CI SQLite fixtures. |
| `npm run typecheck` | Run `tsc --noEmit` for the Next.js app. |
| `npm run agent:dev` | Start the AI Interview LiveKit agent worker in dev mode (reads repo-root `.env.local`; needs LiveKit/Deepgram/OpenRouter keys). |
| `npm run agent:start` | Start the agent worker in production mode. |
| `npm run agent:typecheck` | Run `tsc --noEmit` inside `agent/`. |

`npm run smoke` checks unauthenticated redirects, admin login, the three authenticated pages, and the custom 404 page. It does not change student/session records. It logs in with `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env.local`, so keep those in sync with the seeded account. Wrong-password and rate-limit cases are covered by the CI-only `security-check` on a disposable database.

The GitHub Actions workflow seeds disposable access-check fixtures and runs `npm run security-check`. That check confirms the fixture student sees only the assigned sessions, gets their presentation/material links and shared booking CTA, cannot open admin pages, is throttled after repeated failures, and can mark only eligible sessions complete. It never runs against production.

## Routes

| Route | Access | Purpose |
| --- | --- | --- |
| `/` | Any | Redirects to `/sessions` (or `/login` via middleware). |
| `/login` | Public | Username/password login with Remember me. |
| `/invite` | Public | One-time password setup link for invited students. |
| `/sessions` | Any logged-in user | Admin sees all sessions; students see the Basic/Advance track chooser. |
| `/sessions/basic` | Student | Shows only assigned Basic-track sessions, with presentation/material links. |
| `/sessions/advance` | Student | Opens assigned Advance sessions after admins set Advance progress to 100%; active student access is required. |
| `/resources` | Logged-in user | Browse shared links and uploaded resources; students need active access. |
| `/interview` | Student | AI Interview page: locked until an admin activates the student; then level chooser, live call, transcript, weekly attempts and recent attempts. |
| `/api/interview/token` | Student (POST) | Checks role, activation, active access, weekly cap and in-progress state; creates an attempt and returns a short-lived LiveKit token with explicit `ai-interviewer` agent dispatch. Returns JSON `401` instead of redirecting. |
| `/resources/[id]` | Logged-in user | Preview an uploaded image; students need active access. |
| `/api/resources/[id]/file` | Logged-in user | Serve an uploaded resource file; students need active access. |
| `/admin/sessions` | Admin | Create/edit/delete sessions and choose which students can see them. |
| `/admin/students` | Admin | Create student invites, change passwords, delete students, and see Advance wait-list signups. |
| `/admin/interview-questions` | Admin | Add/edit/delete the AI Interview questions per level, with follow-ups, required/active flags, and sort order. |
| `/admin/tracks` | Admin | Set Advance progress and activate/deactivate the Advance preview promo for all students. |
| `/admin/materials` | Admin | Add, edit, reorder, and delete shared links and uploaded image resources. |
| `/api/admin/resources/upload-token` | Admin | Request an upload token for a resource image. |
| `/api/admin/resources/save-file` | Admin | Save uploaded file metadata after upload. |

Most mutations use Next.js **server actions** colocated with their pages. Small route handlers support protected resource file delivery and the admin upload flow.

## Project structure

```text
app/
  layout.tsx              App shell, navigation, logout server action
  page.tsx                Root redirect to /sessions
  globals.css             Tailwind entry
  error.tsx               Friendly client error boundary
  not-found.tsx           Custom 404
  login/page.tsx          Login form + authenticate action
  sessions/page.tsx       Role-aware session list
  resources/               Shared resource list, protected image preview and file delivery
  admin/materials/         Shared resource management and upload UI
  admin/sessions/page.tsx Session CRUD + per-student access checkboxes
  admin/students/page.tsx Student CRUD + password reset + AI Interview activation
  admin/interview-questions/  Admin CRUD for per-level interview questions/checkpoints
  interview/              Student AI Interview page and live client (livekit-client)
  api/interview/token/    Interview token mint endpoint (auth + attempt guards)
  api/                     Protected resource delivery, upload, and interview token route handlers

agent/
  package.json            Separate AI Interview worker package (run with npm run agent:dev)
  src/main.ts             Worker entrypoint (cli.runApp + LiveKit credentials check)
  src/agent.ts            Job entry: voice pipeline, transcript DB writes, timers/watchdog, finalize
  src/bootstrap.ts        Loads repo-root .env.local and chdirs to repo root before DB use
  src/config.ts           Env parsing/defaults for LiveKit, Deepgram, OpenRouter

lib/
  db.ts                   Dual-dialect `sql` tagged-template adapter
  auth.ts                 JWT cookie helpers (`login`, `me`, `need`)
  interview.ts            Shared interview constants, timing, levels, plan/checkpoint types, status/control messages, cost estimate
  interview-prompt.ts     Level-specific interviewer prompt built from admin checkpoints; wrap-up/silence instructions
  interview-questions.ts  DB helpers for admin questions, per-attempt plan snapshots and checkpoint progress
  livekit.ts              Server-only LiveKit env config helper
  login-rate-limit.ts     HMAC-keyed, database-backed login and invite attempt throttling
  password-invite-rate-limit.ts  Invite setup cooldowns sharing the throttle table (HMAC keys only)
  password-invites.ts     One-time password setup tokens (hashed, encrypted for recovery, revoked on reset)
  env.ts                  AUTH_SECRET presence/length validation
  validate.ts             Dates, URLs, unique-error detection, redirect messages

proxy.ts                  Edge JWT gate (signature check only, no DB); /api/interview/token is self-gated
scripts/
  seed.mjs                Schema creation + admin upsert for both dialects
  smoke.mjs               Read-only HTTP smoke test
  security-check.mjs      CI-only access-isolation, login-throttling + invite checks
  seed-access-check-fixtures.mjs  Disposable SQLite fixtures for the CI security check
  invite-check-data.mjs   Shared CI-only invite fixture tokens
  audit-production-demo.mjs  Exact-match audit of documented demo rows
next.config.ts            Keeps output tracing inside this project
data/                     Local SQLite database (gitignored)
```

## Data model

### `users`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | integer / serial | Primary key |
| `username` | text | Unique, lowercase, not null |
| `email` | text | Student email used for onboarding; unique when present |
| `name` | text | Display name |
| `password_hash` | text | bcrypt hash |
| `role` | text | `admin` or `student`, defaults to `student` |
| `advance_waitlist` | integer | `1` when the student joins the Advance wait-list; otherwise `0` |
| `ai_interview_enabled` | integer | `1` when an admin activates AI Interview for the student; otherwise `0` (default) |
| `interview_level` | text | Last chosen interview level: `early_career` (default), `mid`, or `senior` |

### `sessions`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | integer / serial | Primary key |
| `session_number` | integer | Unique, positive |
| `track` | text | `basic` or `advance`, defaults to `basic`; limits are 8 Basic and 3 Advance sessions |
| `title` | text | Required, max 200 characters in the UI/actions |
| `session_date` | text in SQLite / `date` in Postgres | Always passed as `YYYY-MM-DD`; display with `fmtDate()` |
| `presentation_url` | text, nullable | http(s) only |
| `material_url` | text, nullable | http(s) only |
| `booking_url` | Legacy column | Retained in existing databases only; ignored by the app and no longer created for new databases. |

### Cal.com booking

The Basic Track button opens the shared `samannway-sil-ai-learning-session/90min` event in Cal.com's embedded modal. It is not tied to a student, session assignment, or admin setting. Older `booking_url` values and `portal_settings` rows are ignored.

### `session_access`

Join table with a composite primary key `(session_id, user_id)` and cascading foreign keys to `sessions` and `users`. It defines which students can see which sessions.

### `session_completions`

Join table with a composite primary key `(user_id, session_id)`, cascading foreign keys, and a millisecond `completed_at` timestamp. Students can mark only assigned Basic sessions dated today or earlier in the portal timezone, and the action is insert-only; admins can mark or unmark any assigned session. Basic progress uses the fixed 8-session curriculum total and ignores Advance sessions. Completion rows are ignored when the session is no longer assigned and persist across access renewal.

### `track_progress`

Stores Advance development progress and the global `promo_active` switch. At 100% progress, students with active access can open assigned Advance sessions. Both schema branches and the existing-database migration live in `scripts/seed.mjs`.

### `login_rate_limits`

Stores an HMAC-derived bucket key, attempt count, rolling-window start, cooldown expiry, and update time. Login and invite setup share the table with purpose-separated key scopes, so cooldowns never collide. It stores no raw username, invite token, or IP address. SQLite and Postgres DDL are both maintained in `scripts/seed.mjs`.

### `interview_attempts`

One row per AI Interview attempt: `id`, `student_id` (FK cascade), `level`, unique `room_name`, `started_at`/`ended_at` (milliseconds), `end_reason` (`completed`, `student_left`, `silence_timeout`, `hard_cap`, or `error`), `duration_seconds`, `stt_seconds`, `llm_input_tokens`, `llm_output_tokens`, `tts_characters`, `est_cost_usd` (rough Deepgram STT/TTS + OpenRouter LLM usage estimate; shown per attempt on the student and admin sides), `models_used` (JSON summary), `grade_json` (admin-triggered grader result JSON), `graded_at` (milliseconds), and `plan_json` (immutable snapshot of the admin-authored checkpoint list chosen for this attempt). A partial unique index allows only one open attempt (`ended_at is null`) per student. The token route closes stale open attempts older than `INTERVIEW_MAX_SECONDS + 5 minutes` as `error` before starting a new one. The rolling 7-day cap counts ended attempts whose `end_reason` is not `error`. The agent writes the final row with a guarded `where ended_at is null` update. Admin **Students** opens an AI Interview details modal per student with per-attempt usage/cost, transcript, and a **Run interview Grader** action (OpenRouter via `OPENROUTER_API_KEY` — see `.env.example`; requires running `npm run seed` to add the grade columns).

### `interview_questions`

Admin-authored questions that drive the interview. One row = one checkpoint: `id`, `level` (`early_career`/`mid`/`senior`), `phase` (a planning label), exact `question` text, JSON `follow_ups`, `required`, `active`, and `sort_order`. The first active question by `sort_order` opens the interview. There is no built-in generic question bank; seed creates the table but does not populate it, so admins must add questions per level at `/admin/interview-questions`.

### `interview_attempt_checkpoints`

Per-attempt checkpoint progress: `attempt_id` (FK cascade), `question_id`, `status` (`asked` or `covered`), and `updated_at` (milliseconds), keyed by `(attempt_id, question_id)`. The worker writes a row when the model calls `record_checkpoint`; required checkpoints must be covered before a natural completion. Past rows are also used to avoid repeating questions on later attempts.

### `interview_messages`

Final transcript turns for an attempt: `attempt_id` (FK cascade), `seq`, `role` (`user` or `assistant`), `text`, and `created_at` (milliseconds), with primary key `(attempt_id, seq)`. The agent persists committed conversation items only; interim transcripts and synthetic platform cues are never stored. Admin-triggered grading results are stored on `interview_attempts.grade_json`; the live interviewer does not promise scores or feedback and the student portal does not display them.

Schema DDL lives in `scripts/seed.mjs` and is maintained separately for SQLite and Postgres. If you add a column, update **both** branches and plan an upgrade path for existing databases. Existing-database `create table if not exists` and idempotent `alter table` statements run on every `npm run seed`.

## Authentication and authorization

1. `/login` posts to a server action. It looks up the username, compares the password with bcrypt, and on success calls `login(id, remember)`.
2. Before bcrypt, login checks and increments an HMAC-keyed username/IP bucket. Six attempts in a 15-minute window trigger a 15-minute cooldown. Thirty failed attempts from one known client IP also trigger a cooldown. Vercel supplies the client IP in `x-forwarded-for` and overwrites that header to prevent spoofing; local requests without a trusted IP still get the per-username cooldown. [Vercel request headers](https://vercel.com/docs/headers/request-headers)
3. `login()` signs an HS256 JWT containing the user ID and current token version, then sets it in the `s` cookie. Remember me is checked by default and keeps the browser signed in for 30 days; unchecked logins use a browser-session cookie and a 12-hour token:
   - `httpOnly: true`
   - `sameSite: 'lax'`
   - `secure: true` in production
   - `path: '/'`
4. `proxy.ts` verifies the JWT signature on every non-static route. It does **not** access the database (Edge runtime).
5. Pages call `me()` or `need()`:
   - `me()` re-reads the user and token version from the database, so deleted users and role changes take effect immediately. A password change increments the token version and invalidates existing sessions on their next authenticated request.
   - `need()` redirects to `/login` when unauthenticated.
   - `need(true)` also redirects non-admins to `/sessions`.
6. Logout is a server action in `app/layout.tsx` that deletes the cookie.
7. **AI Interview gate:** `POST /api/interview/token` calls `me()` itself and returns JSON `401` when unauthenticated (so `proxy.ts` treats `/api/interview/token` as public/auth-handled instead of redirecting). It then requires `role === 'student'`, `ai_interview_enabled === 1`, and active portal access (`access_until`), returning `403` with codes `not_student`, `not_enabled`, or `access_expired`; `503 not_configured` when LiveKit env vars are missing or the requested level has no active admin-authored questions; `409 in_progress` for an open attempt; `429 weekly_cap` when the 7-day cap is used; and `400 invalid_level` for an unknown level. Admin activation is a `need(true)` server action (`toggleAiInterview`). The agent worker only finalizes the attempt identified in its signed dispatch metadata.

Authorization is enforced in **pages and server actions**, not in middleware. Every admin action starts with `await need(true)`.

## Database modes

### Local: SQLite

- Default URL: `file:./data/student-portal.db`.
- Uses Node's built-in `node:sqlite` via `process.getBuiltinModule('node:sqlite')` — no native npm package, no compile step.
- The connection is created lazily, cached on `globalThis` for hot reload, and configured with WAL, foreign keys, and a busy timeout.
- The `sql` adapter compiles template values to positional `?` parameters and returns plain row objects.
- SQLite is local-only. Vercel's filesystem is ephemeral, so do not deploy with it.

### Production: Neon Postgres

- Any `DATABASE_URL` beginning with `postgres://` or `postgresql://` uses the Neon HTTP driver.
- No code changes are required to switch; the adapter selects the dialect at first query.
- Neon is Vercel's recommended Postgres option and is available from the Vercel Marketplace/Storage tab.

### Resetting the local database

Stop the dev server first (Windows may lock the file), then:

```powershell
Remove-Item data\student-portal.db* -Force
npm run seed
npm run dev
```

### SQL portability rules

The codebase avoids database-specific SQL so both dialects work:

- Do **not** use `to_char`, `::type` casts, `unnest(...::int[])`, or other Postgres-only functions.
- Format dates in JavaScript with `fmtDate()` from `lib/validate.ts`.
- `on conflict do nothing` and `INSERT ... RETURNING id` work in both and are used deliberately.
- Always interpolate values through the tagged template (`sql\`... ${value}\``); never build SQL with string concatenation.
- Access lists are replaced with a delete followed by parameterized inserts. Do not add array parameters; the SQLite adapter does not serialize them.

## Validation and error handling

Server actions validate again even though HTML inputs have constraints:

- Student username: `^[a-z0-9._-]{2,32}$`, lowercased.
- Student password: at least 8 characters.
- Session number: positive integer.
- Session title: required, max 200 characters.
- Session date: real `YYYY-MM-DD` date.
- URLs: empty/null or valid `http:`/`https:` URLs.
- Selected student IDs are filtered against existing student accounts before assignment.
- Duplicate usernames and session numbers are caught and shown as friendly messages.

Messages travel through redirects:

- `?err=...` for errors
- `?ok=...` for success

Use `fail(path, message)` and `succeed(path, message)` from `lib/validate.ts` inside server actions.

## Continuous integration / continuous deployment

- **CI**: `.github/workflows/ci.yml` runs on every push and pull request to `main`: installs root and `agent/` dependencies, typechecks both, seeds a throwaway SQLite database with fixtures, builds, starts the dev server, and runs the smoke test and the security checks. Fails the check on any error. CI sets dummy `LIVEKIT_URL`/`LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET` values so token minting and agent-dispatch claim assertions run offline; it never contacts LiveKit, Deepgram, or OpenRouter.
- **CD**: the Vercel project is connected to the GitHub repository. Merging to `main` deploys production automatically and pull requests get preview deployments. All production changes must follow local `dev` → GitHub `dev` → pull request with passing CI → `main`. Keep the local checkout synced with `origin/dev`. Never deploy production manually with the Vercel CLI; restore the Git connection if automatic deployment stops working.
- Repository: <https://github.com/Geeky-Sam01/student-sessions-portal> (private).
- CI uses a disposable SQLite database (`.env.local` created in the workflow), so it does not touch Neon and needs no secrets.

### One-time GitHub setup (done once)

1. Done: repo created and pushed (`main`); CI passes on GitHub Actions.
2. Done: the Vercel GitHub App has access to `Geeky-Sam01/student-sessions-portal`, and the Vercel project is connected to that repository with `main` as its production branch.

## Deployment (Vercel + Neon)

Merging changes to `main` automatically triggers a Vercel production deployment. Pull requests receive preview deployments. Follow local `dev` → GitHub `dev` → pull request with passing CI → `main`, and keep the local checkout synced with `origin/dev`. Never use a manual production deploy or `vercel --prod`.

1. Log in: `npx vercel@latest login`.
2. Link the project: `npx vercel@latest link --yes --project student-sessions-portal`.
3. Add Neon Postgres from the Vercel Marketplace (it injects `DATABASE_URL`):
   `npx vercel@latest integration add neon --name student-sessions-db -e production -e preview --no-env-pull`.
4. Add `AUTH_SECRET` (32+ random characters), `ADMIN_USERNAME`, and `ADMIN_PASSWORD` as Vercel environment variables.
5. The `vercel.json` build command (`node scripts/seed.mjs && next build`) creates the Neon tables and admin on first deploy. It is idempotent, so later Git-triggered deploys are safe.
6. Verify with `npm run smoke -- https://YOUR-DEPLOYMENT-URL.vercel.app` (set `ADMIN_PASSWORD` in the shell first).
7. Change the admin password before real use. There is no in-app admin password-change screen; re-run the seed with a new `ADMIN_PASSWORD`, or update the hash manually.

`vercel.json` overrides the build command so seeding runs at build time. `.vercelignore` keeps local env files and the SQLite database out of the upload. Local development stays on SQLite and is unaffected.

`AUTH_SECRET` must exist at runtime because middleware uses it; `DATABASE_URL` is only needed when a query runs (the build seeds the Neon database).

## Verification

Run these before handing off changes:

```powershell
npm run typecheck
npm run agent:typecheck
npm run build
npm run dev        # in one terminal
npm run smoke      # in another terminal: 7 read-only checks
npm run security-check  # CI-only: access, completion, invite, throttling, and AI Interview checks on a disposable SQLite DB
```

The CI-only security check now includes AI Interview assertions: unauthenticated/role/activation/expired-access token responses, locked/unlocked `/interview` pages, admin toggle persistence, the `/admin/interview-questions` role gate, no-questions `503 not_configured`, invalid level rejection, attempt row creation, JWT grants/agent-dispatch metadata/TTL, duplicate in-progress `409`, weekly cap `429`, error-attempt and out-of-window exemptions, and stale open-attempt cleanup. A live voice call itself is not exercised by CI; it requires real credentials and a running `npm run agent:dev` worker. A headless local live worker↔student call with real keys was verified on 2026-12-21 (see `CHANGELOG.backend.md`); the browser checklist item below remains for manual confirmation.

Manual checklist:

- [ ] Unauthenticated `/sessions` redirects to `/login`.
- [ ] Admin login lands on `/sessions` and the nav shows Manage sessions + Students.
- [ ] Add a student; duplicate username shows an error.
- [ ] Create a student invite, copy the link, set a password before its 24-hour expiry, and confirm it cannot be reused; verify admins can see status, revoke, and replace an unused invite.
- [ ] Sign in with Remember me enabled, close and reopen the browser, and confirm the session persists.
- [ ] Create a session with a date and links; assign the student.
- [ ] Log in as the student; the track chooser appears, and Basic track shows only assigned sessions.
- [ ] Student cannot open `/admin/sessions` or `/admin/students`.
- [ ] Wrong session number / bad URL / bad date show friendly errors.
- [ ] Student password change works, the old password fails, and an already signed-in browser is sent back to login on its next request.
- [ ] Student marks a past or today Basic session complete; the Completed badge replaces the button, progress updates toward 8, and reload keeps it.
- [ ] Future and unassigned Basic sessions have no completion control, and direct POSTs are rejected.
- [ ] Assigned Advance sessions do not appear on the Basic track or count toward Basic progress.
- [ ] Admin marks and unmarks a session, including a future date; counts agree on both admin pages and the student view.
- [ ] Admin saves Basic/Advance tracks; a ninth Basic or fourth Advance session is rejected, and Basic progress stays `x of 8`.
- [ ] AI Interview (browser pass): student sidebar shows **AI Interview**; `/interview` is locked until admin clicks Activate; expired portal access shows the expired state; starting an interview with `npm run agent:dev` running produces a live greeting, spoken replies, a live transcript with final (non-interim) interviewer turns, and an ended status; the attempt row and transcript rows are saved; an explicit end counts toward the weekly cap, while a network/worker error ends as `error` and is exempt. Also trigger the silence nudge once.
- [ ] Deleting a student or session removes access and list entries.
- [ ] Logout clears the cookie.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `DATABASE_URL is not set` | Copy `.env.example` to `.env.local` and set it. |
| `AUTH_SECRET is missing or too short` | Set a 32+ character secret; restart the server. |
| Login returns 500; dev log shows `no such table: login_rate_limits` | The existing DB predates the throttling table. Run `npm run seed` (it creates missing tables without deleting data). |
| `The SQLite backend requires Node.js 22.5+` | Upgrade Node; check `node --version`. |
| `database is locked` / cannot delete DB file | Stop every `next dev`/`next start` process, then delete `data/student-portal.db*`. |
| Login succeeds but pages bounce to `/login` | `AUTH_SECRET` changed after login, or a production build is being served over HTTP. Clear the `s` cookie and use `npm run dev` locally. |
| Port 3000 already in use | `npm run dev -- -p 3001`, then `npm run smoke -- http://localhost:3001` (or set `APP_URL`). |
| Next warns about multiple lockfiles | `next.config.ts` pins `outputFileTracingRoot`; if it reappears, check for a stray `package-lock.json` above this folder. |
| `Missing origin header from a forwarded Server Actions request` in dev logs | Harmless when POSTing with curl/smoke. Browser requests include the header. |
| `Missing LiveKit credentials: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET` when starting `npm run agent:dev` | Fill those keys (plus `DEEPGRAM_API_KEY` and `OPENROUTER_API_KEY`) in `.env.local`, then rerun. The worker reads the repo-root `.env.local` even when launched with `--prefix agent`. |
| AI Interview token endpoint returns `503 not_configured` | Either `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are missing from the Next.js server environment, or the chosen level has no active questions. Check `.env.local` and restart `npm run dev`, or add questions at `/admin/interview-questions`. |
| Student starts an interview but no interviewer joins or the call ends with a connection error | Make sure `npm run agent:dev` is running in another terminal and registers as agent name `ai-interviewer` (it must match `INTERVIEW_AGENT_NAME` in `lib/interview.ts` and the token's `RoomAgentDispatch`). Check the worker terminal for Deepgram/OpenRouter key errors. |
| Deepgram errors in the worker | Confirm the key was rotated after being shared, and remember `nova-2` is the STT model while `DEEPGRAM_TTS_MODEL` defaults to Aura `aura-asteria-en`. |
| `no such table: interview_attempts` or missing-column errors | Existing SQLite DB predates the AI Interview schema. Run `npm run seed` against it. |
| AI Interview stuck in "in progress" after a crash | The token route auto-closes an open attempt as `error` after `INTERVIEW_MAX_SECONDS + 5 minutes`; for local testing you can wait, or clear the stale `interview_attempts` row for that student. |
| Seed accidentally pointed at production | It only upserts tables/admin; it does not drop data. Re-run with the correct `DATABASE_URL`. |

## Known limitations and next steps

- **AI Interview is Phase 1 only.** Live voice interview, transcript persistence, attempt caps/guards, admin activation, and the local worker are implemented. Automatic post-interview grading (Phase 4), results/history UI beyond a simple recent-attempt list, coaching/steering (Phase 3), and production hosting for the agent worker are not built yet. Production deploys only ship the Next.js app; run the worker as a separate long-lived process. Live voice testing needs real LiveKit/Deepgram/OpenRouter credentials; a headless live call was verified locally on 2026-12-21, while browser microphone/playback behavior is still a manual check and provider calls are not part of automated checks.
- **Agent worker runs locally** with `npm run agent:dev`; Vercel does not run the worker. The token route dispatches `ai-interviewer` explicitly, so a worker with that agent name must be connected to the same LiveKit project.
- **No admin transcript/attempt history page yet.** Attempt rows and messages already include the data needed for a later admin/results phase.
- **No self-service password reset or automated invitation email.** Admins create one-time password setup links and share them manually; each link expires after 24 hours and can be used once. Admins can see invite status, revoke an active link, and create a replacement.
- **Student completion is one-way.** Students cannot undo a completion; admins correct mistakes from the session attendance roster while the session remains assigned.
- **Track migration defaults existing sessions to Basic.** Reclassify any Advance sessions on `/admin/sessions`; the admin form enforces 8 Basic and 3 Advance sessions. Basic progress always uses a denominator of 8, even if fewer sessions are assigned.
- **Access-list replacement is not transactional:** it deletes existing rows and inserts the new list one by one. A crash in between can leave a session shared with fewer students. Acceptable for one admin; wrap in a transaction if this grows.
- **No broad automated unit/E2E suite.** `npm run smoke` covers the admin read-only flow; the CI-only `security-check` covers student visibility, completion gating, and login throttling. CRUD mutation flows were tested manually (see `CHANGELOG.backend.md`).
- **Production demo data audit:** run with `npx vercel@latest env run -e production -- node scripts/audit-production-demo.mjs`. The optional `--cleanup` flag removes only the documented demo account/session; a session assigned to other students is preserved.
- **SQLite is single-writer and local-only.** Production must use Neon/Postgres.
- **Admin credentials are seeded, not managed in-app.** `admin/admin` is for local development only.
- **Server actions trust Next.js origin checks** for CSRF protection; there are no custom tokens.
- **No automated invitation email delivery.** Copy the generated invite link from the admin page and send it through your onboarding email.

## Handoff

Start the next session with:

```powershell
npm install
npm run seed
npm run dev
```

Then read `AGENTS.md` for coding rules and `CHANGELOG.md` (with `CHANGELOG.frontend.md` and `CHANGELOG.backend.md`) for what has already been verified and what remains.
## Student access expiry

Student access begins when they accept their password invite and lasts 45 days. Existing active students receive a 45-day window from the first seed migration. Pending invites begin their window when accepted. The access-through date uses Asia/Kolkata calendar dates and includes the displayed final day.

During the last seven days, students can email samannway1@gmail.com with a prefilled request for 90 more days at INR 199. After confirming payment, an admin uses Add 90 days on the Students page. Expired students can still sign in, but Basic Track and Resources are unavailable.
