import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  computeContentFingerprint,
  computeImageDHash,
  dHashDistance,
  extractUrlsFromText,
  isGenericAuthorFallback,
  isTextSimilar,
  mediaKeyForUrl,
  normalizeTextForDedup,
  normalizeUrlForDedup,
  textSimilarityPercent,
  tokenizeForDedup,
} from '../src/server/engine/dedup.js';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import { SourcePoller } from '../src/server/engine/poller.js';
import type { NormalizedPost } from '../src/shared/types.js';

const BASE_TOKENS =
  'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango';
const DISTINCT_TOKENS =
  'zebra yoyo xray whiskey victor uniform tango2 selangor melati anggrek kenanga teratai flamboyan kamboja cempaka seruni dahlia mawar tulip iris lilac';

function makePost(overrides: Partial<NormalizedPost> & { externalId: string }): NormalizedPost {
  return {
    externalId: overrides.externalId,
    sourceType: 'webhook',
    authorHandle: 'author',
    authorName: 'Author',
    text: overrides.text ?? 'hello world',
    url: overrides.url ?? `https://example.com/post/${overrides.externalId}`,
    publishedAt: new Date().toISOString(),
    media: overrides.media ?? [],
    metadata: overrides.metadata ?? {},
  };
}

describe('normalizeUrlForDedup', () => {
  it('strips www./m./mobile. prefixes and trailing slash', () => {
    expect(normalizeUrlForDedup('https://www.example.com/path/')).toBe('example.com/path');
    expect(normalizeUrlForDedup('https://m.example.com/path')).toBe('example.com/path');
    expect(normalizeUrlForDedup('https://mobile.example.com/path/')).toBe('example.com/path');
  });

  it('maps twitter.com to x.com and drops tracking params + fragment', () => {
    expect(normalizeUrlForDedup('https://twitter.com/user/status/123?s=20&t=abc#frag')).toBe(
      'x.com/user/status/123'
    );
    expect(normalizeUrlForDedup('https://www.twitter.com/user/status/123?utm_source=x')).toBe(
      'x.com/user/status/123'
    );
    expect(normalizeUrlForDedup('https://mobile.twitter.com/user/status/123')).toBe(
      'x.com/user/status/123'
    );
  });

  it('maps youtu.be to youtube.com/watch?v=', () => {
    expect(normalizeUrlForDedup('https://youtu.be/ABC123xyz?t=10')).toBe(
      'youtube.com/watch?v=ABC123xyz'
    );
    expect(normalizeUrlForDedup('https://www.youtu.be/ABC123xyz')).toBe(
      'youtube.com/watch?v=ABC123xyz'
    );
  });

  it('strips tracking params and fragment but keeps meaningful params', () => {
    expect(normalizeUrlForDedup('https://example.com/a?utm_source=x&fbclid=1&ref=2#section')).toBe(
      'example.com/a'
    );
    expect(normalizeUrlForDedup('https://example.com/a?id=42&utm_medium=x')).toBe(
      'example.com/a?id=42'
    );
  });
});

describe('extractUrlsFromText', () => {
  it('extracts canonical URLs embedded in text and dedupes them', () => {
    const urls = extractUrlsFromText(
      'Baca https://www.twitter.com/user/status/1?s=20 dan https://x.com/user/status/1 lalu https://youtu.be/VID1.'
    );
    expect(urls).toContain('x.com/user/status/1');
    expect(urls).toContain('youtube.com/watch?v=VID1');
    expect(urls).toHaveLength(2);
  });
});

