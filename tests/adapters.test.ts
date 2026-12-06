import { describe, expect, it } from 'vitest';
import {
  buildRettiwtApiKey,
  cleanUsername,
  normalizeRettiwtTweet,
} from '../src/server/adapters/sources/x-rettiwt.js';
import { parseRssFeedXml } from '../src/server/adapters/sources/rss.js';
import { WahaClient } from '../src/server/adapters/destinations/whatsapp-waha.js';
import { parseXCookieInput } from '../src/shared/x-cookie.js';

describe('Source & Destination adapters', () => {
  it('cleans X usernames and encodes cookie API key', () => {
    expect(cleanUsername('@infoteknologi')).toBe('infoteknologi');
    expect(cleanUsername('https://x.com/infoteknologi?s=20')).toBe('infoteknologi');

    const encoded = buildRettiwtApiKey('abc123', 'csrf999');
    expect(encoded).toBeTruthy();
    expect(Buffer.from(encoded!, 'base64').toString('utf8')).toBe('auth_token=abc123; ct0=csrf999; twid=u%3D0;');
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
});
