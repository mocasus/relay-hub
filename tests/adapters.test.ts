import { describe, expect, it } from 'vitest';
import {
  buildRettiwtApiKey,
  cleanUsername,
  formatXErrorMessage,
  isTransientXNetworkError,
  normalizeRettiwtTweet,
  withXRetry,
} from '../src/server/adapters/sources/x-rettiwt.js';
import { parseRssFeedXml } from '../src/server/adapters/sources/rss.js';
import {
  extractYoutubeChannelIdFromInput,
  parseYoutubeAtomXml,
} from '../src/server/adapters/sources/youtube.js';
import {
  cleanTelegramChannelUsername,
  parseTelegramPublicHtml,
} from '../src/server/adapters/sources/telegram-public.js';
import {
  cleanBlueskyHandle,
  normalizeBlueskyFeed,
} from '../src/server/adapters/sources/bluesky.js';
import { combineSelfThreads } from '../src/server/engine/thread-combiner.js';
import { WahaClient } from '../src/server/adapters/destinations/whatsapp-waha.js';
import { BaileysSessionManager } from '../src/server/adapters/destinations/whatsapp-baileys.js';
import { telegramAdapter } from '../src/server/adapters/destinations/telegram.js';
import { parseXCookieInput } from '../src/shared/x-cookie.js';

