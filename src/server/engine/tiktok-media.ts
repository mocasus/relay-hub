import { logger } from '../logger.js';

export const MAX_TIKTOK_VIDEO_BYTES = 50 * 1024 * 1024;
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CACHE_TTL_MS = 3 * 60 * 1000;
const CACHE_MAX_ENTRIES = 4;
const EMBED_CACHE_TTL_MS = 3 * 60 * 1000;
const EMBED_CACHE_MAX_AUTHORS = 16;
const CONNECT_TIMEOUT_MS = 12_000;
const STALL_TIMEOUT_MS = 18_000;
const MAX_TRANSFER_MS = 90_000;

export type ResolvedTikTokMedia =
  | {
      kind: 'video';
      buffer: Buffer;
      mimeType: string;
      filename: string;
      source: 'tiktok-embed' | 'tikwm-proxy' | 'tikwm-api';
    }
  | {
      kind: 'images';
      items: Array<{
        url: string;
        mimeType: string;
        filename: string;
      }>;
      source: 'tikwm-api';
    };

export interface TikTokStreamTarget {
  url: string;
  headers: Record<string, string>;
}

export interface ResolveTikTokOptions {
  fetchImpl?: typeof fetch;
  maxBytes?: number;
  bypassCache?: boolean;
}

interface CacheEntry {
  expiresAt: number;
  value: ResolvedTikTokMedia;
}

interface EmbedAuthorCacheEntry {
  expiresAt: number;
  cookies: string;
  videos: Map<string, string>;
}

const resolvedCache = new Map<string, CacheEntry>();
const embedAuthorCache = new Map<string, EmbedAuthorCacheEntry>();
const embedInFlight = new Map<string, Promise<EmbedAuthorCacheEntry | null>>();

export function clearTikTokMediaCache(): void {
  resolvedCache.clear();
  embedAuthorCache.clear();
  embedInFlight.clear();
}

export function invalidateTikTokAuthorEmbedCache(author: string): void {
  embedAuthorCache.delete(author.toLowerCase());
}

export function primeTikTokAuthorEmbedCache(
  author: string,
  cookies: string,
  videos: Map<string, string>
): void {
  if (!author || videos.size === 0) return;
  const key = author.toLowerCase();
  if (embedAuthorCache.size >= EMBED_CACHE_MAX_AUTHORS && !embedAuthorCache.has(key)) {
    const oldest = embedAuthorCache.keys().next().value;
    if (oldest) embedAuthorCache.delete(oldest);
  }
  embedAuthorCache.set(key, {
    expiresAt: Date.now() + EMBED_CACHE_TTL_MS,
    cookies,
    videos,
  });
}

function getCached(key: string): ResolvedTikTokMedia | null {
  const entry = resolvedCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    resolvedCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key: string, value: ResolvedTikTokMedia): void {
  if (resolvedCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = resolvedCache.keys().next().value;
    if (oldestKey) resolvedCache.delete(oldestKey);
  }
  resolvedCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

export function isTikTokVideoUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
      return parsed.pathname.length > 1;
    }
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
      return (
        /\/@[^/]+\/(video|photo)\/\d{15,22}/i.test(parsed.pathname) ||
        /^\/v\/\d{15,22}/i.test(parsed.pathname) ||
        /^\/t\/[A-Za-z0-9_-]+/i.test(parsed.pathname) ||
        /^\/embed\/v[23]\/\d{15,22}/i.test(parsed.pathname)
      );
    }
    return false;
  } catch {
    return false;
  }
}

