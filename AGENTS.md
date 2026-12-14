# AGENTS.md — handoff for coding agents

This file is the fast path for an AI agent picking up this repository. Read `README.md` for full setup/details and `CHANGELOG.md` (plus `CHANGELOG.frontend.md` / `CHANGELOG.backend.md`) for what has been done and what is still open.

## Read order

1. This file.
2. `CHANGELOG.md` → current status and milestones, then `CHANGELOG.frontend.md` /
   `CHANGELOG.backend.md` for the dated history.
3. `README.md` → setup, architecture, deployment, troubleshooting.
4. Only then edit code.

## What the app is

A Next.js 15 App Router portal. An admin creates students and sessions, then assigns each session to specific students. Students log in, choose a track, and see only their assigned sessions with optional presentation/material links plus one shared "Book next session" CTA.

- No separate API server: pages and server actions run in the same Next.js process.
- No ORM: a tiny `sql` tagged-template adapter in `lib/db.ts` supports SQLite locally and Neon Postgres in production.
- Local DB file: `data/student-portal.db` (gitignored).
- Current local demo accounts: `admin` / `admin`, `student` / `student123`.

## Commands

```powershell
npm run dev         # http://localhost:3000
npm run typecheck   # tsc --noEmit
npm run build       # production build
npm start           # serve the build (run build first)
npm run seed        # create tables + upsert admin (reads .env.local)
npm run smoke       # read-only HTTP checks; server must be running
npm run security-check  # CI-only student-isolation and login-throttle checks
```

`npm run smoke` accepts a base URL: `node --env-file=.env.local scripts/smoke.mjs http://localhost:3001`.

## Verify before and after any change

Minimum gate:

```powershell
npm run typecheck
npm run build
npm run smoke        # with npm run dev in another terminal
```

If you touch auth, sessions, or students, also walk the manual checklist in `README.md` §Verification.

## Non-negotiable rules

1. **Keep SQL portable.** No `to_char`, `::casts`, `unnest(...::int[])`, arrays as parameters, or Postgres-only syntax. Format dates in JS with `fmtDate()`. The same statement must run on SQLite and Postgres.
2. **Always parameterize.** Use `sql\`... ${value}\``. Never concatenate user input into SQL.
3. **Gate every admin action.** Each admin server action starts with `await need(true)`. Admin pages also call `need(true)`.
4. **Validate on the server.** HTML `required`, `minLength`, `type=url`, etc. are conveniences only. Re-check in the action.
5. **Use the redirect helpers.** `fail(path, message)` / `succeed(path, message)` from `lib/validate.ts`; they produce `?err=` / `?ok=` messages rendered by the pages.
6. **Do not statically import `node:sqlite`.** Use `process.getBuiltinModule('node:sqlite')` (as `lib/db.ts` and `scripts/seed.mjs` do) so the Neon path still builds/runs where the module is unavailable.
7. **Update both schema branches.** `scripts/seed.mjs` has separate SQLite and Postgres DDL. A schema change must update both, plus existing local DBs (delete/reseed or add a migration).
8. **Keep middleware DB-free.** `middleware.ts` runs on the Edge runtime. It only verifies the JWT signature. Database authorization belongs in `me()` / `need()`.
9. **Never commit secrets or local data.** `.env.local`, `.env.*`, `data/`, `*.db*`, `.next`, `*.tsbuildinfo` are ignored.
10. **Preserve the current UI conventions.** Tailwind utility classes, server components by default, colocated server actions, no client state unless necessary.
11. **Production deploys go through Git only.** Make changes locally on `dev`, keep the local checkout synced with `origin/dev`, and promote through GitHub pull requests with CI passing before merging to `main`. Vercel deploys production automatically from `main`. Never run a manual production deploy (including `vercel --prod`); repair the Git integration if it stops working.

## File map

