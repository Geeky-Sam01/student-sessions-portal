# Agent handoff

Read this file and `README.md` before editing. `CHANGELOG.md` is the short project history.

## Project

Next.js App Router portal with SQLite locally and Neon Postgres in production. The LiveKit interview worker is a separate Node/TypeScript process in `agent/` and is not hosted by Vercel.

## Commands

```powershell
npm run dev
npm run agent:dev       # separate terminal, requires provider credentials
npm run typecheck
npm run agent:typecheck
npm run build
npm run smoke           # optional read-only HTTP check; server must be running
npm run security-check  # CI only, disposable SQLite database
npm run seed            # creates/migrates schema and resets the admin password
npm run migrate:interview-readiness # additive migration, no account updates
npm run migrate:resource-date # additive resource creation timestamp
npm run migrate:student-last-login # additive student login timestamp
npm run migrate:interview-attempt-reset # additive student interview allowance reset timestamp
npm run migrate:interview-attempt-bonus # additive one-time extra interview attempts
```

## Required implementation rules

- Keep SQL portable across SQLite and Postgres. Parameterize every value with `sql\`... ${value}\``.
- Every admin page and server action must call `need(true)`. Validate all server action input on the server.
- Use `fail()` and `succeed()` from `lib/validate.ts` for action redirects.
- Do not statically import `node:sqlite`. Use `process.getBuiltinModule('node:sqlite')`.
- Schema changes belong in both branches of `scripts/seed.mjs` and need an additive migration for existing databases.
- Keep `proxy.ts` database-free. It runs at the Edge.
- Never commit environment files, database files, or provider credentials.
- Deploy production through `dev` → pull request → passing CI → `main`. Vercel deploys from `main`.

## AI Interview

Run interview tests locally by default. Use synthetic candidates, in-memory checkpoint storage, and scripted model responses. Keep the default suite offline and free of provider charges. Get explicit approval before running LiveKit Cloud simulations or calling paid providers. Report which tests used real services and which used scripted responses. See [local testing](docs/interview-testing.md).

- `lib/interview.ts` is shared by the browser and worker. Keep it dependency-free.
- The token endpoint checks student access and configured questions before creating an attempt. It also checks the worker heartbeat unless `INTERVIEW_WORKER_MODE=livekit-cloud`, where dispatch wakes an idle agent.
- A worker writes its heartbeat after registering with LiveKit. The app treats heartbeats older than 45 seconds as unavailable.
- The worker marks attempts when claimed. Unclaimed attempts expire after 60 seconds on the next token request and end as `error`, which is exempt from the weekly cap.
- Keep the worker name `ai-interviewer` consistent in `lib/interview.ts`, `agent/src/main.ts`, and the token route.
- Run the app and worker against the same database. Production voice interviews require a LiveKit Cloud deployment or a long-lived worker using the production Neon and LiveKit settings.
- `npm run migrate:interview-readiness` reads `DATABASE_URL` and only adds the worker claim column and heartbeat table.

## Useful locations

- Auth and database: `lib/auth.ts`, `lib/db.ts`
- Interview API and UI: `app/api/interview/token/route.ts`, `app/interview/`
- Worker: `agent/src/main.ts`, `agent/src/agent.ts`
- Admin questions: `app/admin/interview-questions/`, `lib/interview-questions.ts`
- Schema and disposable fixtures: `scripts/seed.mjs`, `scripts/seed-access-check-fixtures.mjs`, `scripts/security-check.mjs`

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
