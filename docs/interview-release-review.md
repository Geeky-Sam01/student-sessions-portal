# Voice interview release review

Keep the reference flow on `deepseek/deepseek-v4.1-flash-1214` with the control turn profiles for the next reviewed build. The guarded decision flow and alternate profiles are available for isolated validation. Keep model timing and profiling paused as requested. The completed workstation screen predates that pause and supplies neither a production-region ranking nor evidence of an end-to-end latency improvement.

The isolated portal production build and all seven smoke checks passed. Run both typechecks and `npm run interview:test` against the final diff. CI should run the security integration checks with its disposable database in both worker modes. Live benchmarks and voice calls use separate runs.

The active Cloud artifact was identified, and its source revision and effective runtime settings remain unknown. Keep production deployment separate until review. Require a matched isolated LiveKit/Neon call before adopting the decision flow, including an interrupted response, a failed checkpoint save, and persistence of the final answer before the goodbye. Browser remote audio timing, listening comparison, and container cold-start parity remain open. [Cloud artifact and settings](interview-runtime.md)

For an isolated experiment, `INTERVIEW_TURN_FLOW=reference` restores the reference flow. Unset the model override when the model fallback is already `deepseek/deepseek-v4.1-flash-1214`, or explicitly select that model with `INTERVIEW_OPENROUTER_MODEL`. Set `INTERVIEW_ENDPOINTING_PROFILE=control` to restore fixed 3,500–4,000 ms endpointing; contextual is now the default. Unset the interruption profile to retain its control settings. Leave `INTERVIEW_TURN_METRICS` unset outside reviewed timing runs.

Record the exact prior image and effective settings before a production release. If the worker ends early, advances incorrectly, leaks tool text, or worsens interruptions, restore the verified worker version and settings, then run a complete isolated interview. Restore the matching portal release separately if its behavior also regressed.
