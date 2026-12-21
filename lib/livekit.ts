// Server-only LiveKit configuration helpers. Never import from a client component.

export type LivekitConfig = {
  url: string;
  apiKey: string;
  apiSecret: string;
};

export function livekitConfig(): LivekitConfig | null {
  const url = process.env.LIVEKIT_URL?.trim();
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!url || !apiKey || !apiSecret) return null;
  return { url, apiKey, apiSecret };
}

export function livekitConfigured(): boolean {
  return Boolean(livekitConfig());
}
