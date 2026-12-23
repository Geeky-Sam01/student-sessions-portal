# Synthetic voice replay

[The replay fixture](../tests/fixtures/interview-voice-cases.json) defines 12 staging scenarios. Configure its three questions in order and open a fresh synthetic attempt for each case. For a later `startAt` checkpoint, answer the earlier questions before starting the measured case. Reuse recordings of the scripted answers across profiles. For overlap, replay the cough and repeat request on separate playbacks of the same question. Record only case IDs, timing, and outcomes in benchmark evidence.

Run a matched portal and worker against an isolated LiveKit project and disposable SQLite or staging Neon database. Use the same build ID, candidate recordings, question plan, network profile, and `deepseek/deepseek-v4.1-flash-1214` in all comparisons. Record cold and warm worker runs separately.

| Run | Flow | Endpointing | Interruption |
| --- | --- | --- | --- |
| Control | `reference` | `control` | `control` |
| Endpointing only | `reference` | `dynamic`, then `contextual` in separate runs | `control` |
| Interruption only | `reference` | `control` | `responsive` |
| Decision only | `decision` | `control` | `control` |
| Combined | `decision` | Profile that passes paired replay | Profile that passes paired replay |

Set the corresponding `INTERVIEW_TURN_FLOW`, `INTERVIEW_ENDPOINTING_PROFILE`, and `INTERVIEW_INTERRUPTION_PROFILE` on the worker. Turn on `INTERVIEW_TURN_METRICS=1` for these isolated runs. Check the worker log for the effective profile and report fallbacks under their actual configuration. Unset the experiment variables to restore control. Add speculation or a changed model or voice as its own comparison once there is evidence to evaluate it.

Check checkpoint writes and attempt outcome in the staging database. Fixture `writes` lists terminal coverage or skip changes during the case and excludes intermediate asked markers. For reconnect, distinguish disconnect before and after save starts. For a provider or save error, score recovery on the same checkpoint separately from latency on successful replies. Check the current-question panel and transcript after playback and reconnection.

Before collecting browser timing, validate remote speech energy against a recording or loopback. Time candidate audio end and first remote speech energy on the same browser audio clock. Report worker confirmation to worker speech separately using correlated SDK events. For each finalist collect at least 100 representative turns and report valid and missing sample counts, clear-ending and all-turn p50/p95, interrupted or cut-off replies, failures, repeated questions, missed interruptions, and cost per completed interview. Require zero critical checkpoint errors and no increased cutoffs on paired hesitant-speaker cases.

The JSON fixture has been checked offline. Live replay, verified remote audio timing, and staging persistence results are pending. The current browser loopback received RTP in a development check but did not surface decoded remote audio, so there is no browser latency result.
