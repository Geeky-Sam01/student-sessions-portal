export const learningLevels = ['Beginner', 'Intermediate', 'Advanced'] as const;

export function validateLearningProfile(form: FormData) {
  const raw = [form.get('level'), form.get('goals'), form.get('topics')];
  if (raw.some((value) => value !== null && typeof value !== 'string')) {
    return { ok: false as const, error: 'Enter text for your learning profile.' };
  }
  const [level, goals, topics] = raw.map((value) => String(value ?? '').trim());
  if (level && !learningLevels.some((item) => item === level)) {
    return { ok: false as const, error: 'Choose a valid skill level.' };
  }
  if (goals.length > 1000 || topics.length > 1000) {
    return { ok: false as const, error: 'Goals and topics must each be 1,000 characters or fewer.' };
  }
  return { ok: true as const, profile: { level, goals, topics } };
}
