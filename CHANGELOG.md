# Changelog & Progress Tracker

Dated record of work on the Student Sessions Portal. Newest first. Dates are ISO (`YYYY-MM-DD`).

## 2026-12-07 — Dead CSS removal

### Removed
- Dropped `.book-next-disabled::before`, a no-op rule left over from the booking-CTA shimmer that no longer exists. No `.book-next-button::before` is defined anywhere, so the declaration could never match.

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass.
- `npm run smoke` — 7/7 pass.
- The disabled "Book next session" button is visually unchanged.

## 2026-12-07 — Sidebar collapse motion

### Changed
- Collapsing the sidebar no longer blinks its labels out on the first frame. Labels now cross-fade over 120ms and `display: none` is deferred until after the fade (`transition-behavior: allow-discrete`), so the column never narrows around empty space.
- Shortened the shell's `grid-template-columns` transition from 180ms to 160ms with a stronger ease-out curve, reducing the body-text re-wrap window.
- Added `overflow: hidden` to the sidebar so labels stay clipped while they fade, with `outline-offset: -2px` so focus rings are not cut off by it.
- The ≤680px block now resets `opacity` and `transform` alongside `display`, so a saved collapsed preference no longer leaves mobile nav labels invisible.

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass (7 routes).
- `npm run smoke` — 7/7 pass.
- Feel check pending: slow-motion playback, paint flashing, focus-ring visibility, and mobile emulation with a collapsed preference saved.

## 2026-12-07 — Session context and navigation polish

### Added
- Optional session descriptions in admin session forms and student session cards, with SQLite/Postgres schema migration.
- A persistent sidebar collapse control and role-aware breadcrumbs.

### Changed
- Increased contrast and emphasis for the unavailable booking CTA on the dark student page.

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass.
- `node --env-file=.env.local scripts/smoke.mjs http://localhost:3001` — all 7 checks passed.

## 2026-12-07 — Login and sidebar clarity

### Changed
- Removed the decorative upcoming-session card from sign-in and added a subtle animated monochrome background.
- Restyled the active sidebar item and increased spacing around the collapse control so the brand mark, navigation, and toggle read as separate elements.

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass.
- `node --env-file=.env.local scripts/smoke.mjs http://localhost:3001` — all 7 checks passed.

## 2026-12-07 — Login throttling and student access checks

### Added
- Database-backed login throttling: account-and-IP failures trigger a 15-minute cooldown after six attempts; an IP-wide cooldown activates after 30 failures.
- CI integration checks for student assignment isolation, resource links, admin page gates, and login cooldowns.
- An admin students table column showing each student's assigned sessions.

### Changed
- Added a production demo-data audit/cleanup script that only targets the documented demo account and Welcome Session, preserving sessions assigned to other students.
- Updated handoff and setup documentation for the new security checks and data model.
- Removed the wrong-password check from `npm run smoke` (now 7 checks); failed and throttled logins are covered by `security-check` instead.

### Verified
- `npm run security-check -- http://localhost:3002` — all 16 checks passed using a disposable SQLite database.
- Read-only production Neon audit found neither the documented demo student nor the demo Welcome Session.
- `npm run build` — pass (7 routes, including `/sessions/basic`).
- `npm run smoke` — 7/7 pass.
- `npm run security-check -- http://localhost:3005` — 16/16 pass on a disposable SQLite DB.
- Existing local DBs without the new `login_rate_limits` table return 500 on login until `npm run seed` is run again.

## 2026-12-07 - Production deployment

### Changed
- Deployed the current Sam's Classroom UI to the Vercel production project.

### Verified
- Production deployment reached `READY` and is aliased to <https://student-sessions-portal.vercel.app>.
- Production `/login` returned HTTP 200 with the new branding.

## 2026-12-07 - Student tracks and monochrome brand

### Added
- Student track chooser with Basic track and an Advance track marked Coming soon.
- Basic Track session page with one top-right, shimmer booking CTA sourced from the shared booking URL.

### Changed
- Rebranded the portal as "Sam's Classroom" and changed the interface to black and white.
- Student session cards now show the session title and presentation/material links; booking links no longer appear on individual student cards.
- Clarified in the admin form where the student booking URL appears.

### Verified
- `npm run typecheck` - pass.
- `npm run build` - pass.
- `npm run smoke` - 8/8 pass.
- Browser checked student track chooser, Basic Track, and the booking destination.

## 2026-12-07 - Dark responsive UI overhaul

### Added
- Rebuilt the shared stylesheet with dark color tokens, responsive sidebar/navigation, session cards, admin tables/forms, login layout, focus states, and reduced-motion support.
- Added Geist Sans and Lucide icons to the portal UI.
- Added a responsive session card grid with reduced-motion-aware reveal behavior.

### Changed
- Refreshed the login, sessions, admin sessions, and admin students screens while preserving existing server actions and role gates.
- Fixed session grid `HTMLCollection` iteration so it typechecks with the configured DOM libraries.

### Verified
- `npm run typecheck` - pass.
- `npm run build` - pass.
- `npm run smoke -- http://localhost:3001` - 8/8 pass.

## Current status

| Area | State | Notes |
| --- | --- | --- |
| UI | Complete | Monochrome Sam's Classroom branding and student track flow. |
| Local app | ✅ Working | Next.js dev server on <http://localhost:3000> (`npm run dev`). |
| Local database | ✅ SQLite | `data/student-portal.db`; seed creates schema + admin. |
| Auth | ✅ Working | JWT cookie, bcrypt login, role gates, logout, deleted-user handling. |
| Admin CRUD | ✅ Working | Students, passwords, sessions, per-session access. |
| Student view | ✅ Working | Only assigned sessions and their links are shown. |
| Validation | ✅ Working | Server-side checks + friendly `?err=` messages; duplicate handling. |
| Build | ✅ Passing | `npm run build` (Next 15.5.29). |
| Typecheck | ✅ Passing | `npm run typecheck`. |
| Smoke test | ✅ Passing | `npm run smoke`: 7/7 read-only checks. |
| Neon/Postgres path | ⚠️ Deploy smoke pending | Production Neon is reachable; exact demo audit found no demo student/session. |
| Vercel deployment | Live | Manual production deploy via Vercel CLI; auto-deploy still needs Git connection. |
| Automated security integration checks | ✅ Passing | CI checks student isolation, admin gates, resource links, and login throttling on disposable SQLite. |
| Rate limiting / token revocation | ⚠️ Partial | Login cooldowns implemented; password-change JWT revocation remains open. |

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
- [x] Dark responsive UI overhaul
- [x] Login throttling + CI security checks
- [x] Production demo-data audit (no demo records present)
- [ ] Neon smoke after deployment of these changes
- [x] Vercel deployment (manual; Git auto-deploy connection pending)
- [ ] Broader CRUD mutation test suite
- [ ] JWT revocation on password change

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
