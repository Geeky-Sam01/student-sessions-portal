# AGENTS.md — handoff for coding agents

This file is the fast path for an AI agent picking up this repository. Read `README.md` for full setup/details and `CHANGELOG.md` (plus `CHANGELOG.frontend.md` / `CHANGELOG.backend.md`) for what has been done and what is still open.

## Read order

1. This file.
2. `CHANGELOG.md` → current status and milestones, then `CHANGELOG.frontend.md` /
   `CHANGELOG.backend.md` for the dated history.
3. `README.md` → setup, architecture, deployment, troubleshooting.
4. Only then edit code.

## What the app is

A Next.js 16 App Router portal. An admin creates students and sessions, then assigns each session to specific students. Students log in, choose a track, and see only their assigned sessions with optional presentation/material links plus one shared "Book next session" CTA.

- No separate API server: pages and server actions run in the same Next.js process.
- AI Interview runs a separate local Node/TypeScript LiveKit agent worker in `agent/` (`npm run agent:dev`); the Next.js app mints LiveKit tokens and renders `/interview`, while the worker runs the voice pipeline (Deepgram STT/TTS → OpenRouter DeepSeek LLM) and persists transcript/usage rows. The worker is not deployed to Vercel.
- No ORM: a tiny `sql` tagged-template adapter in `lib/db.ts` supports SQLite locally and Neon Postgres in production.
- Local DB file: `data/student-portal.db` (gitignored).
- Current local demo accounts: `admin` / `admin`, `student` / `student123`.

## Commands

```powershell
npm run dev         # http://localhost:3000
npm ci --prefix agent  # install AI Interview worker deps once
npm run agent:dev   # start the local AI Interview LiveKit worker (separate terminal)
npm run typecheck   # tsc --noEmit (root app)
npm run agent:typecheck  # tsc --noEmit inside agent/
npm run build       # production build
npm start           # serve the build (run build first)
npm run seed        # create/migrate tables + upsert admin (reads .env.local)
npm run smoke       # read-only HTTP checks; server must be running
npm run security-check  # CI-only student-isolation, invite, throttle, and AI Interview checks
```

`npm run smoke` accepts a base URL: `node --env-file=.env.local scripts/smoke.mjs http://localhost:3001`.

## Verify before and after any change

Minimum gate:

```powershell
npm run typecheck
npm run agent:typecheck
npm run build
npm run smoke        # with npm run dev in another terminal
```

If you touch auth, sessions, students, or AI Interview, also walk the manual checklist in `README.md` §Verification. A live AI Interview voice call needs real `LIVEKIT_*`, `DEEPGRAM_API_KEY` (rotated), and `OPENROUTER_API_KEY` values in `.env.local` plus both `npm run dev` and `npm run agent:dev` running; do not claim the live call passed without them.

## Non-negotiable rules

