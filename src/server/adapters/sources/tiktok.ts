import type {
  MediaAttachment,
  NormalizedPost,
  SourceRecord,
  TikTokSourceConfig,
} from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';
import { parseRssFeedXml } from './rss.js';
import {
  extractTikTokVideoId,
  isTikTokVideoUrl,
  primeTikTokAuthorEmbedCache,
} from '../../engine/tiktok-media.js';

function formatFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
  const causeDetail = cause?.code || cause?.message;
  return causeDetail ? `${err.message} (${causeDetail})` : err.message;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  opts?: { attempts?: number; baseDelayMs?: number }
): Promise<Response> {
  const attempts = opts?.attempts ?? 3;
  const baseDelayMs = opts?.baseDelayMs ?? 450;
  let lastErr: unknown;

  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, init);
      if (res.status >= 500 && i < attempts - 1) {
        await new Promise((r) => setTimeout(r, baseDelayMs * (i + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, baseDelayMs * (i + 1)));
      }
    }
  }
  throw lastErr;
}

export function cleanTikTokUsername(raw: string): string {
  return (
    raw
      .trim()
      .replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, '')
      .replace(/^@+/, '')
      .split(/[/?#]/)[0] ?? ''
  );
}

async function fetchViaRssBridge(feedUrl: string, username: string): Promise<NormalizedPost[]> {
  const res = await fetch(feedUrl, {
    headers: { 'User-Agent': 'RelayHub/2.0 (+https://github.com/mocasus/relay-hub)' },
    signal: AbortSignal.timeout(18_000),
  });
  if (!res.ok) throw new Error(`Bridge HTTP ${res.status}`);
  const xml = await res.text();
  return parseRssFeedXml(xml, `@${username}`).map((post) => {
    const hasVideo = post.media.some((m) => m.type === 'video' || m.type === 'gif');
    let media = post.media;
    if (!hasVideo && isTikTokVideoUrl(post.url)) {
      const videoId = extractTikTokVideoId(post.url) || post.externalId;
      const firstImage = post.media.find((m) => m.type === 'image');
      media = [
        {
          type: 'video',
          url: post.url,
          mimeType: 'video/mp4',
          filename: `tiktok-${videoId}.mp4`,
          ...(firstImage?.url ? { thumbnailUrl: firstImage.url } : {}),
        },
      ];
    }
    return {
      ...post,
      sourceType: 'tiktok',
      authorHandle: username,
      media,
    };
  });
}

function decodeTikTokSnowflakeIso(id: string): string {
  try {
    if (/^\d{15,22}$/.test(id)) {
      const unixSec = Number(BigInt(id) >> 32n);
      if (unixSec > 1_450_000_000 && unixSec < 4_102_444_800) {
        return new Date(unixSec * 1000).toISOString();
      }
    }
  } catch {
    // Fallback to current timestamp
  }
  return new Date().toISOString();
}

async function fetchViaOfficialEmbed(username: string): Promise<NormalizedPost[]> {
  const res = await fetchWithRetry(
    `https://www.tiktok.com/embed/@${encodeURIComponent(username)}`,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!res.ok) throw new Error(`TikTok Embed HTTP ${res.status}`);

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
  if (!match) return [];

  const state = JSON.parse(match[1]) as {
    source?: {
      data?: Record<
        string,
        {
          userInfo?: { uniqueId?: string; nickname?: string };
          videoList?: Array<{
            id?: string;
            desc?: string;
            coverUrl?: string;
            originCoverUrl?: string;
            playAddr?: string;
            authorUniqueId?: string;
            createTime?: number;
          }>;
        }
      >;
    };
  };

  const entry = Object.values(state.source?.data ?? {}).find((v) => Array.isArray(v?.videoList));
  if (!entry?.videoList?.length) return [];

  const handle = entry.userInfo?.uniqueId || username;
  const authorName = entry.userInfo?.nickname || `@${handle}`;

  // Prime video stream cache so Preview playback & immediate publishing need zero extra embed request
  const playMap = new Map<string, string>();
  for (const item of entry.videoList) {
    const id = String(item?.id ?? '').trim();
    const playAddr = item?.playAddr?.trim();
    if (id && playAddr && /^https?:\/\//i.test(playAddr)) {
      playMap.set(id, playAddr);
    }
  }
  if (playMap.size > 0) {
    primeTikTokAuthorEmbedCache(handle, cookies, playMap);
    if (handle.toLowerCase() !== username.toLowerCase()) {
      primeTikTokAuthorEmbedCache(username, cookies, playMap);
    }
  }

  return entry.videoList
    .filter((item): item is NonNullable<typeof item> & { id: string } => Boolean(item?.id))
    .map((item): NormalizedPost => {
      const id = String(item.id);
      const author = item.authorUniqueId || handle;
      const desc = String(item.desc ?? '').trim();
      const cover = item.coverUrl || item.originCoverUrl || '';
      const videoUrl = `https://www.tiktok.com/@${author}/video/${id}`;
      const media: MediaAttachment[] = [
        {
          type: 'video',
          url: videoUrl,
          mimeType: 'video/mp4',
          filename: `tiktok-${id}.mp4`,
          ...(cover ? { thumbnailUrl: cover } : {}),
        },
      ];
      const publishedAt = item.createTime
        ? new Date(item.createTime * 1000).toISOString()
        : decodeTikTokSnowflakeIso(id);

      return {
        externalId: id,
        sourceType: 'tiktok',
        authorHandle: author,
        authorName,
        text: desc || `Video TikTok baru dari @${author}`,
        url: videoUrl,
        publishedAt,
        media,
        metadata: {},
      };
    })
    .sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
}

async function fetchViaPublicProfile(username: string): Promise<NormalizedPost[]> {
  const res = await fetch(`https://www.tiktok.com/@${encodeURIComponent(username)}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`TikTok HTTP ${res.status}`);
  const html = await res.text();
  const match = html.match(
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/
  );
  if (!match) return [];

  const parsed = JSON.parse(match[1]) as Record<string, unknown>;
  const defaultScope = parsed.__DEFAULT_SCOPE__ as Record<string, unknown> | undefined;
  const userDetail = defaultScope?.['webapp.user-detail'] as Record<string, unknown> | undefined;
  const itemList = Array.isArray(userDetail?.itemList)
    ? (userDetail.itemList as Array<Record<string, unknown>>)
    : [];

  return itemList
    .filter((item) => Boolean(item.id))
    .map((item): NormalizedPost => {
      const id = String(item.id);
      const desc = String(item.desc ?? '').trim();
      const videoObj = item.video as { cover?: string; playAddr?: string } | undefined;
      const imagePost = item.imagePost as
        | { images?: Array<{ imageURL?: { urlList?: string[] } }> }
        | undefined;
      const videoUrl = `https://www.tiktok.com/@${username}/video/${id}`;
      const media: MediaAttachment[] = [];

      const slideImages = (imagePost?.images ?? [])
        .map((img) => img?.imageURL?.urlList?.[0])
        .filter((u): u is string => Boolean(u))
        .slice(0, 10);

      if (slideImages.length > 0) {
        slideImages.forEach((imgUrl, idx) => {
          media.push({
            type: 'image',
            url: imgUrl,
            mimeType: 'image/jpeg',
            filename: `tiktok-${id}-${idx + 1}.jpg`,
          });
        });
      } else {
        media.push({
          type: 'video',
          url: videoUrl,
          mimeType: 'video/mp4',
          filename: `tiktok-${id}.mp4`,
          ...(videoObj?.cover ? { thumbnailUrl: videoObj.cover } : {}),
        });
      }

      const createTime = Number(item.createTime ?? 0);
      return {
        externalId: id,
        sourceType: 'tiktok',
        authorHandle: username,
        authorName: `@${username}`,
        text: desc || `Video TikTok baru dari @${username}`,
        url: videoUrl,
        publishedAt: createTime ? new Date(createTime * 1000).toISOString() : decodeTikTokSnowflakeIso(id),
        media,
        metadata: {},
      };
    })
    .sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
}

