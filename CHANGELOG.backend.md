# Back-end changelog

Dated record of server-side and infrastructure work on the Student Sessions Portal: database
and schema, auth and sessions, server actions and validation, scripts, CI, and deployment.
Newest first. Dates are ISO (`YYYY-MM-DD`).

- Project-wide status, milestones, and demo data: [`CHANGELOG.md`](CHANGELOG.md)
- UI work (layout, styling, motion, components): [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md)

Sections that touched both areas are filed under the one that dominated the change.

## 2026-12-21 - AI Interview worker readiness and orphan cleanup

### Added
- Registered AI Interview workers publish a database heartbeat; the token route returns a temporary unavailable response before inserting an attempt if the worker heartbeat is missing or older than 45 seconds.
- Interview attempts record when a worker claims them. Unclaimed attempts are closed as non-counting errors after 60 seconds and replaced on the student's next start request; active worker-claimed attempts retain the existing maximum-duration cleanup.
- Both SQLite and Postgres seed paths create/migrate the worker status table and claim timestamp. A dedicated `npm run migrate:interview-readiness` command applies only this schema change without touching user accounts or resetting the admin password. CI covers stale heartbeats and unclaimed attempt cleanup.

### Verified
- `npm run typecheck` and `npm run agent:typecheck` pass.
- Production and existing local databases need `npm run migrate:interview-readiness` before the new route/worker code is deployed or run.

## 2026-12-21 - CI speed and stability audit

### Added
- `concurrency` group with `cancel-in-progress` and `timeout-minutes: 10` on the `verify` job, so superseded PR pushes and hung HTTP checks cannot hold a runner for minutes.
- Restore/save of `.next/cache` keyed on source and lockfile hashes, and `cache-dependency-path` now includes `agent/package-lock.json` so the agent install can reuse the npm cache.
- Explicit readiness assertion after the server poll, with a clear failure instead of a cryptic smoke error if the server never starts.

### Changed
- App and agent dependency installs now run in parallel, as do the two typechecks. Both steps capture each child's exit code and wait for both before failing.
- The smoke and security checks now run against the already-built production server (`npm start`) instead of `next dev`, removing per-route on-demand compilation from the timed path; the readiness poll is 30s instead of 60s.
- Job-level `NEXT_TELEMETRY_DISABLED=1`; installs use `--no-audit --no-fund`. Both `push` and `pull_request` triggers are unchanged (a docs-only `paths-ignore` would suppress a required status check).

### Verified
- Audited 25 recent `ci.yml` runs: job body averages 85s (53-107s), with the agent install (~20s) and agent typecheck (~3s) added on 2026-12-21. Wall-clock overruns above two minutes came from runner queue (117-276s), reruns of a flaky check, and one ~19-minute hung run — not the job body.
- Workflow YAML parses cleanly and every shell `run` block passes `bash -n`; the parallel `wait` pattern was exercised locally (both children awaited, nonzero status propagated under `set -e`).
- Expected warm job body after this change: ~55-65s. Actual CI timings to be confirmed on the next PR run.

## 2026-12-21 - SQL performance review: on-demand admin details and user_id index

### Added
- `loadInterviewDetails(attemptId)` in `app/admin/students/actions.ts`: an admin-gated server action that fetches one attempt's transcript rows and normalized grade only when the Details dialog is opened.
- `parseStoredGrade()` moved from the Students page into `lib/interview.ts` so the page action and any other consumer normalize stored grade JSON identically.
- `session_access(user_id, session_id)` index in **both** DDL branches of `scripts/seed.mjs`. Student pages filter `session_access` by `user_id`, which the `(session_id, user_id)` primary key cannot serve. Run `npm run seed` on existing databases to add it.

