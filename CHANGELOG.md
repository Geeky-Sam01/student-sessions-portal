# Changelog & Progress Tracker

Dated record of work on the Student Sessions Portal. Newest first. Dates are ISO (`YYYY-MM-DD`).

## Current status

| Area | State | Notes |
| --- | --- | --- |
| Local app | ✅ Working | Next.js dev server on <http://localhost:3000> (`npm run dev`). |
| Local database | ✅ SQLite | `data/student-portal.db`; seed creates schema + admin. |
| Auth | ✅ Working | JWT cookie, bcrypt login, role gates, logout, deleted-user handling. |
| Admin CRUD | ✅ Working | Students, passwords, sessions, per-session access. |
| Student view | ✅ Working | Only assigned sessions and their links are shown. |
| Validation | ✅ Working | Server-side checks + friendly `?err=` messages; duplicate handling. |
| Build | ✅ Passing | `npm run build` (Next 15.5.29). |
| Typecheck | ✅ Passing | `npm run typecheck`. |
| Smoke test | ✅ Passing | `npm run smoke`: 8/8 read-only checks. |
| Neon/Postgres path | ⚠️ Implemented, untested against a real Neon DB | Same code path, selected by `DATABASE_URL`. |
| Vercel deployment | ⬜ Not started | Steps documented in `README.md`. |
| Automated mutation tests | ⬜ Not yet | Manual flows verified; smoke is read-only. |
| Rate limiting / token revocation | ⬜ Backlog | See “Next up”. |

### Milestones

- [x] Import original project and install dependencies
- [x] Local database (SQLite) + dual-dialect adapter
- [x] Seed script for SQLite and Postgres
- [x] Auth, middleware, role gates
- [x] Admin student/session management
- [x] Student session visibility
- [x] Validation, error messages, error/404 pages
- [x] Production build + typecheck
- [x] Browser verification of admin and student views
- [x] Handoff docs (`README.md`, `AGENTS.md`, this file)
- [x] Read-only smoke test
- [ ] Real Neon verification
- [ ] Vercel deployment
- [ ] Automated mutation test suite
- [ ] Rate limiting and JWT revocation

### Current local demo data (not committed)

| Role | Username | Password | Notes |
| --- | --- | --- | --- |
| Admin | `admin` | `admin` | Seeded |
| Student | `student` | `student123` | Demo |
| — | — | — | Session 1 “Welcome Session”, 15 Dec 2026, assigned to Demo Student |

Delete the demo student/session from the admin UI if you want a clean database. `npm run seed` recreates only the admin (and resets its password); it does not delete demo rows.

---

## 2026-12-07 — Admin table views + CI/CD

### Added
- Admin sessions page is now a table: #, Title, Date, Links (Presentation/Material/Booking), Assigned to, Actions (Edit/Delete).
- Admin students page is now a table: Name, Username, Change password (inline form), Actions (Delete).
- Session editing opens in a card above the table via `?edit=<id>`, with a Cancel link; the table row "Edit" link drives it.
- `.github/workflows/ci.yml`: GitHub Actions CI on push/PR to `main` — typecheck, SQLite seed, build, and smoke test.
- Private GitHub repo `Geeky-Sam01/student-sessions-portal`, `main` pushed. CI run on first push: passed (1m14s).
- **Not yet done:** Vercel ↔ GitHub connection (auto-deploy on push). `vercel git connect` fails because the Vercel GitHub App is not installed for the repo. Deploys remain manual (`npx vercel@latest --prod`) until that is connected.

### Changed
- The "New session" disclosure and edit form are reused; no client state added, still server components.
- Student view (`/sessions`) unchanged.

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass.
- `npm run smoke` — 8/8 pass against local dev (SQLite, port 3002).
- `npm run smoke -- https://student-sessions-portal.vercel.app` — 8/8 pass against production after deploy.
- Browser check: both admin tables render with real data; edit form loads session values; student add/delete rows work.

---