| Path | Responsibility |
| --- | --- |
| `lib/db.ts` | Dialect switch, SQLite connection/pragmas, template-to-`?` compilation, Neon path, global hot-reload cache. |
| `lib/auth.ts` | `login(id)` sets the `s` JWT cookie; `me()` re-reads the user; `need(admin?)` redirects. |
| `lib/login-rate-limit.ts` | HMAC-keyed, database-backed login cooldowns. |
| `lib/env.ts` | `authSecret()` validates `AUTH_SECRET` (32+ chars). Edge-safe. |
| `lib/validate.ts` | Date validation/formatting, URL parsing, unique-error detection, `fail`/`succeed` redirects. |
| `lib/tracks.ts` | Fixed curriculum totals (8 Basic, 3 Advance), track keys, labels, and normalization. |
| `middleware.ts` | JWT signature check for all non-static routes; `/login` always allowed. |
| `app/layout.tsx` | HTML shell, collapsible sidebar, breadcrumbs, logout server action. Calls `me()`. |
| `app/brand-logo.tsx` | Inline animated brand mark; geometry must stay in sync with `public/logo-mark.svg`. |
| `app/side-nav.tsx` | Client nav with active-route highlighting; filters admin links by role. |
| `app/sidebar-toggle.tsx`, `app/breadcrumbs.tsx` | Collapsible sidebar control and role-aware route breadcrumbs. |
| `app/form-button.tsx` | Client submit button: pending label and optional delete confirmation. |
| `app/login/page.tsx` | Login form + bcrypt check + throttling + `login()`. |
| `app/sessions/page.tsx` | Admin sees all sessions; students see the Basic/Advance track chooser. |
| `app/sessions/basic/page.tsx` | Student-only assigned session list plus the shared Cal.com booking CTA. |
| `app/sessions/basic/actions.ts` | Student-only, insert-only completion action (date-gated). |
| `app/sessions/complete-session-form.tsx` | Client Mark complete form with confirmation and inline errors. |
| `app/sessions/session-list-view.tsx` | Shared session card grid for the admin and student views. |
| `app/sessions/session-grid.tsx` | Client wrapper for reduced-motion-aware card reveal. |
| `app/admin/student-access-picker.tsx` | Client checkbox picker with a live assignment summary. |
| `app/admin/sessions/page.tsx` | Session create/update/delete, student access checkboxes, validation. |
| `app/admin/sessions/actions.ts` | Admin-only mark/unmark completion override. |
| `app/admin/sessions/admin-completion-form.tsx` | Client roster form for admin completion overrides. |
| `app/admin/students/page.tsx` | Add student, change password, delete student, validation. |
| `app/error.tsx`, `app/not-found.tsx` | Friendly error/404 UI. |
| `scripts/seed.mjs` | Both DDL variants, admin upsert (bcrypt hash). |
| `scripts/smoke.mjs` | Read-only login/redirect/page/404 checks. |
| `scripts/security-check.mjs` | CI-only student access isolation and login throttling checks. |
| `scripts/seed-access-check-fixtures.mjs` | CI-only sample student/session data in the disposable SQLite DB. |
| `scripts/audit-production-demo.mjs` | Exact-match production demo audit; optional guarded cleanup. |
| `next.config.ts` | `outputFileTracingRoot` to avoid a stray parent lockfile confusing Next. |
| `data/student-portal.db` | Local SQLite database; disposable, not committed. |

## Data model

```text
users(id, username unique, name, password_hash, role)
sessions(id, session_number unique, track, title, description, session_date, presentation_url, material_url)
session_access(session_id -> sessions.id, user_id -> users.id, PK(session_id, user_id))
session_completions(user_id -> users.id, session_id -> sessions.id, completed_at, PK(user_id, session_id))
login_rate_limits(bucket_key, window_started_at, attempts, blocked_until, updated_at)
```

- `role` is `admin` or `student` (default).
- `session_date` is ISO `YYYY-MM-DD`; SQLite stores text, Postgres stores `date`.
- `sessions.track` is `basic` or `advance` and defaults to `basic`. `lib/tracks.ts` fixes the curriculum at 8 Basic and 3 Advance sessions; the admin save action rejects a ninth Basic or fourth Advance session. Existing sessions default to Basic when the column is added.
- The Basic Track always offers the same Cal.com embed (`samannway-sil-ai-learning-session/90min`) to every student. Booking is not configured per session or through an admin setting.
- `session_access` uses cascading FKs. The app also deletes access rows explicitly before deleting a student/session.
- `session_completions` stores `completed_at` milliseconds. Student marking is insert-only and date-gated to assigned Basic sessions dated today or earlier in Asia/Kolkata; admins use `need(true)` and can mark or unmark any assigned session. Basic progress counts only `track='basic'` completions against the fixed total of 8; Advance completions are kept separate. Unassigned completion rows are ignored until reassigned.
- `login_rate_limits` stores HMAC-derived request keys and cooldown state; it does not store usernames or IPs in plaintext.
- Postgres uses `serial`/`date`; SQLite uses `integer primary key autoincrement`/`text`.

## Auth model

- Cookie name: `s`. JWT payload: `{ id }`. Expiry: 7 days. HS256 with `AUTH_SECRET`.
- Cookie flags: HttpOnly, SameSite=Lax, path `/`, secure in production.
- `middleware.ts` only checks the signature. Deleted users with a valid JWT are rejected later by `me()`.
- `/login` is deliberately not redirected when a cookie exists; this avoids a redirect loop for deleted users whose JWT is still valid.
- Logout deletes the cookie in `app/layout.tsx`.
- `AUTH_SECRET` rotation logs everyone out. There is no token-version/password-change invalidation yet.
- Login cooldowns: six attempts per username/IP pair or 30 failed attempts from one known IP trigger a 15-minute lockout.

## Common tasks

### Add a field to sessions

1. Update **both** DDL branches in `scripts/seed.mjs`.
2. Add validation in `save()` in `app/admin/sessions/page.tsx` (and extend `validate.ts` if reusable).
3. Add the form control in `SessionForm()` in the same file.
4. Add it to the insert/update statements and `select *` consumers.
5. Consider existing DBs: either document a reset or add an `alter table` migration to the seed.
6. Run typecheck/build/smoke and test create + edit.

### Add an admin action

```ts
async function action(f: FormData) {
  'use server';
  await need(true);
  // validate
  // mutate with sql`...`
  revalidatePath('/admin/...');
  succeed('/admin/...', 'Done.');
}
```

