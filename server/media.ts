import crypto from 'node:crypto';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export type DetectedImageFormat = {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  extension: 'jpg' | 'png' | 'webp';
};

/**
 * Validates actual file magic bytes (never trusts client Content-Type or filename extension).
 */
export function detectImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }

  return null;
}

export function validateImageUpload(buffer: Buffer | undefined): {
  ok: true;
  format: DetectedImageFormat;
} | {
  ok: false;
  error: string;
} {
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: 'Image file is empty.' };
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Image must be 5 MB or smaller.' };
  }
  const format = detectImageFormat(buffer);
  if (!format) {
    return { ok: false, error: 'Only valid JPEG, PNG, and WebP images are supported.' };
  }
  return { ok: true, format };
}

export function buildSafeMediaPath(
  scope: 'institutions' | 'users',
  ownerId: string,
  kind: 'logo' | 'banner' | 'avatar',
  extension: 'jpg' | 'png' | 'webp'
): string {
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'unknown';
  return `campus-ai/${scope}/${safeOwner}/${kind}-${crypto.randomUUID()}.${extension}`;
}

export function validateExternalImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 1000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isBlobStorageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export function isVercelBlobUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.endsWith('.blob.vercel-storage.com');
  } catch {
    return false;
  }
}
