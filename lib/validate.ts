import { redirect } from 'next/navigation';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Returns a normalized http(s) URL, null when empty, or false when invalid. */
export function cleanUrl(value: FormDataEntryValue | null): string | null | false {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return url.toString();
  } catch {
    return false;
  }
}

export function isoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? '').slice(0, 10);
}

export function fmtDate(value: unknown): string {
  const iso = isoDate(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return String(value ?? '');
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return iso;
  return `${match[3]} ${month} ${match[1]}`;
}

export function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; message?: string };
  return err?.code === '23505' || /UNIQUE constraint failed/i.test(err?.message ?? '');
}

/** Redirect back to a server-rendered page with a friendly message. */
export function fail(path: string, message: string): never {
  redirect(`${path}?err=${encodeURIComponent(message)}`);
}

export function succeed(path: string, message: string): never {
  redirect(`${path}?ok=${encodeURIComponent(message)}`);
}
