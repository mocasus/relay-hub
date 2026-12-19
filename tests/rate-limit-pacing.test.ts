import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import { DeliveryWorker, resolveDestinationPacingMs } from '../src/server/engine/worker.js';
import type { DestinationAdapter } from '../src/server/adapters/destinations/types.js';
import {
  DestinationRateLimitError,
  normalizeRetryAfterSec,
  parseRetryAfterHeader,
} from '../src/server/adapters/destinations/rate-limit.js';
import { telegramAdapter } from '../src/server/adapters/destinations/telegram.js';
import { discordAdapter } from '../src/server/adapters/destinations/discord.js';
import { outboundWebhookAdapter } from '../src/server/adapters/destinations/webhook-out.js';
import type { NormalizedPost } from '../src/shared/types.js';

function makePost(id: string, text: string): NormalizedPost {
  return {
    externalId: id,
    sourceType: 'x',
    authorHandle: 'demo_user',
    authorName: 'Demo User',
    text,
    url: `https://x.com/demo_user/status/${id}`,
    publishedAt: new Date().toISOString(),
    media: [],
    metadata: {},
  };
}

describe('Destination pacing + 429 rate-limit handling', () => {
  it('parses Retry-After delta-seconds and HTTP-date headers', () => {
    const fromSeconds = parseRetryAfterHeader({ headers: { get: () => '120' } });
    expect(fromSeconds).toBe(120);

    const futureDate = new Date(Date.now() + 60_000).toUTCString();
    const fromDate = parseRetryAfterHeader({ headers: { get: () => futureDate } });
    expect(fromDate).toBeGreaterThan(0);
    expect(fromDate).toBeLessThanOrEqual(61);

    expect(parseRetryAfterHeader({ headers: { get: () => null } })).toBeNull();
    expect(parseRetryAfterHeader({ headers: { get: () => 'not-a-number' } })).toBeNull();
  });

  it('normalizes retry-after seconds into a safe 1s..6h window', () => {
    expect(normalizeRetryAfterSec(0)).toBe(30);
    expect(normalizeRetryAfterSec(-5)).toBe(30);
    expect(normalizeRetryAfterSec(0.4)).toBe(1);
    expect(normalizeRetryAfterSec(999_999)).toBe(6 * 60 * 60);

    const err = new DestinationRateLimitError('too many requests', 12.2);
    expect(err.retryAfterSec).toBe(13);
    expect(err.name).toBe('DestinationRateLimitError');
  });

  it('Telegram 429 with parameters.retry_after surfaces as DestinationRateLimitError', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: false,
          error_code: 429,
          description: 'Too Many Requests: retry after 45',
          parameters: { retry_after: 45 },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    try {
      await expect(
        telegramAdapter.publish(
          {
            id: 'd1',
            workspaceId: 'default',
            waAccountId: 'primary',
            type: 'telegram',
            name: 'TG Rate Limited',
            enabled: true,
            config: { botToken: '123:abc', chatId: '@testch' },
            watermarkMode: 'inherit',
            createdAt: '',
          },
          { text: 'Hello', media: [] },
          { settings: {} as never, dataDir: '' }
        )
      ).rejects.toMatchObject({ retryAfterSec: 45 });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('Discord 429 retry_after in body surfaces as DestinationRateLimitError', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'You are being rate limited.', retry_after: 7.5 }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    try {
      await expect(
        discordAdapter.publish(
          {
            id: 'd2',
            workspaceId: 'default',
            waAccountId: 'primary',
            type: 'discord',
            name: 'Discord Rate Limited',
            enabled: true,
            config: { webhookUrl: 'https://discord.com/api/webhooks/1/abc' },
            watermarkMode: 'inherit',
            createdAt: '',
          },
          { text: 'Hello', media: [] },
          { settings: {} as never, dataDir: '' }
        )
      ).rejects.toMatchObject({ retryAfterSec: 8 });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('outbound webhook 429 honors the Retry-After header', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response('slow down', { status: 429, headers: { 'Retry-After': '90' } })) as typeof fetch;

    try {
      await expect(
        outboundWebhookAdapter.publish(
          {
            id: 'd3',
            workspaceId: 'default',
            waAccountId: 'primary',
            type: 'webhook-out',
            name: 'WH Rate Limited',
            enabled: true,
            config: { url: 'https://hooks.example/relay' },
            watermarkMode: 'inherit',
            createdAt: '',
          },
          { text: 'Hello', media: [] },
          { settings: {} as never, dataDir: '' }
        )
      ).rejects.toMatchObject({ retryAfterSec: 90 });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('resolveDestinationPacingMs lets a destination override the workspace delay', () => {
    const settings = { minSendDelayMs: 15000 };
    expect(
      resolveDestinationPacingMs({ type: 'telegram', config: { chatId: '@x' } }, settings)
    ).toBe(15000);
    expect(
      resolveDestinationPacingMs({ type: 'telegram', config: { chatId: '@x', minSendDelayMs: 1000 } }, settings)
    ).toBe(1000);
    expect(
      resolveDestinationPacingMs({ type: 'discord', config: { webhookUrl: 'https://x', minSendDelayMs: 0 } }, settings)
    ).toBe(0);
    expect(
      resolveDestinationPacingMs({ type: 'discord', config: { minSendDelayMs: -5 } }, settings)
    ).toBe(0);
  });

  it('worker reschedules a rate-limited delivery without burning an attempt', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);

    const source = repo.createSource({ type: 'x', name: '@demo', config: { username: 'demo' } });
    repo.updateSource(source.id, { seeded: true });
    const dest = repo.createDestination({
      type: 'telegram',
      name: 'TG Cool',
      config: { botToken: '123:abc', chatId: '@cool' },
    });
    const route = repo.createRoute({ sourceId: source.id, destinationId: dest.id });
    const { item } = repo.insertItemIfNew(source.id, makePost('900', 'Rate limited post'));
    repo.enqueueDelivery({
      routeId: route.id,
      itemId: item.id,
      destinationId: dest.id,
      status: 'PENDING',
      renderedText: 'Rate limited post',
    });
    // A second ready delivery for the SAME destination must also be deferred
    // while the destination is in cooldown.
    const { item: item2 } = repo.insertItemIfNew(source.id, makePost('901', 'Second post'));
    repo.enqueueDelivery({
      routeId: route.id,
      itemId: item2.id,
      destinationId: dest.id,
      status: 'PENDING',
      renderedText: 'Second post',
    });

    let calls = 0;
    const rateLimitedAdapter: DestinationAdapter = {
      type: 'telegram',
      label: 'Rate Limited Telegram',
      validateConfig: () => {},
      publish: async () => {
        calls += 1;
        throw new DestinationRateLimitError('Telegram rate limit (429)', 60);
      },
    };

    const worker = new DeliveryWorker(repo, './data', () => rateLimitedAdapter);
    await worker.processNext({ skipDelay: true });

    const first = repo.listDeliveries().find((d) => d.itemId === item.id)!;
    expect(first.status).toBe('PENDING');
    expect(first.attempts).toBe(0);
    expect(first.lastError).toContain('429');
    expect(calls).toBe(1);

    // The cooldown branch defers the second job without calling the adapter.
    const workedAgain = await worker.processNext({ skipDelay: true });
    expect(workedAgain).toBe(true);
    expect(calls).toBe(1);
    const second = repo.listDeliveries().find((d) => d.itemId === item2.id)!;
    expect(second.status).toBe('PENDING');
    expect(second.attempts).toBe(0);
    expect(second.lastError).toContain('Rate-limited');

    db.close();
  });
});