describe('computeContentFingerprint titleHash', () => {
  it('hashes only the normalized first line when long enough with >=3 tokens', () => {
    const a = computeContentFingerprint({
      text: 'Judul berita besar hari ini rilis\nisi pertama yang lengkap',
    });
    const b = computeContentFingerprint({
      text: 'Judul berita besar hari ini rilis\nisi kedua yang berbeda total',
    });
    expect(a.titleHash).toBeTruthy();
    expect(a.titleHash).toBe(b.titleHash);
    expect(a.textHash).not.toBe(b.textHash);
  });

  it('returns null titleHash for short or <3-token first lines', () => {
    expect(computeContentFingerprint({ text: 'Hi\nkonten panjang sekali di sini ya' }).titleHash).toBeNull();
    expect(computeContentFingerprint({ text: 'Berita besar\nkonten panjang sekali di sini ya' }).titleHash).toBeNull();
  });

  it('exposes normalizedText, tokens, urlsInText and mediaKeys', () => {
    const fp = computeContentFingerprint({
      text: 'Halo Dunia! Lihat https://example.com/a?utm_source=x',
      url: 'https://example.com/a',
      media: [{ url: 'https://i.ytimg.com/vi/VID1/hqdefault.jpg' }],
    });
    expect(fp.normalizedText).toContain('halo dunia');
    expect(fp.tokens).toEqual(tokenizeForDedup(fp.normalizedText));
    expect(fp.urlsInText).toEqual(['example.com/a']);
    expect(fp.mediaKeys).toEqual(['ytvi:VID1']);
    expect(fp.canonicalUrl).toBe('example.com/a');
  });
});

describe('text similarity', () => {
  it('identical tokens = 100 and similar', () => {
    const tokens = tokenizeForDedup(BASE_TOKENS);
    expect(textSimilarityPercent(tokens, [...tokens])).toBe(100);
    expect(isTextSimilar(tokens, [...tokens])).toBe(true);
  });

  it('truncated containment >=85 passes', () => {
    const full = tokenizeForDedup(BASE_TOKENS);
    const truncated = full.slice(0, 17);
    expect(textSimilarityPercent(full, truncated)).toBe(100);
    expect(isTextSimilar(full, truncated)).toBe(true);
  });

  it('distinct texts <85 fail', () => {
    const a = tokenizeForDedup(BASE_TOKENS);
    const b = [...tokenizeForDedup(BASE_TOKENS).slice(0, 10), ...tokenizeForDedup(DISTINCT_TOKENS).slice(0, 10)];
    expect(textSimilarityPercent(a, b)).toBeLessThan(85);
    expect(isTextSimilar(a, b)).toBe(false);
  });

  it('never similar-matches when min token count <5 even if identical', () => {
    const short = ['one', 'two', 'three'];
    expect(textSimilarityPercent(short, [...short])).toBe(100);
    expect(isTextSimilar(short, [...short])).toBe(false);
  });
});

describe('generic author fallback guard', () => {
  it('detects adapter fallback templates after normalization', () => {
    expect(isGenericAuthorFallback(normalizeTextForDedup('Postingan baru dari @someone'))).toBe(true);
    expect(isGenericAuthorFallback(normalizeTextForDedup('Video TikTok baru dari @someone'))).toBe(true);
  });

  it('nulls textHash/titleHash for generic text but keeps URL layer', () => {
    const fp = computeContentFingerprint({
      text: 'Postingan baru dari @someone',
      url: 'https://example.com/some/post',
    });
    expect(fp.textHash).toBeNull();
    expect(fp.titleHash).toBeNull();
    expect(fp.canonicalUrl).toBe('example.com/some/post');
  });
});

