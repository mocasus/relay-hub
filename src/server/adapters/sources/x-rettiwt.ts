import { Rettiwt, TwitterError, type IErrorHandler, type IRettiwtConfig } from 'rettiwt-api';
import { decodeHtmlEntities } from '../../../shared/html-entities.js';
import type { MediaAttachment, NormalizedPost, SourceRecord, XSourceConfig } from '../../../shared/types.js';
import type { SourceAdapter, SourceAdapterContext } from './types.js';

const TRANSIENT_X_ERROR_PATTERN =
  /\b(econnreset|etimedout|enotfound|eai_again|econnrefused|epipe|ehostunreach|enetunreach|socket hang up|fetch failed|network error|timeout of|aborted|unknown error|502|503|504)\b/i;

function extractRawXErrorMessage(err: unknown): string {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err instanceof Error) {
    const cause = (err as Error & { cause?: unknown }).cause;
    const causeCode =
      cause && typeof cause === 'object' && 'code' in cause && typeof (cause as { code?: unknown }).code === 'string'
        ? (cause as { code: string }).code
        : '';
    const causeMsg =
      cause instanceof Error && cause.message && cause.message !== err.message ? cause.message : '';
    const suffix = causeCode && !err.message.includes(causeCode)
      ? ` (${causeCode})`
      : causeMsg && !err.message.includes(causeMsg)
        ? ` (${causeMsg})`
        : '';
    return `${err.message || 'Unknown error'}${suffix}`;
  }
  return String(err);
}

export function isTransientXNetworkError(err: unknown): boolean {
  const msg = extractRawXErrorMessage(err);
  if (TRANSIENT_X_ERROR_PATTERN.test(msg)) return true;
  if (err && typeof err === 'object' && 'status' in err) {
    const status = Number((err as { status?: unknown }).status);
    if (status === 502 || status === 503 || status === 504) return true;
  }
  return false;
}

export function formatXErrorMessage(err: unknown): string {
  const raw = extractRawXErrorMessage(err);
  if (isTransientXNetworkError(err)) {
    return `Koneksi ke x.com terputus sementara (${raw}). Akan dicoba ulang otomatis.`;
  }
  return raw;
}

