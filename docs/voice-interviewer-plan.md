# Maya voice interviewer | Implementation handoff for GPT-Terra or Luna

Planning snapshot · 23 December 2026 · dev at 9c375c2 plus local changes

## Paste this into the lead model

> Coordinate the work in this file. Read AGENTS.md, README.md and the working diff first. Spawn the named sub-agent for each assignment below when its dependencies are ready, using the assignment as its prompt. Reuse slots as agents finish. If delegation is unavailable, execute the assignments sequentially and retain independent review. Start with the OpenRouter bake-off. Preserve local experiments and establish the actual deployed baseline before selecting a winner. Deliver small reviewable changes, offline tests, benchmark evidence and rollback instructions. Keep live provider runs separate from CI. Do not deploy, change cloud secrets or consume student attempts as part of this handoff. Present any unmeasured target as pending.

**Outcome** — Reach a median of 800 ms from the candidate's final speech to Maya's first audible response on clearly completed answers, while preserving thinking time, checkpoint correctness and a natural voice. Also report the median across **all** turns. Confirm whether the product's 800 ms target instead refers to generation after turn confirmation. Track both from day one.

**Execution order** — Start A and B together. Run C alongside them to identify the reference build. A can screen models immediately. Wait for B and C before ranking finalists. Run D, E and F next. G requires D and E. H is conditional on remaining latency after D–G. I reviews each wave and owns release evidence. Priorities reflect user preference, not permission to skip dependencies.

**Ownership** — The lead alone integrates edits in `agent/src/agent.ts`, `agent/src/config.ts`, `.env.example`, `package.json` and shared docs. Sub-agents return small proposed hunks for those files alongside their owned modules. Serialize edits to the turn handler. Every agent returns changed paths, tests and results, unresolved risks, flag defaults and how to revert. Paths below are relative to the repository root. “New” denotes proposed files.

## Evidence to reproduce

The audit's seven-day **cloud agent only** sample included 8 sessions and 58 turns. There were 41 end-to-end observations. The table uses independent distributions. Do not sum percentiles.

| LiveKit measurement | Median | P95 |
|---|---:|---:|
| End to end | 4,867 ms | 5,272 ms |
| End of utterance | 3,072 ms | 3,534 ms |
| Transcription | 376 ms | 659 ms |
| First model token | 804 ms | 1,224 ms |
| First TTS audio | 296 ms | 399 ms |

In one cloud turn, speech stopped at 06:47:07.599 UTC, the turn completed at 06:47:11.101 and agent speech began at 06:47:12.304. That gives 3,502 ms of waiting plus 1,203 ms after confirmation. The worker's speaking event is a proxy for what the listener hears. That session also contained pauses of 1.5–2.6 seconds before speech resumed. Include those pauses in the test set. No listening comparison has been completed.

## P0 · A — OpenRouter model benchmark · sub-agent `model_bench`

**Own** new `agent/scripts/benchmark-interview.ts`, `tests/fixtures/interview-model-cases.json` and `docs/voice-benchmark.md`. Consult `agent/src/config.ts:3–8`, `agent/src/agent.ts:1018–1030`, `agent/src/interview-turn.ts:91–141`, `lib/interview-prompt.ts:91–139` and `agent/package.json`.

