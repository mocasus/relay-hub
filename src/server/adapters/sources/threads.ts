import type {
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

    const feedUrl =
      cfg.bridgeUrl?.trim() ||
      `https://rsshub.app/threads/${encodeURIComponent(username)}`;

    try {
      return await fetchViaRssBridge(feedUrl, username);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Gagal membaca feed Threads @${username} (${detail}). Kamu bisa mengisi Bridge URL RSSHub kustom di pengaturan sumber.`
      );
    }
  },
};
