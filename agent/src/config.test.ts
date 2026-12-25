import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  DEFAULT_OPENROUTER_MODEL,
  providerLabels,
  readInterviewBuildId,
  readInterviewFlow,
  readProviderConfig,
} from './config';

const providerEnv = { OPENROUTER_API_KEY: 'fixture', DEEPGRAM_API_KEY: 'fixture' };
const root = fileURLToPath(new URL('../../', import.meta.url));

function runIsolated(script: string, cwd: string, env: NodeJS.ProcessEnv) {
  const result = spawnSync(process.execPath, [
    '--import', import.meta.resolve('tsx'), '--input-type=module', '--eval', script,
  ], {
    cwd,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('the worker owns checkpoint progression unless explicitly rolled back', () => {
  for (const value of [undefined, '', 'decision', 'unknown']) {
    assert.equal(readInterviewFlow({ INTERVIEW_TURN_FLOW: value }), 'decision');
  }
  assert.equal(readInterviewFlow({ INTERVIEW_TURN_FLOW: ' reference ' }), 'reference');
});

test('build identity is explicit and missing identity remains unknown', () => {
  assert.equal(readInterviewBuildId({}), 'unknown');
  assert.equal(readInterviewBuildId({ INTERVIEW_BUILD_ID: '  fixture-revision  ' }), 'fixture-revision');
});

test('the configured voice model and usage label share the override and fallback order', () => {
  const cases = [
    { overrides: {}, expected: DEFAULT_OPENROUTER_MODEL },
    { overrides: { OPENROUTER_MODEL: ' fixture/grader ' }, expected: 'fixture/grader' },
    { overrides: { OPENROUTER_MODEL: 'fixture/grader', INTERVIEW_OPENROUTER_MODEL: '  ' }, expected: 'fixture/grader' },
    { overrides: { OPENROUTER_MODEL: 'fixture/grader', INTERVIEW_OPENROUTER_MODEL: ' fixture/voice ' }, expected: 'fixture/voice' },
  ];
  for (const { overrides, expected } of cases) {
    const env = { ...providerEnv, ...overrides };
    assert.equal(readProviderConfig(env)?.openrouterModel, expected);
    assert.equal(providerLabels(env).llm, `openrouter:${expected}`);
  }
});

test('Juno uses the reference speed and custom voices keep the same speed parameter', () => {
  const defaults = readProviderConfig(providerEnv);
  assert.equal(defaults?.deepgramTtsModel, 'aura-2-juno-en');
  assert.equal(defaults?.deepgramTtsSpeed, 1.2);
  assert.equal(readProviderConfig({ ...providerEnv, DEEPGRAM_TTS_SPEED: '1.05' })?.deepgramTtsSpeed, 1.05);
  assert.equal(readProviderConfig({ ...providerEnv, DEEPGRAM_TTS_MODEL: 'aura-2-vesta-en' })?.deepgramTtsSpeed, 1.2);
  assert.equal(readProviderConfig({ ...providerEnv, DEEPGRAM_TTS_MODEL: 'aura-asteria-en' })?.deepgramTtsSpeed, undefined);
});

test('worker bootstrap uses process settings, then root .env.local, then root .env', (context) => {
  const temporaryDirectory = resolve(tmpdir());
  const fixture = mkdtempSync(join(temporaryDirectory, 'interview-runtime-'));
  assert.equal(dirname(fixture), temporaryDirectory);
  context.after(() => rmSync(fixture, { recursive: true, force: true }));

  const agent = join(fixture, 'agent');
  const modules = join(agent, 'node_modules');
  const bootstrap = join(agent, 'src', 'bootstrap.ts');
  mkdirSync(dirname(bootstrap), { recursive: true });
  mkdirSync(modules);
  copyFileSync(new URL('./bootstrap.ts', import.meta.url), bootstrap);
  writeFileSync(join(agent, 'package.json'), '{"type":"module"}');
  cpSync(join(root, 'agent', 'node_modules', 'dotenv'), join(modules, 'dotenv'), { recursive: true });
  writeFileSync(join(fixture, '.env.local'), 'INTERVIEW_OPENROUTER_MODEL=fixture/local\nDEEPGRAM_TTS_SPEED=1.05\n');
  writeFileSync(join(fixture, '.env'), 'INTERVIEW_OPENROUTER_MODEL=fixture/base\nDEEPGRAM_TTS_SPEED=1.0\nDEEPGRAM_STT_MODEL=fixture/base\n');

  const effective = runIsolated(`
    await import(${JSON.stringify(pathToFileURL(bootstrap).href)});
    console.log(JSON.stringify({
      model: process.env.INTERVIEW_OPENROUTER_MODEL,
      speed: process.env.DEEPGRAM_TTS_SPEED,
      stt: process.env.DEEPGRAM_STT_MODEL,
      cwd: process.cwd(),
    }));
  `, agent, { INTERVIEW_OPENROUTER_MODEL: 'fixture/process' });

  assert.deepEqual(effective, {
    model: 'fixture/process', speed: '1.05', stt: 'fixture/base', cwd: fixture,
  });
});

test('the grader request uses its existing model even when the voice worker chooses another', () => {
  const grader = pathToFileURL(join(root, 'lib', 'interview-grader.ts')).href;
  const effective = runIsolated(`
    let requestModel;
    globalThis.fetch = async (_url, options) => {
      requestModel = JSON.parse(options.body).model;
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        overallScore: 50, verdict: 'mixed', summary: 'Fixture',
        dimensions: [{ name: 'Communication', score: 50, feedback: 'Fixture' }],
        strengths: [], improvements: [], nextSteps: [],
      }) } }] });
    };
    const module = await import(${JSON.stringify(grader)});
    const grade = await (module.gradeInterviewTranscript ?? module.default.gradeInterviewTranscript)({
      level: 'beginner', messages: [{role: 'user', text: 'Synthetic answer.'}],
    });
    console.log(JSON.stringify({ requestModel, gradeModel: grade.model }));
  `, root, { ...providerEnv, OPENROUTER_MODEL: 'fixture/grader', INTERVIEW_OPENROUTER_MODEL: 'fixture/voice' });
  assert.deepEqual(effective, { requestModel: 'fixture/grader', gradeModel: 'fixture/grader' });
});
