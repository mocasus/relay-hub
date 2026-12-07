import type {
  InstagramSourceConfig,
  MediaAttachment,
  NormalizedPost,
  SourceRecord,
} from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';
import { parseRssFeedXml } from './rss.js';

export function cleanInstagramUsername(raw: string): string {
  return (
    raw
      .trim()
      .replace(/^@+/, '')
      .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
      .split(/[/?#]/)[0] ?? ''
  );
}

async function fetchViaRssBridge(feedUrl: string, username: string): Promise<NormalizedPost[]> {
  const res = await fetch(feedUrl, {
    headers: { 'User-Agent': 'RelayHub/2.0 (+https://github.com/mocasus/relay-hub)' },
    signal: AbortSignal.timeout(18_000),
  });
  if (!res.ok) {
    throw new Error(`Bridge HTTP ${res.status}`);
  }
  const xml = await res.text();
  return parseRssFeedXml(xml, `@${username}`).map((post) => ({
    ...post,
    sourceType: 'instagram',
    authorHandle: username,
  }));
}

async function fetchViaWebProfile(username: string, sessionId?: string): Promise<NormalizedPost[]> {
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'X-IG-App-ID': '936619743392459',
    'X-Requested-With': 'XMLHttpRequest',
    Referer: `https://www.instagram.com/${encodeURIComponent(username)}/`,
    Accept: '*/*',
  };
  if (sessionId?.trim()) {
    headers.Cookie = `sessionid=${sessionId.trim()};`;
  }

  let res = await fetch(
    `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
    { headers, signal: AbortSignal.timeout(15_000) }
  );
  if (!res.ok) {
    res = await fetch(
      `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      { headers, signal: AbortSignal.timeout(15_000) }
    );
  }
  if (!res.ok) {
    throw new Error(`Instagram API HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    data?: {
      user?: {
        full_name?: string;
        edge_owner_to_timeline_media?: {
          edges?: Array<{
            node?: {
              id?: string;
              shortcode?: string;
              is_video?: boolean;
              display_url?: string;
              video_url?: string;
              taken_at_timestamp?: number;
              edge_media_to_caption?: { edges?: Array<{ node?: { text?: string } }> };
            };
          }>;
        };
      };
    };
  };

  const user = data.data?.user;
  const edges = user?.edge_owner_to_timeline_media?.edges ?? [];
  const authorName = user?.full_name || `@${username}`;

  return edges
    .map((e) => e.node)
    .filter((n): n is NonNullable<typeof n> => Boolean(n?.id || n?.shortcode))
    .map((node): NormalizedPost => {
      const caption = node.edge_media_to_caption?.edges?.[0]?.node?.text?.trim() ?? '';
      const media: MediaAttachment[] = [];
      if (node.is_video && node.video_url) {
        media.push({ type: 'video', url: node.video_url, mimeType: 'video/mp4', filename: 'video.mp4' });
      } else if (node.display_url) {
        media.push({ type: 'image', url: node.display_url, mimeType: 'image/jpeg', filename: 'image.jpg' });
      }
      const publishedAt = node.taken_at_timestamp
        ? new Date(node.taken_at_timestamp * 1000).toISOString()
        : new Date().toISOString();

      return {
        externalId: String(node.id || node.shortcode),
        sourceType: 'instagram',
        authorHandle: username,
        authorName,
        text: caption || `Postingan baru dari @${username}`,
        url: node.shortcode
          ? `https://www.instagram.com/p/${node.shortcode}/`
          : `https://www.instagram.com/${username}/`,
        publishedAt,
        media,
        metadata: {},
      };
    })
    .sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
}

export const instagramAdapter: SourceAdapter = {
  type: 'instagram',
  label: 'Instagram (Publik / Bridge)',

  validateConfig(config) {
    const username = cleanInstagramUsername(String(config.username ?? ''));
    if (!username || !/^[A-Za-z0-9._]{1,30}$/.test(username)) {
      throw new Error('Username Instagram tidak valid. Contoh: @infoteknologi atau instagram.com/infoteknologi');
    }
    const bridgeUrl = String(config.bridgeUrl ?? '').trim();
    if (bridgeUrl && !/^https?:\/\//i.test(bridgeUrl)) {
      throw new Error('Bridge URL harus diawali http:// atau https://');
    }
  },

  async fetchLatest(source: SourceRecord): Promise<NormalizedPost[]> {
    const cfg = source.config as InstagramSourceConfig;
    const username = cleanInstagramUsername(cfg.username ?? '');
    if (!username) throw new Error('Username Instagram kosong');

    if (cfg.bridgeUrl?.trim()) {
      return fetchViaRssBridge(cfg.bridgeUrl.trim(), username);
    }

    let webErr = '';
    try {
      const posts = await fetchViaWebProfile(username, cfg.sessionId);
      if (posts.length > 0) return posts;
    } catch (err) {
      webErr = err instanceof Error ? err.message : String(err);
    }

    try {
      return await fetchViaRssBridge(`https://rsshub.app/instagram/user/${encodeURIComponent(username)}`, username);
    } catch (err) {
      const bridgeErr = err instanceof Error ? err.message : String(err);
      const detail = webErr || bridgeErr;
      throw new Error(
        `Instagram membatasi akses tanpa login untuk @${username} (${detail}). Isi cookie sessionid Instagram atau URL RSS Bridge (RSS.app / FetchRSS / RSSHub mandiri) di konfigurasi sumber.`
      );
    }
  },
};