describe('media keys', () => {
  it('youtube thumbnails collapse to ytvi:{id} regardless of size segment', () => {
    expect(mediaKeyForUrl('https://i.ytimg.com/vi/ABC123/hqdefault.jpg')).toBe('ytvi:ABC123');
    expect(mediaKeyForUrl('https://i.ytimg.com/vi/ABC123/maxresdefault.jpg')).toBe('ytvi:ABC123');
  });

  it('twimg media strips :large/:small suffix and query', () => {
    expect(mediaKeyForUrl('https://pbs.twimg.com/media/Fxyz123:large')).toBe('twimg:Fxyz123');
    expect(mediaKeyForUrl('https://pbs.twimg.com/media/Fxyz123:small')).toBe('twimg:Fxyz123');
    expect(mediaKeyForUrl('https://pbs.twimg.com/media/Fxyz123?format=jpg&name=large')).toBe('twimg:Fxyz123');
  });

  it('other media URLs canonicalize lowercased and dedupe', () => {
    expect(mediaKeyForUrl('https://WWW.Example.COM/Image.JPG?utm_source=x')).toBe('example.com/image.jpg');
    const fp = computeContentFingerprint({
      text: 'some sufficiently long caption text here',
      media: [
        { url: 'https://i.ytimg.com/vi/ABC123/hqdefault.jpg' },
        { url: 'https://i.ytimg.com/vi/ABC123/maxresdefault.jpg' },
      ],
    });
    expect(fp.mediaKeys).toEqual(['ytvi:ABC123']);
  });
});

describe('cross-source dedup integration (repository)', () => {
  function setup() {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Tujuan',
      config: { channelJid: '120363000777@newsletter' },
    });
    const sourceA = repo.createSource({ type: 'webhook', name: 'Sumber A', config: {} });
    const sourceB = repo.createSource({ type: 'webhook', name: 'Sumber B', config: {} });
    const routeA = repo.createRoute({ sourceId: sourceA.id, destinationId: dest.id, autoPublish: true });
    repo.createRoute({ sourceId: sourceB.id, destinationId: dest.id, autoPublish: true });

    const titleLine = 'Judul berita besar hari ini rilis resmi';
    const postA = makePost({
      externalId: 'a-1',
      text: `${titleLine}\n${BASE_TOKENS}`,
      url: 'https://example.com/story-a',
      media: [{ type: 'image', url: 'https://i.ytimg.com/vi/VID999/hqdefault.jpg' }],
    });
    const { item: itemA } = repo.insertItemIfNew(sourceA.id, postA);
    const fpA = computeContentFingerprint({ text: postA.text, url: postA.url, media: postA.media });
    repo.enqueueDelivery({
      routeId: routeA.id,
      itemId: itemA.id,
      destinationId: dest.id,
      status: 'PENDING',
      renderedText: postA.text,
      contentHash: fpA.textHash,
      titleHash: fpA.titleHash,
      canonicalUrl: fpA.canonicalUrl,
    });
    return { db, repo, dest, sourceA, sourceB, postA, titleLine };
  }

  it('matches same title from another source (different URL)', () => {
    const { db, repo, dest, titleLine } = setup();
    const dup = repo.hasRecentDuplicateForDestination(
      dest.id,
      {
        text: `${titleLine}\n${DISTINCT_TOKENS}`,
        url: 'https://other.example.org/beda-sama-sekali',
      },
      48
    );
    expect(dup.isDuplicate).toBe(true);
    expect(dup.matchedReason).toBe('judul sama');
    expect(dup.matchedSourceName).toBe('Sumber A');
    db.close();
  });

  it('matches same media (different thumbnail size) from another source', () => {
    const { db, repo, dest } = setup();
    const dup = repo.hasRecentDuplicateForDestination(
      dest.id,
      {
        text: DISTINCT_TOKENS,
        url: 'https://other.example.org/video-lain',
        media: [{ type: 'image', url: 'https://i.ytimg.com/vi/VID999/maxresdefault.jpg' }],
      },
      48
    );
    expect(dup.isDuplicate).toBe(true);
    expect(dup.matchedReason).toBe('media sama');
    expect(dup.matchedSourceName).toBe('Sumber A');
    db.close();
  });

  it('matches near-duplicate text (truncated containment) from another source', () => {
    const { db, repo, dest, postA } = setup();
    const flatTokens = tokenizeForDedup(normalizeTextForDedup(postA.text));
    const truncated = flatTokens.slice(0, flatTokens.length - 2).join(' ');
    const dup = repo.hasRecentDuplicateForDestination(
      dest.id,
      { text: truncated, url: 'https://other.example.org/ringkasan-lain' },
      48
    );
    expect(dup.isDuplicate).toBe(true);
    expect(dup.matchedReason).toMatch(/^isi mirip \d+%$/);
    expect(dup.matchedSourceName).toBe('Sumber A');
    db.close();
  });

  it('does not match distinct content', () => {
    const { db, repo, dest } = setup();
    const dup = repo.hasRecentDuplicateForDestination(
      dest.id,
      { text: DISTINCT_TOKENS, url: 'https://other.example.org/uniqueness' },
      48
    );
    expect(dup.isDuplicate).toBe(false);
    db.close();
  });

  it('generic fallback posts never match on text/title alone', () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Generic',
      config: { channelJid: '120363000778@newsletter' },
    });
    const sourceA = repo.createSource({ type: 'webhook', name: 'Sumber Generic A', config: {} });
    const routeA = repo.createRoute({ sourceId: sourceA.id, destinationId: dest.id, autoPublish: true });
    const genericPost = makePost({
      externalId: 'g-1',
      text: 'Postingan baru dari @sameauthor',
      url: 'https://example.com/generic-a',
    });
    const { item } = repo.insertItemIfNew(sourceA.id, genericPost);
    const fp = computeContentFingerprint({ text: genericPost.text, url: genericPost.url });
    repo.enqueueDelivery({
      routeId: routeA.id,
      itemId: item.id,
      destinationId: dest.id,
      status: 'PENDING',
      renderedText: genericPost.text,
      contentHash: fp.textHash,
      titleHash: fp.titleHash,
      canonicalUrl: fp.canonicalUrl,
    });
    const dup = repo.hasRecentDuplicateForDestination(
      dest.id,
      { text: 'Postingan baru dari @sameauthor', url: 'https://example.com/generic-b' },
      48
    );
    expect(dup.isDuplicate).toBe(false);
    db.close();
  });
});

