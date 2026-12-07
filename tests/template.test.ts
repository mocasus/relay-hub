import { describe, expect, it } from 'vitest';
import {
  computeQuietHoursDelaySec,
  passesRouteFilters,
  renderTemplate,
} from '../src/server/engine/template.js';
import { normalizeRettiwtTweet } from '../src/server/adapters/sources/x-rettiwt.js';
import { DEFAULT_FILTERS } from '../src/server/db/repositories.js';

describe('Route filters and template engine', () => {
  it('skips replies and reposts by default', () => {
    const reply = passesRouteFilters(
      { text: '@someone hi', media: [], metadata: { isReply: true } },
      DEFAULT_FILTERS
    );
    expect(reply.allowed).toBe(false);

    const repost = passesRouteFilters(
      { text: 'RT @news update', media: [], metadata: { isRepost: true } },
      DEFAULT_FILTERS
    );
    expect(repost.allowed).toBe(false);

    const normal = passesRouteFilters(
      { text: 'Original update', media: [], metadata: {} },
      DEFAULT_FILTERS
    );
    expect(normal.allowed).toBe(true);
  });

  it('enforces mediaOnly and keyword rules', () => {
    const filters = {
      ...DEFAULT_FILTERS,
      mediaOnly: true,
      includeKeywords: ['rilis', 'update'],
      excludeKeywords: ['iklan'],
    };

    expect(
      passesRouteFilters({ text: 'Update terbaru', media: [], metadata: {} }, filters).allowed
    ).toBe(false);

    expect(
      passesRouteFilters(
        {
          text: 'Update terbaru tanpa promo',
          media: [{ type: 'image', url: 'https://img.test/a.jpg' }],
          metadata: {},
        },
        filters
      ).allowed
    ).toBe(true);

    expect(
      passesRouteFilters(
        {
          text: 'Update terbaru iklan sponsor',
          media: [{ type: 'image', url: 'https://img.test/a.jpg' }],
          metadata: {},
        },
        filters
      ).allowed
    ).toBe(false);
  });

  it('renders template variables cleanly', () => {
    const out = renderTemplate('{{text}}\n\n— @{{authorHandle}}\n{{url}}', {
      text: 'Halo saluran WA!',
      authorName: 'Info Tech',
      authorHandle: 'infotech',
      url: 'https://x.com/infotech/status/123',
      publishedAt: '2026-12-06T09:00:00.000Z',
    });

    expect(out).toBe('Halo saluran WA!\n\n— @infotech\nhttps://x.com/infotech/status/123');
  });

  it('supports complex route filters, text transforms, and overnight quiet hours', () => {
    const filters = {
      ...DEFAULT_FILTERS,
      skipQuotes: true,
      mediaTypes: 'video' as const,
      minTextLength: 10,
      regexInclude: 'kuliner|makan',
      regexExclude: 'judi|slot',
      stripUrls: true,
      replaceRules: [{ find: '@oldhandle', replace: '@kuliner_gunpat' }],
    };

    expect(
      passesRouteFilters({ text: 'makan yuk', media: [{ type: 'video', url: 'v.mp4' }], metadata: {} }, filters)
        .allowed
    ).toBe(false); // < 10 chars

    expect(
      passesRouteFilters(
        { text: 'Rekomendasi kuliner malam di gunpat', media: [{ type: 'image', url: 'i.jpg' }], metadata: {} },
        filters
      ).allowed
    ).toBe(false); // image instead of video

    expect(
      passesRouteFilters(
        {
          text: 'Rekomendasi kuliner malam di gunpat',
          media: [{ type: 'video', url: 'v.mp4' }],
          metadata: {},
        },
        filters
      ).allowed
    ).toBe(true);

    const transformed = renderTemplate(
      '{{text}}',
      {
        text: 'Cek info @oldhandle https://t.co/xyz123 mantap',
        authorName: 'Kuliner',
        authorHandle: 'kuliner',
        url: 'https://x.com/kuliner/status/1',
        publishedAt: '2026-12-06T09:00:00.000Z',
      },
      filters
    );
    expect(transformed).toBe('Cek info @kuliner_gunpat mantap');

    const lateNight = new Date(2026, 11, 6, 23, 30, 0);
    expect(computeQuietHoursDelaySec('23:00', '06:00', lateNight)).toBe(6.5 * 3600);
    const noon = new Date(2026, 11, 6, 12, 0, 0);
    expect(computeQuietHoursDelaySec('23:00', '06:00', noon)).toBe(0);
  });

  it('strips RT @username: prefix automatically for clean text unless disabled', () => {
    const sample = {
      text: 'RT @bearnotbiru: Promo kopi sore ini diskon 40%!',
      authorName: 'Info Kopi',
      authorHandle: 'infokopi',
      url: 'https://x.com/infokopi/status/999',
      publishedAt: '2026-12-07T02:00:00.000Z',
    };

    expect(renderTemplate('{{text}}', sample, DEFAULT_FILTERS)).toBe(
      'Promo kopi sore ini diskon 40%!'
    );

    expect(
      renderTemplate('{{text}}', sample, { ...DEFAULT_FILTERS, stripRtPrefix: false })
    ).toBe('RT @bearnotbiru: Promo kopi sore ini diskon 40%!');
  });

  it('decodes HTML entities (&amp;, &gt;, &lt;, &quot;, &#39;, double-encoded) in X tweets and rendered templates', () => {
    const normalized = normalizeRettiwtTweet(
      {
        id: '123456',
        fullText: 'Kopi &amp; Roti: harga &gt; 20k &lt; 50k &amp;gt; &quot;enak&quot; &#39;banget&#39; https://t.co/abc?a=1&b=2',
        tweetBy: { userName: 'kopi_smg', fullName: 'Kopi &amp; Teh' },
        quoted: { fullText: 'A &amp; B &gt; C' },
      },
      'kopi_smg'
    );

    expect(normalized.text).toBe(
      'Kopi & Roti: harga > 20k < 50k > "enak" \'banget\' https://t.co/abc?a=1&b=2'
    );
    expect(normalized.authorName).toBe('Kopi & Teh');
    expect(normalized.metadata.quotedText).toBe('A & B > C');

    const rendered = renderTemplate('{{authorName}}: {{text}}', {
      text: 'Promo A &amp; B &gt; hemat &lt; 100k &#x27;ok&#x27;',
      authorName: 'Info &amp; Promo',
      authorHandle: 'infopromo',
      url: 'https://x.com/infopromo/status/1',
      publishedAt: '2026-12-08T00:00:00.000Z',
    });
    expect(rendered).toBe('Info & Promo: Promo A & B > hemat < 100k \'ok\'');
  });
});