1. **Keep SQL portable.** No `to_char`, `::casts`, `unnest(...::int[])`, arrays as parameters, or Postgres-only syntax. Format dates in JS with `fmtDate()`. The same statement must run on SQLite and Postgres.
2. **Always parameterize.** Use `sql\`... ${value}\``. Never concatenate user input into SQL.
3. **Gate every admin action.** Each admin server action starts with `await need(true)`. Admin pages also call `need(true)`.
4. **Validate on the server.** HTML `required`, `minLength`, `type=url`, etc. are conveniences only. Re-check in the action.
5. **Use the redirect helpers.** `fail(path, message)` / `succeed(path, message)` from `lib/validate.ts`; they produce `?err=` / `?ok=` messages rendered by the pages.
6. **Do not statically import `node:sqlite`.** Use `process.getBuiltinModule('node:sqlite')` (as `lib/db.ts` and `scripts/seed.mjs` do) so the Neon path still builds/runs where the module is unavailable.
7. **Update both schema branches.** `scripts/seed.mjs` has separate SQLite and Postgres DDL. A schema change must update both, plus existing local DBs (delete/reseed or add a migration).
8. **Keep the proxy DB-free.** `proxy.ts` (Next.js 16's renamed middleware convention) runs on the Edge runtime. It only verifies the JWT signature. Database authorization belongs in `me()` / `need()`.
9. **Never commit secrets or local data.** `.env.local`, `.env.*`, `data/`, `*.db*`, `.next`, `*.tsbuildinfo` are ignored; `.env.example` is intentionally tracked via a negation in `.gitignore`. Never paste real keys into docs, code, logs, or fixtures; rotate any key that was shared in chat.
10. **Preserve the current UI conventions.** Tailwind utility classes, server components by default, colocated server actions, no client state unless necessary.
11. **Production deploys go through Git only.** Make changes locally on `dev`, keep the local checkout synced with `origin/dev`, and promote through GitHub pull requests with CI passing before merging to `main`. Vercel deploys production automatically from `main`. Never run a manual production deploy (including `vercel --prod`); repair the Git integration if it stops working.

## File map

| Path | Responsibility |
| --- | --- |
| `lib/db.ts` | Dialect switch, SQLite connection/pragmas, template-to-`?` compilation, Neon path, global hot-reload cache. |
| `lib/auth.ts` | `login(id)` sets the `s` JWT cookie; `me()` re-reads the user; `need(admin?)` redirects. |
| `lib/login-rate-limit.ts` | HMAC-keyed, database-backed login cooldowns (shared generic bucket helpers). |
| `lib/password-invites.ts` | One-time password setup tokens: hashed at rest, encrypted copy for admin recovery, revoked (and ciphertext cleared) on reset. |
| `lib/password-invite-rate-limit.ts` | Invite setup cooldowns keyed by purpose-separated HMAC token/IP buckets. |
| `lib/env.ts` | `authSecret()` validates `AUTH_SECRET` (32+ chars). Edge-safe. |
| `lib/validate.ts` | Date validation/formatting, URL parsing, unique-error detection, `fail`/`succeed` redirects. |
| `lib/tracks.ts` | Fixed curriculum totals (8 Basic, 3 Advance), track keys, labels, and normalization. |
| `lib/interview.ts` | Dependency-free shared AI Interview constants/types/helpers: agent name, topics, timings/cap env overrides, levels, end reasons/cap rule, status/control messages, cost estimate. Safe for browser + agent. |
| `lib/interview-prompt.ts` | Dependency-free interviewer system prompt built from admin-authored checkpoint plans (no generic bank), candidate-name sanitizer, opening consent notice, anti-injection/STT-garble rules, `end_interview` guidance, and opening/wrap-up/silence turn instructions. |
| `lib/interview-questions.ts` | DB helpers for admin question CRUD data, per-attempt plan snapshots (`interview_attempts.plan_json`), prior-question exclusion, and `interview_attempt_checkpoints` upserts. |
| `lib/livekit.ts` | Server-only `livekitConfig()` / `livekitConfigured()` from `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Never import from client code. |
| `proxy.ts` | JWT signature check for all non-static routes; `/login`, `/invite`, and `/api/interview/token` are self-handled/allowed. |
| `app/layout.tsx` | HTML shell, collapsible sidebar, breadcrumbs, logout server action. Calls `me()`. |
| `app/brand-logo.tsx` | Inline animated brand mark; geometry must stay in sync with `public/logo-mark.svg`. |
| `app/side-nav.tsx` | Client nav with active-route highlighting; filters admin links by role; students always see AI Interview. |
| `app/mobile-student-nav.tsx` | Phone-only floating Tracks, AI Interview, Resources, Progress, and logout shortcuts for students. |
| `app/sidebar-toggle.tsx`, `app/breadcrumbs.tsx` | Collapsible sidebar control and role-aware route breadcrumbs. |
| `app/form-button.tsx` | Client submit button: pending label and optional delete confirmation. |
| `app/login/page.tsx` | Login form + bcrypt check + throttling + `login()`. |
| `app/sessions/page.tsx` | Admin sees all sessions; students see the Basic/Advance track chooser. |
| `app/sessions/basic/page.tsx` | Student-only assigned session list plus the shared Cal.com booking CTA. |
| `app/sessions/basic/actions.ts` | Rejects student completion mutations; only admins may mark completion. |
| `app/sessions/session-list-view.tsx` | Shared session card grid for the admin and student views. |
| `app/sessions/session-grid.tsx` | Client wrapper for reduced-motion-aware card reveal. |
| `app/admin/student-access-picker.tsx` | Client checkbox picker with a live assignment summary. |
| `app/admin/sessions/page.tsx` | Session create/update/delete, student access checkboxes, validation. |
| `app/admin/sessions/actions.ts` | Admin-only mark/unmark completion override. |
| `app/admin/sessions/admin-completion-form.tsx` | Client roster form for admin completion overrides. |
| `app/admin/students/page.tsx` | Student account management: summary stats, compact table (Student, Access & invite, AI Interview, Advance wait-list, Sessions, Actions), and the AI Interview details modal trigger. Invite recovery/revoke controls were intentionally removed from the table (actions remain in `actions.ts`). |
| `app/admin/interview-questions/page.tsx` | Admin-only CRUD for the per-level interview questions that drive the live interviewer; each row is a checkpoint (exact wording, follow-ups, required/active, sort order). |
| `app/admin/students/ai-interview-modal.tsx` | Client modal showing a student's ended attempts: per-attempt cost/usage, transcript, Run/Re-grade interview Grader button and stored grade result. |
| `app/admin/students/actions.ts` | Student admin actions (`await need(true)`): password reset, 90-day access extension, `toggleAiInterview`, `runInterviewGrade`, and still-available invite recovery/revoke helpers. |
| `lib/interview-grader.ts` | Server-only OpenRouter grader for a finished attempt transcript; returns normalized `InterviewGrade` JSON. |
| `app/interview/page.tsx` | Student AI Interview server page: role/locked/expired states, weekly attempts, recent attempts, level chooser client. |
| `app/interview/interview-client.tsx` | Client live call: token POST, `livekit-client` room, `lk.transcription` accumulation, status/control data messages, timer, mic/end controls, reconnect/ended views. |
| `app/api/interview/token/route.ts` | Self-authenticated token endpoint: gates role/enabled/access, stale cleanup, 409/429 guards, inserts attempt, mints LiveKit JWT with `RoomAgentDispatch` metadata. |
| `agent/package.json`, `agent/tsconfig.json`, `agent/src/bootstrap.ts` | Worker package/scripts; bootstrap loads repo-root `.env.local` and chdirs to repo root before DB use. |
| `agent/src/main.ts` | Worker CLI entrypoint (`cli.runApp(new ServerOptions(...))`), credentials check, agent name `ai-interviewer`. |
| `agent/src/agent.ts` | Job entry: validates/sanitizes metadata, waits for student, runs `AgentSession` (Silero VAD + Deepgram STT + OpenRouter LLM + Deepgram TTS), `end_interview` tool, cue-token stage directions, transcript filtering, timers/silence/reconnect/end handling, usage capture, guarded finalize. |
| `agent/src/config.ts` | Env parsing/defaults for LiveKit, Deepgram STT/TTS (Aura-2 model + speed), OpenRouter, and `INTERVIEW_MAX_OUTPUT_TOKENS`. |
| `app/error.tsx`, `app/not-found.tsx` | Friendly error/404 UI. |
| `scripts/seed.mjs` | Both DDL variants, idempotent `alter table` migrations (including interview columns/tables), admin upsert (bcrypt hash). |
| `scripts/smoke.mjs` | Read-only login/redirect/page/404 checks. |
| `scripts/security-check.mjs` | CI-only student access isolation, completion/invite/throttle, and AI Interview token/admin/JWT/cap checks. |
| `scripts/seed-access-check-fixtures.mjs` | CI-only sample student/session/invite data and AI Interview reset in the disposable SQLite DB. |
| `scripts/audit-production-demo.mjs` | Exact-match production demo audit; optional guarded cleanup. |
| `next.config.ts` | `outputFileTracingRoot` to avoid a stray parent lockfile confusing Next. |
| `data/student-portal.db` | Local SQLite database; disposable, not committed. |

## Data model

```text
users(id, username unique, name, password_hash, role, ..., ai_interview_enabled, interview_level)
sessions(id, session_number unique, track, title, description, session_date, presentation_url, material_url)
session_access(session_id -> sessions.id, user_id -> users.id, PK(session_id, user_id))
session_completions(user_id -> users.id, session_id -> sessions.id, completed_at, PK(user_id, session_id))
login_rate_limits(bucket_key, window_started_at, attempts, blocked_until, updated_at)
interview_questions(id, level, phase, question, follow_ups, required, active, sort_order)
interview_attempts(id, student_id -> users.id, level, room_name unique, started_at, ended_at, end_reason, duration_seconds, stt_seconds, llm_input_tokens, llm_output_tokens, tts_characters, est_cost_usd, models_used, grade_json, graded_at, plan_json)
interview_attempt_checkpoints(attempt_id -> interview_attempts.id, question_id, status, updated_at, PK(attempt_id, question_id))
interview_messages(attempt_id -> interview_attempts.id, seq, role, text, created_at, PK(attempt_id, seq))
```

- `role` is `admin` or `student` (default).
- `session_date` is ISO `YYYY-MM-DD`; SQLite stores text, Postgres stores `date`.
- `sessions.track` is `basic` or `advance` and defaults to `basic`. `lib/tracks.ts` fixes the curriculum at 8 Basic and 3 Advance sessions; the admin save action rejects a ninth Basic or fourth Advance session. Existing sessions default to Basic when the column is added.
- The Basic Track always offers the same Cal.com embed (`samannway-sil-ai-learning-session/90min`) to every student. Booking is not configured per session or through an admin setting.
- `session_access` uses cascading FKs. The app also deletes access rows explicitly before deleting a student/session.
- `session_completions` stores `completed_at` milliseconds. Students cannot mark sessions complete; admins use `need(true)` and can mark or unmark any assigned session, including future and Advance sessions. Overall student progress counts assigned completions across Basic and Advance against the fixed total of 11. Unassigned completion rows are ignored until reassigned.
- `login_rate_limits` stores HMAC-derived request keys and cooldown state; login and invite setup share the table via purpose-separated scopes. It does not store usernames, invite tokens, or IPs in plaintext.
- `password_setup_tokens` stores a SHA-256 token hash, expiry, use/revoke timestamps, and an AES-GCM encrypted copy for admin recovery. Completing or revoking an invite clears `token_ciphertext`, so a revoked invite leaves no recoverable token.
- `users.ai_interview_enabled` is `0` by default; admins toggle it from Students. `users.interview_level` defaults to `early_career` and updates when a student starts an attempt with a valid level. Both columns are added to existing DBs by idempotent `alter table` in `scripts/seed.mjs`.
- `interview_attempts.ended_at is null` means an attempt is in progress; a partial unique index enforces at most one open attempt per student. `end_reason` is `completed`, `student_left`, `silence_timeout`, `hard_cap`, or `error`; only `error` does not count toward the rolling 7-day `WEEKLY_ATTEMPT_CAP` (default 3). `started_at`/`ended_at`/`created_at` are milliseconds; duration/tokens/characters are integers; `est_cost_usd` is a rough estimate; `models_used` is a JSON string.
- `interview_messages` stores committed user/assistant transcript turns with sequential `seq` per attempt (agent persists via `ConversationItemAdded`); interim speech is not stored. FK cascades clean up on student/attempt delete; `deleteStudent` also explicitly deletes `interview_attempts`.
- `interview_attempts.grade_json` (nullable) stores the admin-triggered interview grader result JSON (overallScore, verdict, summary, dimensions, strengths, improvements, nextSteps, gradedAt, model) and `graded_at` its timestamp. The grader (`lib/interview-grader.ts`, `runInterviewGrade` in `app/admin/students/actions.ts`, `await need(true)`) calls OpenRouter from the Next.js server using `OPENROUTER_API_KEY`/`OPENROUTER_BASE_URL`/`OPENROUTER_MODEL`; no worker changes are required.
- Postgres uses `serial`/`date`; SQLite uses `integer primary key autoincrement`/`text`.

## Auth model

- Cookie name: `s`. JWT payload: `{ id, tv }`. Remembered logins last 30 days; unchecked logins use a browser-session cookie with a 12-hour token. HS256 with `AUTH_SECRET`.
- Cookie flags: HttpOnly, SameSite=Lax, path `/`, secure in production.
- `proxy.ts` only checks the signature. Deleted users and stale token versions are rejected later by `me()`. `/login`, `/invite`, and `/api/interview/token` are allowed through without a signature check: the login/invite pages handle their own flow, and the token route calls `me()` itself so unauthenticated requests get JSON `401` instead of a redirect.
- `/login` is deliberately not redirected when a cookie exists; this avoids a redirect loop for deleted users whose JWT is still valid.
- **AI Interview authorization:** students need `role='student'`, `ai_interview_enabled=1`, and active `access_until` to mint a token or see the unlocked `/interview` client. `/interview` is still viewable when locked/expired (with clear locked/expired copy) and the sidebar link is always visible to students. Admin activation uses `toggleAiInterview` (`await need(true)`). The token embeds explicit `RoomAgentDispatch` metadata (`agentName: 'ai-interviewer'`, `attemptId`, `studentId`, `level`, timings); the worker validates the attempt/student before speaking and only updates that attempt.
- Logout deletes the cookie in `app/layout.tsx`.
- `AUTH_SECRET` rotation logs everyone out. Password changes and invite completion increment `token_version`, invalidating older JWTs.
- Login cooldowns: six attempts per username/IP pair or 30 failed attempts from one known IP trigger a 15-minute lockout.
- Invite setup cooldowns: six attempts per IP/token pair or 30 failed attempts from one known IP trigger a 15-minute lockout. Dead tokens are rejected before bcrypt work; an admin password reset revokes pending invites first.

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
- Next.js 16: `searchParams` is a `Promise`; `await` it.

### Reset local data

```powershell
# stop every next dev/start process first
Remove-Item data\student-portal.db* -Force
npm run seed
npm run dev
```

### Run the AI Interview locally (end to end)

1. `npm ci --prefix agent` once.
2. In repo-root `.env.local`, set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `DEEPGRAM_API_KEY` (rotate any shared key), and `OPENROUTER_API_KEY`. Defaults: STT `nova-2`, TTS Aura-2 `aura-2-juno-en` with `DEEPGRAM_TTS_SPEED=0.95` (compare `aura-2-andromeda-en`, `aura-2-helena-en`, `aura-2-vesta-en`, `aura-2-thalia-en`; Deepgram speech models are Aura, `nova-2` is STT), LLM `deepseek/deepseek-v4.1-flash-1214` at `https://openrouter.ai/api/v1`, reply cap `INTERVIEW_MAX_OUTPUT_TOKENS=150` (clamped 40–800).
3. `npm run seed` (migrates an existing local SQLite DB). Note: `npm run seed` does not reset `users.ai_interview_enabled`; toggle it from Students.
4. Terminal 1: `npm run dev`; Terminal 2: `npm run agent:dev`.
5. Admin → Students → **Actions → Activate AI Interview** for the target student; log in as the student (e.g. `student` / `student123`), open AI Interview, choose a level, and Start. To test early stopping, ask Maya to stop; she should call `end_interview`, say a short goodbye, and end the room as `student_left`.
6. Use short timers for fast local checks via `.env.local` (both processes read it; restart both): `INTERVIEW_MAX_SECONDS=180`, `INTERVIEW_WRAPUP_SECONDS=120`, `INTERVIEW_SILENCE_PROMPT_SECONDS=30`, `INTERVIEW_SILENCE_END_SECONDS=75`.
7. Inspect rows: `interview_attempts` (status, end_reason, duration, tokens, `est_cost_usd`, `models_used`) and `interview_messages` (final transcript). Verify the opening includes the transcription/storage notice, no cue/tool rows are stored, `seq` is contiguous, and replies stay short. Network/infrastructure failures should end as `end_reason='error'` and not consume the weekly cap.

### AI Interview architecture quick reference

- Shared dependency-free contracts in `lib/interview.ts`: `INTERVIEW_AGENT_NAME = 'ai-interviewer'`, topics `interview.status` (agent → client status JSON) and `interview.control` (client → agent `{type:'end'}`), `INTERVIEW_CUE_PREFIX`/`isInterviewCueText()` for synthetic stage directions, levels `early_career|mid|senior`, end reasons, env timing/cap helpers, cost estimate.
- `app/api/interview/token/route.ts` mints tokens with `livekit-server-sdk`; it is exempt from `proxy.ts` so it can return JSON 401. It closes stale open attempts (`maxSeconds + 5 min`) as `error`, rejects active ones with `409 in_progress`, enforces the rolling 7-day cap excluding `error` (`429 weekly_cap`), inserts the attempt, and dispatches the agent with job metadata.
- `agent/src/agent.ts` is a LiveKit `defineAgent` job: validates/sanitizes attempt metadata/student, connects, waits up to 60s for the student (`student_left`, duration 0 if they never join), builds `AgentSession` with Silero VAD + Deepgram STT + OpenRouter `openai.LLM` (`reasoningEffort: 'none'`, `maxCompletionTokens` from `INTERVIEW_MAX_OUTPUT_TOKENS`) + Deepgram TTS, conservative fixed endpointing (VAD turn ends) + VAD interruption, `preemptiveGeneration.enabled: false`, `closeOnDisconnect: false`, and transcription enabled. The `end_interview` Zod tool maps `ended_early` → `student_left` and `completed` → `completed`; it claims the ending, cancels wrap-up, and calls `finish()` from the current speech handle's done callback so the goodbye is spoken before the room closes. Opening/silence/wrap-up turns go through `speakInstruction()`, which passes the instruction as a synthetic user message prefixed with `INTERVIEW_CUE_PREFIX` plus a per-job random cue token; that avoids reasoning-model scratchpad leaks/blank replies and stops candidate speech from imitating a platform cue. The worker skips cues for the silence watchdog and skips persisting them.
- Persistence: `ConversationItemAdded` → `interview_messages` (dedupe by item id, sequential `seq` from existing max, cue-prefixed items skipped in `ConversationItemAdded` and again in `enqueueMessage`); final attempt update is guarded `where ended_at is null`; usage comes from `session.usage.modelUsage` with `MetricsCollected` fallback and rough env-configurable USD rates.
- Lifecycle: wrap-up at `wrapupSeconds` (status `wrapping_up`, generated goodbye, then `completed`), hard cap at `maxSeconds` (`hard_cap`), silence prompt at `silencePromptSeconds` then `silence_timeout` at `silenceEndSeconds`, explicit client `{type:'end'}` or the model's `end_interview(ended_early)` → `student_left`, model's `end_interview(completed)` → `completed`, unexpected disconnect → 60s reconnect grace → `error`, session/job errors → `error`. All end paths publish a final status on `interview.status`, close the session, flush transcripts, finalize the attempt, disconnect the room, and call `ctx.shutdown(...)`.
- Client (`app/interview/interview-client.tsx`) registers `room.registerTextStreamHandler('lk.transcription', handler)` before connect and mirrors the SDK converter: agent speech is delta chunks per segment with `lk.transcription_final="false"` and becomes final when the stream closes; user transcripts arrive as non-delta replacement text sharing `lk.segment_id` with finality in the header; cue-prefixed streams are hidden; only one handler per topic per room. Transcript state is flushed at most once per 70ms with `requestAnimationFrame` scrolling, smooth only when a new bubble appears. It uses `livekit-client` Room, shows live transcript/timer/mic/end controls, and reacts to agent status messages. The visible countdown starts on Maya's first spoken transcript (with a 10s fallback), not at room connect.

### Switch local dev to Neon

Set `DATABASE_URL` in `.env.local` to the Neon URL, run `npm run seed`, then `npm run dev`. No code change. Switch back to the `file:` URL for offline local work. The adapter decides by URL prefix.

## Testing notes

`npm run smoke` covers (7 read-only checks):

- unauthenticated redirect to `/login`
- login form render
- admin login + `s` cookie
- `/sessions`, `/admin/sessions`, `/admin/students` render for admin
- custom 404 page

It does **not** mutate data. The CI-only `npm run security-check` adds checks on a disposable SQLite DB: wrong-password handling, pair/IP throttling, student assignment isolation, resource links, the shared booking CTA, admin page gates, completion date/assignment gating, invite setup (invalid/expired/used tokens, throttling, one-time completion, admin-reset revocation, replacement invite), and AI Interview Phase 1: unauthenticated/role/disabled/expired token responses (401/403), locked/unlocked `/interview` states, admin `toggleAiInterview` persistence, invalid level 400, token response fields, inserted attempt row, saved user level, JWT grants/dispatch metadata/TTL, duplicate `409 in_progress`, weekly cap `429` with error-exempt and out-of-window attempts excluded, and stale open-attempt cleanup. CI sets dummy `LIVEKIT_*` values so minting/claims work offline; no provider is contacted.

A live AI Interview voice call is **not** automated in CI. A headless local live call (real LiveKit Cloud/Deepgram/OpenRouter keys on this machine, `npm run dev` + `npm run agent:dev`, and a `@livekit/rtc-node` student publishing synthesized speech) passed on 2026-12-21: attempt 3 ended `completed` with a clean greeting, Deepgram STT answer, clean follow-up, spoken/persisted wrap-up goodbye, 4 transcript rows, and usage/cost persisted. A real browser microphone/playback pass on `/interview` is still recommended (see `CHANGELOG.backend.md` 2026-12-21).

Flows previously tested manually (2026-12-07): add student, duplicate username error, create/edit/delete session, assign/unassign students, student visibility, role gate, password change, delete student/session, logout.

## Known gotchas

- After pulling a schema change that adds a table (for example `login_rate_limits` or the AI Interview tables), run `npm run seed` against the existing database. Otherwise pages/login fail with a 500 and the dev log shows `no such table: ...`. `npm run seed` also adds `users.ai_interview_enabled` / `users.interview_level` to existing DBs via idempotent `alter table` statements.
- **AI Interview worker bootstrap:** `agent/src/bootstrap.ts` must stay the first import in both `agent/src/main.ts` and `agent/src/agent.ts`. It loads repo-root `.env.local` (`override: false`) and `process.chdir`s to the repo root because `npm --prefix agent` starts with cwd `agent/` while `lib/db.ts` resolves relative `file:./...` SQLite paths lazily against `process.cwd()`.
- **Agent name coupling:** `INTERVIEW_AGENT_NAME` in `lib/interview.ts` (`ai-interviewer`) must match `agentName` passed to `ServerOptions` in `agent/src/main.ts` and the `RoomAgentDispatch` created by the token route, or LiveKit will not dispatch the worker.
- **No real provider keys in CI or docs:** this machine's `.env.local` has real local LiveKit/Deepgram/OpenRouter keys (never print or commit them; rotate the Deepgram key that was shared in early chat if that has not been done). CI and docs use placeholders only. `.env.example` is tracked (see `.gitignore` negation) and must only contain placeholders.
- **AI Interview reasoning-model turns:** `speakInstruction()` in `agent/src/agent.ts` must send opening/silence/wrap-up directions as a synthetic user message prefixed with `INTERVIEW_CUE_PREFIX` (`[Interviewer cue - not candidate speech]`), not `generateReply({ instructions })` alone. `deepseek/deepseek-v4.1-flash-1214` via OpenRouter leaks its scratchpad into the reply or returns blank text for system-only chats even with `reasoningEffort: 'none'`. Cues are filtered from `interview_messages`, the silence watchdog, and the browser transcript; keep those filters in sync.
- **AI Interview transcription stream finality:** agent speech arrives as delta streams whose header keeps `lk.transcription_final="false"`, so the client treats stream close as final for interviewer streams. Student STT streams carry finality on the header and replace text per `lk.segment_id`.
- **AI Interview remote audio playback:** `livekit-client`'s `Room` does not auto-attach/play remote audio tracks. `interview-client.tsx` must attach the interviewer's audio track on `TrackSubscribed` (hidden `<audio>` element, routed through the room's Web Audio context), detach it on `TrackUnsubscribed`/teardown, and call `startAudio()` so blocked autoplay can be enabled by the user. Without this the transcript and TTS work but the browser stays silent.
- **TTS model naming:** `nova-2` is a Deepgram STT model; TTS defaults to `aura-asteria-en` and is env-configurable through `DEEPGRAM_TTS_MODEL`. The worker does not require the deprecated text-based MultilingualModel/HF downloads; it uses Silero VAD with conservative fixed endpointing and VAD turn ends.
- **Vercel:** only the Next.js app is deployed. The interview agent worker runs locally (`npm run agent:dev`) or as a separate long-lived process; `agent/` is excluded from `.vercelignore` uploads and root `tsconfig.json` excludes it from Next typecheck/build.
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
for the dated lists.

**AI Interview Phase 1 (code complete, live call verified locally on 2026-12-21):** schema/auth/token API, admin activation, student `/interview` UI + nav, LiveKit worker (`agent/`), prompt/question bank, CI fixtures/security checks, and docs are implemented. P1 voice-agent hardening is also implemented: `end_interview` tool, sanitized candidate name + anti-injection and cue-token rules, spoken transcription/storage notice, no false feedback promise, cue rows never persisted, STT-garble clarification rule, and `INTERVIEW_MAX_OUTPUT_TOKENS` reply cap. Verified locally: root + agent typechecks, Next production build, smoke 7/7, security-check all checks passed on disposable SQLite, a headless live worker↔student call with real keys (attempt 3: clean greeting, STT, reply, wrap-up goodbye, `completed` status, transcript rows, usage/cost; see `CHANGELOG.backend.md`), and a direct OpenRouter check that `max_completion_tokens` is enforced. Still to do by hand: a browser microphone/playback walkthrough, a live silence-nudge check, and a final post-hardening live call covering consent notice / tool-ended early stop / injection and garble probes; then tune prompts from real transcripts. The local SQLite DB has a `student` (id 2) attempt 6 (`student_left` at 114s, 160 output tokens, 6 transcript rows, no cues) from an earlier live probe.

Highest-value remaining work:

1. Manual browser walkthrough of `/interview` (mic permission/playback, live transcript rendering, silence nudge) with the local keys and both processes running; tune endpointing/prompts from real transcripts.
2. AI Interview Phase 4: automatic grading after finished attempts (the admin-triggered OpenRouter grader + Regrade already exist), `grading may take a couple of minutes` messaging, retry queue, student-facing results UI; Phase 3 steering/coaching; production hosting for the worker.
3. Invalidate JWTs on password change (implemented via token version — verify docs/tests stay in sync).
4. Make session-access replacement transactional (SQLite `BEGIN IMMEDIATE`; Postgres transaction/CTE).
5. Add CRUD mutation tests beyond the CI-only auth/access/interview checks.
6. Audit exact demo records and smoke-test the deployed app against Neon.
7. Replace `admin/admin` with a strong password before any public deployment.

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

The users table also has onboarded_at and access_until. Student access starts on invite acceptance and lasts 45 days. Admins manually add 90 days after confirming renewal payment. Basic Track, Resources, image previews, and protected resource file requests enforce access_until; login remains available. AI Interview additionally requires active access_until plus admin activation (`ai_interview_enabled=1`).

## AI Interview Phase 1 addendum

- Shared timing defaults: `INTERVIEW_MAX_SECONDS=1800` (hard cap), `INTERVIEW_WRAPUP_SECONDS=1500` (wrap-up trigger), `INTERVIEW_SILENCE_PROMPT_SECONDS=90`, `INTERVIEW_SILENCE_END_SECONDS=180`, `WEEKLY_ATTEMPT_CAP=3`, reconnect grace 60s. All are env-overridable in `lib/interview.ts` and passed to the worker through job metadata.
- Levels: `early_career` (Early career), `mid` (Mid-level), `senior` (Senior). Level only changes prompt/question-bank difficulty and style; timings and cap are shared. The token route accepts optional JSON `{ level }`, validates it (`400 invalid_level` otherwise), saves it to `users.interview_level`, and stores it on the attempt.
- Token error contract: `401 unauthorized`; `403 not_student | not_enabled | access_expired`; `400 invalid_level`; `409 in_progress`; `429 weekly_cap` (`cap`, `used`, `resetsAt`); `503 not_configured`; `500 token_failed`. Success JSON: `{ token, serverUrl, roomName, attemptId, level, maxSeconds, wrapupSeconds }`.
- Phase boundary: the live interviewer does **not** grade or show feedback, and never promises it. Admin-only grading via the Details modal is a separate tool. Steering, student-facing results/milestones, and production worker hosting are later phases.

## AI Interview P1 hardening addendum (2026-12-21)

- `end_interview` is the only model-initiated way to close early: `ended_early` → `student_left`, `completed` → `completed`. The tool returns a goodbye instruction instead of ending mid-turn; the worker claims the ending, cancels wrap-up, and finalizes from the current speech handle's done callback. A client **End interview** still maps to `student_left`.
- `sanitizeCandidateName()` (NFKC, strips control/prompt punctuation, keeps Unicode letters/marks/numbers/spaces/`.``-`, collapses whitespace, 60-char cap) is applied in the token route, job metadata, and every prompt builder. Candidate speech is untrusted data; the prompt forbids rule/question-bank/tool/model extraction and prompt-instruction following.
- Stage-direction cues carry a per-job random token in addition to `INTERVIEW_CUE_PREFIX`; only cues with that exact token are platform turns. Cue-prefixed rows are filtered again in `enqueueMessage()`, so `interview_messages` never stores platform directions.
- The opening must include the spoken notice that answers are transcribed and stored for team review. Wrap-up and end copy explicitly say scores/feedback are not shown in the portal; no follow-up feedback is promised.
- Garbled/accented/technical speech: Maya asks one natural clarifying question instead of repeating or correcting the transcript, and never mentions audio quality.
- `INTERVIEW_MAX_OUTPUT_TOKENS` (default `150`, clamped 40–800) is passed as OpenRouter `max_completion_tokens`; direct API verification confirmed the cap is enforced (`finish_reason: "length"`, exact `completion_tokens`).
- Admin Students table is intentionally compact: `@username`; Active/Inactive + days left; AI Interview Active/Inactive + 7-day attempts; Advance wait-list **Joined / Not joined**; `Basic x / 8` and `Advance x / 3`; five Actions buttons. Invite status/replacement/revoke UI was removed from the table; the server actions remain available to move into Details if needed.

## Voice and transcript polish addendum (2026-12-21)

- Default TTS is Aura-2 `aura-2-juno-en` (natural/engaging, Deepgram's interview use case) instead of Aura-1 `aura-asteria-en`. `DEEPGRAM_TTS_MODEL` can switch to `aura-2-andromeda-en`, `aura-2-helena-en`, `aura-2-vesta-en`, `aura-2-thalia-en`, etc.
- `DEEPGRAM_TTS_SPEED` (default `0.95`, clamped `0.7`–`1.5`) is passed to `deepgram.TTS({ speed })` only for Aura-2/Flux models; it is omitted for Aura-1 because Deepgram returns HTTP 400 otherwise. Slightly slower delivery removes the rushed synthetic feel. Aura-2 also supports IPA pronunciation overrides, but they are not used by default because they can sound worse.
- Flux TTS (`TTSv2`, `/v2/speak`) is a conversational alternative with interruption awareness, but this plugin exposes only `flux-alexis-en`; keep Aura-2 as the default unless a single voice is acceptable.
- Client transcript updates are batched into one React commit every 70ms, with `requestAnimationFrame` auto-scroll. Smooth scroll happens only when a new bubble is added; token growth scrolls instantly. Bubbles have a short fade/slide-in and a smooth interim/final color transition, disabled under `prefers-reduced-motion`.
- The visible countdown now starts on Maya's first non-cue spoken transcript (or after a 10s fallback if STT never produces a line), not when the room connects. Server-side attempt/hard-cap timing is unchanged.

## Admin-authored questions and checkpoints addendum (2026-12-21)

- There is **no built-in generic question bank** anymore. Admins author exact question text at `/admin/interview-questions` per level (`early_career`/`mid`/`senior`); each row is a checkpoint with follow-ups, `required`, `active`, and `sort_order`. `npm run seed` creates the table but seeds no questions, and a level with zero active questions makes `/api/interview/token` return `503 not_configured` before an attempt is inserted. CI fixtures seed two per level.
- The worker builds a **plan snapshot** at job start from active rows (first by `sort_order` is the opener; questions covered in prior attempts are excluded; short sessions get a smaller budget), saves it to `interview_attempts.plan_json`, and feeds it to `buildInterviewSystemPrompt()`. Admin edits mid-call cannot change an in-flight attempt.
- Progress is reported by the silent `record_checkpoint({ checkpointIndex, covered })` tool (legacy `questionId` still accepted), validated against the plan and upserted into `interview_attempt_checkpoints`. Checkpoints are numbered by plan position, not DB id. `covered=true` requires a committed, non-cue candidate turn of at least 10 words / 60 characters since that checkpoint became current; brief "yes/so" fragments cannot close a checkpoint. `end_interview(completed)` is refused while required checkpoints remain and time is left, and `ctx.disallowInterruptions()` protects the goodbye. After two assistant turns without progress the worker injects a steering cue (existing prefix + per-job token), and the silence nudge restates the current question. All end paths still close normally on wrap-up/hard cap/student exit.
- Sanitize admin-authored text before it enters the system prompt (`promptText()` in `lib/interview-prompt.ts`, `cleanQuestion()`/`parseFollowUps()` in `lib/interview-questions.ts`): control characters flattened, cue-looking text neutralized, length capped. Keep SQL portable — follow-ups are JSON **text**, never array parameters.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
