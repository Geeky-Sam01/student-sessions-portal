export const STUDENT_ACCESS_DAYS = 45;

export function todayInPortalTimezone(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function addDaysToIsoDate(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function studentAccessIsActive(accessUntil: unknown, today = todayInPortalTimezone()): boolean {
  const date = String(accessUntil ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && today <= date;
}

export function studentAccessDaysRemaining(accessUntil: unknown, today = todayInPortalTimezone()): number | null {
  const date = String(accessUntil ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || today > date) return null;
  return Math.floor((Date.parse(`${date}T00:00:00.000Z`) - Date.parse(`${today}T00:00:00.000Z`)) / 86_400_000);
}