## 2026-12-07 — Cal.com booking link integration + Vercel deployment

### Added
- `booking_url` column to the `sessions` table (both SQLite and Postgres DDL).
- Cal.com booking link field in the admin session create/edit form.
- "Book appointment" button in the student sessions view.
- `vercel.json` with `"framework": "nextjs"` and a build command that seeds Neon (`node scripts/seed.mjs && next build`).
- `.vercelignore` to keep local env files and SQLite data out of deployments.
- Vercel project `student-sessions-portal` linked to this folder (no GitHub repo required).
- Neon Postgres (`student-sessions-db`, free tier) connected via the Vercel Marketplace, injecting `DATABASE_URL`.
- Production/preview env vars: `AUTH_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` (generated strong values).
- Deployment protection (Vercel Authentication) disabled so the site is publicly accessible.

### Changed
- README deployment section rewritten for the CLI-based flow.
- `scripts/seed.mjs` now also migrates existing databases with `alter table sessions add column booking_url text`.

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass locally.
- `npm run smoke` — 8/8 pass against local dev (SQLite).
- `npm run smoke -- https://student-sessions-portal.vercel.app` — 8/8 pass against production (Neon).

### Deployment notes
- Live URL: `https://student-sessions-portal.vercel.app` (alias), deployment `student-sessions-portal-pu76fq2y5`.
- First deploy failed: the project was created with framework preset "Other", so Vercel expected a static `public/` output. Fixed by setting `"framework": "nextjs"` in `vercel.json` and `vercel project update --framework nextjs`.
- Deployment protection (Vercel Authentication) was enabled by default and blocked public access; disabled with `vercel project protection disable --sso`.
- Future deploys: `npx vercel@latest --prod`.

---

## 2026-12-07 — Cal.com booking link integration

### Added
- `booking_url` column to the `sessions` table (both SQLite and Postgres DDL).
- Cal.com booking link field in the admin session create/edit form (between "Material link" and "Visible to").
- "Book appointment" button in the student sessions view, styled with a solid background to stand out from presentation/material links.
- Migration path: seed script runs `alter table sessions add column booking_url text` for both dialects (harmless if column already exists).

### Changed
- Admin session save action (`save()`) now reads and validates the `b` field as an http(s) URL.
- Admin session insert/update SQL statements include the new `booking_url` column.

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass.
- `npm run smoke` — 8/8 pass.
- Local DB reseeded successfully (new column auto-added).
- Admin form shows the new "Cal.com booking link" field.
- Student view renders "Book appointment" link when a booking URL is set.

---

## 2026-12-07 — Initial build and agent handoff

### Added

- Dual-dialect data layer in `lib/db.ts`:
  - Local SQLite via built-in `node:sqlite` (`DatabaseSync`), WAL, foreign keys, busy timeout.
  - Neon Postgres via `@neondatabase/serverless` when `DATABASE_URL` starts with `postgres://` / `postgresql://`.
  - Lazy connection cached on `globalThis` for Next hot reload; rows normalized to plain objects.
- `lib/env.ts` with `AUTH_SECRET` validation (32+ characters).
- `lib/validate.ts` with ISO date validation/formatting, http(s) URL validation, unique-constraint detection, and `fail`/`succeed` redirect helpers.
- `scripts/smoke.mjs` (read-only HTTP smoke test) and `npm run smoke`.
- `app/error.tsx` (friendly error boundary) and `app/not-found.tsx` (custom 404).
- `next.config.ts` with `outputFileTracingRoot` to avoid a stray parent lockfile being treated as the workspace root.
- Handoff documentation: rewritten `README.md`, new `AGENTS.md`, this `CHANGELOG.md`.
- `.env.example` documents both SQLite and Neon URLs; `.gitignore` covers env files, SQLite data, build artifacts, and `*.tsbuildinfo`.

### Changed

