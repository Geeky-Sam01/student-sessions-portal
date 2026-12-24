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
or actual interruption timing. Get explicit approval for paid providers or LiveKit Cloud
simulations, including when the worker runs locally. Report the mode and services used.
