import { LLM, type LLMOptions } from '@livekit/agents-plugin-openai';
import type { ProviderConfig } from './config';

type ModelConfig = Pick<ProviderConfig, 'openrouterApiKey' | 'openrouterBaseUrl' | 'openrouterModel' | 'maxOutputTokens'>;

export function createInterviewModel(config: ModelConfig, overrides: Partial<LLMOptions> = {}): LLM {
  return new LLM({
    apiKey: config.openrouterApiKey,
    baseURL: config.openrouterBaseUrl,
    model: config.openrouterModel,
    temperature: 0.6,
    parallelToolCalls: false,
    maxCompletionTokens: config.maxOutputTokens,
    reasoningEffort: 'none',
    ...overrides,
  });
}
