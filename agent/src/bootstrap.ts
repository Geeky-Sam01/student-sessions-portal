// Side-effect bootstrap: load the repo-root env files and switch cwd to the repo root.
// Imported FIRST by both the worker entrypoint and the job agent module so that:
// - `.env.local` (LiveKit / Deepgram / OpenRouter keys + DATABASE_URL) is available,
// - the shared `lib/db.ts` adapter resolves `file:./data/student-portal.db` from the repo root
//   even though `npm --prefix agent run dev` starts with cwd `agent/`.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(here, '..', '..');

let bootstrapped = false;

export function bootstrapEnv(): string {
  if (bootstrapped) return REPO_ROOT;
  bootstrapped = true;

  for (const name of ['.env.local', '.env']) {
    const file = path.join(REPO_ROOT, name);
    if (!fs.existsSync(file)) continue;
    try {
      // Never override variables already present in the process environment.
      dotenv.config({ path: file, override: false, quiet: true });
    } catch (error) {
      console.warn(`[interview-agent] Could not load ${name}:`, error instanceof Error ? error.message : error);
    }
  }

  try {
    if (process.cwd() !== REPO_ROOT) process.chdir(REPO_ROOT);
  } catch (error) {
    console.warn('[interview-agent] Could not switch cwd to the repo root:', error instanceof Error ? error.message : error);
  }

  return REPO_ROOT;
}

bootstrapEnv();
