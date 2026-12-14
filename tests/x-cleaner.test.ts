import { describe, expect, it } from 'vitest';
import {
  validateDeleteConfirmationText,
  XTweetCleaner,
  type CleanerTweet,
  type XCleanerClient,
} from '../src/server/engine/x-cleaner.js';
import { createApp } from '../src/server/index.js';
import type { AppSettings } from '../src/shared/types.js';

function makeSettings(overrides?: Partial<AppSettings>): AppSettings {
  return {
    relayMode: 'autopilot',
    waDriver: 'baileys',
    wahaBaseUrl: '',
    wahaApiKey: '',
    wahaSession: 'default',
    xAuthToken: 'valid_auth_token_123456',
    xCt0: 'valid_ct0_token_654321',
    xTwid: '999001',
    xProxyUrl: '',
    minSendDelayMs: 3000,
    maxSendJitterMs: 1000,
    dedupEnabled: true,
    dedupWindowHours: 24,
    alertWebhookUrl: '',
    watermark: {
      enabled: false,
      mode: 'text',
      text: '@relayhub',
      logoFilename: '',
      logoScale: 4,
      fontFamily: 'sans',
      position: 'bottom-right',
      opacity: 0.72,
      size: 4,
      color: '#FFFFFF',
      bgEnabled: true,
      padding: 20,
      rotation: 0,
    },
    ...overrides,
  };
}

function makeMockCleaner(opts?: {
  pinnedIds?: string[];
  tweets?: CleanerTweet[];
  failOnId?: string;
  rateLimitOnId?: string;
}) {
  const unposted: string[] = [];
  const unretweeted: string[] = [];
  const pinnedIds = opts?.pinnedIds ?? ['1001'];
  const tweets: CleanerTweet[] = opts?.tweets ?? [
    {
      id: '1001',
      fullText: 'Ini tweet yang di-pin dan wajib aman!',
      tweetBy: { id: '999001', userName: 'mocasus' },
    },
    {
      id: '1002',
      fullText: 'Tweet biasa pertama',
      tweetBy: { id: '999001', userName: 'mocasus' },
    },
    {
      id: '1003',
      fullText: 'Ini reply ke orang lain',
      replyTo: '55555',
      tweetBy: { id: '999001', userName: 'mocasus' },
    },
    {
      id: '1004',
      fullText: 'RT @other: Berita keren',
      retweetedTweet: { id: '88888', fullText: 'Berita keren' },
      tweetBy: { id: '999001', userName: 'mocasus' },
    },
    {
      id: '1005',
      fullText: 'Tweet milik orang lain di thread',
      tweetBy: { id: '777777', userName: 'oranglain' },
    },
  ];

  const remaining = new Map(tweets.map((t) => [t.id, t]));

  const client: XCleanerClient = {
    async getUserDetails() {
      return {
        id: '999001',
        userName: 'mocasus',
        fullName: 'MOCA',
        statusesCount: remaining.size,
        pinnedTweets: pinnedIds,
      };
    },
    async getTweetDetails(id) {
      return remaining.get(id);
    },
    async getTimeline() {
      return { list: Array.from(remaining.values()), next: undefined };
    },
    async getReplies() {
      return { list: Array.from(remaining.values()), next: undefined };
    },
    async unpost(id) {
      if (opts?.rateLimitOnId === id) {
        throw new Error('429 Too Many Requests');
      }
      if (opts?.failOnId === id) {
        throw new Error('Server rejected delete');
      }
      unposted.push(id);
      remaining.delete(id);
      return true;
    },
    async unretweet(sourceId) {
      if (opts?.rateLimitOnId === sourceId) {
        throw new Error('429 Too Many Requests');
      }
      unretweeted.push(sourceId);
      for (const [k, v] of remaining.entries()) {
        if (v.retweetedTweet?.id === sourceId) remaining.delete(k);
      }
      return true;
    },
  };

  const cleaner = new XTweetCleaner({
    createClient: () => client,
    resolveProfile: async () => ({
      id: '999001',
      userName: 'mocasus',
      fullName: 'MOCA',
      isVerified: false,
      fetchedAt: new Date().toISOString(),
    }),
    sleep: async () => {},
    delayMs: 0,
    maxPasses: 2,
  });

  return { cleaner, unposted, unretweeted };
}

