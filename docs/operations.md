# Operations and deployment reference

A Next.js 16 portal for assigning sessions and resources to students. Local development uses SQLite. Production uses Neon Postgres.

## Features

- Admin-managed students, access dates, sessions, assignments, resources, and invitations.
- Basic curriculum with eight sessions and Advance curriculum with three sessions.
- Student completion and progress tracking with admin attendance controls.
- Optional private learning profiles and a guided tour for new students.
- AI Interview with three levels, admin-authored questions, live checkpoint progress, weekly attempt limits, and admin-triggered grading. Voice processing runs in the separate `agent/` worker.

## Requirements

- Node.js 22.5 or newer and npm 10 or newer.
- `npm ci` at the repository root.
- `npm ci --prefix agent` to install interview worker dependencies.

## Local setup

For automatic Help form delivery, configure `RESEND_API_KEY` and
`CONTACT_EMAIL_FROM` with a sender verified in Resend. The recipient is
`samannway1@gmail.com`. Without these settings, the form offers a prefilled
email link that the student must send from their email app.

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
| `npm run interview:test` | Run offline checkpoint, worker configuration, and voice regression tests (requires agent dependencies). |
| `npm run interview:bench` | Preview the synthetic OpenRouter benchmark workload. Defaults to zero provider requests. |
| `npm run build` | Build the production app. |
| `npm run smoke` | Run read-only HTTP checks against a running server. |
| `npm run security-check` | CI integration checks. Requires disposable SQLite fixtures. |
| `npm run migrate:notifications` | Add banner and dismissal tables to an existing database before deploying Notifications. |
| `npm run seed` | Create and migrate tables and upsert the admin account. |
| `npm run migrate:interview-readiness` | Add only the worker readiness schema. Does not update users. |
| `npm run migrate:resource-date` | Add the resource creation timestamp column. |
| `npm run migrate:student-last-login` | Add the student last sign-in timestamp column. |
| `npm run migrate:progress-seen` | Run before deploying student celebrations. Records existing completion counts so students only see new milestones. |
| `npm run migrate:interview-attempt-reset` | Add the student interview allowance reset timestamp column. |
| `npm run migrate:interview-attempt-bonus` | Add one-time extra interview attempt credits and attempt tracking. |

The optional smoke check covers the login redirect and page, admin pages, and custom 404. CI runs the broader security integration check against a disposable database, covering student isolation, admin gates, invite setup, throttling, completions, interview authorization, worker readiness, attempt handling, and token claims.

## AI Interview production requirements