export function extractTikTokVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const match =
      parsed.pathname.match(/\/(?:video|photo|v|embed\/v[23])\/(\d{15,22})/i) ??
      parsed.pathname.match(/\/(\d{15,22})(?:\.html)?$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function extractTikTokAuthorFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const match = parsed.pathname.match(/\/@([A-Za-z0-9._]{1,32})\//);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function isValidMp4Buffer(buf: Buffer): boolean {
  if (buf.length < 32) return false;
  return buf.subarray(0, 64).includes(Buffer.from('ftyp'));
}

async function readResponseWithLimit(
  res: Response,
  maxBytes: number,
  controller: AbortController
): Promise<Buffer | null> {
  const declaredLen = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return null;
  }

  if (!res.body) {
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > maxBytes) return null;
    return Buffer.from(arr);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let stallTimer: NodeJS.Timeout | null = null;
  const resetStall = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => controller.abort(new Error('stream stall')), STALL_TIMEOUT_MS);
  };

  try {
    resetStall();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetStall();
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
    reader.releaseLock();
  }

  if (total === 0) return null;
  return Buffer.concat(chunks, total);
}

async function downloadMp4Candidate(
  url: string,
  headers: Record<string, string>,
  maxBytes: number,
  fetchImpl: typeof fetch
): Promise<Buffer | null> {
  const controller = new AbortController();
  const connectTimer = setTimeout(
    () => controller.abort(new Error('connect timeout')),
    CONNECT_TIMEOUT_MS
  );
  const transferTimer = setTimeout(
    () => controller.abort(new Error('transfer timeout')),
    MAX_TRANSFER_MS
  );

  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': DEFAULT_UA, ...headers },
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(connectTimer);
    if (!res.ok) return null;

    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (ct && !ct.includes('video') && !ct.includes('octet-stream')) {
      return null;
    }

    const buf = await readResponseWithLimit(res, maxBytes, controller);
    if (!buf || !isValidMp4Buffer(buf)) return null;
    return buf;
  } catch {
    return null;
  } finally {
    clearTimeout(connectTimer);
    clearTimeout(transferTimer);
  }
}

interface TikWmApiResponse {
  code?: number;
  msg?: string;
  data?: {
    id?: string;
    play?: string;
    hdplay?: string;
    size?: number;
    hd_size?: number;
    images?: string[];
  };
}

function normalizeTikWmUrl(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return `https://www.tikwm.com${trimmed}`;
  return null;
}

interface TikWmMetadata {
  videoId: string | null;
  images: Array<{ url: string; mimeType: string; filename: string }>;
  playUrl: string | null;
  hdPlayUrl: string | null;
  size?: number;
  hdSize?: number;
}

