import { XMLParser } from 'fast-xml-parser';
import { decodeHtmlEntities } from '../../../shared/html-entities.js';
import type {
  MediaAttachment,
  NormalizedPost,
  SourceRecord,
  YoutubeSourceConfig,
} from '../../../shared/types.js';
import type { SourceAdapter, SourceAdapterContext } from './types.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
});

const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{20,30}$/;

function asArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

export function extractYoutubeChannelIdFromInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (CHANNEL_ID_RE.test(trimmed)) return trimmed;

  const urlMatch = trimmed.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,30})/i);
  if (urlMatch?.[1]) return urlMatch[1];

  const feedMatch = trimmed.match(/[?&]channel_id=(UC[A-Za-z0-9_-]{20,30})/i);
  if (feedMatch?.[1]) return feedMatch[1];

  return null;
}

export function normalizeYoutubeInput(raw: string): string {
  const trimmed = raw.trim();
  const directId = extractYoutubeChannelIdFromInput(trimmed);
  if (directId) return directId;

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  const handle = trimmed.replace(/^@+/, '');
  return `@${handle}`;
}

export async function resolveYoutubeChannelId(rawInput: string): Promise<string> {
  const direct = extractYoutubeChannelIdFromInput(rawInput);
  if (direct) return direct;

  const trimmed = rawInput.trim();
  const targetUrl = trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://www.youtube.com/@${trimmed.replace(/^@+/, '')}`;

  const res = await fetch(targetUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; RelayHub/1.3)',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new Error(`Gagal membuka halaman YouTube (${res.status}). Coba masukkan Channel ID UC... langsung.`);
  }

  const html = await res.text();
  const match =
    html.match(/"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{20,30})"/) ??
    html.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{20,30})"/) ??
    html.match(/channel_id=(UC[A-Za-z0-9_-]{20,30})/);

  if (!match?.[1]) {
    throw new Error('Channel ID YouTube (UC...) tidak ditemukan. Masukkan URL /channel/UC... atau ID channel langsung.');
  }

  return match[1];
}

export function parseYoutubeAtomXml(xml: string, fallbackName: string): NormalizedPost[] {
  const parsed = parser.parse(xml) as Record<string, unknown>;
  const feed = parsed.feed as Record<string, unknown> | undefined;
  if (!feed) return [];

  const channelTitle = decodeHtmlEntities(String(feed.title ?? fallbackName));
  const entries = asArray(feed.entry as Record<string, unknown> | Record<string, unknown>[]);

  return entries
    .map((entry) => {
      const videoId = String(entry['yt:videoId'] ?? entry.id ?? '').trim();
      const linkObj = asArray(
        entry.link as Record<string, unknown> | Record<string, unknown>[] | undefined
      )[0];
      const link =
        typeof entry.link === 'string'
          ? entry.link
          : String(linkObj?.['@_href'] ?? (videoId ? `https://www.youtube.com/watch?v=${videoId}` : ''));

      const title = decodeHtmlEntities(String(entry.title ?? '').trim());
      const mediaGroup = entry['media:group'] as Record<string, unknown> | undefined;
      const rawDesc = decodeHtmlEntities(String(mediaGroup?.['media:description'] ?? '').trim());
      const shortDesc = rawDesc.length > 260 ? `${rawDesc.slice(0, 257).trimEnd()}...` : rawDesc;
      const text = shortDesc && shortDesc !== title ? `${title}\n\n${shortDesc}` : title;

      const media: MediaAttachment[] = [];
      const thumbObj = asArray(
        mediaGroup?.['media:thumbnail'] as Record<string, unknown> | Record<string, unknown>[] | undefined
      )[0];
      const thumbUrl = String(thumbObj?.['@_url'] ?? '').trim();
      if (thumbUrl) {
        media.push({
          type: 'image',
          url: thumbUrl,
          mimeType: 'image/jpeg',
          filename: `${videoId || 'youtube'}.jpg`,
        });
      }

      const authorNode = entry.author as Record<string, unknown> | undefined;
      const authorName = decodeHtmlEntities(String(authorNode?.name ?? channelTitle));
      const dateRaw = String(entry.published ?? entry.updated ?? '');
      const date = dateRaw ? new Date(dateRaw) : new Date();

      return {
        externalId: videoId || link,
        sourceType: 'youtube' as const,
        authorHandle: authorName.replace(/\s+/g, ''),
        authorName,
        text,
        url: link,
        publishedAt: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
        media,
        metadata: {},
      };
    })
    .filter((post) => Boolean(post.externalId));
}

export const youtubeAdapter: SourceAdapter = {
  type: 'youtube',
  label: 'YouTube Channel Feed',

  validateConfig(config) {
    const raw = String(config.channelInput ?? config.channelId ?? '').trim();
    if (!raw || raw.length < 2) {
      throw new Error('Masukkan @handle YouTube, URL channel, atau Channel ID (UC...)');
    }
  },

  async fetchLatest(source: SourceRecord, ctx: SourceAdapterContext): Promise<NormalizedPost[]> {
    const cfg = source.config as YoutubeSourceConfig;
    const rawInput = cfg.channelId || cfg.channelInput;
    if (!rawInput) {
      throw new Error(`Source ${source.name} belum memiliki Channel YouTube.`);
    }

    let channelId = cfg.channelId;
    if (!channelId || !CHANNEL_ID_RE.test(channelId)) {
      channelId = await resolveYoutubeChannelId(rawInput);
      ctx.updateSourceConfig({ channelInput: cfg.channelInput || rawInput, channelId });
    }

    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
    const response = await fetch(feedUrl, {
      headers: { 'User-Agent': 'RelayHub/1.3' },
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      throw new Error(`Gagal membaca YouTube Atom Feed (${response.status})`);
    }

    const xml = await response.text();
    return parseYoutubeAtomXml(xml, source.name).sort(
      (a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime()
    );
  },
};
