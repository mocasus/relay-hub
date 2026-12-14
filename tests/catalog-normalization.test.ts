import { describe, expect, it } from 'vitest';
import {
  normalizeCatalogSearchResponse,
  normalizeCatalogTopicsResponse,
  normalizeDiscoverResults,
  normalizeTopicQuery,
} from '../web/src/api.js';

describe('smart search response normalization (black-screen regression)', () => {
  it('turns an empty-object response (non-JSON 200 body parsed as {}) into an empty result', () => {
    const res = normalizeCatalogSearchResponse({});
    expect(res.topic).toBeNull();
    expect(Array.isArray(res.recommendations)).toBe(true);
    expect(res.recommendations.length).toBe(0);
  });

  it('turns nullish and error-shaped payloads into safe empty results', () => {
    for (const raw of [null, undefined, 'garbage', { error: 'Pencarian gagal (502)' }]) {
      const res = normalizeCatalogSearchResponse(raw);
      expect(res.topic).toBeNull();
      expect(res.recommendations).toEqual([]);
    }
    expect(normalizeCatalogTopicsResponse({}).topics).toEqual([]);
    expect(normalizeCatalogTopicsResponse(null).topics).toEqual([]);
    expect(normalizeDiscoverResults({}).length).toBe(0);
    expect(normalizeDiscoverResults({ error: 'Pencarian GitHub gagal' }).length).toBe(0);
  });

  it('passes through a valid catalog search response (empty-q and MLBB shapes)', () => {
    const emptyQ = normalizeCatalogSearchResponse({
      topic: null,
      recommendations: [],
      topics: [{ id: 'mlbb', label: 'Mobile Legends (MLBB)', aliases: ['mlbb'], platforms: ['x'], popular: true }],
    });
    expect(emptyQ.recommendations).toEqual([]);
    expect(emptyQ.topics?.[0]?.aliases).toEqual(['mlbb']);

    const mlbb = normalizeCatalogSearchResponse({
      topic: { id: 'mlbb', label: 'Mobile Legends (MLBB)', matched: true },
      recommendations: [
        {
          catalogId: 'mlbb-x-esports',
          platform: 'x',
          handle: 'MLBB_esports',
          displayName: 'MLBB Esports',
          description: 'Akun resmi',
          tags: ['mlbb'],
          verified: true,
          configPreview: { username: 'MLBB_esports' },
        },
      ],
    });
    expect(mlbb.topic?.id).toBe('mlbb');
    expect(mlbb.recommendations[0]?.handle).toBe('MLBB_esports');
    expect(mlbb.recommendations[0]?.configPreview).toEqual({ username: 'MLBB_esports' });
  });

  it('coerces malformed recommendation entries instead of leaking undefined fields', () => {
    const res = normalizeCatalogSearchResponse({
      topic: { id: 'x' },
      recommendations: [{ catalogId: 42, handle: null, tags: 'bukan-array', verified: 'yes' }],
    });
    const rec = res.recommendations[0];
    expect(rec?.catalogId).toBe('');
    expect(rec?.handle).toBe('');
    expect(rec?.tags).toEqual([]);
    expect(rec?.verified).toBe(false);
    expect(rec?.configPreview).toEqual({});
    expect(typeof rec?.platform).toBe('string');
  });

  it('normalizes discover results and drops entries without platform/handle', () => {
    const results = normalizeDiscoverResults({
      results: [
        {
          platform: 'bluesky',
          handle: 'mlbbot.bsky.social',
          displayName: 'MLB',
          description: 'desc',
          tags: [],
          verified: false,
        },
        { platform: 'github-releases', handle: 'owner/repo', stars: 12 },
        { platform: 'bluesky' },
        { handle: 'tanpa-platform.bsky.social' },
        'sampah',
      ],
    });
    expect(results.length).toBe(2);
    expect(results[0]?.configPreview).toEqual({});
    expect(results[1]?.displayName).toBe('owner/repo');
    expect(results[1]?.stars).toBe(12);
  });
});

describe('normalizeTopicQuery (smart-search stray-quote regression)', () => {
  it('strips a stray trailing apostrophe', () => {
    expect(normalizeTopicQuery("mobile legends'")).toBe('mobile legends');
  });

  it('strips surrounding quotes and preserves casing', () => {
    expect(normalizeTopicQuery("'MLBB'")).toBe('MLBB');
    expect(normalizeTopicQuery('"MLBB"')).toBe('MLBB');
    expect(normalizeTopicQuery('`MLBB`')).toBe('MLBB');
    expect(normalizeTopicQuery('\u201cMLBB\u201d')).toBe('MLBB');
    expect(normalizeTopicQuery('\u2018ai\u2019')).toBe('ai');
  });

  it('trims padded quoted input', () => {
    expect(normalizeTopicQuery('"  ai  "')).toBe('ai');
    expect(normalizeTopicQuery("  '  mobile legends  '  ")).toBe('mobile legends');
  });

  it('returns empty for quote-only and punctuation-only input', () => {
    expect(normalizeTopicQuery("'")).toBe('');
    expect(normalizeTopicQuery("\"'\"")).toBe('');
    expect(normalizeTopicQuery('...')).toBe('');
    expect(normalizeTopicQuery('   ')).toBe('');
  });

  it('strips edge punctuation repeatedly, interleaved with quotes', () => {
    expect(normalizeTopicQuery('crypto!!!')).toBe('crypto');
    expect(normalizeTopicQuery('...ai...')).toBe('ai');
    expect(normalizeTopicQuery(`"'ai'!"`)).toBe('ai');
  });

  it('collapses internal whitespace', () => {
    expect(normalizeTopicQuery('  mobile   legends  ')).toBe('mobile legends');
    expect(normalizeTopicQuery('ai\t\n  crypto')).toBe('ai crypto');
  });

  it('passes already-clean queries through unchanged', () => {
    expect(normalizeTopicQuery('MLBB')).toBe('MLBB');
    expect(normalizeTopicQuery('mobile legends')).toBe('mobile legends');
    expect(normalizeTopicQuery("don't")).toBe("don't");
  });
});
