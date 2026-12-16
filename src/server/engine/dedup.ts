import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

type SharpFactory = (typeof import('sharp'))['default'];
let sharpLoader: Promise<SharpFactory | null> | null = null;

async function getSharp(): Promise<SharpFactory | null> {
  if (!sharpLoader) {
    sharpLoader = import('sharp')
      .then((mod) => mod.default)
      .catch(() => null);
  }
  return sharpLoader;
}

const DEDUP_STOPWORDS = new Set([
  // English filler
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'for', 'to', 'of', 'in', 'on', 'at', 'with', 'and', 'or', 'from', 'by',
  'this', 'that', 'these', 'those', 'it', 'its', 'as', 'now', 'here',
  'will', 'has', 'have', 'had', 'out', 'all', 'just', 'very', 'more',
  // Indonesian filler / casual social markers
  'yang', 'yg', 'di', 'ke', 'dari', 'ini', 'itu', 'dan', 'atau', 'untuk',
  'untk', 'buat', 'pada', 'dengan', 'dgn', 'ya', 'yaa', 'nih', 'nich',
  'dong', 'ges', 'gaes', 'guys', 'suka', 'mana', 'udah', 'sudah', 'akan',
  'nanti', 'aja', 'banget', 'bgt', 'yuk', 'yu', 'kuy', 'gak', 'ga', 'gk',
  'sih', 'kok', 'nya', 'kan', 'juga', 'bisa', 'jadi', 'ada', 'tapi', 'kalau',
  'kalo', 'bgt', 'terbaru', 'baru', 'hadir', 'available',
]);

export function stripHashtagsForDedup(rawText: string): string {
  if (!rawText) return '';
  const stripped = rawText.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '$1').trim();
  return stripped.length >= 3 ? stripped : rawText;
}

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