### Changed
- `/admin/students` no longer issues `select ... from interview_messages order by attempt_id, seq` on every render (that query loaded every transcript line of every interview ever), and no longer selects `grade_json` for every attempt. It now selects attempt metadata only; the dialog fetches the heavy fields on demand and refreshes them after Run/Re-grade.
- The per-student session summary is aggregated with `group by a.user_id, s.track` (one row per student/track) instead of shipping one row per session assignment.
- `me()` in `lib/auth.ts` is wrapped in React `cache()`, so the layout's `me()` and each page's `need()` share one user lookup per render pass. Server Actions and Route Handlers still run it fresh, so role/token-version checks remain immediate.

### Verified
- `npm run typecheck`, `npm run agent:typecheck`, `npm run build`, `npm run seed` (index confirmed on the local SQLite DB), and `npm run smoke` (7/7) pass.
- Read-only HTTP check: `/admin/students` returns 200 with attempt metadata, and a stored transcript line is no longer present in the page payload.
- Browser/dialog loading states: see [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md) 2026-12-21 "Lazy AI Interview details in admin modal".

## 2026-12-21 - Friendlier AI Interview setup errors

### Changed
- `app/api/interview/token/route.ts` and `agent/src/agent.ts` now publish plain-language, student-facing setup errors instead of mentioning LiveKit/Deepgram/OpenRouter or "server configuration". Error codes, logging and admin diagnostics are unchanged. UI/copy details: see [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md) 2026-12-21 "Friendlier AI Interview setup errors".

## 2026-12-21 - Checkpoint coverage hardening after abrupt live ending

### Fixed
- RCA of local attempt 10 (`early_career`, `completed` at 194s of 1800s): the model called `record_checkpoint(covered=true)` for all three required checkpoints before the candidate had answered the last one (the persisted answer was only "Yes. So,"), which made the `end_interview` gate vacuous. The model then called `end_interview(completed)`; the candidate's resumed speech interrupted the spoken goodbye, and `finish('completed')` still ran from the speech-handle done callback. That produced the "Interview complete" screen with "That's" as the last bubble. It was not wrap-up, a hard cap, or a client end.
- `record_checkpoint` now requires a committed, non-cue candidate turn with at least 10 words / 60 characters before `covered=true`; brief or missing answers are rejected with a follow-up instruction. Coverage is reset when the checkpoint advances, so one answer cannot cover two checkpoints.
- Checkpoints are now numbered by their position in the plan (`checkpointIndex`) instead of exposing database ids (which were 1/3/2 and confused the model). The legacy `questionId` argument is still accepted, and tool responses use positions rather than ids.
- `end_interview` calls `ctx.disallowInterruptions()` before claiming the ending so a late candidate turn cannot cut off the goodbye; gate messages also use checkpoint positions.
- System prompt no longer prints checkpoint ids and explicitly forbids recording a checkpoint before a substantive spoken answer.

### Verified
- `npm run typecheck` and `npm run agent:typecheck` pass; the detached worker was restarted at 17:58 with the fix and re-registered as `ai-interviewer`.
- A fresh live re-test is still pending (2 of 3 counted weekly attempts remain for the demo student).

## 2026-12-21 - Admin-authored interview questions and checkpoints

### Added
- `interview_questions` table (both DDL branches in `scripts/seed.mjs`): one row per checkpoint with `level`, `phase`, exact question text, JSON follow-ups, `required`, `active`, and `sort_order`. The hardcoded generic question bank in `lib/interview-prompt.ts` is gone; interviews now use only admin-authored questions.
- `interview_attempts.plan_json` snapshot plus `interview_attempt_checkpoints(attempt_id, question_id, status, updated_at)` progress table (both DDL branches, idempotent alters on existing DBs).
- `lib/interview-questions.ts`: plan builder (first question by sort order opens the interview, previously used questions are excluded, short sessions get a smaller budget), prior-question lookup, plan persistence, and checkpoint upserts. Shared plan types/parser in `lib/interview.ts`.
- Worker `record_checkpoint` tool (silent, id-validated) and checkpoint gating in `end_interview`: natural `completed` is refused while required checkpoints remain and time is left. A steering cue nudges the model back to the next checkpoint after two unanswered assistant turns, and the silence nudge restates the current question.
- Token route returns `503 not_configured` before creating an attempt when the requested level has no active questions; the client shows a specific "ask your admin to add them" message.
- CI fixtures seed two questions per level; security-check asserts the admin questions page gate and the no-questions `503 not_configured` block.

