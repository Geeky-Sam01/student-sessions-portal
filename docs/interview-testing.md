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

## Worker recovery boundaries

A worker claims only an unclaimed attempt through a conditional database update. A
second worker cannot take over an already claimed attempt. After an abrupt process
crash, the claim has no lease or fencing token and automatic takeover is unavailable.
A subsequent token request clears a stale claimed attempt after the maximum interview
duration plus five minutes and records it as an error. In-memory messages may be lost.

At normal shutdown, failed transcript writes, checkpoint save failures, session close
failures, and timed-out persistence flushes produce an error outcome. A flush timeout
cannot cancel an already running database write. Finalization is retried, and an ended
status is sent only after a successful update or confirmation that the same outcome was
already stored. Full process-crash, duplicate-dispatch, and voice reconnect behavior
still require isolated integration testing.
