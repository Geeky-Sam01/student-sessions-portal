import { ToolResult, tool, type RunContext } from '@livekit/agents';
import { z } from 'zod';
import type { CheckpointSaveResult, CheckpointTracker } from '../../lib/interview-checkpoints';
import type { InterviewPlanCheckpoint } from '../../lib/interview';
import type { TurnMetrics } from './turn-metrics';

type ReferenceToolOptions = {
  tracker: Pick<CheckpointTracker, 'current' | 'position' | 'requiredRemaining' | 'isWriting' | 'record' | 'skip'>;
  checkpoints: InterviewPlanCheckpoint[];
  isClosing: () => boolean;
  onSave: (work: Promise<CheckpointSaveResult>) => void;
  onProgress: () => Promise<void>;
  onFinish: (reason: 'completed' | 'student_left', context: RunContext) => void;
  timing?: TurnMetrics;
};

export function createReferenceInterviewTools({
  tracker, checkpoints, isClosing, onSave, onProgress, onFinish, timing,
}: ReferenceToolOptions) {
  const recordCheckpoint = tool({
    name: 'record_checkpoint',
    description:
      'Call only after the candidate has answered the current checkpoint. Use checkpointIndex = the number shown before that checkpoint in the checkpoint list. Mark covered=true when it was substantively addressed, including an incorrect answer. Use covered=false when the answer is incomplete or the candidate cannot answer. The platform bounds follow-up attempts. Call before speaking and wait for the result. This tool is silent; do not mention it to the candidate.',
    parameters: z.object({
      checkpointIndex: z.number().int().positive().optional()
        .describe('The number shown before the current checkpoint in the checkpoint list.'),
      questionId: z.number().int().positive().optional()
        .describe('Legacy database id of the checkpoint; use checkpointIndex instead.'),
      covered: z.boolean().describe('true when the candidate answered it; false when you need another follow-up first.'),
    }),
    execute: async ({ checkpointIndex, questionId, covered }, { ctx }) => {
      const position = checkpointIndex ?? (questionId ? checkpoints.findIndex((item) => item.id === questionId) + 1 : 0);
      if (tracker.isWriting) return 'Checkpoint progress is being saved. Wait before recording it again.';
      timing?.speechSaveStarted(ctx.speechHandle.id);
      const work = tracker.record(position, covered);
      onSave(work);
      const result = await work;
      timing?.speechSaveFinished(ctx.speechHandle.id, result === 'saved');
      switch (result) {
        case 'saved':
          if (isClosing()) return new ToolResult(undefined, { replyRequired: false });
          if (!tracker.current) {
            onFinish('completed', ctx);
            return new ToolResult(undefined, { replyRequired: false });
          }
          await onProgress();
          return tracker.position !== position
            ? (tracker.current ? `Checkpoint ${position} recorded. Continue with checkpoint ${tracker.position}: ${tracker.current.question}` : 'All checkpoints are covered or skipped.')
            : `Noted. Ask one focused follow-up on checkpoint ${position}, then record it after the candidate answers.`;
        case 'busy': return 'Checkpoint progress is being saved. Wait before recording it again.';
        case 'wrong_question': return `That is not the current checkpoint. Stay on checkpoint ${tracker.position}: ${tracker.current?.question ?? 'the remaining questions'}.`;
        case 'no_answer': return `Wait for a new candidate answer to checkpoint ${tracker.position} before recording it.`;
        case 'acknowledgement': return `That acknowledgement alone does not cover checkpoint ${tracker.position}. Ask a focused follow-up.`;
        default: return 'Checkpoint progress could not be saved. Stay on this question and retry recording it.';
      }
    },
  });

  const skipCheckpoint = tool({
    name: 'skip_checkpoint',
    description: 'Skip the current optional checkpoint when appropriate. Required checkpoints cannot be skipped.',
    parameters: z.object({ checkpointIndex: z.number().int().positive() }),
    execute: async ({ checkpointIndex }, { ctx }) => {
      if (tracker.isWriting) return 'Checkpoint progress is being saved. Wait before skipping.';
      timing?.speechSaveStarted(ctx.speechHandle.id);
      const work = tracker.skip(checkpointIndex);
      onSave(work);
      const result = await work;
      timing?.speechSaveFinished(ctx.speechHandle.id, result === 'saved');
      switch (result) {
        case 'saved':
          if (isClosing()) return new ToolResult(undefined, { replyRequired: false });
          if (!tracker.current) {
            onFinish('completed', ctx);
            return new ToolResult(undefined, { replyRequired: false });
          }
          await onProgress();
          return `Optional checkpoint skipped. Continue with checkpoint ${tracker.position}: ${tracker.current.question}`;
        case 'busy': return 'Checkpoint progress is being saved. Wait before skipping.';
        case 'wrong_question': return 'Only the current checkpoint may be skipped.';
        case 'required': return 'This checkpoint is required and cannot be skipped.';
        case 'no_answer': return 'Wait for the candidate to respond to this checkpoint before skipping it.';
        default: return 'Checkpoint progress could not be saved. Stay on this question and retry skipping it.';
      }
    },
  });

  const endInterview = tool({
    name: 'end_interview',
    description:
      'Ask the platform to say goodbye and close. Call before speaking when the candidate asks to stop early (outcome "ended_early"). For "completed", record the latest answer and finish all required checkpoints first. The platform automatically closes after the last checkpoint. Do not use this tool during platform wrap-up.',
    parameters: z.object({
      outcome: z.enum(['completed', 'ended_early'])
        .describe('"ended_early" when the candidate asks to stop; "completed" after the interview naturally reaches its closing.'),
    }),
    execute: async ({ outcome }, { ctx }) => {
      if (isClosing()) return new ToolResult(undefined, { replyRequired: false });
      if (outcome === 'completed') {
        if (tracker.isWriting) return 'Checkpoint progress is being saved. Wait before ending the interview.';
        const remaining = tracker.requiredRemaining;
        if (remaining.length) {
          const next = tracker.current ?? remaining[0];
          const position = checkpoints.findIndex((item) => item.id === next.id) + 1;
          return `Checkpoint ${position} is still open: ${next.question}. If the candidate already answered it, record that answer before speaking. Otherwise continue with that checkpoint. Leave the goodbye to the platform.`;
        }
      }
      onFinish(outcome === 'ended_early' ? 'student_left' : 'completed', ctx);
      return new ToolResult(undefined, { replyRequired: false });
    },
  });

  return [endInterview, recordCheckpoint, skipCheckpoint] as const;
}
