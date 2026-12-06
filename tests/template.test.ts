import { describe, expect, it } from 'vitest';
import { passesRouteFilters, renderTemplate } from '../src/server/engine/template.js';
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
});
