import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { AgentSessionEventTypes, ChatMessage, SpeechHandle, initializeLogger, type AgentSession } from '@livekit/agents';
import { attachTurnMetrics, TurnMetrics, type TurnTiming } from './turn-metrics';

initializeLogger({ pretty: false, level: 'error' });

function fixture() {
  let now = 1_700_000_000_000;
  const results: TurnTiming[] = [];
  return {
    results,
    tracker: new TurnMetrics((timing) => results.push(timing), () => now),
    time: () => now,
    advance: (ms: number) => { now += ms; return now; },
  };
}

test('resumed thinking pause measures from final speech and preserves retry, save, and audio spans', () => {
  const { tracker, results, advance, time } = fixture();
  tracker.speechStarted();
  tracker.speechEnded(advance(600));
  tracker.transcriptFinal(advance(220));
  advance(1_580);
  tracker.speechStarted();
  const speechEnd = advance(720);
  tracker.speechEnded(speechEnd);
  tracker.transcriptFinal(advance(376));
  advance(3_130);
  tracker.confirm('private-candidate-chat-id');
  tracker.speechCreated('speech-a');
  tracker.observeProvider({
    type: 'eou_metrics', speechId: 'speech-a', timestamp: time(), lastSpeakingTimeMs: speechEnd,
    endOfUtteranceDelayMs: 3_502, transcriptionDelayMs: 376, onUserTurnCompletedDelayMs: 4,
  });
  const first = tracker.modelAttempt('private-candidate-chat-id', 1)!;
  advance(100);
  first.firstToken();
  advance(100);
  first.finish('invalid');
  const second = tracker.modelAttempt('private-candidate-chat-id', 2)!;
  advance(120);
  second.firstToken();
  advance(180);
  second.finish('valid');
  tracker.saveStarted('private-candidate-chat-id');
  advance(90);
  tracker.saveFinished('private-candidate-chat-id', true);
  const ttsStart = advance(20);
  tracker.observeProvider({
    type: 'tts_metrics', speechId: 'speech-a', requestId: 'private-tts-request', label: 'fixture',
    timestamp: ttsStart + 900, durationMs: 900, ttfbMs: 295, cancelled: false,
    audioDurationMs: 700, charactersCount: 21, streamed: true,
  });
  tracker.speechDone('speech-a', false, false, ttsStart + 589);

  const [trace] = results;
  assert.equal(results.length, 1);
  assert.equal(trace.speechId, 'speech-a');
  assert.equal(trace.resumedPauses, 1);
  assert.equal(trace.speechEndToTranscriptFinalMs, 376);
  assert.equal(trace.speechEndToConfirmMs, 3_502);
  assert.equal(trace.speechEndToWorkerSpeechMs, 4_705);
  assert.equal(trace.confirmToWorkerSpeechMs, 1_203);
  assert.equal(trace.confirmToProviderStartMs, 4);
  assert.deepEqual(trace.decisionAttempts, [
    { attempt: 1, firstTokenMs: 100, durationMs: 200, outcome: 'invalid' },
    { attempt: 2, firstTokenMs: 120, durationMs: 300, outcome: 'valid' },
  ]);
  assert.equal(trace.confirmToValidatedDecisionMs, 504);
  assert.equal(trace.confirmToSaveStartMs, 504);
  assert.equal(trace.checkpointSaveMs, 90);
  assert.equal(trace.checkpointSaved, true);
  assert.equal(trace.confirmToTtsStartMs, 614);
  assert.equal(trace.ttsFirstAudioMs, 295);
  assert.deepEqual(trace.missing, []);
  assert.doesNotMatch(JSON.stringify(trace), /private-/);
});

test('speech handles isolate interruption, cancelled speech, and explicit watchdog prompts', () => {
  const { tracker, results, advance, time } = fixture();
  tracker.speechCreated('silence');
  tracker.labelSpeech('silence', 'silence_prompt');
  tracker.speechEnded(time());
  tracker.confirm('one');
  tracker.speechCreated('one');
  tracker.observeProvider({
    type: 'eou_metrics', speechId: 'one', timestamp: time(), lastSpeakingTimeMs: time(),
    endOfUtteranceDelayMs: 0, transcriptionDelayMs: 0, onUserTurnCompletedDelayMs: 0,
  });
  tracker.speechDone('silence', false, false, advance(50));
  tracker.speechDone('one', true, false, advance(100));
  tracker.confirm('two');
  tracker.speechCreated('two');
  tracker.observeProvider({
    type: 'eou_metrics', speechId: 'two', timestamp: time(), lastSpeakingTimeMs: 0,
    endOfUtteranceDelayMs: 0, transcriptionDelayMs: 0, onUserTurnCompletedDelayMs: 0,
  });
  tracker.speechDone('two', true, false);

  assert.deepEqual(results.map(({ kind, outcome }) => [kind, outcome]), [
    ['silence_prompt', 'played'], ['candidate', 'interrupted'], ['candidate', 'cancelled'],
  ]);
  assert.equal(results[1].confirmToWorkerSpeechMs, 150);
  assert.equal(results[2].confirmToWorkerSpeechMs, undefined);
  assert.deepEqual(results[2].missing, ['speech_end', 'transcript_final', 'worker_speech']);
});