export async function withXRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts?: { maxAttempts?: number; baseDelayMs?: number }
): Promise<T> {
  const maxAttempts = Math.max(1, opts?.maxAttempts ?? 3);
  const baseDelayMs = Math.max(0, opts?.baseDelayMs ?? 1200);
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const shouldRetry = attempt + 1 < maxAttempts && isTransientXNetworkError(err);
      if (!shouldRetry) {
        throw err;
      }
      if (baseDelayMs > 0) {
        const delay = baseDelayMs * (attempt + 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}

const preservingRettiwtErrorHandler: IErrorHandler = {
  handle(error: unknown): void {
    if (error && typeof error === 'object' && 'isAxiosError' in error && (error as { isAxiosError?: unknown }).isAxiosError) {
      throw new TwitterError(error as never);
    }
    if (error instanceof Error) {
      throw new Error(extractRawXErrorMessage(error));
    }
    throw new Error(extractRawXErrorMessage(error));
  },
};

export function createRettiwtClient(
  apiKey?: string,
  opts?: { useFetchAdapter?: boolean; proxyUrl?: string; fetchImpl?: typeof fetch }
): Rettiwt {
  const proxyUrl = (opts?.proxyUrl ?? process.env.X_PROXY_URL ?? '').trim() || undefined;
  const fetchFn = opts?.fetchImpl ?? (opts?.useFetchAdapter ? globalThis.fetch : undefined);
  const config: IRettiwtConfig = {
    ...(apiKey ? { apiKey } : {}),
    timeout: 20_000,
    maxRetries: 2,
    errorHandler: preservingRettiwtErrorHandler,
    ...(proxyUrl ? { proxy: proxyUrl } : {}),
    ...(!proxyUrl && fetchFn ? { fetch: fetchFn } : {}),
  };
  return new Rettiwt(config);
}

export interface RawRettiwtMedia {
  type?: string;
  url?: string;
  videos?: Array<{
    bitrate?: number;
    contentType?: string;
    url?: string;
  }>;
}

export interface RawRettiwtTweet {
  id: string;
  createdAt?: string;
  fullText?: string;
  text?: string;
  replyTo?: string | null;
  retweetedTweet?: {
    fullText?: string;
    text?: string;
  } | null | boolean;
  quoted?: {
    fullText?: string;
    text?: string;
    tweetBy?: { userName?: string };
  } | null;
  tweetBy?: {
    userName?: string;
    fullName?: string;
  };
  media?: RawRettiwtMedia[];
}

export function buildRettiwtApiKey(authToken: string, ct0: string, twid?: string): string | undefined {
  const token = authToken.trim().replace(/^["']|["']$/g, '').replace(/[;\s]/g, '');
  const csrf = ct0.trim().replace(/^["']|["']$/g, '').replace(/[;\s]/g, '');
  if (!token || !csrf) return undefined;
  const digits = twid?.match(/\d+/)?.[0] ?? '0';
  // No spaces after semicolons: rettiwt-api parses split(';') without trimming cookie names
  // and requires `twid=u%3D<digits>;` for AuthService.getUserId validation
  return Buffer.from(`auth_token=${token};ct0=${csrf};twid=u%3D${digits};`, 'utf8').toString('base64');
}

export function cleanUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').replace(/^https?:\/\/(x|twitter)\.com\//i, '').split(/[/?#]/)[0] ?? '';
}

function pickOptimalVideoUrl(videos?: RawRettiwtMedia['videos']): string | null {
  if (!videos || videos.length === 0) return null;
  const mp4s = videos.filter((v) => v.url && (!v.contentType || v.contentType.includes('mp4')));
  if (mp4s.length === 0) return null;

  // Prefer <= 2.5 Mbps MP4 so WhatsApp Channels accept the payload without size rejection
  const sorted = [...mp4s].sort((a, b) => (a.bitrate ?? 0) - (b.bitrate ?? 0));
  const underCap = sorted.filter((v) => (v.bitrate ?? 0) <= 2_500_000);
  const picked = underCap.at(-1) ?? sorted.at(-1);
  return picked?.url ?? null;
}

export function extractRettiwtMedia(mediaList?: RawRettiwtMedia[]): MediaAttachment[] {
  if (!mediaList || mediaList.length === 0) return [];
  const results: MediaAttachment[] = [];

  for (const item of mediaList) {
    const typeLower = (item.type ?? '').toLowerCase();
    if (typeLower === 'video' || typeLower === 'animated_gif') {
      const videoUrl = pickOptimalVideoUrl(item.videos) ?? item.url;
      if (videoUrl) {
        results.push({
          type: typeLower === 'animated_gif' ? 'gif' : 'video',
          url: videoUrl,
          mimeType: 'video/mp4',
          filename: 'video.mp4',
        });
      }
      continue;
    }

    if (item.url) {
      results.push({
        type: 'image',
        url: item.url,
        mimeType: 'image/jpeg',
        filename: 'image.jpg',
      });
    }
  }

  return results;
}

export function normalizeRettiwtTweet(
  tweet: RawRettiwtTweet,
  fallbackUsername: string
): NormalizedPost {
  const handle = tweet.tweetBy?.userName || fallbackUsername;
  const name = decodeHtmlEntities(tweet.tweetBy?.fullName || handle);
  const media = extractRettiwtMedia(tweet.media);

  const rawText = decodeHtmlEntities((tweet.fullText ?? tweet.text ?? '').trim());
  const rtFull =
    tweet.retweetedTweet && typeof tweet.retweetedTweet === 'object'
      ? decodeHtmlEntities((tweet.retweetedTweet.fullText ?? tweet.retweetedTweet.text ?? '').trim())
      : '';
  let text = rtFull && /^RT\s+@/i.test(rawText) ? rtFull : rawText;
  if (media.length > 0) {
    text = text.replace(/\s*https:\/\/t\.co\/[A-Za-z0-9]+$/g, '').trim();
  }

  const parsedDate = tweet.createdAt ? new Date(tweet.createdAt) : new Date();
  const publishedAt = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString();

  const quotedText = tweet.quoted?.fullText ?? tweet.quoted?.text;

  return {
    externalId: String(tweet.id),
    sourceType: 'x',
    authorHandle: handle,
    authorName: name,
    text,
    url: `https://x.com/${handle}/status/${tweet.id}`,
    publishedAt,
    media,
    metadata: {
      isReply: Boolean(tweet.replyTo),
      isRepost: Boolean(tweet.retweetedTweet),
      isQuote: Boolean(tweet.quoted),
      quotedText: quotedText ? decodeHtmlEntities(quotedText.trim()) : undefined,
      replyToId: tweet.replyTo ? String(tweet.replyTo) : undefined,
    },
  };
}

export const xRettiwtAdapter: SourceAdapter = {
  type: 'x',
  label: 'X (Twitter) Account',

  validateConfig(config) {
    const username = cleanUsername(String(config.username ?? ''));
    if (!username || !/^[A-Za-z0-9_]{1,30}$/.test(username)) {
      throw new Error('Username X tidak valid. Contoh: elonmusk atau @elonmusk');
    }
  },

  async fetchLatest(source: SourceRecord, ctx: SourceAdapterContext): Promise<NormalizedPost[]> {
    const cfg = source.config as XSourceConfig;
    const username = cleanUsername(cfg.username);
    if (!username) {
      throw new Error(`Source ${source.name} tidak memiliki username X`);
    }

    const apiKey = buildRettiwtApiKey(ctx.settings.xAuthToken, ctx.settings.xCt0, ctx.settings.xTwid);
    const proxyUrl = ctx.settings.xProxyUrl?.trim() || undefined;
    const fetchImpl = ctx.fetchImpl;

    try {
      let userId = cfg.userId;
      if (!userId) {
        const details = await withXRetry((attempt) =>
          createRettiwtClient(apiKey, {
            useFetchAdapter: attempt > 0 || Boolean(fetchImpl),
            proxyUrl,
            fetchImpl,
          }).user.details(username)
        );
        if (!details?.id) {
          throw new Error(`Akun X @${username} tidak ditemukan atau tidak bisa diakses`);
        }
        userId = String(details.id);
        ctx.updateSourceConfig({ username, userId });
      }

      const timeline = await withXRetry((attempt) =>
        createRettiwtClient(apiKey, {
          useFetchAdapter: attempt > 0 || Boolean(fetchImpl),
          proxyUrl,
          fetchImpl,
        }).user.timeline(userId, 20)
      );
      const list = (timeline?.list ?? []) as unknown as RawRettiwtTweet[];

      if (list.length === 0 && !apiKey) {
        throw new Error(
          `X membatasi timeline @${username} pada Guest Mode (0 post). Pasang Cookie X di Settings (1x paste) agar postingan terbaru bisa terbaca.`
        );
      }

      return list
        .filter((t) => Boolean(t?.id))
        .map((t) => normalizeRettiwtTweet(t, username))
        .sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
    } catch (err) {
      if (isTransientXNetworkError(err)) {
        throw new Error(formatXErrorMessage(err));
      }
      throw err;
    }
  },
};
