/**
 * Shared avatar/image URL validator usable on both server and client.
 * Explicitly permits only raster data URLs (PNG/JPEG/WebP) up to 350 KB
 * or HTTPS URLs. Blocks SVG, javascript:, and arbitrary data: payloads.
 */
export const MAX_AVATAR_DATA_URL_LENGTH = 350_000;

export function isSafeAvatarUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;

  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed.length <= MAX_AVATAR_DATA_URL_LENGTH;
  }

  if (trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeAvatarUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return isSafeAvatarUrl(trimmed) ? trimmed : '';
}
