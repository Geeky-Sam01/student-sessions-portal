export const BASIC_TRACK_TOTAL = 8;
export const ADVANCE_TRACK_TOTAL = 3;

export const TRACK_KEYS = ['basic', 'advance'] as const;
export type TrackKey = (typeof TRACK_KEYS)[number];

export function isTrackKey(value: unknown): value is TrackKey {
  return typeof value === 'string' && (TRACK_KEYS as readonly string[]).includes(value);
}

export function normalizeTrack(value: unknown): TrackKey {
  return value === 'advance' ? 'advance' : 'basic';
}

export function trackLabel(value: unknown): string {
  return normalizeTrack(value) === 'advance' ? 'Advance' : 'Core';
}

export function trackTotal(value: unknown): number {
  return normalizeTrack(value) === 'advance' ? ADVANCE_TRACK_TOTAL : BASIC_TRACK_TOTAL;
}