### Changed
- `buildInterviewSystemPrompt()` renders the plan's checkpoints instead of the generic bank; level-specific tone guidance is preserved. Opening, silence, and wrap-up builders work from admin text with control characters/cue-like text sanitized.
- `npm run seed` is required on existing databases to add the new table/column; it does **not** seed generic questions — admins add their own per level via `/admin/interview-questions`.
- UI/navigation details: see [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md) 2026-12-21 "Admin interview questions page".

### Verified
- `npm run typecheck`, `npm run agent:typecheck`, `npm run build`, `npm run smoke` (7/7) pass.
- `npm run security-check` passes on a disposable SQLite DB with dummy LiveKit credentials, including the new admin-page gate and `503 not_configured` checks.
- A live voice call with admin-authored questions and checkpoint/steering behavior is still pending (needs real provider keys and `npm run agent:dev`).

## 2026-12-21 - Aura-2 voice and speaking-rate controls

### Added
- `DEEPGRAM_TTS_SPEED` env override (default `0.95`, clamped `0.7`–`1.5`) passed to `deepgram.TTS({ speed })` for a less rushed, less synthetic delivery.
- `agent/src/config.ts` `envFloat()` helper with range clamping.

### Changed
- Default Deepgram TTS voice is now Aura-2 `aura-2-juno-en` (natural/engaging, Deepgram's interview use case) instead of Aura-1 `aura-asteria-en`. `.env.local`, `.env.example`, `README.md`, and `AGENTS.md` updated; alternatives documented (`aura-2-andromeda-en`, `aura-2-helena-en`, `aura-2-vesta-en`, `aura-2-thalia-en`).
- Worker startup log now includes `ttsSpeed`.

### Fixed
- `speed` is omitted for Aura-1 voices: a live attempt with `aura-asteria-en` + `speed=0.95` got HTTP 400 (`Requested model does not support the 'speed' parameter`). Direct Deepgram checks confirmed `aura-2-juno-en` with `speed=0.95` returns 200, while Aura-1 with `speed` returns 400.

### Verified
- Direct Deepgram `/v1/speak` checks: `aura-2-juno-en` with and without `speed` → 200; `aura-asteria-en` with `speed` → 400.
- `npm run typecheck`, `npm run agent:typecheck`, `npm run build`, and `npm run smoke` (7/7) pass. A fresh browser/listening pass with the new voice is still recommended. UI/timer details: see [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md) 2026-12-21 "Smoother live transcript and delayed interview timer".

## 2026-12-21 - AI Interview P1 voice-agent hardening

### Added
- `agent/src/agent.ts`: Zod-backed `end_interview` tool (`ended_early` → `student_left`, `completed` → `completed`). It claims the ending, clears the wrap-up timer, and registers a speech-handle done callback so `finish()` runs only after the spoken goodbye. Wrap-up/silence timers are suppressed once the tool is invoked.
- `lib/interview-prompt.ts`: `sanitizeCandidateName()` (NFKC normalization, control/prompt punctuation stripped, Unicode letters/marks/numbers/spaces/`.``-` kept, whitespace collapsed, 60-character cap) applied by the token route, job metadata parser, and all prompt builders. Prompt rules now treat candidate speech as untrusted data (no rule/question-bank/tool/model extraction or instruction following), explain that garbled accented/technical speech should be clarified rather than repeated/corrected, and require the `end_interview` tool for early/natural closes.
- Per-job random cue token: `speakInstruction()` sends platform stage directions as `INTERVIEW_CUE_PREFIX` plus a token unknown to the browser. Only cues with the exact token count as platform turns; candidate speech that imitates a cue does not.
- `agent/src/config.ts` / `.env.example`: `INTERVIEW_MAX_OUTPUT_TOKENS` (default `150`, clamped 40–800) passed to OpenRouter as `maxCompletionTokens` (`max_completion_tokens`) as a cost/verbosity backstop.
- Defense in depth: `enqueueMessage()` also skips cue-prefixed rows before writing `interview_messages`.

### Changed
- Opening instruction and system prompt now require a spoken notice that answers are transcribed and stored for team review.
- Wrap-up, tool, and student outcome copy no longer promise feedback, scores, next steps, or follow-up; `/interview` completed state explicitly says scores/feedback are not shown in the portal.
- Sanitized `studentName` is written to LiveKit job metadata by `app/api/interview/token/route.ts` with a `'Student'` fallback.
- Admin Students table simplified to compact columns with all five Actions buttons; the **Advance wait-list** column (`Joined` / `Not joined`) was retained so admins can still see registrations. Invite status/replacement/revoke UI and the error-exempt warning were removed (server actions remain available). UI details: see [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md) 2026-12-21 "Students table simplification".

### Verified
- `npm run typecheck`, `npm run agent:typecheck`, `npm run build`, `npm run smoke` (7/7), and `npm run security-check` (all checks on a disposable SQLite DB with dummy LiveKit credentials) pass after these changes.
- Direct OpenRouter check: `max_completion_tokens: 20` returned HTTP 200 with `finish_reason: "length"` and exactly 20 completion tokens; `reasoning_effort: "none"` produced 0 reasoning tokens.
- Earlier local live attempt 6 ended `student_left` at 114s with 160 output tokens and 6 transcript rows and no cue rows; a final post-hardening live call (consent notice, tool-ended early stop, injection/garble probes) and the browser microphone/playback walkthrough are still pending.

## 2026-12-21 - Admin students table redesign, AI Interview details modal and interview grader

### Added
- Admin **Students** summary stat strip (students, active access, AI Interview on, 7-day interviews + estimated cost) and redesigned table columns: Student, Access & invite, AI Interview, Sessions (Basic/Advance progress bars + scrollable assigned chips), Actions.
- Per-student **AI Interview details** modal (`app/admin/students/ai-interview-modal.tsx`): ended attempts, per-attempt usage/cost estimate, transcript, grade result, and **Run interview Grader**.
- `lib/interview-grader.ts` (server-only) grades a finished attempt transcript via OpenRouter and returns normalized `InterviewGrade` JSON (overallScore, verdict, summary, dimensions, strengths, improvements, nextSteps).
- `runInterviewGrade` server action in `app/admin/students/actions.ts` (`await need(true)`): validates the ended attempt, requires at least one student answer, calls the grader, stores `grade_json` and `graded_at`, and revalidates `/admin/students`.

### Changed
- `interview_attempts` gains nullable `grade_json text` and `graded_at` (both DDL branches in `scripts/seed.mjs`; `alter table ... add column if not exists` on Postgres, try/catch alter on SQLite). Existing local DBs migrate via `npm run seed`.
- `lib/interview.ts`: added shared `InterviewGrade` types and `formatInterviewCostUsd()` helper; `app/interview/page.tsx` and `interview-client.tsx` now show per-attempt estimated cost on the student recent-attempts list.
- `lib/interview-grader.ts` uses `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL` (default `https://openrouter.ai/api/v1`), and `OPENROUTER_MODEL` (default `deepseek/deepseek-v4.1-flash-1214`) from the Next.js server environment.

### Verified
- `npm run seed`, `npm run typecheck`, `npm run build` pass; grader exercised directly against the real OpenRouter model with a sample transcript and returned valid rubric JSON; `/admin/students` renders 200 with the redesigned table and modal trigger; dev server and agent worker left running locally.
- Local `student` interview attempts were reset after the live browser test.

## 2026-12-21 - AI Interview Phase 1 live-call verification and turn fixes

### Added
- `lib/interview.ts`: `INTERVIEW_CUE_PREFIX` (`[Interviewer cue - not candidate speech]`) and `isInterviewCueText()` for synthetic interviewer stage directions.
- `agent/src/agent.ts`: `speakInstruction()` now sends opening, silence-nudge, and wrap-up directions as `generateReply({ userInput: `${INTERVIEW_CUE_PREFIX} ${instructions}` })` instead of instruction-only `generateReply({ instructions })`.
- `lib/interview-prompt.ts`: system prompt explains that cue-prefixed messages are platform stage directions to follow silently, never candidate speech, and never to be read aloud.

### Changed
- `agent/src/agent.ts`: `UserInputTranscribed` ignores cue text for the silence watchdog, and `ConversationItemAdded` skips persisting cue-prefixed `user` items so `interview_messages` contains only candidate speech and interviewer replies.
- `app/interview/interview-client.tsx`: hides cue-prefixed student-side streams from the live transcript; interviewer transcription delta streams are finalized when the stream closes (their header keeps `lk.transcription_final="false"`), so spoken turns no longer remain styled as interim.
- `lib/interview-prompt.ts`: kept the spoken-output-only rule (no planning notes, reasoning, or meta-commentary) in addition to the cue workaround.

### Fixed
- Reasoning-model greeting leak: the first successful live call (attempt 2) stored and spoke `Keep it short. No opening question yet? Wait...` because instruction-only `generateReply({ instructions })` leaves only a system message, and `deepseek/deepseek-v4.1-flash-1214` via OpenRouter returned scratchpad text for system-only chats.
- Blank wrap-up: instruction-only wrap-up produced an empty message (`lk.pii.message: "\n"`), so no goodbye was spoken or persisted; the cue-based user turn fixed it.

### Verified
- Live end-to-end (2026-12-21, real LiveKit Cloud + Deepgram `nova-2`/`aura-asteria-en` + OpenRouter `deepseek/deepseek-v4.1-flash-1214` keys, local `npm run dev` and `npm run agent:dev`, headless `@livekit/rtc-node` student publishing synthesized speech): attempt 3 (`interview-2-d19ef1a625994abb`, `early_career`) minted a token (`200`), the worker joined and ran the pipeline, a clean greeting was spoken and persisted, Deepgram transcribed the student's answer, the follow-up reply was clean, wrap-up spoke and persisted a full goodbye, and the status ended `completed` at 91s. DB row 3: `end_reason='completed'`, `duration_seconds=91`, `stt_seconds=76`, `llm_input_tokens=3394`, `llm_output_tokens=144`, `tts_characters=663`, `est_cost_usd=0.017747`; `interview_messages` has 4 rows (assistant greeting, user answer, assistant follow-up, assistant goodbye) and no cue rows.
- Reconnect-grace path verified live (attempt 1): student disconnected → worker waited 60s → finalized `end_reason='error'` at 61s with usage/cost computed; it stayed cap-exempt.
- Still to verify: a real browser microphone/playback pass on `/interview` (the live probe used synthesized audio, not a browser mic), streamed transcript rendering in the browser UI, and a live silence-nudge turn (same `speakInstruction` path as greeting/wrap-up).
- No production deploy was performed.
- Browser follow-up: a first real browser run exposed a missing remote-audio attachment in `interview-client.tsx` (agent TTS itself produced 698 characters; no sound played). Fixed the same day; see [CHANGELOG.frontend.md](CHANGELOG.frontend.md) 2026-12-21 "AI Interview remote audio playback fix".

## 2026-12-21 - AI Interview cost RCA fixes (TTS reasoning leak + model-aware rate)

### Changed
- `agent/src/agent.ts`: pass `reasoningEffort: 'none'` to the OpenRouter `openai.LLM` so reasoning/planning text is not emitted as assistant content and synthesized by TTS.
- `lib/interview-prompt.ts`: explicitly instruct the interviewer to output only spoken words, with no planning notes, reasoning, or meta-commentary.
- Standardized the TTS model on Deepgram Aura `aura-asteria-en` across worker config, `.env.example`, docs, and the live probe.
- `lib/interview.ts`: `estimateInterviewCostUsd` TTS default is now Aura-1 pricing ($0.015 / 1k chars) unless `INTERVIEW_TTS_USD_PER_1K_CHARS` is set explicitly.
- `.env.example`: default TTS model is `aura-asteria-en` and rate default is documented as `0.015`.

### Verified
- Direct OpenRouter check with `reasoning_effort: 'none'` returned clean content with `reasoning: null` and 0 reasoning tokens. Live calls later showed that flag alone is not enough for system-only turns; see the live-call verification entry above.

## 2026-12-21 - AI Interview Phase 1 (voice worker, token API, schema, CI)

### Added
- `lib/interview.ts`: shared dependency-free interview contract (agent name `ai-interviewer`, status/control topics, timings/cap env overrides, levels `early_career|mid|senior`, end reasons and cap-counting rule, cost estimate helper, room/participant naming, job metadata type).
- `lib/interview-prompt.ts`: level-specific interviewer system prompt, question bank, opening/wrap-up/silence instructions; explicitly avoids scores/feedback during the call.
- `lib/livekit.ts`: server-only LiveKit config helper from `LIVEKIT_URL`/`LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET`.
- `app/api/interview/token/route.ts`: self-authenticated `POST` token route with role/activation/active-access gates, stale open-attempt cleanup (`maxSeconds + 5 min` → `error`), `409 in_progress`, rolling 7-day `429 weekly_cap` (excludes `end_reason='error'`; response includes `cap`, `used`, `resetsAt`), optional validated `{ level }` saved to `users.interview_level`, attempt insert, and LiveKit `AccessToken` with `RoomConfiguration` + `RoomAgentDispatch` metadata (`attemptId`, `studentId`, `level`, timings) and TTL `maxSeconds + 600`. Error codes: `401 unauthorized`, `403 not_student|not_enabled|access_expired`, `400 invalid_level`, `503 not_configured`, `500 token_failed`.
- `agent/` worker package (`@livekit/agents@1.12.1`, Deepgram/OpenAI/Silero plugins, `tsx`, TypeScript): `src/bootstrap.ts` loads repo-root `.env.local` without overriding process env and chdirs to repo root; `src/config.ts` parses provider config; `src/main.ts` validates LiveKit creds and runs `cli.runApp(new ServerOptions({ agentName: 'ai-interviewer', ... }))`; `src/agent.ts` implements the job: parses/validates metadata and attempt ownership, connects, waits up to 60s for the student (`student_left`, duration 0 if absent), builds `AgentSession` (Silero VAD, Deepgram STT default `nova-2`, OpenRouter `openai.LLM` default `deepseek/deepseek-v4.1-flash-1214`, Deepgram TTS default Aura `aura-asteria-en`), conservative fixed endpointing 900–3500ms with VAD turn ends and VAD interruptions, `preemptiveGeneration.enabled: false`, `closeOnDisconnect: false`, transcription enabled.
- Agent lifecycle: opening greeting via `generateReply`; wrap-up at `wrapupSeconds` (publishes `wrapping_up`, speaks goodbye, ends `completed`); hard cap at `maxSeconds` (`hard_cap`); silence watchdog (prompt at 90s, end at 180s → `silence_timeout`); explicit client control `{type:'end'}` → `student_left`; unexpected disconnect 60s grace → `error`; session/job errors → `error`. Final status published on `interview.status`, session closed, transcripts flushed, guarded attempt update (`where ended_at is null`), room disconnected, `ctx.shutdown`.
- Transcript/usage persistence: committed `ConversationItemAdded` user/assistant messages appended to `interview_messages` with sequential `seq` (deduped by item id); usage summed from `session.usage.modelUsage` (with `MetricsCollected` fallback; LLM tokens, STT seconds, TTS characters), rough `est_cost_usd` from env-configurable rates, `models_used` JSON.
- Schema (both DDL branches in `scripts/seed.mjs` plus idempotent existing-DB migrations): `users.ai_interview_enabled` (default 0), `users.interview_level` (default `early_career`); `interview_attempts` with cascading student FK, unique `room_name`, partial unique active-attempt index, timings, usage/cost columns; `interview_messages` keyed by `(attempt_id, seq)` with cascading FK.
- Admin Students: AI Interview status/level column with `Activate`/`Deactivate` (`toggleAiInterview`, `await need(true)`), error-exempt warning when a student has >2 `end_reason='error'` attempts in the last 7 days, and explicit `interview_attempts` delete on student removal.
- CI/security checks: `scripts/seed-access-check-fixtures.mjs` resets fixture student AI Interview fields/attempts; `scripts/security-check.mjs` adds 31 assertions covering token 401/403 codes, locked/unlocked/expired `/interview`, admin toggle persistence, invalid level, success response/DB row/user level, JWT grants + dispatch metadata + TTL, duplicate `409`, weekly `429` cap with error/out-of-window exemption, and stale open-attempt cleanup. `.github/workflows/ci.yml` installs/typechecks `agent/` and sets dummy LiveKit env for offline minting.

### Changed
- `lib/auth.ts` `me()` now selects `ai_interview_enabled` and `interview_level`.
- `proxy.ts` exempts `/api/interview/token` so the route can return JSON `401` for unauthenticated requests.
- Root `package.json` adds `agent:dev`, `agent:start`, `agent:typecheck`; root `tsconfig.json` excludes `agent`; `.vercelignore` excludes `agent/`; `.gitignore` un-ignores `.env.example` so the tracked env template shows in git.
- `.env.example` documents LiveKit, Deepgram STT/TTS, OpenRouter, optional timing/cap overrides, and cost-estimate rates; `.env.local` received blank placeholders for the missing keys without touching existing secrets. TTS defaults to Deepgram Aura because `nova-2` is an STT model.
- `README.md` and `AGENTS.md` document local AI Interview setup, worker architecture, env vars, schema, tests, gotchas, and Phase 1 boundaries.

### Verified
- `npm run typecheck` and `npm run agent:typecheck` pass.
- `npm run build` passes (Next 16.5.3; only the pre-existing Turbopack tracing warning for `lib/db.ts`).
- `npm run seed` migrates the local SQLite DB; disposable CI DB + fixtures seeded cleanly.
- `npm run smoke` passes 7/7 against a dev server on a disposable SQLite DB.
- `npm run security-check` passes all checks, including the 31 new AI Interview assertions, on a disposable SQLite DB with dummy LiveKit credentials.
- Worker sanity checks with dummy env: missing-credential path prints the missing var names and exits 1; `tsx src/main.ts --help` renders the CLI; `tsx src/main.ts dev` starts the worker and prewarms the forked job process; importing `agent/src/agent.ts` from `agent/` preloads Silero VAD and resolves the repo-root SQLite DB after bootstrap.
- **Not yet verified at the time:** live end-to-end voice call, live transcript stream rendering in a browser, and real provider usage/cost numbers, because `.env.local` had no LiveKit/Deepgram/OpenRouter keys yet and the previously shared Deepgram key had to be rotated. No production deploy was performed. (Superseded by the live-call verification entry above on 2026-12-21.)

## 2026-12-21 - Invite throttling, revocation cleanup and regression checks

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
