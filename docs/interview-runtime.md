# Interview worker runtime and production parity

## Checkpoint compatibility for the pending conversation-flow change

The worker uses the existing text column to preserve primary coverage while
mandatory follow-ups are in progress. The new values are `followup_covered:N`,
`followup_partial_covered:N`, `probe_covered:N` and terminal `primary_only`.
All four are review-only. The student view maps the terminal value to partial.
The admin view distinguishes it from an incomplete primary answer. Deploy
the portal first. Old workers cannot resume the new intermediate values
correctly, so drain active interviews before rolling back the worker.

The portal must understand `partial`, `unassessed`, `followup_partial:N`, and
`followup_unassessed:N` before the updated worker writes them. Existing SQLite
and Postgres status columns accept these values. Before deploying the updated portal or worker, set DATABASE_URL and run `node scripts/migrate-interview-message-question.mjs` to add nullable transcript question IDs. Older workers can omit IDs. Missing or ambiguous legacy boundaries can produce an insufficient-evidence result. Partial and unassessed checkpoints do not contribute to
grading; the original transcript remains available for review. Deploy and verify
the portal first, then deploy the worker independently with `INTERVIEW_BUILD_ID`
recorded. Preserve the previous worker artifact for rollback. Conversation and
latency quality still require a separately approved live verification.

## LiveKit Cloud deployment

Read-only Cloud data on 23 December 2026 identifies the deployment serving the configured `ai-interviewer` dispatch name.

| Evidence | Observed |
| --- | --- |
| Current version | `LpyKrxRVAGJA`, active and available, deployed at 06:56:54 UTC |
| Worker region | EU Central (`eu-central`, server region `osbxfra1a`) |
| Status at lookup | Sleeping, zero replicas, deployment enabled |
| Current build annotation | `change=checkpoint-decision-gate` |
| Current build OCI manifest | `sha256:45fbc402470ad19ef44f2940798d3f70e7f9c90b5e3e21d01a9aba4163ee9c8d` from the build log |
| Previous available version | `DxYKQBSL5CkH`, deployed 22 December at 19:45:25 UTC, tagged `main` at `78e7b9bde97ec7bd5983168becec81a57495cf44` |