describe('Source & Destination adapters', () => {
  it('cleans X usernames and encodes cookie API key', () => {
    expect(cleanUsername('@infoteknologi')).toBe('infoteknologi');
    expect(cleanUsername('https://x.com/infoteknologi?s=20')).toBe('infoteknologi');

    const encoded = buildRettiwtApiKey('abc123', 'csrf999');
    expect(encoded).toBeTruthy();
    expect(Buffer.from(encoded!, 'base64').toString('utf8')).toBe('auth_token=abc123;ct0=csrf999;twid=u%3D0;');
  });

  it('normalizes Rettiwt tweet and selects optimal MP4 video variant', () => {
    const post = normalizeRettiwtTweet(
      {
        id: '1900555666',
        createdAt: '2026-12-06T08:00:00.000Z',
        fullText: 'Video demo terbaru https://t.co/abc123XYZ',
        tweetBy: { userName: 'devnews', fullName: 'Dev News' },
        media: [
          {
            type: 'video',
            url: 'https://pbs.twimg.com/thumb.jpg',
            videos: [
              { bitrate: 256000, contentType: 'video/mp4', url: 'https://video.twimg.com/low.mp4' },
              { bitrate: 2176000, contentType: 'video/mp4', url: 'https://video.twimg.com/hd.mp4' },
              { bitrate: 8000000, contentType: 'video/mp4', url: 'https://video.twimg.com/4k.mp4' },
            ],
          },
        ],
      },
      'devnews'
    );

    expect(post.text).toBe('Video demo terbaru');
    expect(post.media).toHaveLength(1);
    expect(post.media[0].type).toBe('video');
    expect(post.media[0].url).toBe('https://video.twimg.com/hd.mp4');
  });

  it('parses RSS 2.0 feed items with enclosures', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>Tech Feed</title>
        <item>
          <guid>post-1</guid>
          <title>Rilis Node 24</title>
          <description><![CDATA[<p>Detail rilis lengkap.</p>]]></description>
          <link>https://example.org/node-24</link>
          <pubDate>Sun, 06 Dec 2026 08:00:00 GMT</pubDate>
          <enclosure url="https://example.org/cover.jpg" type="image/jpeg" />
        </item>
      </channel></rss>`;

    const posts = parseRssFeedXml(xml, 'Fallback');
    expect(posts).toHaveLength(1);
    expect(posts[0].externalId).toBe('post-1');
    expect(posts[0].media[0]?.url).toBe('https://example.org/cover.jpg');
  });

  it('sends text, image, and video payloads to WAHA @newsletter endpoint with X-Api-Key', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
      });
      return new Response(JSON.stringify({ id: 'true_120363@newsletter_MSG1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = new WahaClient('http://waha.local:3000', 'secret-key', 'default', mockFetch);

    await client.publish('120363123456@newsletter', { text: 'Halo WA!', media: [] });
    await client.publish('120363123456@newsletter', {
      text: 'Foto baru',
      media: [{ type: 'image', url: 'https://pbs.twimg.com/media/1.jpg' }],
    });
    await client.publish('120363123456@newsletter', {
      text: 'Video baru',
      media: [{ type: 'video', url: 'https://video.twimg.com/1.mp4', mimeType: 'video/mp4' }],
    });

    expect(calls[0].url).toBe('http://waha.local:3000/api/sendText');
    expect(calls[0].headers['X-Api-Key']).toBe('secret-key');
    expect(calls[0].body.chatId).toBe('120363123456@newsletter');

    expect(calls[1].url).toBe('http://waha.local:3000/api/sendImage');
    expect(calls[1].body.caption).toBe('Foto baru');

    expect(calls[2].url).toBe('http://waha.local:3000/api/sendVideo');
    expect((calls[2].body.file as { url: string }).url).toBe('https://video.twimg.com/1.mp4');
  });

  it('parses X cookies from JSON, cURL, raw header, and Base64 formats', () => {
    const jsonInput = JSON.stringify([
      { name: 'guest_id', value: 'v1%3A123' },
      { name: 'auth_token', value: 'token_abc1234567890' },
      { name: 'ct0', value: 'csrf_xyz0987654321' },
    ]);
    expect(parseXCookieInput(jsonInput)).toEqual({
      authToken: 'token_abc1234567890',
      ct0: 'csrf_xyz0987654321',
      format: 'json',
    });

    const curlInput = `curl 'https://x.com/home' -H 'cookie: lang=en; auth_token=token_curl12345; ct0=csrf_curl67890;'`;
    expect(parseXCookieInput(curlInput)).toEqual({
      authToken: 'token_curl12345',
      ct0: 'csrf_curl67890',
      format: 'curl',
    });

    const b64 = Buffer.from('auth_token=token_b64123456; ct0=csrf_b64654321;', 'utf8').toString('base64');
    expect(parseXCookieInput(b64)).toEqual({
      authToken: 'token_b64123456',
      ct0: 'csrf_b64654321',
      format: 'base64',
    });
  });

  it('parses YouTube Atom feeds and extracts channel IDs', () => {
    expect(extractYoutubeChannelIdFromInput('UC_x5XG1OV2P6uZZ5FSM9Ttw')).toBe('UC_x5XG1OV2P6uZZ5FSM9Ttw');
    expect(
      extractYoutubeChannelIdFromInput('https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw')
    ).toBe('UC_x5XG1OV2P6uZZ5FSM9Ttw');

    const ytXml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
        <title>Kuliner TV</title>
        <entry>
          <yt:videoId>dQw4w9WgXcQ</yt:videoId>
          <title>Review Bakso Enak</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"/>
          <author><name>Kuliner TV</name></author>
          <published>2026-12-06T10:00:00+00:00</published>
          <media:group>
            <media:thumbnail url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"/>
            <media:description>Kuah kaldunya mantap banget.</media:description>
          </media:group>
        </entry>
      </feed>`;

    const videos = parseYoutubeAtomXml(ytXml, 'Fallback');
    expect(videos).toHaveLength(1);
    expect(videos[0].sourceType).toBe('youtube');
    expect(videos[0].externalId).toBe('dQw4w9WgXcQ');
    expect(videos[0].text).toContain('Review Bakso Enak');
    expect(videos[0].media[0]?.url).toContain('hqdefault.jpg');
  });

  it('stitches sequential self-replies into a single combined thread post', () => {
    const t1 = normalizeRettiwtTweet(
      {
        id: '100',
        createdAt: '2026-12-06T10:00:00.000Z',
        fullText: 'Utas kuliner 1/2: Bakso enak',
        tweetBy: { userName: 'kuliner', fullName: 'Kuliner' },
      },
      'kuliner'
    );
    const t2 = normalizeRettiwtTweet(
      {
        id: '101',
        createdAt: '2026-12-06T10:01:00.000Z',
        fullText: 'Utas kuliner 2/2: Lokasi dekat kampus',
        replyTo: '100',
        tweetBy: { userName: 'kuliner', fullName: 'Kuliner' },
        media: [{ type: 'photo', url: 'https://pbs.twimg.com/media/thread.jpg' }],
      },
      'kuliner'
    );
    const externalReply = normalizeRettiwtTweet(
      {
        id: '102',
        createdAt: '2026-12-06T10:02:00.000Z',
        fullText: 'Balasan ke orang lain',
        replyTo: '99999',
        tweetBy: { userName: 'kuliner', fullName: 'Kuliner' },
      },
      'kuliner'
    );

    const combined = combineSelfThreads([{ post: t1 }, { post: t2 }, { post: externalReply }]);
    expect(combined).toHaveLength(2);
    expect(combined[0].post.externalId).toBe('100');
    expect(combined[0].post.text).toBe('Utas kuliner 1/2: Bakso enak\n\nUtas kuliner 2/2: Lokasi dekat kampus');
    expect(combined[0].post.metadata.threadCount).toBe(2);
    expect(combined[0].post.metadata.isReply).toBe(false);
    expect(combined[0].post.media).toHaveLength(1);
    expect(combined[1].post.externalId).toBe('102');
    expect(combined[1].post.metadata.isReply).toBe(true);
  });

  it('parses Telegram public channel HTML and Bluesky feed items', () => {
    expect(cleanTelegramChannelUsername('https://t.me/s/infosemarang')).toBe('infosemarang');
    const tgHtml = `
      <div class="tgme_channel_info_header_title"><span>Info Semarang</span></div>
      <div class="tgme_widget_message_wrap">
        <div class="tgme_widget_message" data-post="infosemarang/42">
          <div class="tgme_widget_message_text">Bakso baru buka di dekat kampus!<br/>Harga mulai 12rb.</div>
          <a class="tgme_widget_message_photo_wrap" style="background-image:url('https://cdn.t.me/photo42.jpg')"></a>
          <time datetime="2026-12-06T12:00:00+00:00"></time>
        </div>
      </div>`;
    const tgPosts = parseTelegramPublicHtml(tgHtml, 'infosemarang');
    expect(tgPosts).toHaveLength(1);
    expect(tgPosts[0].externalId).toBe('42');
    expect(tgPosts[0].media[0]?.url).toBe('https://cdn.t.me/photo42.jpg');

    expect(cleanBlueskyHandle('https://bsky.app/profile/kuliner.bsky.social')).toBe('kuliner.bsky.social');
    const bskyPosts = normalizeBlueskyFeed(
      [
        {
          post: {
            uri: 'at://did:plc:123/app.bsky.feed.post/3lbxyz',
            author: { handle: 'kuliner.bsky.social', displayName: 'Kuliner Bsky' },
            record: { text: 'Kopi susu enak di Tembalang', createdAt: '2026-12-06T12:30:00Z' },
            embed: { images: [{ fullsize: 'https://cdn.bsky.app/img1.jpg' }] },
          },
        },
      ],
      'kuliner.bsky.social'
    );
    expect(bskyPosts).toHaveLength(1);
    expect(bskyPosts[0].externalId).toBe('3lbxyz');
    expect(bskyPosts[0].media[0]?.url).toBe('https://cdn.bsky.app/img1.jpg');
  });

  it('retries transient X network errors and formats clear network failure messages', async () => {
    expect(isTransientXNetworkError(new Error('read ECONNRESET'))).toBe(true);
    expect(isTransientXNetworkError(new Error('socket hang up'))).toBe(true);
    expect(isTransientXNetworkError(new Error('connect ETIMEDOUT 172.66.0.227:443'))).toBe(true);
    expect(isTransientXNetworkError(new Error('getaddrinfo ENOTFOUND x.com'))).toBe(true);
    expect(isTransientXNetworkError(new Error('Unknown error'))).toBe(true);
    expect(isTransientXNetworkError(new Error('Akun X @demo tidak ditemukan'))).toBe(false);

    const seenAttempts: number[] = [];
    const recovered = await withXRetry(
      async (attempt) => {
        seenAttempts.push(attempt);
        if (attempt < 2) throw new Error(attempt === 0 ? 'read ECONNRESET' : 'socket hang up');
        return 'ok';
      },
      { maxAttempts: 3, baseDelayMs: 0 }
    );
    expect(recovered).toBe('ok');
    expect(seenAttempts).toEqual([0, 1, 2]);

    let authAttempts = 0;
    await expect(
      withXRetry(
        async () => {
          authAttempts += 1;
          throw new Error('Akun X @demo tidak ditemukan');
        },
        { maxAttempts: 3, baseDelayMs: 0 }
      )
    ).rejects.toThrow('Akun X @demo tidak ditemukan');
    expect(authAttempts).toBe(1);

    expect(formatXErrorMessage(new Error('read ECONNRESET'))).toContain('Koneksi ke x.com terputus sementara');
    expect(formatXErrorMessage(new Error('read ECONNRESET'))).toContain('read ECONNRESET');
  });

  it('publishes all photos and mixed media in Baileys, WAHA, and Telegram sendMediaGroup', async () => {
    // 1. Baileys multi-photo + mixed video
    const baileysSent: Array<{ jid: string; msg: Record<string, unknown> }> = [];
    const manager = new BaileysSessionManager('test-multi') as unknown as {
      status: string;
      sock: { sendMessage: (jid: string, msg: Record<string, unknown>) => Promise<{ key: { id: string } }> };
      publish: BaileysSessionManager['publish'];
    };
    manager.status = 'CONNECTED';
    manager.sock = {
      sendMessage: async (jid, msg) => {
        baileysSent.push({ jid, msg });
        return { key: { id: `msg-${baileysSent.length}` } };
      },
    };

    const baileysRes = await manager.publish(
      '120363999@newsletter',
      {
        text: 'Galeri 3 media',
        media: [
          { type: 'image', url: 'https://cdn.example/1.jpg' },
          { type: 'image', url: 'https://cdn.example/2.jpg' },
          { type: 'video', url: 'https://cdn.example/3.mp4', mimeType: 'video/mp4' },
        ],
      },
      { interMediaDelayMs: 0 }
    );
    expect(baileysRes.externalMessageId).toBe('msg-1');
    expect(baileysSent).toHaveLength(3);
    expect(baileysSent[0].msg.caption).toBe('Galeri 3 media');
    expect(baileysSent[1].msg.caption).toBe('');
    expect(baileysSent[2].msg.video).toEqual({ url: 'https://cdn.example/3.mp4' });
    expect(baileysSent[2].msg.caption).toBe('');

    // 2. WAHA mixed video + photo
    const wahaCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const wahaClient = new WahaClient('http://waha.local:3000', 'k', 'default', async (input, init) => {
      wahaCalls.push({
        url: String(input),
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
      });
      return new Response(JSON.stringify({ id: `waha-${wahaCalls.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const wahaRes = await wahaClient.publish(
      '120363999@newsletter',
      {
        text: 'Video + Foto',
        media: [
          { type: 'video', url: 'https://cdn.example/clip.mp4' },
          { type: 'image', url: 'https://cdn.example/poster.jpg' },
        ],
      },
      { interMediaDelayMs: 0 }
    );
    expect(wahaRes.externalMessageId).toBe('waha-1');
    expect(wahaCalls).toHaveLength(2);
    expect(wahaCalls[0].url).toBe('http://waha.local:3000/api/sendVideo');
    expect(wahaCalls[0].body.caption).toBe('Video + Foto');
    expect(wahaCalls[1].url).toBe('http://waha.local:3000/api/sendImage');
    expect(wahaCalls[1].body.caption).toBe('');

    // 3. Telegram sendMediaGroup (URL album)
    const origFetch = globalThis.fetch;
    const tgCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      tgCalls.push({
        url: String(input),
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
      });
      return new Response(JSON.stringify({ ok: true, result: [{ message_id: 701 }, { message_id: 702 }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const tgRes = await telegramAdapter.publish(
        {
          id: 'd1',
          workspaceId: 'default',
          type: 'telegram',
          name: 'TG Test',
          enabled: true,
          config: { botToken: '123:abc', chatId: '@testch' },
          createdAt: '',
        },
        {
          text: 'Album Telegram',
          media: [
            { type: 'image', url: 'https://cdn.example/a.jpg' },
            { type: 'image', url: 'https://cdn.example/b.jpg' },
          ],
        },
        { settings: {} as never, dataDir: '' }
      );
      expect(tgRes.externalMessageId).toBe('701');
      expect(tgCalls).toHaveLength(1);
      expect(tgCalls[0].url).toBe('https://api.telegram.org/bot123:abc/sendMediaGroup');
      const album = tgCalls[0].body.media as Array<{ type: string; media: string; caption?: string }>;
      expect(album).toHaveLength(2);
      expect(album[0]).toEqual({ type: 'photo', media: 'https://cdn.example/a.jpg', caption: 'Album Telegram' });
      expect(album[1]).toEqual({ type: 'photo', media: 'https://cdn.example/b.jpg' });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