describe('X Tweet Cleaner (Delete All Except Pinned)', () => {
  it('validates typed confirmation phrase strictly', () => {
    expect(validateDeleteConfirmationText('HAPUS @mocasus', 'mocasus')).toBe(true);
    expect(validateDeleteConfirmationText('  hapus   @MOCASUS ', '@mocasus')).toBe(true);
    expect(validateDeleteConfirmationText('DELETE @mocasus', 'mocasus')).toBe(true);
    expect(validateDeleteConfirmationText('HAPUS @other', 'mocasus')).toBe(false);
    expect(validateDeleteConfirmationText('HAPUS', 'mocasus')).toBe(false);
  });

  it('previews account pinned tweet protection and deletable samples', async () => {
    const { cleaner } = makeMockCleaner();
    const preview = await cleaner.preview(makeSettings(), {
      includeReplies: true,
      includeRetweets: true,
    });

    expect(preview.user.userName).toBe('mocasus');
    expect(preview.pinnedTweetIds).toEqual(['1001']);
    expect(preview.pinnedTweets).toHaveLength(1);
    expect(preview.pinnedTweets[0].text).toContain('wajib aman');
    // Sample targets must NOT include pinned 1001 or other user's tweet 1005
    expect(preview.sampleTargets.map((t) => t.id)).toEqual(['1002', '1003', '1004']);
  });

  it('deletes all tweets, replies, and unretweets reposts while strictly skipping pinned tweet and foreign tweets', async () => {
    const { cleaner, unposted, unretweeted } = makeMockCleaner();

    await expect(
      cleaner.startCleanup(makeSettings(), {
        confirmText: 'SALAH',
      })
    ).rejects.toThrow('Konfirmasi tidak cocok');

    await cleaner.startCleanup(makeSettings(), {
      confirmText: 'HAPUS @mocasus',
      includeReplies: true,
      includeRetweets: true,
    });
    const finalStatus = await cleaner.waitForCompletion();

    expect(finalStatus.state).toBe('completed');
    expect(unposted).toEqual(['1002', '1003']);
    expect(unposted).not.toContain('1001');
    expect(unposted).not.toContain('1005');
    expect(unretweeted).toEqual(['88888']);
    expect(finalStatus.deleted).toBe(2);
    expect(finalStatus.unretweeted).toBe(1);
    expect(finalStatus.skippedPinned).toBe(1);
    expect(finalStatus.failed).toBe(0);
  });

  it('respects includeReplies=false and includeRetweets=false flags', async () => {
    const { cleaner, unposted, unretweeted } = makeMockCleaner();
    await cleaner.startCleanup(makeSettings(), {
      confirmText: 'HAPUS @mocasus',
      includeReplies: false,
      includeRetweets: false,
    });
    const finalStatus = await cleaner.waitForCompletion();

    expect(finalStatus.state).toBe('completed');
    expect(unposted).toEqual(['1002']);
    expect(unretweeted).toEqual([]);
    expect(finalStatus.skippedPinned).toBe(1);
  });

  it('stops safely when hitting X HTTP 429 rate limit', async () => {
    const { cleaner, unposted } = makeMockCleaner({ rateLimitOnId: '1003' });
    await cleaner.startCleanup(makeSettings(), {
      confirmText: 'HAPUS @mocasus',
      includeReplies: true,
      includeRetweets: true,
    });
    const finalStatus = await cleaner.waitForCompletion();

    expect(finalStatus.state).toBe('failed');
    expect(finalStatus.rateLimited).toBe(true);
    expect(finalStatus.lastError).toContain('429');
    expect(unposted).toEqual(['1002']);
  });

  it('exposes /api/settings/x-cleaner preview, start, and status endpoints with confirmation guard', async () => {
    const { cleaner, unposted, unretweeted } = makeMockCleaner();
    const { app, db, repo } = createApp({
      dbPath: ':memory:',
      startLoops: false,
      serveGui: false,
      xCleaner: cleaner,
    });
    repo.updateSettings({
      xAuthToken: 'valid_auth_token_123456',
      xCt0: 'valid_ct0_token_654321',
      xTwid: '999001',
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      const prevRes = await fetch(`${base}/api/settings/x-cleaner/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeReplies: true, includeRetweets: true }),
      });
      expect(prevRes.status).toBe(200);
      const prevJson = (await prevRes.json()) as {
        preview: { pinnedTweetIds: string[]; sampleTargets: Array<{ id: string }> };
      };
      expect(prevJson.preview.pinnedTweetIds).toEqual(['1001']);
      expect(prevJson.preview.sampleTargets.map((t) => t.id)).toEqual(['1002', '1003', '1004']);

      // Wrong confirmation rejected with 400
      const badStart = await fetch(`${base}/api/settings/x-cleaner/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmText: 'NOPE' }),
      });
      expect(badStart.status).toBe(400);

      // Valid confirmation starts cleanup (202)
      const okStart = await fetch(`${base}/api/settings/x-cleaner/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmText: 'HAPUS @mocasus',
          includeReplies: true,
          includeRetweets: true,
        }),
      });
      expect(okStart.status).toBe(202);

      await cleaner.waitForCompletion();

      const statusRes = await fetch(`${base}/api/settings/x-cleaner/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as {
        status: { state: string; deleted: number; unretweeted: number; skippedPinned: number };
      };
      expect(statusJson.status.state).toBe('completed');
      expect(statusJson.status.deleted).toBe(2);
      expect(statusJson.status.unretweeted).toBe(1);
      expect(statusJson.status.skippedPinned).toBe(1);
      expect(unposted).not.toContain('1001');
      expect(unretweeted).toEqual(['88888']);
    } finally {
      server.close();
      db.close();
    }
  });
});