The current version has no recorded source revision. Its build copied `portal.package.json` and `portal.package-lock.json` into the container as the root manifests. The checked-in Dockerfile copies the root manifests directly, so the active build used a different build context. The annotation is consistent with a decision gate. The exact flow, effective model, STT model, TTS voice and speed, turn settings, and lockfile contents remain unverified. The Cloud secret metadata exposed no matching non-secret model or turn overrides. The version and build log identify the artifact independently of the source. [LiveKit Agents API](https://docs.livekit.io/reference/api/projects/agents/)

The audit sample with `end_interview` at 06:47 UTC predates the current rollout. Cloud recording and hosted worker logs were enabled when checked. The project listed zero observability sessions between 06:57 and 14:54 UTC, so there is no post-rollout trace in that interval to validate the effective settings or flow. Use the audit for historical comparison and the current version and OCI manifest for deployment identity. [LiveKit agent log collection](https://docs.livekit.io/deploy/agents/logs/)

## Source baselines

| Source | Candidate-turn path |
| --- | --- |
| Prior cloud tag `78e7b9b` | LiveKit's streamed reply with `record_checkpoint`, `skip_checkpoint`, and `end_interview` |
| Clean repository reference `9c375c2` | Same tools and fixed endpointing configuration as the prior tag |
| Original working-tree experiment | One silent `decide_checkpoint` pass with worker-controlled speech and an internal `finish_interview` tool |
| Candidate workspace | The checkpoint decision flow is the default. Only `INTERVIEW_TURN_FLOW=reference` restores the model-directed flow. |

The `78e7b9b` and `9c375c2` source archives had identical Dockerfile and dependency lock hashes. The Dockerfile SHA-256 was `c4b902e92575f506506c28b37ae4d2247d9613bf9a745e6f604d63f81f5216e9`. The root lock SHA-256 was `6383bf1ffde549c1d788d50d19720ad25f24a80037c8a049bbdb2c93f183e313`. The worker lock SHA-256 was `dd6b2fc528f8bd68544eb46d9a85af2951f8ba2ba5689dabdbc3ac1f10fd1102`. These hashes refer to archive bytes. The worker SDK and provider plugins are pinned to `1.12.1`. The installed agent SDK reported `1.12.1`.

The default endpointing profile is contextual: LiveKit's `v1-mini` turn detector uses 350 ms for clear endings and up to 2,200 ms for incomplete thoughts. If Silero or the detector is unavailable, the worker falls back to fixed 3,500–4,000 ms endpointing. The explicit `control` profile keeps that fixed setting. Interruption defaults remain 700 ms minimum, one-word guard, and 2,500 ms to resume a false interruption. VAD is selected when Silero preloads successfully, and STT drives turn detection when it does not. The shared model defaults to `deepseek/deepseek-v4.1-flash-1214`, the STT model to `nova-2`, and the TTS model to `aura-2-juno-en` at speed `1.20`. Record any overrides and the selected flow for each run.

The worker resolves the voice model from `INTERVIEW_OPENROUTER_MODEL`, then `OPENROUTER_MODEL`, then the default. Usage labels use the same resolution. The admin grader uses its existing `OPENROUTER_MODEL` resolution. The worker reads process settings first, then the root `.env.local`, then the root `.env`. The Docker context excludes those env files. Cloud runtime values are injected independently. Supply `INTERVIEW_BUILD_ID` with the clean source revision and preserve the Cloud version and OCI digest in release evidence. The build ID is `unknown` when unspecified.

## Comparing entrypoints

| Entry point | Context and behavior |
| --- | --- |
| `npm --prefix agent run dev` | `tsx src/main.ts dev` from `agent/`. Bootstrap switches to the repo root. The health server binds to loopback by default and the worker uses debug logging. |
| `npm --prefix agent run start` | `tsx src/main.ts start` from `agent/`. The same bootstrap and job entry point run with production server mode and info logging. |
| Repository Dockerfile | Node 22 Bookworm Slim, both lockfiles, `lib/` and `agent/src/`, non-root runtime. Starts the same `main.ts start` from `/app`. Cloud deployments listen on `0.0.0.0` when `LIVEKIT_AGENT_DEPLOYMENT` is set. |

The token endpoint checks access, configured questions, and attempts before issuing an explicit `ai-interviewer` dispatch. When self-hosted, it requires a heartbeat at most 45 seconds old. The worker begins heartbeats after registration and writes them every 10 seconds when healthy. In `INTERVIEW_WORKER_MODE=livekit-cloud`, the portal bypasses the heartbeat requirement so dispatch can wake the worker and waits up to 55 seconds for it to join. The next token request expires unclaimed attempts after 60 seconds with an `error` outcome, which is exempt from the weekly cap. SQLite is the local database. Neon is the production database. App and worker must share the database and LiveKit project within each tested environment.

## Parity verification and rollback

1. Retain the captured Cloud version, OCI manifest, previous version, and confirmed effective settings. Obtain the source bundle if exact active-version reproduction is required. Use `git archive` or a clean checkout of the chosen Git revision for code-controlled comparisons. The archive contains only tracked changes, so ensure every intended module is tracked before a release build.
2. Run the same synthetic question plan and fixture revision through local `dev`, local `start`, and the image's default command. Use one isolated LiveKit test project and disposable databases. Begin with SQLite, then repeat the persistence checks on staging Neon using an app and worker pointing at the same staging database. Keep production credentials out of benchmark and staging environments.
3. Compare the startup identity, resolved voice/model, actual VAD or STT selection, turn profile, greeting, repeat, optional skip, final answer persistence, worker goodbye, and readiness behavior. Save local and Cloud results separately and retain both end-of-speech-to-audible and confirmed-to-reply timings. Use the EU Central worker region for the comparable Cloud sample.
4. Review the build and settings before promoting a worker. For rollback, restore the previous verified Cloud version and effective settings together, recheck the dispatch name and startup identity in staging, and run one synthetic interview. `DxYKQBSL5CkH` is the previous available image recorded above and still requires release-owner verification before use. On the candidate source, the reference controls are `INTERVIEW_TURN_FLOW=reference` and the pinned control model. Revert a voice-only override by unsetting `INTERVIEW_OPENROUTER_MODEL` when the shared fallback is already the control.

### Verification performed

- Read Cloud version, build log, and project metadata through the LiveKit connector. Installed `lk agent status` and `lk agent versions` could not resolve `api.livekit.cloud` in this shell.
- Exported clean tracked snapshots of both Git revisions to isolated temporary directories and compared their Dockerfile and lockfiles. The dirty checkout was preserved.
- Both `npm --prefix agent run dev -- --help` and `npm --prefix agent run start -- --help` reached the local CLI and exited zero without registering a worker.
- Passed six offline config tests, covering flow default and opt-in, explicit build identity, model precedence and usage labels, TTS speed handling, root env order, and a mocked grader request under a different voice override.
- The local Docker Linux daemon was unavailable. Docker startup parity, active-artifact source equivalence, and the matched staging Neon and Cloud audio replay remain pending.

## Checkpoint follow-up policy and recovery boundaries

An authored question is one checkpoint. Follow-ups are configured per checkpoint as either required or optional. Legacy string follow-ups and untagged objects migrate as **required** because existing rows were authored as probes that should run; an admin marks an adaptive probe with `optional:` in the authoring textarea (stored as `{ "text": "...", "required": false }`). Required follow-ups run in configured order after the primary answer before the checkpoint can advance, even when the primary answer is already `covered`. Optional follow-ups remain adaptive and share the existing two-probe bound. Persisted statuses are backward compatible: `asked` is the primary prompt, `followup:N` is the next required follow-up, `probe:N` is the post-mandatory bounded probe, and legacy `asked:1`/`asked:2` preserve bounded probes for checkpoints without required follow-ups. `covered`, `not_demonstrated`, `declined`, and `skipped` are terminal. `covered`, `not_demonstrated`, and `declined` are all assessed outcomes for required-checkpoint coverage; assessment means assessed, not correct. Refusal (`declined`) is distinct from explicit inability (`not_demonstrated`) and from a substantive incorrect answer (`covered`). Both terminal refusal and inability bypass mandatory follow-ups.

Recovery boundaries supported in the current source:

- **Save failure or a concurrent save:** the tracker returns `failed` or `busy`, keeps the checkpoint open, and only advances after the persistence promise resolves successfully. A failed save can be retried on a later candidate turn; the current prompt is replayed. The final attempt flush waits for queued transcript and checkpoint writes before finalizing the row.
- **Stale decision or duplicate turn:** each candidate message id is processed once; a resumed/newer decision aborts the previous provider request before side effects, and a stale response cannot save or speak. Duplicate delivery of the same user turn is ignored.
- **Provider failure or timeout (decision flow)** uses one overall deadline, at most two attempts, and no retry after a timeout. Invalid output or a timeout leaves the checkpoint open and requests a retry without consuming a clarification. Persistent provider failures end the attempt as an error.
- **Worker crash before claim:** the token route expires unclaimed attempts after the claim timeout (60 seconds) on the next token request and records `error`, which is exempt from the weekly cap. The security integration check covers this path.
- **Worker crash or disconnect after claim:** an open attempt blocks a new token until the stale window (`maxSeconds + 300 seconds`) and is then closed as `error`. A worker job shutdown before `finish()` records an error-exempt attempt and attempts to drain pending writes.
- **Student reconnect:** the worker disables decisions while the student is disconnected, waits the configured reconnect grace period, and ends as `error` if the student does not return. A reconnect within grace resumes the same room and checkpoint state; a participant disconnect after a save starts does not cancel the durable write.
- **Decision context bound:** each decision includes only the current checkpoint prompt, at most four recent answer excerpts (3,000 characters each) for that checkpoint, and the latest answer. It does not send the full transcript.

## Offline verification versus live readiness

`npm run interview:test` is offline and scripted: synthetic candidates, in-memory or disposable SQLite persistence, and scripted model replies. It covers mandatory and optional follow-up lifecycle in both decision and reference flows, refusal/inability/incorrect semantics, interrupted and partial prompt playout, duplicate turn handling, stale decisions, failed/busy saves, restart/resume statuses, grader schema/evidence validation, prompt-injection prompting plus fabricated-evidence rejection, and the human-labelled fixture file in `tests/fixtures/interview-grade-calibration.json`. It does not call OpenRouter, Deepgram, LiveKit Cloud, or Neon.

Still requiring explicit approval, credentials, isolated services, and spend: live calibration of grader scores against the provider model, classification temperature/deadline benchmarking on held-out fixtures, the 25–30 minute synthetic voice replay (including reconnect, provider failure, save failure, audible response timing, and cost), and any matched staging Neon/Cloud parity replay. The P2 competency summary remains optional and deferred; the bounded per-checkpoint context above is the current design.