- `scripts/seed.mjs` now creates the schema for both dialects and seeds the admin with an idempotent upsert. Still requires `ADMIN_PASSWORD`; updates the password on re-run.
- Admin students page: password inputs are now `type="password"` with `autocomplete="new-password"`; add/change/delete actions validate on the server and show success/error messages.
- Admin sessions page: server-side validation for session number, title, date, and URLs; friendly duplicate-number message; access assignment filters IDs against existing students.
- `app/sessions/page.tsx`: removed `to_char(...)`; dates are formatted in JavaScript with `fmtDate()`.
- Login action trims/lowercases usernames and keeps the generic “Wrong username or password” response.
- Middleware matcher excludes `_next/static`, `_next/image`, `favicon.ico`, and static file extensions.
- `app/login/page.tsx` removed the username `maxLength` so a longer seeded admin username can still log in.
- `package.json` adds `engines.node >= 22.5`, `npm run smoke`, and keeps `seed` on `node --env-file=.env.local`.
- `README.md` rewritten with architecture, data model, auth flow, deployment, verification, and troubleshooting.

### Fixed

- **Redirect loop for deleted users:** middleware previously redirected any request with a valid JWT away from `/login`. A deleted user’s still-valid JWT caused `/login → /sessions → /login` loops. `/login` is now always allowed; `me()` handles the DB check.
- Silent duplicate usernames (`on conflict do nothing`) replaced with a visible “Username is already taken” error.
- Raw duplicate-session-number DB errors replaced with a friendly message.
- Password fields on the admin page were plain text; now masked.
- Non-http(s) URLs and invalid dates are rejected before hitting the database.
- Session edits no longer rely on Postgres-only `unnest(...::int[])`; access rows are inserted individually with portable SQL.
- Added clear errors for missing `DATABASE_URL` and missing/short `AUTH_SECRET`.
- Static asset requests no longer pass through the auth middleware unnecessarily.
- Deleting a student/session explicitly removes `session_access` rows first (in addition to FK cascade).

### Verified

Commands:

- `npm run typecheck` — pass.
- `npm run build` — pass; routes are dynamic and middleware compiles.
- `npm run smoke` — 8/8 pass:
  - unauthenticated `/sessions` → 307 `/login`
  - login page 200
  - admin login → 303 `/sessions` + `s` cookie
  - `/sessions`, `/admin/sessions`, `/admin/students` 200 for admin
  - wrong password → 303 `/login?e=1`
  - custom 404 → 404 with “Page not found”
- Fresh production build served with `npm start` also passes all 8 smoke checks.

Manual HTTP/browser tests:

- Add student and duplicate-username error.
- Create session, assign a student, edit title/links.
- Duplicate session number and invalid URL errors.
- Student login sees only the assigned session; date renders as “15 Dec 2026”.
- Student blocked from `/admin/sessions` (307 → `/sessions`).
- Student POSTing an admin action is redirected and cannot modify data.
- Change student password; new password works, old password fails.
- Delete student; their existing cookie no longer grants access.
- Delete session.
- Logout clears the cookie.
- Browser: admin login, admin pages, student view; no console errors.

### Notes

- An independent review subagent was started but cancelled before reporting; findings above come from manual review and the checks listed.
- The original project had no automated tests; the new smoke test intentionally avoids mutations so it is safe to run against any seeded environment.
- Postgres/Neon has not been exercised end-to-end yet. The SQL is written to be portable and the seed has a Postgres branch, but a real Neon run is still required before deployment.

### Next up

1. Test the seed and app against a real Neon database.
2. Deploy to Vercel with Neon; set `AUTH_SECRET` and Node 22.x.
3. Add login rate limiting.
4. Invalidate JWTs when a password changes (token version or shorter expiry).
5. Make session-access replacement atomic (transaction or single CTE).
6. Add mutation tests (Playwright or direct server-action HTTP tests).
7. Replace `admin/admin` before any public deployment.

---

## How to update this file

Add a new section immediately below “Current status” (newest first):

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

### Next up
- ...
```

Update the status table and milestone checklist when something moves from ⬜/⚠️ to ✅.
