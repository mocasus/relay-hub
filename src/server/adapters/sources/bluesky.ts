import type {
  BlueskySourceConfig,
  MediaAttachment,
  NormalizedPost,
  SourceRecord,
} from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';

export function cleanBlueskyHandle(raw: string): string {
  return (
    raw
      .trim()
      .replace(/^https?:\/\/bsky\.app\/profile\//i, '')
      .replace(/^@+/, '')
      .split(/[/?#]/)[0] ?? ''
  );
}

interface RawBskyFeedEntry {
  post?: {
    uri?: string;
    cid?: string;
    author?: { handle?: string; displayName?: string };
    record?: {
      text?: string;
      createdAt?: string;
      reply?: unknown;
    };
    embed?: {
      images?: Array<{ fullsize?: string; thumb?: string }>;
      media?: { images?: Array<{ fullsize?: string; thumb?: string }> };
    };
  };
  reason?: { $type?: string };
}

export function normalizeBlueskyFeed(entries: RawBskyFeedEntry[], fallbackHandle: string): NormalizedPost[] {
  const results: NormalizedPost[] = [];

  for (const item of entries) {
    const p = item.post;
    if (!p?.uri || !p.record) continue;

    const rkey = p.uri.split('/').at(-1) ?? p.cid ?? p.uri;
    const handle = p.author?.handle || fallbackHandle;
    const displayName = p.author?.displayName || handle;
    const isRepost = Boolean(item.reason?.$type?.includes('reasonRepost'));
    const isReply = Boolean(p.record.reply);

    const imgs = p.embed?.images ?? p.embed?.media?.images ?? [];
    const media: MediaAttachment[] = imgs
      .map((img) => img.fullsize || img.thumb || '')
      .filter(Boolean)
      .map((url) => ({ type: 'image' as const, url, mimeType: 'image/jpeg' }));

    const parsedDate = p.record.createdAt ? new Date(p.record.createdAt) : new Date();
    const publishedAt = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    results.push({
      externalId: rkey,
      sourceType: 'bluesky',
      authorHandle: handle,
      authorName: displayName,
      text: (p.record.text ?? '').trim(),
      url: `https://bsky.app/profile/${handle}/post/${rkey}`,
      publishedAt,
      media,
      metadata: { isReply, isRepost },
    });
  }

  return results.sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
}

export const blueskyAdapter: SourceAdapter = {
  type: 'bluesky',
  label: 'Bluesky Account',

  validateConfig(config) {
    const handle = cleanBlueskyHandle(String(config.handle ?? ''));
    if (!handle || !handle.includes('.')) {
      throw new Error('Handle Bluesky tidak valid. Contoh: bsky.app atau nama.bsky.social');
    }
  },

  async fetchLatest(source: SourceRecord): Promise<NormalizedPost[]> {
    const cfg = source.config as BlueskySourceConfig;
    const handle = cleanBlueskyHandle(cfg.handle);
    if (!handle) {
      throw new Error(`Source ${source.name} belum memiliki handle Bluesky.`);
    }

    const url = `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(handle)}&limit=15`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'RelayHub/1.3' },
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      throw new Error(`Gagal membaca feed Bluesky @${handle} (${res.status})`);
    }

    const data = (await res.json()) as { feed?: RawBskyFeedEntry[] };
    return normalizeBlueskyFeed(data.feed ?? [], handle);
  },
};
