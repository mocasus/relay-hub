import { XMLParser } from 'fast-xml-parser';
import { decodeHtmlEntities } from '../../../shared/html-entities.js';
import type { MediaAttachment, NormalizedPost, RssSourceConfig, SourceRecord } from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
});

function stripHtml(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

export function parseRssFeedXml(xml: string, fallbackName: string): NormalizedPost[] {
  const parsed = parser.parse(xml) as Record<string, unknown>;
  const rssChannel = (parsed.rss as Record<string, unknown> | undefined)?.channel as
    | Record<string, unknown>
    | undefined;

  if (rssChannel) {
    const channelTitle = decodeHtmlEntities(String(rssChannel.title ?? fallbackName));
    const items = asArray(rssChannel.item as Record<string, unknown> | Record<string, unknown>[]);
    return items
      .map((item) => {
        const guidRaw = item.guid;
        const guid =
          typeof guidRaw === 'object' && guidRaw !== null
            ? String((guidRaw as Record<string, unknown>)['#text'] ?? item.link ?? '')
            : String(guidRaw ?? item.link ?? '');

        const title = stripHtml(String(item.title ?? ''));
        const desc = stripHtml(String(item.description ?? ''));
        const text = desc && desc !== title ? `${title}\n\n${desc}`.trim() : title || desc;

        const media: MediaAttachment[] = [];
        const enclosure = item.enclosure as Record<string, unknown> | undefined;
        if (enclosure?.['@_url']) {
          const mime = String(enclosure['@_type'] ?? '');
          media.push({
            type: mime.startsWith('video/') ? 'video' : 'image',
            url: String(enclosure['@_url']),
            mimeType: mime || undefined,
          });
        }

        const date = item.pubDate ? new Date(String(item.pubDate)) : new Date();
        return {
          externalId: guid || String(item.link ?? title),
          sourceType: 'rss' as const,
          authorHandle: channelTitle,
          authorName: channelTitle,
          text,
          url: String(item.link ?? ''),
          publishedAt: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
          media,
          metadata: {},
        };
      })
      .filter((item) => Boolean(item.externalId));
  }

  const atomFeed = parsed.feed as Record<string, unknown> | undefined;
  if (atomFeed) {
    const feedTitle = decodeHtmlEntities(String(atomFeed.title ?? fallbackName));
    const entries = asArray(atomFeed.entry as Record<string, unknown> | Record<string, unknown>[]);
    return entries
      .map((entry) => {
        const linkObj = asArray(
          entry.link as Record<string, unknown> | Record<string, unknown>[] | undefined
        )[0];
        const link =
          typeof entry.link === 'string'
            ? entry.link
            : String(linkObj?.['@_href'] ?? '');
        const title = stripHtml(String(entry.title ?? ''));
        const summary = stripHtml(String(entry.summary ?? entry.content ?? ''));
        const text = summary && summary !== title ? `${title}\n\n${summary}`.trim() : title || summary;
        const date = entry.published || entry.updated ? new Date(String(entry.published ?? entry.updated)) : new Date();

        return {
          externalId: String(entry.id ?? link ?? title),
          sourceType: 'rss' as const,
          authorHandle: feedTitle,
          authorName: feedTitle,
          text,
          url: link,
          publishedAt: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
          media: [],
          metadata: {},
        };
      })
      .filter((item) => Boolean(item.externalId));
  }

  return [];
}

export const rssAdapter: SourceAdapter = {
  type: 'rss',
  label: 'RSS / Atom Feed',

  validateConfig(config) {
    const feedUrl = String(config.feedUrl ?? '').trim();
    try {
      const parsed = new URL(feedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Protocol harus http atau https');
      }
    } catch {
      throw new Error('URL feed RSS/Atom tidak valid');
    }
  },

  async fetchLatest(source: SourceRecord): Promise<NormalizedPost[]> {
    const cfg = source.config as RssSourceConfig;
    const response = await fetch(cfg.feedUrl, {
      headers: { 'User-Agent': 'RelayHub/1.0' },
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      throw new Error(`RSS fetch gagal (${response.status})`);
    }

    const xml = await response.text();
    return parseRssFeedXml(xml, source.name)
      .sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
  },
};