export const tiktokAdapter: SourceAdapter = {
  type: 'tiktok',
  label: 'TikTok (Publik / Bridge)',

  validateConfig(config) {
    const username = cleanTikTokUsername(String(config.username ?? ''));
    if (!username || !/^[A-Za-z0-9._]{1,32}$/.test(username)) {
      throw new Error('Username TikTok tidak valid. Contoh: @akun_tiktok atau tiktok.com/@akun_tiktok');
    }
    const bridgeUrl = String(config.bridgeUrl ?? '').trim();
    if (bridgeUrl && !/^https?:\/\//i.test(bridgeUrl)) {
      throw new Error('Bridge URL harus diawali http:// atau https://');
    }
  },

  async fetchLatest(source: SourceRecord): Promise<NormalizedPost[]> {
    const cfg = source.config as TikTokSourceConfig;
    const username = cleanTikTokUsername(cfg.username ?? '');
    if (!username) throw new Error('Username TikTok kosong');

    if (cfg.bridgeUrl?.trim()) {
      return fetchViaRssBridge(cfg.bridgeUrl.trim(), username);
    }

    let embedError: string | null = null;
    try {
      const embedPosts = await fetchViaOfficialEmbed(username);
      if (embedPosts.length > 0) return embedPosts;
    } catch (err) {
      embedError = formatFetchError(err);
    }

    try {
      const posts = await fetchViaPublicProfile(username);
      if (posts.length > 0) return posts;
    } catch {
      // Fallback to RSSHub bridge
    }

    try {
      return await fetchViaRssBridge(
        `https://rsshub.app/tiktok/user/@${encodeURIComponent(username)}`,
        username
      );
    } catch (err) {
      const detail = embedError ?? formatFetchError(err);
      throw new Error(
        `TikTok tidak mengembalikan video publik untuk @${username} (${detail}). Pastikan koneksi stabil & akun bersifat publik, atau isi URL Bridge RSSHub kustom.`
      );
    }
  },
};
