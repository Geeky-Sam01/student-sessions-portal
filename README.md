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
- Student access overview in the admin Students page, with links to each assigned session.
- Students can mark assigned Basic sessions complete and see progress toward the fixed 8-session Basic curriculum; admins can mark or unmark attendance per session. The 3-session Advance curriculum is tracked separately.
- Student track chooser: Basic is available; admins can activate/deactivate the Advance preview for everyone. At 100% Advance progress, students with active access can open their assigned Advance sessions.
- Students can join the Advance wait-list from the preview; admins can see who joined on the Students page.
- On phones, students get a floating Tracks/Resources/logout shortcut bar; the desktop sidebar remains unchanged.
- Shared Resources page for links and uploaded PNG/SVG files, with in-app image previews and admin-controlled ordering.
- Student access lasts 45 days from invite acceptance; admins can add 90 days after confirming renewal payment.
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
| Language | TypeScript (strict mode off, matching the original project) |

## Quick start

### Prerequisites

- **Node.js 22.5 or newer** — required for the built-in `node:sqlite` module.
- npm 10 or newer.

### Setup

```powershell
npm install
Copy-Item .env.example .env.local
# Edit .env.local: set AUTH_SECRET and ADMIN_PASSWORD
npm run seed
npm run dev
```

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
| `npm run security-check` | CI-only integration checks for student access isolation, completion gating, and login throttling. Requires the disposable CI SQLite fixtures. |
| `npm run typecheck` | Run `tsc --noEmit`. |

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
| `/resources/[id]` | Logged-in user | Preview an uploaded image; students need active access. |
| `/api/resources/[id]/file` | Logged-in user | Serve an uploaded resource file; students need active access. |
| `/admin/sessions` | Admin | Create/edit/delete sessions and choose which students can see them. |
| `/admin/students` | Admin | Create student invites, change passwords, delete students, and see Advance wait-list signups. |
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
  admin/students/page.tsx Student CRUD + password reset
  api/                     Protected resource delivery and upload route handlers

lib/
  db.ts                   Dual-dialect `sql` tagged-template adapter
  auth.ts                 JWT cookie helpers (`login`, `me`, `need`)
  login-rate-limit.ts     HMAC-keyed, database-backed login and invite attempt throttling
  password-invite-rate-limit.ts  Invite setup cooldowns sharing the throttle table (HMAC keys only)
  password-invites.ts     One-time password setup tokens (hashed, encrypted for recovery, revoked on reset)
  env.ts                  AUTH_SECRET presence/length validation
  validate.ts             Dates, URLs, unique-error detection, redirect messages

proxy.ts                  Edge JWT gate (signature check only, no DB)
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

Schema DDL lives in `scripts/seed.mjs` and is maintained separately for SQLite and Postgres. If you add a column, update **both** branches and plan an upgrade path for existing databases.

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

- **CI**: `.github/workflows/ci.yml` runs on every push and pull request to `main`: installs dependencies, typechecks, seeds a throwaway SQLite database, builds, starts the dev server, and runs the smoke test. Fails the check on any error.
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
npm run build
npm run dev        # in one terminal
npm run smoke      # in another terminal: 7 read-only checks
npm run security-check  # CI-only: access, completion, and throttling checks on a disposable SQLite DB
```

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
| Seed accidentally pointed at production | It only upserts tables/admin; it does not drop data. Re-run with the correct `DATABASE_URL`. |

## Known limitations and next steps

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
