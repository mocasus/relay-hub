import type {
  MediaAttachment,
  NormalizedPost,
  SourceRecord,
  ThreadsSourceConfig,
} from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';
import { parseRssFeedXml } from './rss.js';

export function cleanThreadsUsername(raw: string): string {
  return (
    raw
      .trim()
      .replace(/^https?:\/\/(www\.)?threads\.(net|com)\/@?/i, '')
      .replace(/^@+/, '')
      .split(/[/?#]/)[0] ?? ''
  );
}

interface RawThreadsPost {
  pk?: string;
  id?: string;
  code?: string;
  taken_at?: number;
  user?: { username?: string; full_name?: string };
  caption?: { text?: string } | null;
  image_versions2?: { candidates?: Array<{ url?: string }> };
  video_versions?: Array<{ url?: string }>;
  carousel_media?: Array<{
    image_versions2?: { candidates?: Array<{ url?: string }> };
    video_versions?: Array<{ url?: string }>;
  }>;
}

function collectThreadsPosts(node: unknown, out: RawThreadsPost[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectThreadsPosts(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (Array.isArray(obj.thread_items)) {
    for (const item of obj.thread_items) {
      const post = (item as { post?: RawThreadsPost } | null)?.post;
      if (post && (post.pk || post.id || post.code)) {
        out.push(post);
      }
    }
  }
  for (const value of Object.values(obj)) {
    collectThreadsPosts(value, out);
  }
}

async function fetchViaPublicThreadsPage(username: string): Promise<NormalizedPost[]> {
  const res = await fetch(`https://www.threads.com/@${encodeURIComponent(username)}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
    },
    signal: AbortSignal.timeout(18_000),
  });
  if (!res.ok) throw new Error(`Threads HTTP ${res.status}`);
  const html = await res.text();

  const rawPosts: RawThreadsPost[] = [];
  const scripts = html.matchAll(/<script[^>]+type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi);
  for (const script of scripts) {
    if (!script[1].includes('thread_items')) continue;
    try {
      const parsed = JSON.parse(script[1]) as unknown;
      collectThreadsPosts(parsed, rawPosts);
    } catch {
      // Skip malformed JSON blocks
    }
  }

  const seen = new Set<string>();
  const normalized: NormalizedPost[] = [];

  for (const post of rawPosts) {
    const externalId = String(post.pk || post.code || post.id || '');
    if (!externalId || seen.has(externalId)) continue;
    seen.add(externalId);

    const handle = post.user?.username || username;
    const authorName = post.user?.full_name || `@${handle}`;
    const text = post.caption?.text?.trim() ?? '';

    const media: MediaAttachment[] = [];
    if (Array.isArray(post.carousel_media) && post.carousel_media.length > 0) {
      for (const slide of post.carousel_media) {
        const videoUrl = slide.video_versions?.[0]?.url;
        const imgUrl = slide.image_versions2?.candidates?.[0]?.url;
        if (videoUrl) {
          media.push({ type: 'video', url: videoUrl, mimeType: 'video/mp4', filename: 'threads.mp4' });
        } else if (imgUrl) {
          media.push({ type: 'image', url: imgUrl, mimeType: 'image/jpeg', filename: 'threads.jpg' });
        }
      }
    } else {
      const videoUrl = post.video_versions?.[0]?.url;
      const imgUrl = post.image_versions2?.candidates?.[0]?.url;
      if (videoUrl) {
        media.push({ type: 'video', url: videoUrl, mimeType: 'video/mp4', filename: 'threads.mp4' });
      } else if (imgUrl) {
        media.push({ type: 'image', url: imgUrl, mimeType: 'image/jpeg', filename: 'threads.jpg' });
      }
    }

    if (!text && media.length === 0) continue;

    const publishedAt = post.taken_at
      ? new Date(post.taken_at * 1000).toISOString()
      : new Date().toISOString();

    normalized.push({
      externalId,
      sourceType: 'threads',
      authorHandle: handle,
      authorName,
      text: text || `Postingan baru dari @${handle}`,
      url: post.code
        ? `https://www.threads.com/@${handle}/post/${post.code}`
        : `https://www.threads.com/@${handle}`,
      publishedAt,
      media,
      metadata: {},
    });
  }

  return normalized.sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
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
    sourceType: 'threads',
    authorHandle: username,
  }));
}

export const threadsAdapter: SourceAdapter = {
  type: 'threads',
  label: 'Threads (Publik / Bridge)',

  validateConfig(config) {
    const username = cleanThreadsUsername(String(config.username ?? ''));
    if (!username || !/^[A-Za-z0-9._]{1,32}$/.test(username)) {
      throw new Error('Username Threads tidak valid. Contoh: @zuck atau threads.net/@zuck');
    }
    const bridgeUrl = String(config.bridgeUrl ?? '').trim();
    if (bridgeUrl && !/^https?:\/\//i.test(bridgeUrl)) {
      throw new Error('Bridge URL harus diawali http:// atau https://');
    }
  },

  async fetchLatest(source: SourceRecord): Promise<NormalizedPost[]> {
    const cfg = source.config as ThreadsSourceConfig;
    const username = cleanThreadsUsername(cfg.username ?? '');
    if (!username) throw new Error('Username Threads kosong');

    if (cfg.bridgeUrl?.trim()) {
      return fetchViaRssBridge(cfg.bridgeUrl.trim(), username);
    }

    try {
      const posts = await fetchViaPublicThreadsPage(username);
      if (posts.length > 0) return posts;
    } catch {
      // Fallback to RSSHub bridge
    }

    try {
      return await fetchViaRssBridge(`https://rsshub.app/threads/${encodeURIComponent(username)}`, username);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Gagal membaca feed Threads @${username} (${detail}). Pastikan akun publik atau isi URL Bridge RSSHub kustom.`
      );
    }
  },
};
