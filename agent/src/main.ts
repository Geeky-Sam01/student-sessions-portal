// LiveKit agent worker entrypoint for the AI Interview feature.
// Run locally with: npm run agent:dev  (from the repo root)

import './bootstrap';

import { fileURLToPath } from 'node:url';
import { cli, ServerOptions } from '@livekit/agents';
import { INTERVIEW_AGENT_NAME } from '../../lib/interview';
import { missingLivekitEnv, missingProviderEnv, readLivekitEnv } from './config';

const argv = process.argv.slice(2);
const wantsHelp = argv.includes('--help') || argv.includes('-h') || argv.length === 0;
const livekit = readLivekitEnv();

if (!livekit && !wantsHelp) {
  const missing = missingLivekitEnv();
  console.error(`[interview-agent] Missing LiveKit credentials: ${missing.join(', ')}.`);
  console.error('[interview-agent] Add them to the repo-root .env.local (see .env.example), then run `npm run agent:dev` again.');
  console.error('[interview-agent] The worker also needs DEEPGRAM_API_KEY and OPENROUTER_API_KEY to run interview jobs.');
  process.exit(1);
}

const agentFile = fileURLToPath(new URL('./agent.ts', import.meta.url));

if (livekit && !wantsHelp) {
  console.log(`[interview-agent] Starting worker "${INTERVIEW_AGENT_NAME}" for ${livekit.url}`);
  if (missingProviderEnv().length > 0) {
    console.warn(`[interview-agent] Warning: ${missingProviderEnv().join(', ')} not set; jobs will end with a configuration error until these are added to .env.local.`);
  }
}

cli.runApp(
  new ServerOptions({
    agent: agentFile,
    agentName: INTERVIEW_AGENT_NAME,
    wsURL: livekit?.url ?? '',
    apiKey: livekit?.apiKey,
    apiSecret: livekit?.apiSecret,
  }),
);