async function fetchTikWmMetadata(
  tiktokUrl: string,
  fetchImpl: typeof fetch
): Promise<TikWmMetadata | null> {
  try {
    const res = await fetchImpl(
      `https://www.tikwm.com/api/?url=${encodeURIComponent(tiktokUrl)}&hd=1`,
      {
        headers: { 'User-Agent': DEFAULT_UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) return null;

    const json = (await res.json()) as TikWmApiResponse;
    if (json.code !== 0 || !json.data) return null;

    const data = json.data;
    const videoId = data.id || extractTikTokVideoId(tiktokUrl);
    const images = Array.isArray(data.images)
      ? data.images
          .map((imgUrl) => normalizeTikWmUrl(imgUrl))
          .filter((u): u is string => Boolean(u))
          .slice(0, 10)
          .map((imgUrl, idx) => ({
            url: imgUrl,
            mimeType: 'image/jpeg',
            filename: `tiktok-${videoId || Date.now()}-${idx + 1}.jpg`,
          }))
      : [];

    return {
      videoId,
      images,
      playUrl: normalizeTikWmUrl(data.play),
      hdPlayUrl: normalizeTikWmUrl(data.hdplay),
      size: data.size,
      hdSize: data.hd_size,
    };
  } catch {
    return null;
  }
}

async function loadAuthorEmbed(
  author: string,
  fetchImpl: typeof fetch,
  bypassCache = false
): Promise<EmbedAuthorCacheEntry | null> {
  const key = author.toLowerCase();
  if (!bypassCache) {
    const cached = embedAuthorCache.get(key);
    if (cached) {
      if (Date.now() <= cached.expiresAt) return cached;
      embedAuthorCache.delete(key);
    }
    const inflight = embedInFlight.get(key);
    if (inflight) return inflight;
  }

  const promise = (async (): Promise<EmbedAuthorCacheEntry | null> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await fetchImpl(`https://www.tiktok.com/embed/@${encodeURIComponent(author)}`, {
          headers: {
            'User-Agent': DEFAULT_UA,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
          },
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
          if (res.status >= 500 && attempt < 2) {
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            continue;
          }
          return null;
        }

        const getSetCookie = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
        const cookies =
          typeof getSetCookie === 'function'
            ? getSetCookie
                .call(res.headers)
                .map((c) => c.split(';')[0])
                .filter(Boolean)
                .join('; ')
            : '';

        const html = await res.text();
        const match = html.match(
          /<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/
        );
        if (!match) return null;

        const state = JSON.parse(match[1]) as {
          source?: {
            data?: Record<
              string,
              {
                videoList?: Array<{
                  id?: string;
                  playAddr?: string;
                }>;
              }
            >;
          };
        };

        const entry = Object.values(state.source?.data ?? {}).find((v) => Array.isArray(v?.videoList));
        const videos = new Map<string, string>();
        for (const item of entry?.videoList ?? []) {
          const id = String(item?.id ?? '').trim();
          const playAddr = item?.playAddr?.trim();
          if (id && playAddr && /^https?:\/\//i.test(playAddr)) {
            videos.set(id, playAddr);
          }
        }
        if (videos.size === 0) return null;

        const record: EmbedAuthorCacheEntry = {
          expiresAt: Date.now() + EMBED_CACHE_TTL_MS,
          cookies,
          videos,
        };
        if (!bypassCache) {
          primeTikTokAuthorEmbedCache(author, cookies, videos);
        }
        return record;
      } catch {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        return null;
      }
    }
    return null;
  })();

  if (!bypassCache) {
    embedInFlight.set(key, promise);
  }
  try {
    return await promise;
  } finally {
    if (embedInFlight.get(key) === promise) {
      embedInFlight.delete(key);
    }
  }
}

async function extractEmbedPlayTarget(
  author: string,
  videoId: string,
  fetchImpl: typeof fetch,
  bypassCache = false
): Promise<TikTokStreamTarget | null> {
  const entry = await loadAuthorEmbed(author, fetchImpl, bypassCache);
  const playAddr = entry?.videos.get(videoId);
  if (!playAddr) return null;
  return {
    url: playAddr,
    headers: {
      'User-Agent': DEFAULT_UA,
      Referer: 'https://www.tiktok.com/',
      ...(entry?.cookies ? { Cookie: entry.cookies } : {}),
    },
  };
}

