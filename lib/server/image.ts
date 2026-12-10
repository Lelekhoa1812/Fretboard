const MAX_IMAGE_CHARS = 180_000;
const IMAGE_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

type Part = { type?: string; url?: unknown };

/** True when a message's file parts are acceptable: at most one, a small image data URL. */
export function imagesAllowed(parts: Part[]): boolean {
  const files = parts.filter((p) => p.type === 'file');
  return files.length <= 1 && files.every((f) => typeof f.url === 'string' && f.url.length <= MAX_IMAGE_CHARS && IMAGE_URL.test(f.url));
}

/** Older turns do not resend their photos: the coach already read them and they cost tokens. */
export function dropOldImages<T extends { parts: Part[] }>(messages: T[]): void {
  for (const m of messages.slice(0, -1)) m.parts = m.parts.filter((p) => p.type !== 'file');
}
