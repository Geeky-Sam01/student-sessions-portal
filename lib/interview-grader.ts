// Server-only interview grader: sends a finished attempt's transcript to OpenRouter and
// normalizes the JSON rubric returned by the model. Admin-triggered only.

import {
  interviewLevelLabel,
  normalizeInterviewLevel,
  type InterviewGrade,
  type InterviewGradeDimension,
  type InterviewGradeVerdict,
} from '@/lib/interview';

const DEFAULT_OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_OPENROUTER_MODEL = 'deepseek/deepseek-v4.1-flash-1214';

export type GradeTranscriptMessage = {
  role: string;
  text: string;
};

export type GradeInterviewInput = {
  level: string;
  messages: GradeTranscriptMessage[];
};

export type GradeInterviewResult = {
  grade: InterviewGrade;
};

export class InterviewGradeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InterviewGradeError';
  }
}

function verdictLabel(value: unknown): InterviewGradeVerdict {
  const raw = String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (raw === 'strong_yes' || raw === 'strong_hire') return 'strong_yes';
  if (raw === 'yes' || raw === 'hire' || raw === 'pass') return 'yes';
  if (raw === 'no' || raw === 'no_hire' || raw === 'reject') return 'no';
  return 'mixed';
}

function clampScore(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

function stringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

function normalizeDimensions(value: unknown): InterviewGradeDimension[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const record = (item ?? {}) as Record<string, unknown>;
      const name = String(record.name ?? '').trim();
      if (!name) return null;
      return {
        name: name.slice(0, 80),
        score: clampScore(record.score),
        feedback: String(record.feedback ?? '').trim().slice(0, 600),
      };
    })
    .filter((item): item is InterviewGradeDimension => Boolean(item))
    .slice(0, 8);
}

function parseGradeJson(raw: string, model: string): InterviewGrade {
  let text = raw.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new InterviewGradeError('The grader returned an unreadable response. Try again.');
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new InterviewGradeError('The grader returned invalid JSON. Try again.');
  }
  const dimensions = normalizeDimensions(parsed.dimensions);
  const overallScore = clampScore(parsed.overallScore ?? parsed.overall_score);
  const summary = String(parsed.summary ?? '').trim();
  if (!summary && dimensions.length === 0) {
    throw new InterviewGradeError('The grader returned an empty evaluation. Try again.');
  }
  return {
    overallScore,
    verdict: verdictLabel(parsed.verdict ?? parsed.recommendation),
    summary: summary.slice(0, 1200),
    dimensions,
    strengths: stringList(parsed.strengths, 6),
    improvements: stringList(parsed.improvements, 6),
    nextSteps: stringList(parsed.nextSteps ?? parsed.next_steps, 6),
    gradedAt: Date.now(),
    model,
  };
}

function buildTranscript(messages: GradeTranscriptMessage[]): string {
  const lines: string[] = [];
  let total = 0;
  for (const message of messages) {
    const role = message.role === 'user' ? 'Student' : message.role === 'assistant' ? 'Interviewer' : message.role;
    const text = String(message.text ?? '').trim();
    if (!text) continue;
    lines.push(`${role}: ${text}`);
    total += text.length;
    if (total > 45_000) {
      lines.push('[Transcript truncated for length]');
      break;
    }
  }
  return lines.join('\n\n');
}

export async function gradeInterviewTranscript(input: GradeInterviewInput): Promise<InterviewGrade> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new InterviewGradeError('OPENROUTER_API_KEY is not configured on this server.');
  }
  const baseUrl = (process.env.OPENROUTER_BASE_URL?.trim() || DEFAULT_OPENROUTER_BASE_URL).replace(/\/$/, '');
  const model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
  const level = normalizeInterviewLevel(input.level);
  const transcript = buildTranscript(input.messages);
  if (!transcript) {
    throw new InterviewGradeError('This attempt has no transcript to grade.');
  }

  const systemPrompt = [
    'You are an expert interview evaluator. Evaluate the STUDENT in the transcript of an AI mock interview.',
    `The interview level is: ${interviewLevelLabel(level)}.`,
    'Judge only what the student actually said; do not invent details. Be specific, fair and constructive.',
    'Return ONLY a JSON object (no markdown, no prose) with exactly these keys:',
    '{',
    '  "overallScore": number 0-100,',
    '  "verdict": "strong_yes" | "yes" | "mixed" | "no",',
    '  "summary": string (2-4 sentences),',
    '  "dimensions": [{ "name": string, "score": number 0-100, "feedback": string }],',
    '  "strengths": string[],',
    '  "improvements": string[],',
    '  "nextSteps": string[]',
    '}',
    'Use 4-5 dimensions such as Communication, Technical depth, Problem solving, Structure and clarity, and Role motivation.',
    'Make strengths, improvements and nextSteps actionable and grounded in the transcript.',
  ].join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 1400,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Transcript:\n\n${transcript}` },
        ],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') {
      throw new InterviewGradeError('The grader timed out. Try again.');
    }
    throw new InterviewGradeError('Could not reach the grader provider. Try again.');
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new InterviewGradeError('The grader provider rejected the API key.');
    }
    if (response.status === 429) {
      throw new InterviewGradeError('The grader provider is rate-limited right now. Try again shortly.');
    }
    throw new InterviewGradeError(`The grader provider returned HTTP ${response.status}.`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new InterviewGradeError('The grader provider returned an unreadable response.');
  }
  const content = (body as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
  const raw = typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => String((part as { text?: unknown })?.text ?? '')).join('')
      : '';
  if (!raw.trim()) {
    throw new InterviewGradeError('The grader returned an empty response. Try again.');
  }
  return parseGradeJson(raw, model);
}