export function extractContentTokens(rawText: string): string[] {
  const noTags = stripHashtagsForDedup(rawText || '');
  const normalized = normalizeTextForDedup(noTags);
  return tokenizeForDedup(normalized).filter(
    (tok) => tok.length >= 2 && !DEDUP_STOPWORDS.has(tok)
  );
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

export function isContentSimilar(aContentTokens: string[], bContentTokens: string[]): boolean {
  const aSet = new Set(aContentTokens);
  const bSet = new Set(bContentTokens);
  const minSize = Math.min(aSet.size, bSet.size);
  if (minSize < 3) return false;
  let intersection = 0;
  for (const tok of aSet) {
    if (bSet.has(tok)) intersection += 1;
  }
  // Exact containment of all meaningful tokens when >= 3 distinct signal words (e.g. "new vexana skin survey")
  if (intersection === minSize && minSize >= 3) {
    return true;
  }
  // Strong overlap when >= 5 signal words (avoids false positives on unrelated hero patch notes)
  if (minSize >= 5 && Math.round((intersection / minSize) * 100) >= 82) {
    return true;
  }
  return false;
}

export function hasLeadingPhraseMatch(aRawText: string, bRawText: string, wordCount = 4): boolean {
  const aTokens = tokenizeForDedup(normalizeTextForDedup(stripHashtagsForDedup(aRawText)));
  const bTokens = tokenizeForDedup(normalizeTextForDedup(stripHashtagsForDedup(bRawText)));
  if (aTokens.length < wordCount || bTokens.length < wordCount) return false;
  const aLead = aTokens.slice(0, wordCount);
  const bLead = bTokens.slice(0, wordCount);
  for (let i = 0; i < wordCount; i += 1) {
    if (aLead[i] !== bLead[i]) return false;
  }
  // Require at least 3 meaningful non-stopword tokens in the leading headline phrase
  const signalCount = aLead.filter((t) => t.length >= 2 && !DEDUP_STOPWORDS.has(t)).length;
  return signalCount >= 3;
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

/**
 * Computes a 64-bit perceptual difference hash (dHash) of an image buffer using Sharp.
 * Survives JPEG recompression, resizing, and minor contrast changes across re-uploads.
 * Returns a 16-character lowercase hex string, or null if image is flat/unreadable.
 */
export async function computeImageDHash(inputBuffer: Buffer): Promise<string | null> {
  if (!inputBuffer || inputBuffer.byteLength < 64) return null;
  const sharpFn = await getSharp();
  if (!sharpFn) return null;

  try {
    const raw = await sharpFn(inputBuffer, { failOn: 'none' })
      .rotate()
      .greyscale()
      .resize(9, 8, { fit: 'fill' })
      .raw()
      .toBuffer();

    if (raw.length < 72) return null;

    let minVal = 255;
    let maxVal = 0;
    for (let i = 0; i < 72; i += 1) {
      if (raw[i] < minVal) minVal = raw[i];
      if (raw[i] > maxVal) maxVal = raw[i];
    }
    // Reject completely uniform/solid images so blank frames never false-match
    if (maxVal - minVal < 8) return null;

    let bits = 0n;
    for (let row = 0; row < 8; row += 1) {
      const rowOffset = row * 9;
      for (let col = 0; col < 8; col += 1) {
        bits <<= 1n;
        if (raw[rowOffset + col] > raw[rowOffset + col + 1]) {
          bits |= 1n;
        }
      }
    }

    const hex = bits.toString(16).padStart(16, '0');
    if (hex === '0000000000000000' || hex === 'ffffffffffffffff') return null;
    return hex;
  } catch {
    return null;
  }
}

export function dHashDistance(hexA: string, hexB: string): number {
  if (!/^[0-9a-f]{16}$/i.test(hexA) || !/^[0-9a-f]{16}$/i.test(hexB)) {
    return 64;
  }
  let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
  let dist = 0;
  while (xor > 0n) {
    dist += Number(xor & 1n);
    xor >>= 1n;
  }
  return dist;
}

export function areDHashesSimilar(hexA: string, hexB: string, maxDistance = 6): boolean {
  return dHashDistance(hexA, hexB) <= maxDistance;
}

const MAX_DHASH_DOWNLOAD_BYTES = 12 * 1024 * 1024;

export async function computeMediaDHashes(
  media?: Array<{ type?: string; url?: string; thumbnailUrl?: string }> | null,
  opts?: { fetchImpl?: typeof fetch; dataDir?: string; maxItems?: number }
): Promise<string[]> {
  if (!media || media.length === 0) return [];
  const sharpFn = await getSharp();
  if (!sharpFn) return [];

  const fetchImpl = opts?.fetchImpl ?? fetch;
  const maxItems = Math.max(1, Math.min(4, opts?.maxItems ?? 2));
  const candidateUrls: string[] = [];

  for (const item of media) {
    if (candidateUrls.length >= maxItems) break;
    if (item.type === 'image' && item.url) {
      candidateUrls.push(item.url);
    } else if ((item.type === 'video' || item.type === 'gif') && item.thumbnailUrl) {
      candidateUrls.push(item.thumbnailUrl);
    }
  }

  const hashes: string[] = [];
  for (const url of candidateUrls) {
    try {
      let buf: Buffer | null = null;
      const localMatch = opts?.dataDir
        ? url.match(/\/api\/uploads\/file\/([a-zA-Z0-9._-]+)(?:\?.*)?$/)
        : null;
      if (localMatch && opts?.dataDir) {
        const localPath = path.join(opts.dataDir, 'uploads', path.basename(localMatch[1]));
        if (fs.existsSync(localPath)) {
          const stat = fs.statSync(localPath);
          if (stat.size > 0 && stat.size <= MAX_DHASH_DOWNLOAD_BYTES) {
            buf = fs.readFileSync(localPath);
          }
        }
      } else if (/^https?:\/\//i.test(url)) {
        const res = await fetchImpl(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'image/*,*/*;q=0.8',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(8_000),
        });
        if (res.ok) {
          const len = Number(res.headers.get('content-length') ?? 0);
          if (len <= MAX_DHASH_DOWNLOAD_BYTES) {
            const arr = await res.arrayBuffer();
            if (arr.byteLength > 0 && arr.byteLength <= MAX_DHASH_DOWNLOAD_BYTES) {
              buf = Buffer.from(arr);
            }
          }
        }
      }

      if (buf) {
        const hash = await computeImageDHash(buf);
        if (hash && !hashes.includes(hash)) {
          hashes.push(hash);
        }
      }
    } catch {
      // Non-fatal: skip perceptual hash on network/decode error
    }
  }

  return hashes;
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
  contentTokens: string[];
} {
  const cleanRaw = stripHashtagsForDedup(input.text || '');
  const normalizedText = normalizeTextForDedup(cleanRaw);
  const generic = isGenericAuthorFallback(normalizedText);
  const textHash =
    !generic && normalizedText.length >= 16
      ? crypto.createHash('sha256').update(normalizedText).digest('hex').slice(0, 24)
      : null;

  const firstLineRaw = cleanRaw.split('\n')[0] || '';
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
  const contentTokens = extractContentTokens(input.text || '');

  return {
    textHash,
    titleHash,
    canonicalUrl,
    urlsInText,
    mediaKeys,
    normalizedText,
    tokens,
    contentTokens,
  };
}
