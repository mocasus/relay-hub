import type {
  MediaAttachment,
  NormalizedPost,
  SourceRecord,
  TelegramPublicSourceConfig,
} from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';

export function cleanTelegramChannelUsername(raw: string): string {
  return (
    raw
      .trim()
      .replace(/^https?:\/\/(t\.me|telegram\.me)\/(s\/)?/i, '')
      .replace(/^@+/, '')
      .split(/[/?#]/)[0] ?? ''
  );
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseTelegramPublicHtml(html: string, channelUsername: string): NormalizedPost[] {
  const titleMatch = html.match(/<div class="tgme_channel_info_header_title"[^>]*>([\s\S]*?)<\/div>/i);
  const channelTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]) : `@${channelUsername}`;

  const blocks = html.split(/<div class="tgme_widget_message_wrap/i).slice(1);
  const posts: NormalizedPost[] = [];

  for (const block of blocks) {
    const postMatch = block.match(/data-post="([^"]+)"/i);
    if (!postMatch?.[1]) continue;
    const postSlug = postMatch[1];
    const externalId = postSlug.split('/').at(-1) ?? postSlug;

    const textMatch = block.match(
      /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i
    );
    const text = textMatch ? decodeHtmlEntities(textMatch[1]) : '';

    const timeMatch = block.match(/<time[^>]+datetime="([^"]+)"/i);
    const parsedDate = timeMatch?.[1] ? new Date(timeMatch[1]) : new Date();
    const publishedAt = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    const media: MediaAttachment[] = [];
    const photoMatches = block.matchAll(
      /tgme_widget_message_photo_wrap[^>]+background-image:url\('([^']+)'\)/gi
    );
    for (const pm of photoMatches) {
      if (pm[1]) {
        media.push({ type: 'image', url: pm[1], mimeType: 'image/jpeg' });
      }
    }

    if (!text && media.length === 0) continue;

    posts.push({
      externalId,
      sourceType: 'telegram-public',
      authorHandle: channelUsername,
      authorName: channelTitle || `@${channelUsername}`,
      text,
      url: `https://t.me/${postSlug}`,
      publishedAt,
      media,
      metadata: {},
    });
  }

  return posts.sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
}

export const telegramPublicAdapter: SourceAdapter = {
  type: 'telegram-public',
  label: 'Telegram Channel Publik',

  validateConfig(config) {
    const handle = cleanTelegramChannelUsername(String(config.channelUsername ?? ''));
    if (!handle || !/^[A-Za-z0-9_]{4,64}$/.test(handle)) {
      throw new Error('Username channel Telegram publik tidak valid. Contoh: @infosemarang atau t.me/infosemarang');
    }
  },

  async fetchLatest(source: SourceRecord): Promise<NormalizedPost[]> {
    const cfg = source.config as TelegramPublicSourceConfig;
    const handle = cleanTelegramChannelUsername(cfg.channelUsername);
    if (!handle) {
      throw new Error(`Source ${source.name} belum memiliki username channel Telegram.`);
    }

    const res = await fetch(`https://t.me/s/${encodeURIComponent(handle)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RelayHub/1.3)' },
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      throw new Error(`Gagal membuka Telegram preview t.me/s/${handle} (${res.status})`);
    }

    const html = await res.text();
    return parseTelegramPublicHtml(html, handle);
  },
};
