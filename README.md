# Student Sessions Portal

A Next.js 16 portal for assigning sessions and resources to students. Local development uses SQLite. Production uses Neon Postgres.

## Features

- Admin-managed students, access dates, sessions, assignments, resources, and invitations.
- Basic curriculum with eight sessions and Advance curriculum with three sessions.
- Student completion and progress tracking with admin attendance controls.
- AI Interview with three levels, admin-authored questions, a live transcript, weekly attempt limits, and admin-triggered grading. Voice processing runs in the separate `agent/` worker.

## Requirements

- Node.js 22.5 or newer and npm 10 or newer.
- `npm ci` at the repository root.
- `npm ci --prefix agent` to install interview worker dependencies.

## Local setup

```powershell
Copy-Item .env.example .env.local
npm run seed
npm run dev
```

Set `AUTH_SECRET` and `ADMIN_PASSWORD` in `.env.local` before seeding. The seed command creates or migrates the schema and resets the admin password to `ADMIN_PASSWORD`.

For local AI Interview calls, set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `DEEPGRAM_API_KEY`, and `OPENROUTER_API_KEY`. Run `npm run agent:dev` in a second terminal. The worker must use the same `DATABASE_URL` and LiveKit project as the app.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the portal at `http://localhost:3000`. |
| `npm run agent:dev` | Start the local LiveKit worker. |
| `npm run typecheck` | Check the Next.js app types. |
| `npm run agent:typecheck` | Check the worker types. |
| `npm run interview:test` | Run checkpoint and question-planning regression tests (requires agent dependencies). |
| `npm run build` | Build the production app. |
| `npm run smoke` | Run read-only HTTP checks against a running server. |
| `npm run security-check` | CI integration checks. Requires disposable SQLite fixtures. |
| `npm run seed` | Create and migrate tables and upsert the admin account. |
| `npm run migrate:interview-readiness` | Add only the worker readiness schema. Does not update users. |

The optional smoke check covers the login redirect and page, admin pages, and custom 404. CI runs the broader security integration check against a disposable database, covering student isolation, admin gates, invite setup, throttling, completions, interview authorization, worker readiness, attempt handling, and token claims.

## AI Interview production requirements

Vercel needs `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in Production to mint student tokens. The `ai-interviewer` worker is a separate long-lived process and must use the production Neon database and the same LiveKit project. Vercel deploys the Next.js app only.

The token route returns unavailable when the worker heartbeat is missing or older than 45 seconds. The worker writes its heartbeat after LiveKit registration and refreshes it every 10 seconds. Unclaimed attempts expire after 60 seconds on a subsequent token request and end as non-counting errors.

Run the additive readiness migration against production Neon before deploying code that uses the new worker fields:

```powershell
npm run migrate:interview-readiness
```

Make sure `DATABASE_URL` points to the intended Neon database for that command. The migration adds `interview_attempts.worker_claimed_at` and `interview_worker_status` only.

## Verification

```powershell
npm run typecheck
npm run agent:typecheck
npm run build
npm run dev
npm run smoke
```

CI runs the security integration check. A live voice call requires real LiveKit, Deepgram, and OpenRouter credentials plus both the app and worker running. CI does not contact these providers.

Interview plans prefer questions the student has not previously encountered, then reuse active questions once that bank is exhausted. Selected questions follow the admin's sort order; optional checkpoints can be skipped. Timed wrap-up is recorded as incomplete when a selected required checkpoint remains uncovered.

## Deployment

Production changes follow `dev` → GitHub pull request → passing CI → `main`. Vercel deploys from `main`. Do not deploy production manually through the Vercel CLI.

## Project files

- `app/` contains routes, UI, and server actions.
- `lib/` contains auth, database, validation, interview, and access helpers.
- `agent/` contains the LiveKit worker.
- `scripts/seed.mjs` defines SQLite and Postgres schemas.
- `.github/workflows/ci.yml` runs typechecks, build, and the security integration check.
- `AGENTS.md` holds coding and release rules. `CHANGELOG.md` summarizes recent work.