test('missed EOU and missing provider spans flush once without matching a later response', () => {
  const { tracker, results, time } = fixture();
  tracker.confirm('skipped');
  tracker.confirm('actual');
  tracker.speechCreated('actual');
  tracker.observeProvider({
    type: 'eou_metrics', speechId: 'actual', timestamp: time(), lastSpeakingTimeMs: time(),
    endOfUtteranceDelayMs: 0, transcriptionDelayMs: 0, onUserTurnCompletedDelayMs: 0,
  });
  tracker.modelAttempt('actual', 1);
  tracker.close();
  tracker.close();
  tracker.speechDone('actual', false, false, time());

  assert.equal(results.length, 2);
  assert.equal(results[0].turn, 1);
  assert.equal(results[0].speechId, undefined);
  assert.equal(results[1].turn, 2);
  assert.equal(results[1].speechId, 'actual');
  assert.equal(results[1].outcome, 'cancelled');
  assert.deepEqual(results[1].decisionAttempts, [
    { attempt: 1, firstTokenMs: undefined, durationMs: undefined, outcome: 'cancelled' },
  ]);
});

test('reports provider milliseconds and drops out-of-order speech latency', () => {
  const { tracker, results, advance, time } = fixture();
  const end = time();
  tracker.speechEnded(end);
  tracker.confirm('user');
  tracker.speechCreated('handle');
  tracker.observeProvider({
    type: 'eou_metrics', speechId: 'handle', timestamp: advance(500), lastSpeakingTimeMs: end,
    endOfUtteranceDelayMs: 500, transcriptionDelayMs: 0, onUserTurnCompletedDelayMs: 0,
  });
  tracker.observeProvider({
    type: 'llm_metrics', speechId: 'handle', timestamp: advance(350), durationMs: 300,
    requestId: 'not-exported', label: 'fixture', ttftMs: 120, cancelled: false,
    completionTokens: 2, promptTokens: 20, promptCachedTokens: 0, totalTokens: 22, tokensPerSecond: 1,
  });
  tracker.speechDone('handle', false, false, end + 498);
  assert.equal(results[0].confirmToWorkerSpeechMs, undefined);
  assert.equal(results[0].confirmToProviderStartMs, 50);
  assert.deepEqual(results[0].modelRequests, [{ firstTokenMs: 120, cancelled: false }]);
  assert.ok(results[0].missing.includes('worker_speech_order'));
});

test('session event adapter reads the actual SDK SpeechHandle chat timing and preserves listeners', async () => {
  const { tracker, results, advance, time } = fixture();
  const session = new EventEmitter();
  attachTurnMetrics(session as unknown as AgentSession, tracker);
  const handle = SpeechHandle.create();
  let metricsSeen = 0;
  session.on(AgentSessionEventTypes.MetricsCollected, () => { metricsSeen += 1; });
  session.emit(AgentSessionEventTypes.UserStateChanged, { oldState: 'listening', newState: 'speaking' });
  const speechEnd = advance(500);
  session.emit(AgentSessionEventTypes.UserStateChanged, {
    oldState: 'speaking', newState: 'listening', speechTimestamp: speechEnd, createdAt: advance(250),
  });
  session.emit(AgentSessionEventTypes.UserInputTranscribed, {
    isFinal: true, transcript: 'private candidate transcript', createdAt: time(),
  });
  tracker.confirm('candidate');
  session.emit(AgentSessionEventTypes.SpeechCreated, { speechHandle: handle });
  session.emit(AgentSessionEventTypes.MetricsCollected, { metrics: {
    type: 'eou_metrics', speechId: handle.id, timestamp: time(), lastSpeakingTimeMs: speechEnd,
    endOfUtteranceDelayMs: 250, transcriptionDelayMs: 250, onUserTurnCompletedDelayMs: 0,
  } });
  handle._itemAdded([ChatMessage.create({
    role: 'assistant', content: 'private assistant transcript', metrics: { startedSpeakingAt: advance(500) / 1_000 },
  })]);
  handle._markDone();
  await new Promise((resolve) => setImmediate(resolve));
  session.emit(AgentSessionEventTypes.Close);

  assert.equal(metricsSeen, 1);
  assert.equal(results.length, 1);
  assert.equal(results[0].speechEndToWorkerSpeechMs, 750);
  assert.equal(results[0].confirmToWorkerSpeechMs, 500);
  assert.doesNotMatch(JSON.stringify(results), /private/);
});
