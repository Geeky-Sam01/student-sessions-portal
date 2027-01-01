# Changelog

## PWA launch

- Add a 1.5-second animated brand splash when the installed app opens, respecting reduced-motion settings.

## Guided tour navigation

- Highlight portal controls while the tour moves between pages.
- Move desktop student Help and profile links into the account menu alongside Log out.

## Student onboarding

- Add optional private learning profiles and a guided platform tour for new students.
- Provide profile editing and tour replay through student navigation.
- Add an additive migration and regression checks.

## LiveKit Cloud cold starts

- Allow an explicitly configured LiveKit Cloud agent to wake on room dispatch, and time out if the interviewer never joins.
- Add a worker Dockerfile and deployment instructions while preserving heartbeat checks for self-hosted workers.

## Admin interview allowance grants

- Let admins grant three extra AI Interview attempts to a student without changing existing interview history.
- Track granted credits and which attempts use them; return credits for infrastructure errors.

## 2026-12-21 — Interview checkpoint fixes

- Record incomplete timed interviews separately from completed interviews, and save checkpoint progress before advancing.
- Preserve configured question order, reuse exhausted question banks, allow optional checkpoints to be skipped, and align steering cues with checkpoint positions.
- Track fresh candidate turns for checkpoint decisions and add regression checks to CI.
- Show live question completion and remaining-question progress to students during interviews.

## 2026-12-21 — AI Interview reliability and screen refinements

- Redesigned the AI Interview setup card and kept the live call timer stopped until Maya's first transcript. The wrap-up indicator follows the worker's configured trigger.
- Added a worker readiness heartbeat and preflight. The API avoids creating attempts when no ready worker is present.
- Attempts not claimed by a worker expire after 60 seconds and do not use a student's weekly allowance. Added an additive Neon/SQLite migration command.
- Added CI coverage for stale worker heartbeats and unclaimed attempts.
- Production migration completed. LiveKit Production settings are present. The worker still needs to run as a long-lived process against the production Neon database and LiveKit project.
- Consolidated project guidance and history into `AGENTS.md`, `README.md`, and this file. Removed completed planning notes and the redundant CI smoke run; local smoke checks remain available.

## 2026-12-21 — AI Interview questions and checkpoints

- Admins configure questions for each interview level. Attempts keep a question plan snapshot and record checkpoint progress.
- The worker verifies substantial candidate answers before recording required checkpoints and protects its goodbye from interruption.

## 2026-12-21 — AI Interview launch

- Added admin activation, student interview screen, short-lived LiveKit tokens, live transcript persistence, attempt caps, silence handling, reconnect grace, and admin-triggered grading.
- The worker runs separately from the Vercel app in `agent/`.

## 2026-12-20 — Portal foundation

- Added student access windows, session assignment, Basic and Advance tracks, completion tracking, shared resources, invitation setup, login throttling, and the GitHub-to-Vercel deployment flow.

## Release checks

- `npm run typecheck` and `npm run agent:typecheck` validate the app and worker.
- `npm run smoke` is an optional read-only local check for routing, login, admin pages, and the 404 page.
- CI runs `npm run security-check` against a disposable SQLite database for isolation, invites, throttling, completions, and AI Interview authorization and attempt handling.