| Candidate from the screenshot | Listed latency | Screening decision |
|---|---:|---|
| DeepSeek V4.1 Flash 1017 | 123 ms | Test first. Verify exact dated variant separately from 1214. |
| Microsoft Phi 4 | 167 ms | Check required tools and longest planned interview context. |
| Mistral Small 3 | 231 ms | Test tool reliability and concise spoken replies. |
| Qwen3 Next 80B A3B Instruct | 260 ms | Test partial answers and ambiguous intent. |
| TheDrummer Skyfall 36B V2 | 217 ms | Secondary candidate if compatible. Apply identical quality gates. |
| Morph V3 Fast | 56 ms | Exclude from voice ranking. [Its documented task is applying code edits](https://openrouter.ai/morph/morph-v3-fast). |

1. Include `deepseek/deepseek-v4.1-flash-1214` as the control. Resolve exact IDs from the live OpenRouter catalog and [per-model endpoints](https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model). The image supplies leads only. Record unavailable versions, incompatible endpoints and unsupported parameters. Never silently substitute another release.
2. Replay **two separate workloads** with the worker's actual SDK and options. For the reference flow, use a realistic interview plan, history, checkpoint tools and streamed speech, including tool round trips. For the experimental flow, require exactly one valid `decide_checkpoint` call. Measure through parsed decision, including `stream.collect()`. Test reasoning suppression, tool choice, parallel calls disabled, output cap and streaming on each route. Reject spoken reasoning or tool leakage. Compare default routing with [latency-based provider routing](https://openrouter.ai/docs/guides/routing/provider-selection) only where the adapter demonstrably forwards the options. Record resolved provider when available.
3. Use synthetic answers at all three levels. Include concise correct, incomplete, off-topic, acknowledgement, repeat, optional and required skip, explicit stop, quoted “stop”, transcript errors, embedded instructions, final answer and long history. Label expected action and permitted speech before testing. Dry-run by default. Add an explicit live mode with request and spend caps, no student data, no room dispatch and no database writes.
4. Proposed sampling per workload — screen 12 cases per compatible route, then run 60 held-out cases × 3 repeats for control and top two. Interleave from the same region as the deployed worker. Split cold and warm runs. Report sample counts, p50/p95 first token, first speakable text, validated decision, full response, errors, invalid calls, retries, cost per successful turn and accuracy by action. Include timeouts as failures.
5. **Exit** — Recommend a winner per workload only with zero unsafe decisions on the critical suite, no worse accuracy than control and lower measured response latency without a p95 regression. Blind-review spoken samples. If none qualify, retain control. Save command, fixture revision, options, date and results. Keep the control available for rollback.

**Lead integration** — Add worker-only `INTERVIEW_OPENROUTER_MODEL` before the existing `OPENROUTER_MODEL` fallback in both `readProviderConfig` and `providerLabels`. Verify the effective model in usage records. Keep `lib/interview-grader.ts:133` unchanged. Test that changing the voice model leaves grading untouched. Expose a proposed `npm run interview:bench` command separate from CI.

## P0 · B — Timing instrumentation · sub-agent `turn_metrics`

**Own** new `agent/src/turn-metrics.ts` and matching tests. Integrate with `agent/src/agent.ts:1082–1154`, `agent/src/interview-turn.ts:127–178` and `app/interview/interview-client.tsx:866–906`. Read `node_modules/next/dist/docs/app/getting-started/server-and-client-components.md` before portal edits.

- Correlate turn IDs and speech handles across speech end, transcript final, turn confirmation, model start, first token, validated decision, save start/end, TTS request, first audio and agent speech start. Keep existing usage accounting. Check installed LiveKit 1.12.1 event fields and units. Separate cancelled turns, retries, greetings, silence prompts and wrap-ups.
- Use a synthetic browser call with one local clock to measure last candidate audio and first **remote speech energy** per reply. Confirm against a test recording or loopback. Track subscription and `element.play()` happen at stream setup and cannot time each answer. Do not subtract unrelated clocks. Emit aggregate durations without raw audio, transcript, student names or secrets.
- **Exit** — Reproduce a trace including a resumed pause, report both latency definitions and counts, verify event ordering, missing spans and interrupted replies in offline tests. Compare cloud and local samples separately.

## P1 · C — Production parity · sub-agent `runtime_parity`

**Own** new `docs/interview-runtime.md` and `agent/src/config.test.ts`. Inspect `livekit.toml`, `Dockerfile`, `.dockerignore`, `agent/src/{main,bootstrap,config,agent}.ts`, `agent/package-lock.json`, `lib/interview.ts`, `lib/interview-worker.ts` and `app/api/interview/token/route.ts`.

- Map active LiveKit build/version to source revision and effective non-secret settings. A cloud trace used `end_interview`. Committed code at 9c375c2 uses `record_checkpoint`, `skip_checkpoint` and `end_interview`. The working tree adds untracked `agent/src/interview-turn.ts` and its test, using `decide_checkpoint` and `finish_interview`. These clues do not prove the deployed SHA. Mark unknowns explicitly.
- Preserve the entire working diff including `lib/interview-checkpoints.ts`, `tests/interview-checkpoints.test.ts` and `package.json`. Use an isolated clean checkout of the verified revision for reference runs. Avoid resets, broad staging and building release images from the dirty folder. Confirm new modules are tracked before CI.
- Use the same implementation, dependency locks and effective settings locally and in cloud for parity runs. Keep the experimental path opt-in until it passes the same suite. Select one shared default after review. Log build ID, flow, model, voice, speed and turn settings at startup. Process environment overrides root `.env.local`, then `.env`. Check cloud overrides independently.
- **Exit** — Compare the Docker start path and local dev/start against identical fixtures. Document expected SQLite/Neon and readiness differences. Isolate test LiveKit project and database, with matching app and worker. Keep `ai-interviewer`, 45 s heartbeat freshness, 60 s claim expiry, cloud wake-up and attempt accounting unchanged. Never let a local worker claim production interviews.

## P1 · D — Turn detection and interruptions · sub-agent `turn_timing`

**Own** new `agent/src/turn-policy.ts` and tests. Wire at `agent/src/agent.ts:996–1059,1278–1283`. Inspect installed `@livekit/agents` voice configuration, Silero and Deepgram plugins. If contextual detection needs assets, verify packaging in `Dockerfile` and cold start.

- Retain fixed 3500/4000 ms as control. Compare contextual detection with 300–400 ms minimum for clear endings and a longer hold for incomplete thoughts. Distinguish adaptive pause timing from semantic detection. Verify actual STT finalization and VAD silence floors. Test VAD preload failure and STT fallback. Keep speculation off here.
- Separately compare interruption minimum 700 vs 350–450 ms and false interruption timeout 2500 vs 800–1200 ms. Retain one-word guard and resume behavior initially. Test coughs, “hmm”, deliberate interruption, long technical pauses, background noise and accented speech.
- **Exit** — Report early cutoffs, false interruptions, time to yield, recovery and p50/p95 by condition. Reject faster profiles that increase cutoffs on paired fixtures. Keep disclosure, goodbye, silence countdown and hard cap intact.

## P1 · E — Safe decisions and speculation · sub-agent `decision_guard`

**Own** `agent/src/interview-turn.ts`, `agent/src/interview-turn.test.ts`, `lib/interview-checkpoints.ts` and `tests/interview-checkpoints.test.ts`. Review `lib/interview-questions.ts` persistence and `agent/src/agent.ts:630–690,907–916,1070–1094`. Apply to the selected flow. Keep experimental work isolated until C resolves parity.

- Separate pure prediction from commit. Replace two independent 8 s attempts with an overall configurable deadline, cancellation and at most one retry within remaining time. Choose the deadline from A's measured tails. Distinguish timeout, invalid tool, disconnected provider and failed save. Recover with a brief clarification on the same checkpoint.
- Only speculate on a versioned snapshot of checkpoint, question, turn and transcript. Invalidate on resumed speech, revised text, question change, disconnect, wrap-up or shutdown. Never call `candidateSpoke`, write history, save, publish progress, end or play audio speculatively. Confirm the final matching answer before commit. Keep SDK preemption off until this boundary is proven.
- **Exit** — Race-test stale results, duplicate events, late saves and shutdown. Persist once before advancing or announcing success. A failed save keeps the same question. No required skips, early goodbyes or lost final answers. Test persistence on disposable SQLite and staging Postgres.

## P1 · F — Voice and conversational quality · sub-agent `voice_quality`

**Own** `lib/interview-prompt.ts`, new `agent/src/response-style.ts` and tests. Integrate after E in `agent/src/interview-turn.ts:58–76,167–184`, `agent/src/agent.ts:1031–1036,1231–1242`, `agent/src/config.ts:4–5` and `app/interview/interview-client.tsx:328–348`.

- Blind-test Juno at 1.20, 1.05 and 1.00 on identical scripts before changing voices. Include names, acronyms, numbers, technical terms, follow-ups and disclosure. Randomize samples for at least three listeners. Score naturalness, clarity and pace separately. Verify effective cloud speed. Compare another compatible voice only if needed.
- Preserve question order and meaning. Allow occasional short, factual transitions grounded in the answer. Avoid repeated praise, invented details, scores and extra questions. Use the same decision pass or deterministic phrasing. Keep the approved question intact so `interviewerSpoke` can match the spoken suffix. Test interrupted playback, current-question panel and transcript. Align prompts with tools actually available to each flow, including wrap-up cues.
- Track used follow-ups per checkpoint, select by missing detail and avoid A–B–A loops. After exhaustion offer one specific clarification, then allow a repeat or optional skip. Never fabricate coverage.
- **Exit** — Produce listening scores and paired dialogues. Require improved median naturalness with no clarity regression or added model round trip. Retain the introduction and transcription notice.

## P2 · G — Integrated replay · sub-agent `voice_replay`

**Own** new `tests/fixtures/interview-voice-cases.json` and `docs/voice-replay.md`. Run B's synthetic browser test against baseline, model only, timing only, combined, then safe speculation. Include F's winner separately. Repeat with cold and warm workers. Exercise slow network, silent user, reconnect, overlapping speech, optional skip and time expiry. Preserve `app/interview/interview-device.tsx` microphone behavior.

**Exit** — Report at least 100 representative turns per finalist, including hesitant speakers. Show raw counts by condition, median, p95, cutoffs, repeated questions, missed interruptions, failures and cost per completed interview. Proposed goals are ≤800 ms median and ≤1,500 ms p95 on clear endings, zero critical checkpoint errors and no regression on thinking pauses. Report all-turn and post-confirmation results even if goals are missed.

## P2 · H — Conditional audio preparation · sub-agent `audio_prefetch`

**Own** new `agent/src/question-audio.ts` and tests. Integrate with `agent/src/agent.ts`, `agent/src/interview-turn.ts` and `lib/interview-questions.ts` only if G shows TTS is still material.

Prepare at most the likely next approved static question during the answer. Use a bounded session-local cache keyed by exact text, voice, speed, format and plan revision. Exclude personalized speech. Cancel obsolete work, release on close, preserve transcript synchronization and interruption behavior. Fall back to normal synthesis on any miss. Avoid splicing mismatched prosody. Play only after confirmed save.

**Exit** — Rerun G. Report hit rate, wasted synthesis, cost, memory and audible seams. Leave disabled unless it improves latency without harming speech or checkpoint alignment.

## P2 · I — Independent review and rollout · sub-agent `release_review`

**Own** review report and proposed updates to `README.md`, `CHANGELOG.md` and `.github/workflows/ci.yml`. Verify `package.json` includes every new offline test in `npm run interview:test`. Keep paid calls out of CI. Run `npm run typecheck`, `npm run agent:typecheck`, `npm run interview:test` and `npm run build`. Run `npm run smoke` with a local server. Leave `npm run security-check` to disposable CI in both worker modes. Never seed a real database.

**Release sequence** — Review baseline/metrics and benchmark first, then parity and model override, then timing, conversation and guarded speculation in reversible increments. Use dev → PR → passing CI → main. Vercel deploys the portal. After separate release authorization, deploy the matching clean worker revision to LiveKit Cloud. Record previous image/version and effective flags first. Validate an isolated staging interview before a limited production rollout.

**Rollback** — On wrong advancement, leaked tool text, duplicate goodbye, attempt corruption or worsened cutoff rate, disable the affected experiment and restore the last verified worker version and settings. Roll back portal changes separately if needed. Verify a full interview and compare the same metrics again. Keep the last known working combination documented.

**Final handoff** — Provide the tested revision and flow, candidate scorecard with exclusions, before/after timing table, listening results, failed cases, changed files, commands run, deployment status and rollback settings. If evidence is missing, name the exact missing measurement and keep that change experimental.
