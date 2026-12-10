import { describe, expect, it } from 'vitest';

import { decodeHtmlEntities } from '../src/shared/html-entities.js';
import {
  computeContentFingerprint,
  normalizeTextForDedup,
  normalizeUrlForDedup,
} from '../src/server/engine/dedup.js';

describe('decodeHtmlEntities', () => {
  it('decodes named, decimal, and hex entities', () => {
    expect(decodeHtmlEntities('Tom &amp; Jerry &lt;3')).toBe('Tom & Jerry <3');
    expect(decodeHtmlEntities('&#65;&#x42;')).toBe('AB');
    expect(decodeHtmlEntities('&quot;hi&quot; &apos;ok&apos;')).toBe('"hi" \'ok\'');
  });

  it('unwraps double-encoded entities within three passes', () => {
    expect(decodeHtmlEntities('&amp;gt;')).toBe('>');
    expect(decodeHtmlEntities('&amp;amp;gt;')).toBe('>');
  });

  it('leaves unknown and out of range entities untouched', () => {
    expect(decodeHtmlEntities('&unknown;')).toBe('&unknown;');
    expect(decodeHtmlEntities('&#x110000;')).toBe('&#x110000;');
    expect(decodeHtmlEntities('no entities here')).toBe('no entities here');
    expect(decodeHtmlEntities('')).toBe('');
  });

  it('turns nbsp into a plain space', () => {
    expect(decodeHtmlEntities('a&nbsp;b')).toBe('a b');
  });
});

describe('normalizeTextForDedup', () => {
  it('lowercases, strips urls and punctuation, and collapses space', () => {
    expect(normalizeTextForDedup('Hello, WORLD! https://example.com/x  Again')).toBe(
      'hello world again'
    );
  });
});

describe('normalizeUrlForDedup', () => {
  it('drops tracking params and the trailing slash', () => {
    expect(normalizeUrlForDedup('https://Example.com/path/?utm_source=x&s=1&keep=2')).toBe(
      'example.com/path?keep=2'
    );
  });

  it('keeps an invalid url lowercased and trims empties', () => {
    expect(normalizeUrlForDedup('NOT A URL')).toBe('not a url');
    expect(normalizeUrlForDedup('  ')).toBe('');
  });
});

describe('computeContentFingerprint', () => {
  it('hashes only text with at least 16 normalized characters', () => {
    expect(computeContentFingerprint({ text: 'Mantap!' }).textHash).toBeNull();
    const fp = computeContentFingerprint({
      text: 'A fairly long piece of text here',
      url: 'https://example.com/a?utm_medium=x',
    });
    expect(fp.textHash).toMatch(/^[0-9a-f]{24}$/);
    expect(fp.canonicalUrl).toBe('example.com/a');
  });

  it('returns a null url when none was given', () => {
    expect(computeContentFingerprint({ text: 'short' }).canonicalUrl).toBeNull();
  });
});
