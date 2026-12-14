import crypto from 'node:crypto';

export function normalizeTextForDedup(rawText: string): string {
  return rawText
    .toLowerCase()
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripHostPrefix(hostname: string): string {
  let host = hostname.toLowerCase();
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of ['www.', 'm.', 'mobile.']) {
      if (host.startsWith(prefix)) {
        host = host.slice(prefix.length);
        changed = true;
      }
    }
  }
  return host;
}

export function normalizeUrlForDedup(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    u.hash = '';
    let host = u.hostname.toLowerCase();

    const strippedForYoutu = stripHostPrefix(host);
    if (strippedForYoutu === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0] || '';
      if (id) {
        return `youtube.com/watch?v=${id}`;
      }
    }

    host = stripHostPrefix(host);
    if (host === 'twitter.com') {
      host = 'x.com';
    }

    const dropKeys = ['s', 't', 'ref', 'ref_src', 'ref_url', 'fbclid', 'igshid', 'si'];
    for (const k of Array.from(u.searchParams.keys())) {
      if (k.startsWith('utm_') || dropKeys.includes(k.toLowerCase())) {
        u.searchParams.delete(k);
      }
    }
    const cleanPath = u.pathname.replace(/\/+$/, '');
    const qs = u.searchParams.toString();
    return `${host}${cleanPath}${qs ? `?${qs}` : ''}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function extractUrlsFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/https?:\/\/\S+/gi) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    const cleaned = raw.replace(/[)\].,;:!?]+$/, '');
    const canonical = normalizeUrlForDedup(cleaned);
    if (canonical && !seen.has(canonical)) {
      seen.add(canonical);
      out.push(canonical);
    }
  }
  return out;
}

export function tokenizeForDedup(normalizedText: string): string[] {
  if (!normalizedText) return [];
  return normalizedText.split(/\s+/).filter(Boolean);
}

export function textSimilarityPercent(aTokens: string[], bTokens: string[]): number {
  if (!aTokens.length || !bTokens.length) return 0;
  const aSet = new Set(aTokens);
  const bSet = new Set(bTokens);
  let intersection = 0;
  for (const token of aSet) {
    if (bSet.has(token)) intersection += 1;
  }
  const minSize = Math.min(aSet.size, bSet.size);
  if (!minSize) return 0;
  return Math.round((intersection / minSize) * 100);
}

export function isTextSimilar(aTokens: string[], bTokens: string[]): boolean {
  const minCount = Math.min(aTokens.length, bTokens.length);
  if (minCount < 5) return false;
  return textSimilarityPercent(aTokens, bTokens) >= 85;
}

export function isGenericAuthorFallback(normalizedText: string): boolean {
  if (!normalizedText) return false;
  const text = normalizedText.toLowerCase().trim();
  if (text.startsWith('postingan baru dari')) return true;
  if (text.startsWith('video tiktok baru dari')) return true;
  if (/^(postingan|video|foto).*baru dari @/.test(text)) return true;
  if (/^(postingan|video|foto)\b.*\bbaru dari\b/.test(text)) return true;
  return false;
}

export function mediaKeyForUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const host = stripHostPrefix(u.hostname.toLowerCase());
    const parts = u.pathname.split('/').filter(Boolean);
    if (host === 'i.ytimg.com' && parts[0] === 'vi' && parts[1]) {
      return `ytvi:${parts[1]}`;
    }
    if (host === 'pbs.twimg.com' && parts[0] === 'media' && parts[1]) {
      let id = parts[1];
      id = id.replace(/:.*$/, '');
      id = id.replace(/\.(jpg|jpeg|png|webp|gif)$/i, '');
      id = id.replace(/:.*$/, '');
      return `twimg:${id}`;
    }
    return normalizeUrlForDedup(trimmed).toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

export function computeMediaKeys(media?: Array<{ url?: string }> | null): string[] {
  if (!media || !media.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of media) {
    const url = entry?.url || '';
    if (!url) continue;
    const key = mediaKeyForUrl(url);
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

export function computeContentFingerprint(input: {
  text: string;
  url?: string;
  media?: Array<{ url?: string }> | null;
}): {
  textHash: string | null;
  titleHash: string | null;
  canonicalUrl: string | null;
  urlsInText: string[];
  mediaKeys: string[];
  normalizedText: string;
  tokens: string[];
} {
  const normalizedText = normalizeTextForDedup(input.text || '');
  const generic = isGenericAuthorFallback(normalizedText);
  const textHash =
    !generic && normalizedText.length >= 16
      ? crypto.createHash('sha256').update(normalizedText).digest('hex').slice(0, 24)
      : null;

  const firstLineRaw = (input.text || '').split('\n')[0] || '';
  const normalizedFirstLine = normalizeTextForDedup(firstLineRaw);
  const firstLineTokens = tokenizeForDedup(normalizedFirstLine);
  const titleHash =
    !generic && normalizedFirstLine.length >= 12 && firstLineTokens.length >= 3
      ? crypto.createHash('sha256').update(normalizedFirstLine).digest('hex').slice(0, 24)
      : null;

  const canonicalUrl = input.url ? normalizeUrlForDedup(input.url) || null : null;
  const urlsInText = extractUrlsFromText(input.text || '');
  const mediaKeys = computeMediaKeys(input.media);
  const tokens = tokenizeForDedup(normalizedText);

  return { textHash, titleHash, canonicalUrl, urlsInText, mediaKeys, normalizedText, tokens };
}