export async function resolveTikTokMedia(
  tiktokUrl: string,
  opts?: ResolveTikTokOptions
): Promise<ResolvedTikTokMedia | null> {
  if (!isTikTokVideoUrl(tiktokUrl)) return null;

  const fetchImpl = opts?.fetchImpl ?? fetch;
  const maxBytes = opts?.maxBytes ?? MAX_TIKTOK_VIDEO_BYTES;
  const cacheKey = `${tiktokUrl}|${maxBytes}`;

  if (!opts?.bypassCache) {
    const cached = getCached(cacheKey);
    if (cached) return cached;
  }

  let videoId = extractTikTokVideoId(tiktokUrl);
  const author = extractTikTokAuthorFromUrl(tiktokUrl);
  const isExplicitPhoto = /\/photo\/\d{15,22}/i.test(tiktokUrl);

  // Strategy 1 (fastest, regional CDN): Official TikTok Embed playAddr (clean no-watermark MP4)
  if (!isExplicitPhoto && author && videoId) {
    const embedTarget = await extractEmbedPlayTarget(author, videoId, fetchImpl, opts?.bypassCache);
    if (embedTarget) {
      const buf = await downloadMp4Candidate(embedTarget.url, embedTarget.headers, maxBytes, fetchImpl);
      if (buf) {
        const result: ResolvedTikTokMedia = {
          kind: 'video',
          buffer: buf,
          mimeType: 'video/mp4',
          filename: `tiktok-${videoId}.mp4`,
          source: 'tiktok-embed',
        };
        if (!opts?.bypassCache) setCached(cacheKey, result);
        return result;
      }
    }
  }

  // Strategy 2: TikWM metadata (handles photo slideshows, short links, and older videos off embed)
  const meta = await fetchTikWmMetadata(tiktokUrl, fetchImpl);
  if (meta?.images && meta.images.length > 0) {
    const result: ResolvedTikTokMedia = { kind: 'images', items: meta.images, source: 'tikwm-api' };
    if (!opts?.bypassCache) setCached(cacheKey, result);
    return result;
  }
  if (!videoId && meta?.videoId) {
    videoId = meta.videoId;
  }

  // Strategy 3: TikWM direct proxy by video ID
  if (videoId && /^\d{15,22}$/.test(videoId) && (!meta?.size || meta.size <= maxBytes)) {
    const buf = await downloadMp4Candidate(
      `https://www.tikwm.com/video/media/play/${videoId}.mp4`,
      {},
      maxBytes,
      fetchImpl
    );
    if (buf) {
      const result: ResolvedTikTokMedia = {
        kind: 'video',
        buffer: buf,
        mimeType: 'video/mp4',
        filename: `tiktok-${videoId}.mp4`,
        source: 'tikwm-proxy',
      };
      if (!opts?.bypassCache) setCached(cacheKey, result);
      return result;
    }
  }

  // Strategy 4: TikWM API direct CDN URLs (play / hdplay)
  if (meta) {
    const fallbacks: Array<{ url: string; size?: number }> = [];
    if (meta.playUrl) fallbacks.push({ url: meta.playUrl, size: meta.size });
    if (meta.hdPlayUrl && meta.hdPlayUrl !== meta.playUrl) {
      fallbacks.push({ url: meta.hdPlayUrl, size: meta.hdSize });
    }
    for (const fb of fallbacks) {
      if (fb.size && fb.size > maxBytes) continue;
      const buf = await downloadMp4Candidate(fb.url, {}, maxBytes, fetchImpl);
      if (buf) {
        const result: ResolvedTikTokMedia = {
          kind: 'video',
          buffer: buf,
          mimeType: 'video/mp4',
          filename: `tiktok-${videoId || Date.now()}.mp4`,
          source: 'tikwm-api',
        };
        if (!opts?.bypassCache) setCached(cacheKey, result);
        return result;
      }
    }
  }

  logger.warn({ url: tiktokUrl }, 'TikTok video resolution failed across all strategies');
  return null;
}

export async function resolveTikTokStreamTarget(
  tiktokUrl: string,
  fetchImpl: typeof fetch = fetch,
  bypassCache = false
): Promise<TikTokStreamTarget | null> {
  if (!isTikTokVideoUrl(tiktokUrl)) return null;

  const videoId = extractTikTokVideoId(tiktokUrl);
  const author = extractTikTokAuthorFromUrl(tiktokUrl);

  // Primary: Official regional TikTok embed playAddr (cached per author, ~50-250ms TTFB)
  if (author && videoId) {
    const embedTarget = await extractEmbedPlayTarget(author, videoId, fetchImpl, bypassCache);
    if (embedTarget) return embedTarget;
  }

  // Fallback: TikWM metadata / direct proxy
  const meta = await fetchTikWmMetadata(tiktokUrl, fetchImpl);
  if (meta?.playUrl) {
    return { url: meta.playUrl, headers: { 'User-Agent': DEFAULT_UA } };
  }
  const fallbackId = meta?.videoId || videoId;
  if (fallbackId && /^\d{15,22}$/.test(fallbackId)) {
    return {
      url: `https://www.tikwm.com/video/media/play/${fallbackId}.mp4`,
      headers: { 'User-Agent': DEFAULT_UA },
    };
  }

  return null;
}
