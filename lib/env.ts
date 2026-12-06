export function authSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error(
      'AUTH_SECRET is missing or too short. Set it to a random string of at least 32 characters (e.g. openssl rand -base64 32).',
    );
  }
  return new TextEncoder().encode(secret);
}
