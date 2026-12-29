import 'tsx/esm';
import { fileURLToPath } from 'node:url';
import { cli, ServerOptions } from '@livekit/agents';
const agent = fileURLToPath(new URL('./interview-sim.ts', import.meta.url));
cli.runApp(new ServerOptions({ agent }));
