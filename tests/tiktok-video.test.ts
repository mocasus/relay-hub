import { afterEach, describe, expect, it } from 'vitest';
import {
  clearTikTokMediaCache,
  extractTikTokAuthorFromUrl,
  extractTikTokVideoId,
  isTikTokVideoUrl,
  isValidMp4Buffer,
  resolveTikTokMedia,
  resolveTikTokStreamTarget,
} from '../src/server/engine/tiktok-media.js';
import { prepareMediaWithWatermark } from '../src/server/engine/watermark.js';
import { tiktokAdapter } from '../src/server/adapters/sources/tiktok.js';
import {
  discordAdapter,
  MAX_DISCORD_UPLOAD_BYTES,
} from '../src/server/adapters/destinations/discord.js';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import type { DestinationRecord, SourceRecord } from '../src/shared/types.js';

function makeFakeMp4(size = 256): Buffer {
  const buf = Buffer.alloc(size, 0x00);
  buf.writeUInt32BE(24, 0);
  buf.write('ftypisom', 4, 'ascii');
  return buf;
}

describe('TikTok automatic video resolver & delivery pipeline', () => {
  afterEach(() => {
    clearTikTokMediaCache();
  });

  it('detects TikTok video URLs and extracts video ID and author', () => {
    const url = 'https://www.tiktok.com/@infoteknologi/video/7717801318034787615';
    expect(isTikTokVideoUrl(url)).toBe(true);
    expect(isTikTokVideoUrl('https://vt.tiktok.com/ZS2AbCdEf/')).toBe(true);
    expect(isTikTokVideoUrl('https://www.tiktok.com/@user/photo/7717801318034787615')).toBe(true);
    expect(isTikTokVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isTikTokVideoUrl('https://cdn.example.com/clip.mp4')).toBe(false);

    expect(extractTikTokVideoId(url)).toBe('7717801318034787615');
    expect(extractTikTokAuthorFromUrl(url)).toBe('infoteknologi');

    expect(isValidMp4Buffer(makeFakeMp4())).toBe(true);
    expect(isValidMp4Buffer(Buffer.from('<html>error</html>'))).toBe(false);
  });

  it('resolves TikTok MP4 via TikWM API + direct proxy and caches repeated lookups', async () => {
    const mp4 = makeFakeMp4(1024);
    const urlsCalled: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      urlsCalled.push(url);
      if (url.startsWith('https://www.tikwm.com/api/?url=')) {
        return new Response(
          JSON.stringify({
            code: 0,
            msg: 'success',
            data: {
              id: '7717801318034787615',
              play: 'https://v19.tiktokcdn-us.com/video.mp4',
              size: 1024,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://www.tikwm.com/video/media/play/7717801318034787615.mp4') {
        return new Response(new Uint8Array(mp4), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(mp4.length) },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const videoUrl = 'https://www.tiktok.com/@demo/video/7717801318034787615';
    const first = await resolveTikTokMedia(videoUrl, { fetchImpl: mockFetch });
    expect(first?.kind).toBe('video');
    if (first?.kind === 'video') {
      expect(first.source).toBe('tikwm-proxy');
      expect(first.buffer.length).toBe(1024);
      expect(first.filename).toBe('tiktok-7717801318034787615.mp4');
    }

    const callCountAfterFirst = urlsCalled.length;
    const second = await resolveTikTokMedia(videoUrl, { fetchImpl: mockFetch });
    expect(second?.kind).toBe('video');
    expect(urlsCalled.length).toBe(callCountAfterFirst);
  });

  it('detects TikTok photo slideshows from TikWM API when embed has no MP4', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('tiktok.com/embed/')) {
        return new Response('<html>no video</html>', { status: 200 });
      }
      return new Response(
        JSON.stringify({
          code: 0,
          data: {
            id: '7717801318034787615',
            images: [
              'https://p16-sign.tiktokcdn.com/slide1.jpg',
              'https://p16-sign.tiktokcdn.com/slide2.jpg',
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const resolved = await resolveTikTokMedia(
      'https://www.tiktok.com/@demo/video/7717801318034787615',
      { fetchImpl: mockFetch, bypassCache: true }
    );
    expect(resolved?.kind).toBe('images');
    if (resolved?.kind === 'images') {
      expect(resolved.items).toHaveLength(2);
      expect(resolved.items[0].url).toBe('https://p16-sign.tiktokcdn.com/slide1.jpg');
    }
  });

  it('prefers official TikTok embed playAddr and caches per-author embed lookups across videos', async () => {
    const mp4 = makeFakeMp4(512);
    let capturedHeaders: Record<string, string> = {};
    let embedFetches = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === 'https://www.tiktok.com/embed/@demo') {
        embedFetches += 1;
        const state = {
          source: {
            data: {
              profile: {
                videoList: [
                  {
                    id: '7717801318034787615',
                    playAddr: 'https://v19.tiktokcdn.com/fresh-video-1.mp4',
                  },
                  {
                    id: '7717801318034787616',
                    playAddr: 'https://v19.tiktokcdn.com/fresh-video-2.mp4',
                  },
                ],
              },
            },
          },
        };
        const headers = new Headers({ 'Content-Type': 'text/html' });
        headers.append('set-cookie', 'tt_chain_token=abc123; Path=/');
        return new Response(
          `<script id="__FRONTITY_CONNECT_STATE__">${JSON.stringify(state)}</script>`,
          { status: 200, headers }
        );
      }
      if (url.startsWith('https://v19.tiktokcdn.com/fresh-video-')) {
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        return new Response(new Uint8Array(mp4), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const resolved = await resolveTikTokMedia(
      'https://www.tiktok.com/@demo/video/7717801318034787615',
      { fetchImpl: mockFetch }
    );
    expect(resolved?.kind).toBe('video');
    if (resolved?.kind === 'video') {
      expect(resolved.source).toBe('tiktok-embed');
      expect(resolved.buffer.length).toBe(512);
    }
    expect(capturedHeaders.Referer).toBe('https://www.tiktok.com/');
    expect(capturedHeaders.Cookie).toContain('tt_chain_token=abc123');

    // Second video from same author reuses cached embed map (no extra embed fetch)
    const stream2 = await resolveTikTokStreamTarget(
      'https://www.tiktok.com/@demo/video/7717801318034787616',
      mockFetch
    );
    expect(stream2?.url).toBe('https://v19.tiktokcdn.com/fresh-video-2.mp4');
    expect(embedFetches).toBe(1);
  });

  it('rejects oversized videos and falls back to thumbnail in prepareMediaWithWatermark', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('tikwm.com/api/')) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              id: '7717801318034787615',
              play: 'https://cdn.example/huge.mp4',
              size: 100 * 1024 * 1024,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('tikwm.com/video/media/play/')) {
        return new Response(new Uint8Array(makeFakeMp4(2048)), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4', 'Content-Length': '2048' },
        });
      }
      return new Response('fail', { status: 500 });
    };

    const prepared = await prepareMediaWithWatermark(
      [
        {
          type: 'video',
          url: 'https://www.tiktok.com/@demo/video/7717801318034787615',
          mimeType: 'video/mp4',
          filename: 'tiktok-7717801318034787615.mp4',
          thumbnailUrl: 'https://p16-sign.tiktokcdn.com/cover.jpg',
        },
      ],
      undefined,
      undefined,
      { fetchImpl: mockFetch, maxTikTokBytes: 1024 }
    );

    expect(prepared).toHaveLength(1);
    expect(prepared[0].type).toBe('image');
    expect(prepared[0].url).toBe('https://p16-sign.tiktokcdn.com/cover.jpg');
  });

  it('emits video media attachment with thumbnailUrl from tiktokAdapter official embed', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      const state = {
        source: {
          data: {
            profile: {
              userInfo: { uniqueId: 'kulinertok', nickname: 'Kuliner Tok' },
              videoList: [
                {
                  id: '7717801318034787615',
                  desc: 'Bakso viral Semarang!',
                  coverUrl: 'https://p16-sign.tiktokcdn.com/thumb.jpg',
                  playAddr: 'https://v19.tiktokcdn.com/clip.mp4',
                  authorUniqueId: 'kulinertok',
                  createTime: 1765500000,
                },
              ],
            },
          },
        },
      };
      return new Response(
        `<script id="__FRONTITY_CONNECT_STATE__">${JSON.stringify(state)}</script>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }) as typeof fetch;

    try {
      const source: SourceRecord = {
        id: 'src-tt',
        workspaceId: 'default',
        type: 'tiktok',
        name: 'TikTok Kuliner',
        config: { username: '@kulinertok' },
        pollIntervalSec: 300,
        enabled: true,
        seeded: false,
        lastPolledAt: null,
        lastError: null,
        createdAt: '',
      };
      const posts = await tiktokAdapter.fetchLatest(source, {
        settings: {} as never,
        updateSourceConfig: () => {},
      });
      expect(posts).toHaveLength(1);
      expect(posts[0].media).toHaveLength(1);
      expect(posts[0].media[0]).toEqual({
        type: 'video',
        url: 'https://www.tiktok.com/@kulinertok/video/7717801318034787615',
        mimeType: 'video/mp4',
        filename: 'tiktok-7717801318034787615.mp4',
        thumbnailUrl: 'https://p16-sign.tiktokcdn.com/thumb.jpg',
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('uploads video buffers to Discord webhook and falls back gracefully when oversized', async () => {
    const origFetch = globalThis.fetch;
    const calls: Array<{ body: BodyInit | null | undefined; isFormData: boolean }> = [];

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        body: init?.body,
        isFormData: init?.body instanceof FormData,
      });
      return new Response(JSON.stringify({ id: `discord-${calls.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const dest: DestinationRecord = {
      id: 'dest-dc',
      workspaceId: 'default',
      type: 'discord',
      name: 'Discord Test',
      enabled: true,
      config: { webhookUrl: 'https://discord.com/api/webhooks/123/token' },
      createdAt: '',
    };

    try {
      // 1. Small video buffer -> multipart upload with files[0]
      const res1 = await discordAdapter.publish(
        dest,
        {
          text: 'Video TikTok baru!',
          media: [
            {
              type: 'video',
              url: 'https://www.tiktok.com/@demo/video/7717801318034787615',
              buffer: makeFakeMp4(512),
              mimeType: 'video/mp4',
              filename: 'tiktok-7717801318034787615.mp4',
            },
          ],
        },
        { settings: {} as never, dataDir: '' }
      );
      expect(res1.externalMessageId).toBe('discord-1');
      expect(calls[0].isFormData).toBe(true);
      const fd = calls[0].body as FormData;
      expect(fd.get('files[0]')).toBeTruthy();

      // 2. Oversized video buffer (>10MB) -> falls back to thumbnail embed + sourceUrl JSON
      const res2 = await discordAdapter.publish(
        dest,
        {
          text: 'Video besar!',
          sourceUrl: 'https://www.tiktok.com/@demo/video/7717801318034787615',
          media: [
            {
              type: 'video',
              url: 'https://www.tiktok.com/@demo/video/7717801318034787615',
              buffer: Buffer.alloc(MAX_DISCORD_UPLOAD_BYTES + 1024),
              mimeType: 'video/mp4',
              thumbnailUrl: 'https://p16-sign.tiktokcdn.com/cover.jpg',
            },
          ],
        },
        { settings: {} as never, dataDir: '' }
      );
      expect(res2.externalMessageId).toBe('discord-2');
      expect(calls[1].isFormData).toBe(false);
      const payload = JSON.parse(String(calls[1].body)) as {
        content: string;
        embeds: Array<{ image: { url: string } }>;
      };
      expect(payload.content).toContain('https://www.tiktok.com/@demo/video/7717801318034787615');
      expect(payload.embeds[0].image.url).toBe('https://p16-sign.tiktokcdn.com/cover.jpg');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('upgrades legacy image-only TikTok item rows to video media on insertItemIfNew', () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const src = repo.createSource({
      type: 'tiktok',
      name: 'TikTok Hanna',
      config: { username: 'hannachanml' },
      pollIntervalSec: 300,
    });

    const first = repo.insertItemIfNew(src.id, {
      externalId: '7717741840392342805',
      sourceType: 'tiktok',
      authorHandle: 'hannachanml',
      authorName: 'Hanna',
      text: 'Xavier Legend',
      url: 'https://www.tiktok.com/@hannachanml/video/7717741840392342805',
      publishedAt: '2026-12-14T00:00:00.000Z',
      media: [{ type: 'image', url: 'https://p16-sign.tiktokcdn.com/old-cover.jpg' }],
      metadata: {},
    });
    expect(first.isNew).toBe(true);
    expect(first.item.media[0].type).toBe('image');

    const upgraded = repo.insertItemIfNew(src.id, {
      externalId: '7717741840392342805',
      sourceType: 'tiktok',
      authorHandle: 'hannachanml',
      authorName: 'Hanna',
      text: 'Xavier Legend',
      url: 'https://www.tiktok.com/@hannachanml/video/7717741840392342805',
      publishedAt: '2026-12-14T00:00:00.000Z',
      media: [
        {
          type: 'video',
          url: 'https://www.tiktok.com/@hannachanml/video/7717741840392342805',
          mimeType: 'video/mp4',
          filename: 'tiktok-7717741840392342805.mp4',
          thumbnailUrl: 'https://p16-sign.tiktokcdn.com/new-cover.jpg',
        },
      ],
      metadata: {},
    });
    expect(upgraded.isNew).toBe(false);
    expect(upgraded.item.media[0].type).toBe('video');
    expect(upgraded.item.media[0].thumbnailUrl).toBe('https://p16-sign.tiktokcdn.com/new-cover.jpg');
    expect(repo.getItem(first.item.id)?.media[0].type).toBe('video');
    db.close();
  });

  it('retries transient fetch failed on TikTok embed and primes stream cache', async () => {
    const origFetch = globalThis.fetch;
    let attempts = 0;

    globalThis.fetch = (async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new TypeError('fetch failed');
      }
      const state = {
        source: {
          data: {
            profile: {
              userInfo: { uniqueId: 'hannachanml', nickname: 'Hanna' },
              videoList: [
                {
                  id: '7718772189842918676',
                  desc: 'MLBB video',
                  coverUrl: 'https://p16-sign.tiktokcdn.com/c.jpg',
                  playAddr: 'https://v3.tiktokcdn.com/cached-play.mp4',
                  authorUniqueId: 'hannachanml',
                  createTime: 1765600000,
                },
              ],
            },
          },
        },
      };
      const headers = new Headers({ 'Content-Type': 'text/html' });
      headers.append('set-cookie', 'tt_chain_token=primed; Path=/');
      return new Response(
        `<script id="__FRONTITY_CONNECT_STATE__">${JSON.stringify(state)}</script>`,
        { status: 200, headers }
      );
    }) as typeof fetch;

    try {
      const source: SourceRecord = {
        id: 'src-retry',
        workspaceId: 'default',
        type: 'tiktok',
        name: 'TikTok Hanna',
        config: { username: 'hannachanml' },
        pollIntervalSec: 300,
        enabled: true,
        seeded: true,
        lastPolledAt: null,
        lastError: null,
        createdAt: '',
      };
      const posts = await tiktokAdapter.fetchLatest(source, {
        settings: {} as never,
        updateSourceConfig: () => {},
      });
      expect(attempts).toBe(2);
      expect(posts).toHaveLength(1);

      // Stream target should now resolve straight from primed cache without calling fetch again
      const streamTarget = await resolveTikTokStreamTarget(
        'https://www.tiktok.com/@hannachanml/video/7718772189842918676',
        (async () => {
          throw new Error('should not fetch when cache is primed');
        }) as typeof fetch
      );
      expect(streamTarget?.url).toBe('https://v3.tiktokcdn.com/cached-play.mp4');
      expect(streamTarget?.headers.Cookie).toContain('tt_chain_token=primed');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
