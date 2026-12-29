# Local interview testing

Use Node 22.5+ and install dependencies with npm ci at the root and npm ci --prefix agent.
Run these from the repository root.

- `npm run interview:test:local` runs the three scripted text scenarios.
- `npm run interview:test` includes those scenarios in the offline regression suite.
- `npm run agent:typecheck` checks worker and test types.

The reference tools and checkpoint tracker run with synthetic answers and in-memory saves.
A fake clock delays the first save for three seconds. The closing test delays playback
and sends a second end request. The pause test buffers two fragments in the test harness
and submits one committed message after two simulated seconds. The SDK normally supplies
that message. This checks checkpoint handling once the answer is committed.

Scripted replies cannot verify generated wording, model silence, microphone endpointing,
or actual interruption timing. The offline suite also covers mandatory and optional
follow-up progression, refusal versus inability versus incorrect-answer semantics,
stale or duplicate turns, failed saves, restart/resume states, and mocked grader
schema, evidence, and injection fixtures in `tests/fixtures/interview-grade-calibration.json`.
Get explicit approval for paid providers or LiveKit Cloud simulations, including when
the worker runs locally. Report the mode and services used; live calibration, provider
latency, and voice replay remain pending until approved.

The offline suite checks explicit move-on requests, durable checkpoint writes, and
that partial checkpoint answers are absent from the grader's request. A partial
checkpoint is resolved for navigation but is not scored; its transcript remains
available to administrators. An interview with no assessable evidence receives no
numeric score. Timing reserves use initial estimates of 45 seconds per remaining
required question, 25 seconds per mandatory follow-up, and 30 seconds for a probe;
these are not measured live turn durations.

The scripted worker tests exercise split answers across interrupted speech, a
move-on while a checkpoint save is pending, clarification and rephrase limits,
prompt retirement, restart from an outstanding mandatory follow-up, and time
reserve boundaries. A prompt retired for unresolved confusion without evidence
is `unassessed`; a checkpoint with relevant but incomplete evidence is `partial`.
Neither is scored. The question validator applies structural checks only: offline
fixtures do not prove semantic grounding or natural voice quality.

### Interview decision provider failures

The offline suite replays the question order and skip requests from attempt 14 with synthetic answers. It injects LiveKit API errors through the scripted stream. No provider key is needed.

A 401 on a decision request stops the worker's interview immediately. Check the worker's OpenRouter credential (`OPENROUTER_API_KEY`) and its expiration before releasing. Replace an expired credential in the secret manager, never in source control. Check the portal credential separately if grading uses the same key. Do not run a paid verification call without approval.

The worker logs the HTTP status, attempt ID, build ID, checkpoint position and request number. A provider failure ends the attempt as `error`, preserves prior writes and excludes the attempt from the weekly cap. A transient provider failure can retry once within the existing deadline. Invalid model output and timeouts retain the bounded recovery path.
