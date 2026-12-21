# Back-end changelog

Dated record of server-side and infrastructure work on the Student Sessions Portal: database
and schema, auth and sessions, server actions and validation, scripts, CI, and deployment.
Newest first. Dates are ISO (`YYYY-MM-DD`).

- Project-wide status, milestones, and demo data: [`CHANGELOG.md`](CHANGELOG.md)
- UI work (layout, styling, motion, components): [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md)

Sections that touched both areas are filed under the one that dominated the change.

## 2026-12-21 — Invite throttling, revocation cleanup and regression checks

### Added
- `lib/password-invite-rate-limit.ts` limits password-setup attempts per IP/token pair (six attempts) and per client IP (30 failures), with 15-minute cooldowns. It reuses `login_rate_limits` through purpose-separated HMAC scopes exposed from `lib/login-rate-limit.ts`, so no raw token or IP is stored.
- `scripts/security-check.mjs` now covers invite setup: invalid, expired and already-used tokens; pre-bcrypt rejection; throttling and its cooldown message; one-time completion and login; replay rejection; admin-reset revocation; ciphertext clearing; and a fresh replacement invite.
- `scripts/invite-check-data.mjs` and `scripts/seed-access-check-fixtures.mjs` seed the CI-only invite fixture user and tokens.
- The invite page shows a dedicated cooldown message (`Wait 15 minutes`) when setup attempts are locked.

### Changed
- Password setup checks invite validity and throttling before calling `bcrypt.hash`; `completePasswordInvite` remains the conditional one-use authority.
- `revokePasswordInvites` and `createPasswordInvite` now clear `token_ciphertext` when revoking pending invites, so revoked links leave no recoverable token at rest.
- Updated `AGENTS.md`, `README.md` and `CHANGELOG.md` for Next.js 16.5.3, `proxy.ts`, invite throttling and the new CI coverage.

### Verified
- `npm run typecheck` and `npm run build` pass on Next.js 16.5.3.
- `npm run smoke` passes 7/7 on a disposable SQLite database.
- `npm run security-check` passes all checks, including 20 invite assertions.
- Runtime `@vercel/blob` v3 check on a disposable SQLite database: `put`, private `get` through `/api/resources/[id]/file` (admin and active student), bodyless `HEAD`, 404 for a missing resource, unauthenticated requests redirected to `/login` by `proxy.ts`, and `del` cleanup.

## 2026-12-20 — Patch framework and invite security

### Fixed
- Updated Next.js to 16.5.3 and Vercel Blob to 3.0.0, resolving the production dependency advisories.
- Migrated the JWT gate from the deprecated `middleware.ts` convention to Next.js 16 `proxy.ts`.
- Revoked outstanding password invites when an admin changes a student's password.
- Checked invite tokens before bcrypt work and capped invite passwords at 128 characters.
- Added an authenticated, bodyless HEAD handler for protected resource files.

### Verified
- `npm run typecheck` and `npm run build` passed.
- `npm audit` reports zero vulnerabilities.
- Next.js updated `tsconfig.json` for the 16.x compiler.

## 2026-12-20 — Advance launch controls and wait-list


### Added
- Added a global Advance promo switch on `/admin/tracks`; the preview is active for all students by default.
- Added a student wait-list flag, a server action to join, and an Advance wait-list column on `/admin/students`.
- Added `/sessions/advance`, which lists only assigned Advance sessions after progress reaches 100% and enforces active student access.
- Added seed migrations for `users.advance_waitlist` and `track_progress.promo_active` to SQLite and Postgres.

### Changed
- At 100% progress, the student track chooser opens the launched Advance track instead of the promo.
- Added the first-week-of-January-2027 start date to the final preview slide.
- Updated the student-track CI assertion to match the active promo preview label.

### Verified
- `npm run typecheck` and `git diff --check` passed.

> Students cannot mark sessions complete; only admins can mark or correct assigned completions. Overall progress counts assigned completions across both tracks (11 total). See [CHANGELOG.frontend.md](CHANGELOG.frontend.md).

> Track-aware UI totals, admin track labels, and the 8/3 progress copy are documented in [CHANGELOG.frontend.md](CHANGELOG.frontend.md).

## 2026-12-14 - Track-scoped sessions and fixed curriculum totals

