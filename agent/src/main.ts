// LiveKit agent worker entrypoint for the AI Interview feature.
// Run locally with: npm run agent:dev  (from the repo root)

import './bootstrap';

import { fileURLToPath } from 'node:url';
import { AgentServer, cli, initializeLogger, ServerOptions } from '@livekit/agents';
import { INTERVIEW_AGENT_NAME } from '../../lib/interview';
import { touchInterviewWorker } from '../../lib/interview-worker';
import {
  missingLivekitEnv,
  missingProviderEnv,
  readInterviewBuildId,
  readInterviewFlow,
  readLivekitEnv,
  readProviderConfig,
} from './config';
import { readInterviewTurnProfiles } from './turn-policy';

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
  const providers = readProviderConfig();
  console.log('[interview-agent] Starting worker', {
    name: INTERVIEW_AGENT_NAME,
    buildId: readInterviewBuildId(),
    entrypoint: argv[0],
    flow: readInterviewFlow(),
    model: providers?.openrouterModel,
    stt: providers?.deepgramSttModel,
    voice: providers?.deepgramTtsModel,
    speed: providers?.deepgramTtsSpeed,
    turnProfiles: readInterviewTurnProfiles(),
  });
  if (missingProviderEnv().length > 0) {
    console.warn(`[interview-agent] Warning: ${missingProviderEnv().join(', ')} not set; jobs will end with a configuration error until these are added to .env.local.`);
  }
}

if (livekit && !wantsHelp) {
  const production = argv[0] === 'start';
  const port = Number(process.env.INTERVIEW_WORKER_HEALTH_PORT || 8081);
  initializeLogger({ pretty: !production, level: production ? 'info' : 'debug' });
  const server = new AgentServer(new ServerOptions({
    agent: agentFile,
    agentName: INTERVIEW_AGENT_NAME,
    wsURL: livekit?.url ?? '',
    apiKey: livekit?.apiKey,
    apiSecret: livekit?.apiSecret,
    production,
    host: process.env.LIVEKIT_AGENT_DEPLOYMENT !== undefined ? '0.0.0.0' : '127.0.0.1',
    port,
  }));
  let heartbeat: NodeJS.Timeout | undefined;
  let shuttingDown = false;
  const writeHeartbeat = async () => {
    if (shuttingDown || missingProviderEnv().length) return;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) });
      if (response.ok && !shuttingDown) await touchInterviewWorker();
    } catch (error) {
      console.warn('[interview-agent] Could not refresh worker readiness:', error instanceof Error ? error.name : 'UnknownError');
    }
  };
  server.event.once('worker_registered', () => {
    if (shuttingDown) return;
    void writeHeartbeat();
    heartbeat = setInterval(() => { void writeHeartbeat(); }, 10_000);
  });
  const shutdown = async (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (heartbeat) clearInterval(heartbeat);
    console.log(`[interview-agent] ${signal} received; draining worker.`);
    try { await server.drain(); } catch (error) { console.error('[interview-agent] Worker drain failed:', error); }
    try { await server.close(); } finally { process.exit(0); }
  };
  process.once('SIGINT', () => { void shutdown('SIGINT'); });
  process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
  void server.run().catch((error) => {
    if (heartbeat) clearInterval(heartbeat);
    console.error('[interview-agent] Worker failed to start:', error);
    process.exitCode = 1;
  });
} else {
  cli.runApp(new ServerOptions({
    agent: agentFile,
    agentName: INTERVIEW_AGENT_NAME,
    wsURL: livekit?.url ?? '',
    apiKey: livekit?.apiKey,
    apiSecret: livekit?.apiSecret,
  }));
}
