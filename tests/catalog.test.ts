import { describe, expect, it } from 'vitest';
import {
  configPreviewFor,
  getCatalogEntry,
  listPopularTopics,
  searchCatalog,
} from '../src/server/catalog/index.js';
import { ENTRIES } from '../src/server/catalog/data.js';

describe('smart source recommendation catalog', () => {
  it('matches the mlbb topic for "MLBB" with at least 5 recommendations including x', () => {
    const result = searchCatalog('MLBB');
    expect(result.topic?.id).toBe('mlbb');
    expect(result.topic?.matched).toBe(true);
    expect(result.recommendations.length).toBeGreaterThanOrEqual(5);
    expect(result.recommendations.some((rec) => rec.platform === 'x')).toBe(true);
    expect(result.recommendations[0]?.verified).toBe(true);
  });

  it('matches mlbb for the "mobile legends" alias and disambiguates plain "ml"', () => {
    expect(searchCatalog('mobile legends').topic?.id).toBe('mlbb');
    expect(searchCatalog('mobile-legends').topic?.id).toBe('mlbb');
    expect(searchCatalog('ml').topic?.id).toBe('mlbb');
    expect(searchCatalog('machine learning').topic?.id).toBe('ai');
  });

  it('filters recommendations by platform', () => {
    const youtubeOnly = searchCatalog('MLBB', ['youtube']);
    expect(youtubeOnly.topic?.id).toBe('mlbb');
    expect(youtubeOnly.recommendations.length).toBeGreaterThanOrEqual(1);
    expect(youtubeOnly.recommendations.every((rec) => rec.platform === 'youtube')).toBe(true);

    const rssOnly = searchCatalog('MLBB', ['rss']);
    expect(rssOnly.recommendations.every((rec) => rec.platform === 'rss')).toBe(true);
  });

  it('returns topic null for an unknown query', () => {
    const result = searchCatalog('zzqqx unknown');
    expect(result.topic).toBeNull();
  });

  it('falls back to fuzzy entry matching when no topic matches', () => {
    const result = searchCatalog('karpathy');
    expect(result.topic).toBeNull();
    expect(result.recommendations.some((rec) => rec.handle === 'karpathy')).toBe(true);
  });

  it('builds configPreview with the correct key per platform', () => {
    const xEntry = getCatalogEntry('mlbb-x-esports');
    expect(xEntry).toBeDefined();
    expect(configPreviewFor(xEntry!)).toEqual({ username: 'MLBB_esports' });

    const youtubeEntry = getCatalogEntry('mlbb-youtube');
    expect(configPreviewFor(youtubeEntry!)).toEqual({ channelInput: '@MobileLegendsGame' });

    const rssEntry = getCatalogEntry('ai-rss-arxiv-ai');
    expect(configPreviewFor(rssEntry!)).toEqual({ feedUrl: 'https://arxiv.org/rss/cs.AI' });

    const githubEntry = getCatalogEntry('dev-github-nextjs');
    expect(configPreviewFor(githubEntry!)).toEqual({ repo: 'vercel/next.js' });

    const searchResult = searchCatalog('programming');
    expect(searchResult.topic?.id).toBe('devtools');
    const githubRec = searchResult.recommendations.find((rec) => rec.platform === 'github-releases');
    expect(githubRec?.configPreview).toEqual({ repo: 'vercel/next.js' });
    const xRec = searchResult.recommendations.find((rec) => rec.platform === 'x');
    expect(Object.keys(xRec!.configPreview)).toEqual(['username']);
  });

  it('round-trips getCatalogEntry for a search recommendation', () => {
    const first = searchCatalog('MLBB').recommendations[0];
    const entry = getCatalogEntry(first.catalogId);
    expect(entry).toBeDefined();
    expect(entry?.id).toBe(first.catalogId);
    expect(entry?.platform).toBe(first.platform);
    expect(entry?.handle).toBe(first.handle);
    expect(entry?.displayName).toBe(first.displayName);
    expect(getCatalogEntry('tidak-ada')).toBeUndefined();
  });

  it('lists popular topics and keeps entry ids unique', () => {
    const popular = listPopularTopics();
    expect(popular.some((topic) => topic.id === 'mlbb')).toBe(true);
    expect(popular.every((topic) => topic.popular)).toBe(true);
    expect(ENTRIES.length).toBeGreaterThanOrEqual(35);
    expect(new Set(ENTRIES.map((entry) => entry.id)).size).toBe(ENTRIES.length);
  });

  it('matches mlbb for a stray trailing apostrophe ("mobile legends\'")', () => {
    const result = searchCatalog("mobile legends'");
    expect(result.topic?.id).toBe('mlbb');
    expect(result.recommendations.length).toBeGreaterThanOrEqual(5);
    expect(result.recommendations.some((rec) => rec.platform === 'x')).toBe(true);
  });

  it('matches mlbb for quoted queries', () => {
    expect(searchCatalog("'MLBB'").topic?.id).toBe('mlbb');
    expect(searchCatalog('"mobile legends"').topic?.id).toBe('mlbb');
  });

  it('matches mlbb for the longer phrase "mobile legends bang bang"', () => {
    const result = searchCatalog('mobile legends bang bang');
    expect(result.topic?.id).toBe('mlbb');
    expect(result.recommendations.length).toBeGreaterThanOrEqual(5);
  });

  it('matches mlbb for reversed token order ("legends mobile")', () => {
    expect(searchCatalog('legends mobile').topic?.id).toBe('mlbb');
  });

  it('returns mlbb entries for "mlbb esports"', () => {
    const result = searchCatalog('mlbb esports');
    expect(result.recommendations.some((rec) => rec.catalogId.includes('mlbb'))).toBe(true);
  });

  it('returns no topic and no recommendations for empty or punctuation-only queries', () => {
    for (const query of ["'", '   ', '...']) {
      const result = searchCatalog(query);
      expect(result.topic).toBeNull();
      expect(result.recommendations).toEqual([]);
    }
  });
});
