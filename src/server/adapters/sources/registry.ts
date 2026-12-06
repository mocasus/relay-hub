import type { SourceType } from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';
import { xRettiwtAdapter } from './x-rettiwt.js';
import { rssAdapter } from './rss.js';
import { youtubeAdapter } from './youtube.js';
import { webhookAdapter } from './webhook.js';
import { telegramPublicAdapter } from './telegram-public.js';
import { blueskyAdapter } from './bluesky.js';
import { instagramAdapter } from './instagram.js';
import { tiktokAdapter } from './tiktok.js';
import { threadsAdapter } from './threads.js';
import { githubReleasesAdapter } from './github-releases.js';

const registry = new Map<SourceType, SourceAdapter>([
  [xRettiwtAdapter.type, xRettiwtAdapter],
  [youtubeAdapter.type, youtubeAdapter],
  [telegramPublicAdapter.type, telegramPublicAdapter],
  [blueskyAdapter.type, blueskyAdapter],
  [instagramAdapter.type, instagramAdapter],
  [tiktokAdapter.type, tiktokAdapter],
  [threadsAdapter.type, threadsAdapter],
  [githubReleasesAdapter.type, githubReleasesAdapter],
  [rssAdapter.type, rssAdapter],
  [webhookAdapter.type, webhookAdapter],
]);

export function getSourceAdapter(type: SourceType): SourceAdapter {
  const adapter = registry.get(type);
  if (!adapter) {
    throw new Error(`Source adapter tidak dikenal: ${type}`);
  }
  return adapter;
}

export function listSourceAdapters(): Array<{ type: SourceType; label: string }> {
  return Array.from(registry.values()).map((a) => ({ type: a.type, label: a.label }));
}
