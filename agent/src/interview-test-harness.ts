import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import {
  AgentSession,
  AgentSessionEventTypes,
  type ChatContext,
  FunctionCall,
  LLM,
  LLMStream,
  ToolResult,
  initializeLogger,
  tool,
  type ChatChunk,
} from '@livekit/agents';
import { z } from 'zod';
import { CheckpointTracker } from '../../lib/interview-checkpoints';
import type { InterviewPlanCheckpoint } from '../../lib/interview';
import { FINISH_INTERVIEW_TOOL, InterviewTurnAgent } from './interview-turn';

initializeLogger({ pretty: false, level: 'error' });

export const questions: InterviewPlanCheckpoint[] = [
  { id: 1, phase: 'behavioral', question: 'How did you lead the project?', followUps: [{ text: 'What did you own?', required: false }], required: true },
  { id: 2, phase: 'technical', question: 'How did you test the release?', followUps: [], required: true },
];
export const nextQuestion = questions[1].question;
export const answer = 'I led the migration and coordinated the rollout across two teams.';

export function decision(args: string): ChatChunk {
  return {
    id: 'script',
    delta: {
      role: 'assistant',
      toolCalls: [FunctionCall.create({ name: 'decide_checkpoint', callId: 'decision', args })],
    },
  };
}

export const covered = decision('{"action":"covered"}');
export const prose: ChatChunk = { id: 'script', delta: { role: 'assistant', content: nextQuestion } };
export type ScriptedReply = ChatChunk | (() => Promise<ChatChunk>);

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}

export class ScriptedModel extends LLM {
  calls = 0;
  readonly contexts: ChatContext[] = [];

  constructor(private readonly replies: ScriptedReply[]) { super(); }

  label() { return 'scripted'; }

  chat(options: Parameters<LLM['chat']>[0]): LLMStream {
    this.contexts.push(options.chatCtx);
    assert.equal(options.toolChoice, 'required');
    const reply = this.replies[this.calls++];
    assert.ok(reply, 'unexpected model request');
    return new class extends LLMStream {
      constructor(model: ScriptedModel) {
        super(model, { ...options, connOptions: options.connOptions! });
      }
      protected async run() {
        const chunk = typeof reply === 'function' ? await reply() : reply;
        if (!this.abortController.signal.aborted) this.queue.put(chunk);
      }
    }(this);
  }
}

export async function setup(
  t: TestContext,
  replies: ScriptedReply[],
  persist: ConstructorParameters<typeof CheckpointTracker>[2],
  decisionDeadlineMs?: number,
  plan = questions,
  secondsRemaining?: () => number,
) {
  const tracker = new CheckpointTracker(plan, {}, persist);
  const model = new ScriptedModel(replies);
  const spoken: string[] = [];
  const misses: number[] = [];
  const missReasons: string[] = [];
  const failures: (number | undefined)[] = [];
  const endings: Array<{ reason: string; covered: number }> = [];
  const session = new AgentSession({ llm: model });
  const agent = new InterviewTurnAgent({
    instructions: 'Run a mock interview.',
    tools: [tool({
      name: FINISH_INTERVIEW_TOOL,
      description: 'Capture the worker completion decision.',
      parameters: z.object({ reason: z.enum(['completed', 'student_left']), turnId: z.string() }),
      execute: async ({ reason, turnId }) => {
        assert.equal(agent.takeFinishDecision(turnId, reason), true);
        assert.equal(agent.takeFinishDecision(turnId, reason), false);
        endings.push({ reason, covered: tracker.progress.completed });
        return new ToolResult(undefined, { replyRequired: false });
      },
    })],
    tracker,
    model,
    decisionDeadlineMs,
    secondsRemaining,
    isCue: () => false,
    isActive: () => true,
    onSave: () => undefined,
    onProgress: () => undefined,
    onDecisionFailure: (_position, _attempt, status) => failures.push(status),
    onDecisionMiss: (_position, attempt, reason) => { misses.push(attempt); missReasons.push(reason); },
  });
  session.on(AgentSessionEventTypes.ConversationItemAdded, ({ item }) => {
    if (item.type === 'message' && item.role === 'assistant') {
      spoken.push(item.textContent ?? '');
      agent.interviewerSpoke(item);
    }
  });
  await session.start({ agent });
  t.after(() => session.close());
  await session.say(agent.nextQuestion(), { addToChatCtx: true }).waitForPlayout();
  return { session, agent, tracker, model, spoken, misses, missReasons, endings, failures };
}
