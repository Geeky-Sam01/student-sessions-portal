import assert from 'node:assert/strict';
import test from 'node:test';
import { inference, initializeLogger } from '@livekit/agents';
import { preloadInterviewVad, readInterviewTurnProfiles, resolveInterviewTurnPolicy } from './turn-policy';

initializeLogger({ pretty: false, level: 'error' });

const vad = { minSilenceDuration: 550 };
const inferenceExecutor = { doInference: async () => undefined };
const control = { mode: 'fixed', minDelay: 3500, maxDelay: 4000 };

test('the default and unknown endpointing profile values select contextual timing when available', async () => {
  for (const env of [{}, { INTERVIEW_ENDPOINTING_PROFILE: 'other' }]) {
    assert.equal(readInterviewTurnProfiles(env).endpointing, 'contextual');
    const { turnHandling, diagnostics } = await resolveInterviewTurnPolicy({
      vad, inferenceExecutor, profiles: readInterviewTurnProfiles(env),
      createDetector: () => {
        const detector = new inference.TurnDetector({ version: 'v1-mini', executor: inferenceExecutor });
        detector.supportsLanguage = async () => true;
        return detector;
      },
    });
    assert.equal(diagnostics.turnDetection, 'turn-detector-v1-mini');
    assert.deepEqual(turnHandling.endpointing, { mode: 'fixed', minDelay: 350, maxDelay: 3500 });
    assert.deepEqual(turnHandling.interruption, {
      enabled: true, mode: 'vad', minDuration: 700, minWords: 1,
      falseInterruptionTimeout: 2500, resumeFalseInterruption: true,
    });
    assert.equal(diagnostics.endpointingProfile, 'contextual');
  }
});

test('a failed VAD preload keeps the worker on STT and the fixed control', async () => {
  const failure = new Error('model file missing');
  const reports: unknown[] = [];
  const missingVad = await preloadInterviewVad(async () => { throw failure; }, (error) => reports.push(error));
  const { turnHandling, diagnostics } = await resolveInterviewTurnPolicy({
    vad: missingVad, inferenceExecutor, profiles: { endpointing: 'contextual', interruption: 'responsive' },
    createDetector: () => assert.fail('a contextual detector requires a VAD'),
  });
  assert.deepEqual(reports, [failure]);
  assert.equal(turnHandling.turnDetection, 'stt');
  assert.deepEqual(turnHandling.endpointing, control);
  assert.equal(turnHandling.interruption.minDuration, 700);
  assert.equal(diagnostics.endpointingFallback, 'vad_unavailable');
});

test('pause adaptation and interruption experiments can be enabled independently', async () => {
  const timing = await resolveInterviewTurnPolicy({
    vad, profiles: readInterviewTurnProfiles({ INTERVIEW_ENDPOINTING_PROFILE: 'dynamic' }),
  });
  const interruption = await resolveInterviewTurnPolicy({
    vad, profiles: readInterviewTurnProfiles({ INTERVIEW_INTERRUPTION_PROFILE: 'responsive' }),
  });
  assert.equal(timing.turnHandling.turnDetection, 'vad');
  assert.deepEqual(timing.turnHandling.endpointing, { mode: 'dynamic', minDelay: 1200, maxDelay: 4000 });
  assert.equal(timing.turnHandling.interruption.minDuration, 700);
  assert.deepEqual(interruption.turnHandling.endpointing, control);
  assert.deepEqual(interruption.turnHandling.interruption, {
    enabled: true, mode: 'vad', minDuration: 400, minWords: 1,
    falseInterruptionTimeout: 1000, resumeFalseInterruption: true,
  });
});

test('the contextual detector receives separate clear and incomplete endpointing delays', async () => {
  const detector = new inference.TurnDetector({ version: 'v1-mini', executor: inferenceExecutor });
  detector.supportsLanguage = async (language) => language === 'en';
  const { turnHandling, diagnostics } = await resolveInterviewTurnPolicy({
    vad, inferenceExecutor, profiles: { endpointing: 'contextual', interruption: 'control' },
    createDetector: () => detector,
  });
  assert.equal(turnHandling.turnDetection, detector);
  assert.deepEqual(turnHandling.endpointing, { mode: 'fixed', minDelay: 350, maxDelay: 3500 });
  assert.equal(diagnostics.vadMinimumSilenceMs, 550);
  assert.equal(diagnostics.turnDetection, 'turn-detector-v1-mini');
  assert.equal(turnHandling.preemptiveGeneration.enabled, false);
});

test('a missing, failing, or incompatible contextual detector falls back to fixed VAD timing', async () => {
  const profiles = { endpointing: 'contextual', interruption: 'control' } as const;
  const detector = new inference.TurnDetector({ version: 'v1-mini', executor: inferenceExecutor });
  detector.supportsLanguage = async () => { throw new Error('native binding failed'); };
  const attempts = [
    { vad, profiles },
    { vad, profiles, inferenceExecutor, createDetector: () => { throw new Error('detector construction failed'); } },
    { vad, profiles, inferenceExecutor, createDetector: () => detector },
    { vad: { minSilenceDuration: 200 }, profiles, inferenceExecutor, createDetector: () => assert.fail('VAD floor is too short') },
  ];
  for (const options of attempts) {
    const { turnHandling, diagnostics } = await resolveInterviewTurnPolicy(options);
    assert.equal(turnHandling.turnDetection, 'vad');
    assert.deepEqual(turnHandling.endpointing, control);
    assert.equal(diagnostics.endpointingFallback, options.vad.minSilenceDuration < 250 ? 'vad_silence_too_short' : 'local_detector_unavailable');
  }
});
