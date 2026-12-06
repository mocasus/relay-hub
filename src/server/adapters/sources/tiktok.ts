import type {
  MediaAttachment,
  NormalizedPost,
  SourceRecord,
  TikTokSourceConfig,
} from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';
import { parseRssFeedXml } from './rss.js';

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
  return parseRssFeedXml(xml, `@${username}`).map((post) => ({
    ...post,
    sourceType: 'tiktok',
    authorHandle: username,
  }));
}

async function fetchViaPublicProfile(username: string): Promise<NormalizedPost[]> {
  const res = await fetch(`https://www.tiktok.com/@${encodeURIComponent(username)}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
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
      const media: MediaAttachment[] = [];
      if (videoObj?.cover) {
        media.push({ type: 'image', url: videoObj.cover, mimeType: 'image/jpeg', filename: 'thumb.jpg' });
      }
      const createTime = Number(item.createTime ?? 0);
      return {
        externalId: id,
        sourceType: 'tiktok',
        authorHandle: username,
        authorName: `@${username}`,
        text: desc || `Video TikTok baru dari @${username}`,
        url: `https://www.tiktok.com/@${username}/video/${id}`,
        publishedAt: createTime ? new Date(createTime * 1000).toISOString() : new Date().toISOString(),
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
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `TikTok membatasi akses publik @${username} (${detail}). Isi URL Bridge RSSHub sendiri di konfigurasi sumber agar stabil.`
      );
    }
  },
};