If a DB error is expected (unique constraint), catch it and check `isUniqueViolation(error)` before redirecting with `fail()`. Otherwise rethrow.

### Add a page

- Server component by default; call `need()` or `need(true)`.
- Add `export const dynamic = 'force-dynamic';` only when the page must not be cached (admin pages already do this).
- Add nav links in `app/side-nav.tsx` for discoverability.
- Next 15: `searchParams` is a `Promise`; `await` it.

### Reset local data

```powershell
# stop every next dev/start process first
Remove-Item data\student-portal.db* -Force
npm run seed
npm run dev
```

### Switch local dev to Neon

Set `DATABASE_URL` in `.env.local` to the Neon URL, run `npm run seed`, then `npm run dev`. No code change. Switch back to the `file:` URL for offline local work. The adapter decides by URL prefix.

## Testing notes

`npm run smoke` covers (7 read-only checks):

- unauthenticated redirect to `/login`
- login form render
- admin login + `s` cookie
- `/sessions`, `/admin/sessions`, `/admin/students` render for admin
- custom 404 page

It does **not** mutate data. The CI-only `npm run security-check` adds checks on a disposable SQLite DB: wrong-password handling, pair/IP throttling, student assignment isolation, resource links, the shared booking CTA, admin page gates, and completion date/assignment gating.

Flows previously tested manually (2026-12-07): add student, duplicate username error, create/edit/delete session, assign/unassign students, student visibility, role gate, password change, delete student/session, logout.

## Known gotchas

- After pulling a schema change that adds a table (for example `login_rate_limits`), run `npm run seed` against the existing database. Otherwise login fails with a 500 and the dev log shows `no such table: login_rate_limits`.
- `redirect()` **throws** a special Next error. Do not wrap `fail()`/`succeed()` in a `try/catch` that swallows it. In `save()`, validation redirects happen before the DB `try`; the unique-conflict redirect is inside `catch` and propagates.
- `node:sqlite` returns null-prototype row objects; `lib/db.ts` copies them to plain objects.
- SQLite has no array parameter support in this adapter. Do not write `${ids}::int[]`; insert rows individually.
- `node:sqlite` is synchronous; keep queries short. WAL + a 5s busy timeout are set.
- `isUniqueViolation()` recognizes Postgres `23505` and SQLite `UNIQUE constraint failed`.
- The dev log may print `Missing origin header from a forwarded Server Actions request` for curl/smoke POSTs. Harmless.
- `npm start` uses `NODE_ENV=production`, so the cookie is `Secure`; use HTTPS when serving a production build beyond localhost, or `npm run dev` for local work.
- `AUTH_SECRET` must exist at runtime for middleware; `DATABASE_URL` is only needed when a query runs.
- The local DB is locked while the dev server runs; stop it before deleting `data/*.db`.
- OneDrive can be slow for `node_modules`/`.next`; if file locks appear, move the project to a non-synced folder (e.g. `C:\Users\admin\Projects\student-portal`).
- **Next build `EPERM` under OneDrive:** errors such as `EPERM: operation not permitted, mkdir '.next\\static\\chunks\\app\\...'` are usually OneDrive/file-lock interference, not a code failure. Stop all `next dev`/`next start` processes, close any tool holding `.next`, and retry `npm run build` once. If it recurs, stop retrying in the synced checkout and use a non-synced working copy for local builds. Keep deployment on the required Git flow: push the change through the `dev` branch and PR, let CI and the Vercel preview build it, then merge to `main` for production. Do not work around this by running a manual Vercel production deploy.

## Current status / next steps

See `CHANGELOG.md` for project status and `CHANGELOG.frontend.md` / `CHANGELOG.backend.md`
for the dated lists. Highest-value remaining work:

1. Invalidate JWTs on password change (token version or shorter expiry).
2. Make session-access replacement transactional (SQLite `BEGIN IMMEDIATE`; Postgres transaction/CTE).
3. Add CRUD mutation tests beyond the CI-only auth/access checks.
4. Audit exact demo records and smoke-test the deployed app against Neon.
5. Replace `admin/admin` with a strong password before any public deployment.

## Change log discipline

When you finish a meaningful change, append a new dated section to the file that matches the
area you changed:

- `CHANGELOG.frontend.md` — UI, styling, motion, layout, navigation, component markup.
- `CHANGELOG.backend.md` — database, schema, auth, server actions, validation, scripts, CI,
  deployment.

A change that spans both gets the full section in the dominant file and a one-line
cross-reference in the other. Update the status table in `CHANGELOG.md` when something moves
from ⬜/⚠️ to ✅.

```md
## YYYY-MM-DD — short title

### Added
- ...
### Changed
- ...
### Fixed
- ...
### Verified
- ...
```

Keep the current status table and milestone checklist up to date.
## Student access expiry addendum

The users table also has onboarded_at and access_until. Student access starts on invite acceptance and lasts 45 days. Admins manually add 90 days after confirming renewal payment. Basic Track, Resources, image previews, and protected resource file requests enforce access_until; login remains available.
