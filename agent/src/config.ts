// Environment-driven configuration for the AI Interview worker.

export const DEFAULT_DEEPGRAM_STT_MODEL = 'nova-2';
export const DEFAULT_DEEPGRAM_TTS_MODEL = 'aura-2-juno-en';
export const DEFAULT_DEEPGRAM_TTS_SPEED = 1.2;
export const DEFAULT_OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_OPENROUTER_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
export const DEFAULT_INTERVIEW_MAX_OUTPUT_TOKENS = 150;

type Env = Record<string, string | undefined>;
export type InterviewFlow = 'reference' | 'decision';

function value(env: Env, name: string, fallback = ''): string {
  const raw = env[name]?.trim();
  return raw ? raw : fallback;
}

function interviewModel(env: Env): string {
  return value(env, 'INTERVIEW_OPENROUTER_MODEL', value(env, 'OPENROUTER_MODEL', DEFAULT_OPENROUTER_MODEL));
}

export function readInterviewFlow(env: Env = process.env): InterviewFlow {
  return value(env, 'INTERVIEW_TURN_FLOW') === 'decision' ? 'decision' : 'reference';
}

export function readInterviewBuildId(env: Env = process.env): string {
  return value(env, 'INTERVIEW_BUILD_ID', 'unknown');
}

export function interviewTurnMetricsEnabled(env: Env = process.env): boolean {
  return value(env, 'INTERVIEW_TURN_METRICS') === '1';
}

export function readInterviewDecisionDeadline(env: Env = process.env): number {
  return envInt(env, 'INTERVIEW_DECISION_DEADLINE_MS', 8000, 1000, 16000);
}

function envInt(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = value(env, name);
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function envFloat(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = value(env, name);
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.round(parsed * 100) / 100;
  return Math.min(max, Math.max(min, rounded));
}

export type LivekitEnv = {
  url: string;
  apiKey: string;
  apiSecret: string;
};

export function missingLivekitEnv(env: Env = process.env): string[] {
  const missing: string[] = [];
  if (!value(env, 'LIVEKIT_URL')) missing.push('LIVEKIT_URL');
  if (!value(env, 'LIVEKIT_API_KEY')) missing.push('LIVEKIT_API_KEY');
  if (!value(env, 'LIVEKIT_API_SECRET')) missing.push('LIVEKIT_API_SECRET');
  return missing;
}

export function readLivekitEnv(env: Env = process.env): LivekitEnv | null {
  if (missingLivekitEnv(env).length > 0) return null;
  return {
    url: value(env, 'LIVEKIT_URL'),
    apiKey: value(env, 'LIVEKIT_API_KEY'),
    apiSecret: value(env, 'LIVEKIT_API_SECRET'),
  };
}

export type ProviderConfig = {
  deepgramApiKey: string;
  deepgramSttModel: string;
  deepgramTtsModel: string;
  deepgramTtsSpeed?: number;
  openrouterApiKey: string;
  openrouterBaseUrl: string;
  openrouterModel: string;
  maxOutputTokens: number;
};

export function missingProviderEnv(env: Env = process.env): string[] {
  const missing: string[] = [];
  if (!value(env, 'DEEPGRAM_API_KEY')) missing.push('DEEPGRAM_API_KEY');
  if (!value(env, 'OPENROUTER_API_KEY')) missing.push('OPENROUTER_API_KEY');
  return missing;
}

export function readProviderConfig(env: Env = process.env): ProviderConfig | null {
  if (missingProviderEnv(env).length > 0) return null;
  const deepgramTtsModel = value(env, 'DEEPGRAM_TTS_MODEL', DEFAULT_DEEPGRAM_TTS_MODEL);
  // Aura-1 rejects `speed` with HTTP 400; only Aura-2 and Flux support it.
  const supportsSpeed = deepgramTtsModel.startsWith('aura-2-') || deepgramTtsModel.startsWith('flux-');
  return {
    deepgramApiKey: value(env, 'DEEPGRAM_API_KEY'),
    deepgramSttModel: value(env, 'DEEPGRAM_STT_MODEL', DEFAULT_DEEPGRAM_STT_MODEL),
    deepgramTtsModel,
    deepgramTtsSpeed: supportsSpeed
      ? envFloat(env, 'DEEPGRAM_TTS_SPEED', DEFAULT_DEEPGRAM_TTS_SPEED, 0.7, 1.5)
      : undefined,
    openrouterApiKey: value(env, 'OPENROUTER_API_KEY'),
    openrouterBaseUrl: value(env, 'OPENROUTER_BASE_URL', DEFAULT_OPENROUTER_BASE_URL),
    openrouterModel: interviewModel(env),
    maxOutputTokens: envInt(
      env,
      'INTERVIEW_MAX_OUTPUT_TOKENS',
      DEFAULT_INTERVIEW_MAX_OUTPUT_TOKENS,
      40,
      800,
    ),
  };
}

export function providerLabels(env: Env = process.env): { llm: string; stt: string; tts: string } {
  return {
    llm: `openrouter:${interviewModel(env)}`,
    stt: `deepgram:${value(env, 'DEEPGRAM_STT_MODEL', DEFAULT_DEEPGRAM_STT_MODEL)}`,
    tts: `deepgram:${value(env, 'DEEPGRAM_TTS_MODEL', DEFAULT_DEEPGRAM_TTS_MODEL)}`,
  };
}