Vercel needs `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in Production to mint student tokens. The `ai-interviewer` worker must use the production Neon database and the same LiveKit project. Vercel deploys the Next.js app only.

For a self-hosted worker, the token route returns unavailable when the worker heartbeat is missing or older than 45 seconds. The worker writes its heartbeat after LiveKit registration and refreshes it every 10 seconds. Unclaimed attempts expire after 60 seconds on a subsequent token request and end as non-counting errors.

For LiveKit Cloud, deploy the repository root using the included Dockerfile and set the agent's `DATABASE_URL`, `DEEPGRAM_API_KEY`, and `OPENROUTER_API_KEY` as LiveKit agent secrets. `DATABASE_URL` must point to the same production Neon database used by Vercel. LiveKit Cloud injects its own LiveKit credentials. Deploy the agent in the same LiveKit project as the portal and keep its dispatch name `ai-interviewer`. Once deployed, set `INTERVIEW_WORKER_MODE=livekit-cloud` in Vercel Production and redeploy the portal. This mode allows an idle cloud agent to start when the student joins the room. The portal waits up to 55 seconds for the agent, and unclaimed attempts remain non-counting errors.

Install the LiveKit CLI and authenticate it with the intended LiveKit project, then run `lk agent create` from the repository root. Use the LiveKit dashboard or CLI to configure agent secrets without committing them to the repository. A self-hosted agent shown in the dashboard is not a LiveKit Cloud deployment. Check the cloud agent's deployment logs and run a voice interview after deploying. If both a local worker and cloud agent connect to the same LiveKit project with the same name, either can receive jobs, so stop the local worker during production testing.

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

The worker defaults to `deepseek/deepseek-v4.1-flash-1214` with the decision flow. The worker saves checkpoint decisions before asking the next question and handles the final goodbye. `INTERVIEW_TURN_FLOW=reference` restores the previous model-directed flow. `INTERVIEW_OPENROUTER_MODEL` applies to voice only. Record `INTERVIEW_BUILD_ID` when preparing a worker build. See [worker parity and rollback](interview-runtime.md) for the verified Cloud artifact and test requirements.

Interview plans prefer questions the student has not previously encountered, then reuse active questions once that bank is exhausted. Selected questions follow the admin's sort order; optional checkpoints can be skipped. Timed wrap-up is recorded as incomplete when a selected required checkpoint remains uncovered.

Before deploying the updated portal or worker, set DATABASE_URL and run `node scripts/migrate-interview-message-question.mjs` to add nullable transcript question IDs.

Maya can ask contextual probes and clarify a question in her own words. The worker enforces the question order, mandatory follow-ups, time limits and durable checkpoint saves. Candidates can explicitly pass or stop. When a clarification and a rephrase still leave the candidate confused, Maya asks whether to move on. Incomplete checkpoints retain evidence for review and are excluded from scoring. See [local testing](interview-testing.md) and [worker compatibility](interview-runtime.md) before release.

After 90 seconds of candidate silence by default, Maya asks if the candidate is still there and the page shows a 30-second countdown. Speaking cancels the countdown. If it expires, the worker ends the interview and disconnects. Set `INTERVIEW_SILENCE_PROMPT_SECONDS` to change when the check-in starts.

## AI Interview trial

Set DATABASE_URL in the process environment and run `npm run migrate:interview-trial` before deploying. This adds a trial flag and a unique partial index without changing account settings. Students with active portal access and no prior non-error interview can try one 10-minute session before activation. Ending early uses it. Errors release it. Trials never reduce activated weekly or bonus allowances.

## Deployment

Before deploying student onboarding, run `npm run migrate:student-profile` against the intended database. The migration preserves existing accounts. Existing students can launch the tour from Help.

For existing databases, run `npm run migrate:resource-date`, `npm run migrate:student-last-login`, `npm run migrate:interview-attempt-reset`, and `npm run migrate:interview-attempt-bonus` before deploying the table changes. These migrations preserve existing rows. Resources added before the migration have no recorded creation date, and student login history starts with each student's next successful sign-in.

Production changes follow `dev` → GitHub pull request → passing CI → `main`. Vercel deploys from `main`. Do not deploy production manually through the Vercel CLI.

## Project files

- `app/` contains routes, UI, and server actions.
- `lib/` contains auth, database, validation, interview, and access helpers.
- `agent/` contains the LiveKit worker.
- `scripts/seed.mjs` defines SQLite and Postgres schemas.
- `.github/workflows/ci.yml` runs typechecks, build, and the security integration check.
- `AGENTS.md` holds coding and release rules. `CHANGELOG.md` summarizes recent work.

## Authentication operations

Set `APP_URL` to the canonical HTTPS origin in Vercel Production before issuing invite links. Authentication security events are emitted as structured application logs with the `security_audit` category. Configure log retention and access controls in the deployment platform. These logs do not contain passwords or invite tokens. Logging out revokes all sessions for the account.

Login and invite throttling use `x-forwarded-for`. Vercel overwrites this header for direct deployments. For a self-hosted deployment, restrict direct access to the application and configure the trusted reverse proxy to replace client-provided forwarding headers. Verify the deployed proxy configuration before relying on IP throttling. Account-level login limits apply independently of the IP address.

## Brand logo versions

The active logo is `v2-winter`. To switch the portal, favicon, and installed-app icons together, run one of the following commands and commit the generated assets and version file.

```powershell
npm run logo:switch -- classic
npm run logo:switch -- v2-winter
```

Editable SVGs live in `public/logo-variants/`. Running `npm run logo:switch` without a version regenerates the active assets.

