import crypto from 'node:crypto';

export function normalizeTextForDedup(rawText: string): string {
  return rawText
    .toLowerCase()
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeUrlForDedup(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const dropKeys = ['s', 't', 'ref', 'ref_src', 'ref_url', 'fbclid', 'igshid', 'si'];
    for (const k of Array.from(u.searchParams.keys())) {
      if (k.startsWith('utm_') || dropKeys.includes(k.toLowerCase())) {
        u.searchParams.delete(k);
      }
    }
    const cleanPath = u.pathname.replace(/\/+$/, '');
    const qs = u.searchParams.toString();
    return `${u.hostname.toLowerCase()}${cleanPath}${qs ? `?${qs}` : ''}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function computeContentFingerprint(input: { text: string; url?: string }): {
  textHash: string | null;
  canonicalUrl: string | null;
} {
  const normalizedText = normalizeTextForDedup(input.text);
  // Require at least 16 chars of normalized prose so ultra-short captions like "Mantap!" don't false-positive
  const textHash =
    normalizedText.length >= 16
      ? crypto.createHash('sha256').update(normalizedText).digest('hex').slice(0, 24)
      : null;

  const canonicalUrl = input.url ? normalizeUrlForDedup(input.url) || null : null;
  return { textHash, canonicalUrl };
}