### Added
- Added `sessions.track` (`basic`/`advance`, default `basic`) to both seed branches, plus a migration and `sessions_track_idx`; existing sessions become Basic.
- Added `lib/tracks.ts` with the fixed 8 Basic and 3 Advance totals and shared track helpers.
- The admin session save action now validates the track and rejects a ninth Basic or fourth Advance session.
- Student completion queries now require `track = 'basic'`; Basic progress aggregates filter by track and use the fixed 8-session denominator.
- CI fixtures add an assigned Advance session and cover Basic exclusion, student rejection, admin marking, and progress isolation.

### Verified
- `npm run typecheck` and `npm run build` passed.
- `npm run security-check`: 32/32 against the disposable SQLite database.
- Manual HTTP/DB checks: Basic 8/8 and Advance 3/3 limits enforced; ninth Basic and fourth Advance redirect with friendly errors.

## 2026-12-14 - Student session completion tracking

### Added
- Added the portable `session_completions` table and `session_id` index to both seed branches; `completed_at` is `bigint` in Postgres and `integer` in SQLite.
- Added a student-only, insert-only completion action gated by active access, assignment, and the portal date.
- Added an admin-only completion override action gated by `need(true)` and a current student assignment; it allows future sessions.
- Extended the CI fixtures and `security-check` with completion progress, future/unassigned rejection, and admin mark/undo coverage.

### Verified
- `npm run typecheck` and `npm run build` passed.
- `npm run security-check`: 27/27 against the disposable SQLite database.

> Student and admin resource table search/pagination plus the shared logout dialog are documented in [CHANGELOG.frontend.md](CHANGELOG.frontend.md).

## 2026-12-08 - Persist Advance track progress

### Added
- Added a portable track_progress table for SQLite and Postgres and seed the Advance track at 0% when absent.
- Added an admin-gated save action that accepts only 10-point increments from 10% through 100%; the student track chooser reads the saved value.

### Verified
- npm run typecheck and npm run build passed.

> Admin and student UI details are logged in CHANGELOG.frontend.md.

## 2026-12-08 - 24-hour student invites and invite management

### Added
- Invite tokens now expire after 24 hours. Admins can view each student's invite status, revoke an active unused invite, and create a replacement link; previous unused links are revoked when a replacement is issued.
- The invite setup page welcomes students to Sam's Classroom before the existing password form.
- Added a portable revoked_at migration for SQLite and Postgres while preserving hashed, one-time token storage.

### Verified
- Typecheck and production build.

## 2026-12-08 - Align handoff docs with current app behavior

### Changed
- Updated the README route map and feature overview for shared Resources, admin resource management, student access expiry, and protected resource previews/files.
- Corrected login duration and password-change session revocation details to match lib/auth.ts and the token-version implementation.
- Updated project status and milestones to mark password-change revocation and the resource library as implemented.
- Replaced the outdated claim that the app has no route handlers with the current description of protected resource and upload handlers.

### Verified
- Compared documentation against current routes, auth helpers, and resource/access checks.


## 2026-12-08 - Persist resource display order

### Added
- Added portable SQLite and Postgres `sort_order` migrations; new link and uploaded-file resources append to the end of the list.
## 2026-12-08 - Keep access-check fixtures active

### Fixed
- The CI student fixture now receives an explicit active access window. This keeps the assigned-session, link, and Cal.com checks on the Basic Track after student expiry enforcement was added.

### Verified
- Typecheck, production build, local smoke checks, and the CI security-check suite.
## 2026-12-07 - Remove booking URL configuration

### Changed
- Removed shared and per-session booking URLs from admin forms and session mutations. The app no longer creates booking columns or the portal_settings table for new databases; existing data is left unused.
- Updated CI fixtures and checks for the fixed Cal.com event used by every student.

> Basic Track embed and admin UI changes are logged in [CHANGELOG.frontend.md](CHANGELOG.frontend.md).

## 2026-12-07 - Shared Cal.com booking and invite username

### Changed
- Added a site-wide booking URL setting, with migration and fallback from legacy per-session URLs, so all students use the same booking link.
- Added the Cal.com embed React package for the student booking flow.
- Invite setup now displays the invited student's username with a copy control; the username is only available for a valid, unused, unexpired invite.

> Booking button and invite-screen UI details are logged in [CHANGELOG.frontend.md](CHANGELOG.frontend.md).

## 2026-12-07 — Password invitations and remembered sessions

### Added
- Added email and token-version fields plus one-time password setup tokens to both SQLite and Postgres schemas, with migrations for existing databases.
- Added SHA-256-hashed invite tokens that expire after 12 hours and are consumed once when a student sets a password. Invite URLs are returned to admins for manual delivery; no email sending or resend/revoke controls are included.
- Added remembered sessions (30 days) and browser-session logins (12-hour JWT), with token-version checks so password changes invalidate old sessions.