describe('cross-source dedup integration (poller)', () => {
  it('second source similar post is SKIPPED with source name in lastError', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Poller',
      config: { channelJid: '120363000779@newsletter' },
    });
    const sourceA = repo.createSource({ type: 'webhook', name: 'Sumber Poller A', config: {} });
    const sourceB = repo.createSource({ type: 'webhook', name: 'Sumber Poller B', config: {} });
    repo.createRoute({ sourceId: sourceA.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });
    repo.createRoute({ sourceId: sourceB.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });

    const poller = new SourcePoller(repo);
    const postA = makePost({
      externalId: 'pa-1',
      text: BASE_TOKENS,
      url: 'https://example.com/poller-a',
    });
    const first = await poller.ingestExternalPost(sourceA.id, postA);
    expect(first.enqueuedCount).toBe(1);

    const truncated = tokenizeForDedup(BASE_TOKENS).slice(0, 18).join(' ');
    const postB = makePost({
      externalId: 'pb-1',
      text: truncated,
      url: 'https://mirror.example.org/poller-b',
    });
    const second = await poller.ingestExternalPost(sourceB.id, postB);
    expect(second.enqueuedCount).toBe(0);

    const deliveries = repo.listDeliveries();
    const skipped = deliveries.find((d) => d.status === 'SKIPPED');
    expect(skipped).toBeTruthy();
    expect(skipped?.lastError).toContain('Sumber Poller A');
    expect(skipped?.lastError).toContain('isi mirip');
    expect(skipped?.lastError).toContain('(48j terakhir)');
    db.close();
  });

  it('catches cross-source duplicate with hashtag pollution and short Indonesian/English phrasing', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran MLBB',
      config: { channelJid: '120363000881@newsletter' },
    });
    const srcA = repo.createSource({ type: 'webhook', name: '@realgodofmlbb', config: {} });
    const srcB = repo.createSource({ type: 'webhook', name: '@txtmlbb_', config: {} });
    repo.createRoute({ sourceId: srcA.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });
    repo.createRoute({ sourceId: srcB.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });

    const poller = new SourcePoller(repo);
    const first = await poller.ingestExternalPost(
      srcA.id,
      makePost({
        externalId: 'vex-1',
        text: 'MLBB NEW SKIN SURVEY-VEXANA #godofmlbb',
        url: 'https://x.com/realgodofmlbb/status/101',
      })
    );
    expect(first.enqueuedCount).toBe(1);

    const second = await poller.ingestExternalPost(
      srcB.id,
      makePost({
        externalId: 'vex-2',
        text: 'new vexana skin survey suka mana?',
        url: 'https://x.com/txtmlbb_/status/102',
      })
    );
    expect(second.enqueuedCount).toBe(0);
    const skipped = repo.listDeliveries().find((d) => d.status === 'SKIPPED');
    expect(skipped?.lastError).toContain('@realgodofmlbb');
    db.close();
  });

  it('catches cross-source duplicate with shared 4-word headline phrase and extra commentary', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran KOF',
      config: { channelJid: '120363000882@newsletter' },
    });
    const srcA = repo.createSource({ type: 'webhook', name: '@mlleaksfb', config: {} });
    const srcB = repo.createSource({ type: 'webhook', name: '@txtmlbb_', config: {} });
    repo.createRoute({ sourceId: srcA.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });
    repo.createRoute({ sourceId: srcB.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });

    const poller = new SourcePoller(repo);
    await poller.ingestExternalPost(
      srcA.id,
      makePost({
        externalId: 'kof-1',
        text: 'KOF Event Loading Screen for Next Year',
        url: 'https://x.com/mlleaksfb/status/201',
      })
    );

    const second = await poller.ingestExternalPost(
      srcB.id,
      makePost({
        externalId: 'kof-2',
        text: 'KOF Event Loading Screen for 2027 (possible resale early 2027) Kof 1997 gk ada ya bisa jadi',
        url: 'https://x.com/txtmlbb_/status/202',
      })
    );
    expect(second.enqueuedCount).toBe(0);
    db.close();
  });

  it('does not false-positive on distinct hero posts sharing identical TikTok hashtag spam', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran TikTok',
      config: { channelJid: '120363000883@newsletter' },
    });
    const src = repo.createSource({ type: 'webhook', name: 'TikTok @hannachanml', config: {} });
    repo.createRoute({ sourceId: src.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });

    const poller = new SourcePoller(repo);
    const r1 = await poller.ingestExternalPost(
      src.id,
      makePost({
        externalId: 'tt-1',
        text: 'Obsidia Nerf - Attributes & skill 1 (original server update) #mlbb #mobilelegends #mobilelegendsbangbang #mlbbcreatorbase',
        url: 'https://www.tiktok.com/@hannachanml/video/1',
      })
    );
    const r2 = await poller.ingestExternalPost(
      src.id,
      makePost({
        externalId: 'tt-2',
        text: 'Lancelot Buff - Skill 1, skill 2 & Ultimate (Original server update) #mlbb #mobilelegends #mobilelegendsbangbang #mlbbcreatorbase',
        url: 'https://www.tiktok.com/@hannachanml/video/2',
      })
    );
    const r3 = await poller.ingestExternalPost(
      src.id,
      makePost({
        externalId: 'tt-3',
        text: 'Zilong Buff - Passive, skill 2 & Ultimate (Original Update) #mlbb #mobilelegends #mobilelegendsbangbang #mlbbcreatorbase',
        url: 'https://www.tiktok.com/@hannachanml/video/3',
      })
    );
    expect(r1.enqueuedCount).toBe(1);
    expect(r2.enqueuedCount).toBe(1);
    expect(r3.enqueuedCount).toBe(1);
    db.close();
  });

  it('catches cross-language re-uploaded identical image via perceptual dHash even with different URLs and captions', async () => {
    // Generate a distinctive non-uniform promo image + a resized/recompressed copy + a visually distinct image
    const svgPromo = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240">
         <rect width="400" height="240" fill="#101828"/>
         <polygon points="0,0 240,0 120,240 0,240" fill="#f59e0b"/>
         <circle cx="310" cy="80" r="55" fill="#10b981"/>
         <rect x="210" y="160" width="160" height="50" fill="#ffffff"/>
       </svg>`
    );
    const svgOther = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240">
         <rect width="400" height="240" fill="#f8fafc"/>
         <rect x="20" y="20" width="360" height="70" fill="#0f172a"/>
         <circle cx="90" cy="180" r="45" fill="#ef4444"/>
       </svg>`
    );
    const imgOriginal = await sharp(svgPromo).jpeg({ quality: 92 }).toBuffer();
    const imgReuploaded = await sharp(svgPromo).resize(280, 168).jpeg({ quality: 72 }).toBuffer();
    const imgDistinct = await sharp(svgOther).jpeg({ quality: 90 }).toBuffer();

    const h1 = await computeImageDHash(imgOriginal);
    const h2 = await computeImageDHash(imgReuploaded);
    const h3 = await computeImageDHash(imgDistinct);
    expect(h1).toBeTruthy();
    expect(h2).toBeTruthy();
    expect(dHashDistance(h1!, h2!)).toBeLessThanOrEqual(6);
    expect(dHashDistance(h1!, h3!)).toBeGreaterThan(10);

    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Visual',
      config: { channelJid: '120363000884@newsletter' },
    });
    const srcId = repo.createSource({ type: 'webhook', name: '@txtmlbb_', config: {} });
    const srcEn = repo.createSource({ type: 'webhook', name: '@mlleaksfb', config: {} });
    repo.createRoute({ sourceId: srcId.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });
    repo.createRoute({ sourceId: srcEn.id, destinationId: dest.id, autoPublish: true, template: '{{text}}' });

    const fakeFetch: typeof fetch = async (input) => {
      const u = String(input);
      const body = u.includes('img-a') ? imgOriginal : u.includes('img-b') ? imgReuploaded : imgDistinct;
      return new Response(new Uint8Array(body), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    };

    const poller = new SourcePoller(repo, undefined, fakeFetch);
    const p1 = await poller.ingestExternalPost(
      srcId.id,
      makePost({
        externalId: 'val-id',
        text: 'skin terbaru valentina sudah hadir',
        url: 'https://x.com/txtmlbb_/status/301',
        media: [{ type: 'image', url: 'https://pbs.twimg.com/media/img-a.jpg' }],
      })
    );
    expect(p1.enqueuedCount).toBe(1);

    // Different language caption, different X CDN URL, re-uploaded same image -> MUST BE SKIPPED!
    const p2 = await poller.ingestExternalPost(
      srcEn.id,
      makePost({
        externalId: 'val-en',
        text: 'Valentina "Jewel of Envy" 2026 Mythic Skin Now Available',
        url: 'https://x.com/mlleaksfb/status/302',
        media: [{ type: 'image', url: 'https://pbs.twimg.com/media/img-b.jpg' }],
      })
    );
    expect(p2.enqueuedCount).toBe(0);
    const skipped = repo.listDeliveries().find((d) => d.status === 'SKIPPED');
    expect(skipped?.lastError).toContain('@txtmlbb_');
    expect(skipped?.lastError).toContain('gambar identik');

    // Visually distinct image -> MUST PASS!
    const p3 = await poller.ingestExternalPost(
      srcEn.id,
      makePost({
        externalId: 'other-en',
        text: 'Totally Different Patch Update Banner',
        url: 'https://x.com/mlleaksfb/status/303',
        media: [{ type: 'image', url: 'https://pbs.twimg.com/media/img-c.jpg' }],
      })
    );
    expect(p3.enqueuedCount).toBe(1);
    db.close();
  }, 20_000);
});