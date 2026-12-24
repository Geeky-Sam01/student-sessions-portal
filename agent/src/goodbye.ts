import type { RunContext } from '@livekit/agents';
import type { InterviewEndReason } from '../../lib/interview';

export function createGoodbyeScheduler({
  isClosing, beginClosing, hasFinished, labelGoodbye, waitForGoodbye, onError, finish,
}: {
  isClosing: () => boolean;
  beginClosing: () => void;
  hasFinished: () => boolean;
  labelGoodbye: (id: string) => void;
  waitForGoodbye: (playout: Promise<unknown>) => Promise<void>;
  onError: (error: unknown) => void;
  finish: (reason: InterviewEndReason) => Promise<void>;
}) {
  return function scheduleGoodbye(reason: InterviewEndReason, context: RunContext) {
    if (!isClosing()) {
      beginClosing();
      context.speechHandle.addDoneCallback(() => {
        if (hasFinished()) return;
        void (async () => {
          try {
            const goodbye = context.session.say('Thank you for your time. That concludes the interview.', {
              allowInterruptions: false,
            });
            labelGoodbye(goodbye.id);
            await waitForGoodbye(goodbye.waitForPlayout());
          } catch (error) {
            onError(error);
          }
          await finish(reason);
        })();
      });
      context.session.input.setAudioEnabled(false);
    }
  };
}
