import { asLanguageCode, inference, type AgentSessionOptions, type JobContext, type VAD } from '@livekit/agents';

type TurnHandling = NonNullable<AgentSessionOptions['turnHandling']>;
type EndpointingProfile = 'control' | 'dynamic' | 'contextual';
type InterruptionProfile = 'control' | 'responsive';
type TurnProfiles = { endpointing: EndpointingProfile; interruption: InterruptionProfile };

const endpointingProfiles = {
  control: { mode: 'fixed', minDelay: 3500, maxDelay: 4000 },
  dynamic: { mode: 'dynamic', minDelay: 1200, maxDelay: 4000 },
  contextual: { mode: 'fixed', minDelay: 350, maxDelay: 2200 },
} as const;

export function readInterviewTurnProfiles(env: Record<string, string | undefined> = process.env): TurnProfiles {
  const endpointing = env.INTERVIEW_ENDPOINTING_PROFILE?.trim();
  return {
    endpointing: endpointing === 'dynamic' || endpointing === 'control' ? endpointing : 'contextual',
    interruption: env.INTERVIEW_INTERRUPTION_PROFILE?.trim() === 'responsive' ? 'responsive' : 'control',
  };
}

export async function preloadInterviewVad<T extends VAD>(load: () => Promise<T>, onError: (error: unknown) => void) {
  try {
    return await load();
  } catch (error) {
    onError(error);
    return undefined;
  }
}

export async function resolveInterviewTurnPolicy({
  vad,
  inferenceExecutor,
  profiles = readInterviewTurnProfiles(),
  createDetector = (executor) => new inference.TurnDetector({ version: 'v1-mini', executor }),
}: {
  vad?: Pick<VAD, 'minSilenceDuration'>;
  inferenceExecutor?: JobContext['inferenceExecutor'];
  profiles?: TurnProfiles;
  createDetector?: (executor: JobContext['inferenceExecutor']) => inference.TurnDetector;
}) {
  let detector: inference.TurnDetector | undefined;
  let endpointingFallback: 'vad_unavailable' | 'vad_silence_too_short' | 'local_detector_unavailable' | undefined;
  if (!vad && profiles.endpointing !== 'control') {
    endpointingFallback = 'vad_unavailable';
  } else if (profiles.endpointing === 'contextual') {
    // Agents 1.12.1 requires 200 ms to trigger audio prediction and 50 ms of
    // additional VAD silence. The existing Silero configuration supplies 550 ms.
    if ((vad?.minSilenceDuration ?? Infinity) < 250) {
      endpointingFallback = 'vad_silence_too_short';
    } else {
      endpointingFallback = 'local_detector_unavailable';
      if (inferenceExecutor) {
        try {
          const model = createDetector(inferenceExecutor);
          if (await model.supportsLanguage(asLanguageCode('en'))) {
            detector = model;
            endpointingFallback = undefined;
          }
        } catch {
          // Stay on the fixed profile if the native detector cannot initialize.
        }
      }
    }
  }

  const endpointing = endpointingFallback ? 'control' : profiles.endpointing;
  const responsive = profiles.interruption === 'responsive' && Boolean(vad);
  const turnHandling = {
    turnDetection: detector ?? (vad ? 'vad' : 'stt'),
    endpointing: endpointingProfiles[endpointing],
    interruption: {
      enabled: true,
      mode: 'vad',
      minDuration: responsive ? 400 : 700,
      minWords: 1,
      falseInterruptionTimeout: responsive ? 1000 : 2500,
      resumeFalseInterruption: true,
    },
    preemptiveGeneration: { enabled: false },
  } satisfies TurnHandling;
  const diagnostics = {
    requestedEndpointingProfile: profiles.endpointing,
    requestedInterruptionProfile: profiles.interruption,
    endpointingProfile: endpointing,
    interruptionProfile: responsive ? 'responsive' : 'control',
    turnDetection: detector?.model ?? (vad ? 'vad' : 'stt'),
    vadMinimumSilenceMs: vad?.minSilenceDuration ?? null,
    endpointingFallback,
    endpointing: turnHandling.endpointing,
    interruption: turnHandling.interruption,
    preemptiveGeneration: false,
  };
  return { turnHandling, diagnostics };
}
