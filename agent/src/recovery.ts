/** Return false when queued persistence fails or does not finish within the deadline. */
export async function waitForPersistence(work: Promise<unknown>, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.then(() => true, () => false),
      new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function checkpointPersistenceFailed(previous: boolean, result: string): boolean {
  if (result === 'failed') return true;
  if (result === 'saved') return false;
  return previous;
}

export function finalizationMessage(confirmed: boolean): string {
  return confirmed
    ? "Connection problem - this attempt doesn't count toward your weekly limit."
    : 'The interview ended, but the attempt result is not yet confirmed. Check Recent attempts later.';
}