### Changed
- Updated student invite creation and password setup server actions, including server-side validation and password-change session invalidation.
- Allowed the public `/invite` page through middleware without weakening other route checks.

### Verified
- `npm run typecheck`, `npm run build`, and all seven `npm run smoke` checks passed.

> UI changes are logged in [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md).
## 2026-12-07 — Session description column

### Added
- Optional `description` column on the `sessions` table, added to both the SQLite and Postgres DDL branches in `scripts/seed.mjs`, with a migration for existing databases.

### Changed
- `save()` in `app/admin/sessions/page.tsx` reads, trims, and length-checks the new field (max 1,000 characters) before the insert/update.

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass.
- `node --env-file=.env.local scripts/smoke.mjs http://localhost:3001` — all 7 checks passed.

> The form fields and student-card rendering are logged in
> [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md).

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

## 2026-12-07 — GitHub Actions CI

### Added
- `.github/workflows/ci.yml`: GitHub Actions CI on push/PR to `main` — typecheck, SQLite seed, build, and smoke test.
- Private GitHub repo `Geeky-Sam01/student-sessions-portal`, `main` pushed. CI run on first push: passed (1m14s).

### Verified
- `npm run typecheck` — pass.
- `npm run build` — pass.
- `npm run smoke` — 8/8 pass against local dev (SQLite, port 3002).
- `npm run smoke -- https://student-sessions-portal.vercel.app` — 8/8 pass against production after deploy.

### Not done
- Vercel ↔ GitHub connection (auto-deploy on push). `vercel git connect` fails because the Vercel GitHub App is not installed for the repo. Deploys remain manual (`npx vercel@latest --prod`) until that is connected.

## 2026-12-07 - Production deployment

### Changed
- Deployed the current Sam's Classroom UI to the Vercel production project.

### Verified
- Production deployment reached `READY` and is aliased to <https://student-sessions-portal.vercel.app>.
- Production `/login` returned HTTP 200 with the new branding.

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
- Login action trims/lowercases usernames and keeps the generic "Wrong username or password" response.
- Middleware matcher excludes `_next/static`, `_next/image`, `favicon.ico`, and static file extensions.
- `app/login/page.tsx` removed the username `maxLength` so a longer seeded admin username can still log in.
- `package.json` adds `engines.node >= 22.5`, `npm run smoke`, and keeps `seed` on `node --env-file=.env.local`.
- `README.md` rewritten with architecture, data model, auth flow, deployment, verification, and troubleshooting.

### Fixed

- **Redirect loop for deleted users:** middleware previously redirected any request with a valid JWT away from `/login`. A deleted user's still-valid JWT caused `/login → /sessions → /login` loops. `/login` is now always allowed; `me()` handles the DB check.
- Silent duplicate usernames (`on conflict do nothing`) replaced with a visible "Username is already taken" error.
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
  - custom 404 → 404 with "Page not found"
- Fresh production build served with `npm start` also passes all 8 smoke checks.

Manual HTTP/browser tests:

- Add student and duplicate-username error.
- Create session, assign a student, edit title/links.
- Duplicate session number and invalid URL errors.
- Student login sees only the assigned session; date renders as "15 Dec 2026".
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
## 2026-12-07 - Student access windows and renewal

### Added
- Added onboarded_at and access_until in both schema branches. Existing students receive 45 days on the migration; new students start their 45-day window when they accept an invite.
- Basic Track, Resources, image previews, and protected file delivery enforce the access date. Expired students can still sign in.
- Admins can add 90 days after confirming the INR 199 renewal.

### Verified
- Local SQLite seed migration, typecheck, production build, seven smoke checks, and expired-student route checks passed.

## 2026-12-08 - Require Git-only production deployments

### Changed
- Documented the required local dev -> GitHub dev -> reviewed PR with passing CI -> main workflow, with Vercel production deployment triggered automatically from main.
- Prohibited manual production deployments through the Vercel CLI; restore the Git integration if automatic deployment stops working.

## 2026-12-08 - Preserve uploaded resource files on metadata edits

### Fixed
- The admin save-file endpoint now accepts metadata-only updates for existing file resources and preserves their blob path and type when no replacement upload is selected.

### Verified
- Typecheck passed. Production build was blocked by an EPERM error creating .next/types/app/admin/students in the OneDrive checkout.
