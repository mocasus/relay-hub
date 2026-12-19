import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import { DeliveryWorker } from '../src/server/engine/worker.js';
import {
  DigestScheduler,
  composeDigestMessage,
} from '../src/server/engine/digest.js';
import { DestinationRateLimitError } from '../src/server/adapters/destinations/rate-limit.js';
import type { DestinationAdapter, PublishPayload } from '../src/server/adapters/destinations/types.js';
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

describe('composeDigestMessage', () => {
  it('renders a numbered digest with the default header', () => {
    const text = composeDigestMessage([{ text: 'Satu' }, { text: 'Dua' }]);
    expect(text).toContain('2 update terbaru');
    expect(text).toContain('1. Satu');
    expect(text).toContain('2. Dua');
  });

  it('replaces {{count}} in a custom header and collapses newlines', () => {
    const text = composeDigestMessage([{ text: 'Baris satu\n\nbaris dua' }], {
      header: '🗞 Ringkasan {{count}} item',
    });
    expect(text.startsWith('🗞 Ringkasan 1 item')).toBe(true);
    expect(text).toContain('1. Baris satu baris dua');
  });

  it('truncates when the digest would exceed maxChars', () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ text: `Item ${i} ${'x'.repeat(120)}` }));
    const text = composeDigestMessage(items, { maxChars: 400 });
    expect(text.length).toBeLessThan(600);
    expect(text).toMatch(/…\+\d+ lainnya/);
  });
});

describe('DigestScheduler', () => {
  function setup(digest: Partial<{ digestWindowMin: number; digestMaxItems: number; digestHeader: string }>) {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);
    const source = repo.createSource({ type: 'x', name: '@demo', config: { username: 'demo' } });
    repo.updateSource(source.id, { seeded: true });
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Digest',
      config: { channelJid: '120363000010@newsletter' },
    });
    const route = repo.createRoute({
      sourceId: source.id,
      destinationId: dest.id,
      autoPublish: true,
      template: '{{text}}',
      filters: digest,
    });
    return { db, repo, source, dest, route };
  }

  function enqueue(repo: RelayRepository, routeId: string, sourceId: string, destId: string, externalId: string, text: string) {
    const { item } = repo.insertItemIfNew(sourceId, makePost(externalId, text));
    return repo.enqueueDelivery({
      routeId,
      itemId: item.id,
      destinationId: destId,
      status: 'PENDING',
      renderedText: text,
    })!;
  }

  it('does not flush before the window elapses or the item cap is reached', async () => {
    const { db, repo, source, dest, route } = setup({ digestWindowMin: 60, digestMaxItems: 5 });
    enqueue(repo, route.id, source.id, dest.id, '1', 'Satu');
    enqueue(repo, route.id, source.id, dest.id, '2', 'Dua');

    const sent: PublishPayload[] = [];
    const adapter: DestinationAdapter = {
      type: 'whatsapp-channel',
      label: 'Mock',
      validateConfig: () => {},
      publish: async (_d, payload) => {
        sent.push(payload);
        return { externalMessageId: 'digest-1' };
      },
    };
    const scheduler = new DigestScheduler(repo, './data', () => adapter);
    expect(await scheduler.tick()).toBe(0);
    expect(sent).toHaveLength(0);
    db.close();
  });

  it('flushes immediately once digestMaxItems is reached and marks all included deliveries delivered', async () => {
    const { db, repo, source, dest, route } = setup({
      digestWindowMin: 60,
      digestMaxItems: 2,
      digestHeader: 'RINGKASAN {{count}}',
    });
    const d1 = enqueue(repo, route.id, source.id, dest.id, '1', 'Satu');
    const d2 = enqueue(repo, route.id, source.id, dest.id, '2', 'Dua');
    enqueue(repo, route.id, source.id, dest.id, '3', 'Tiga');

    const sent: PublishPayload[] = [];
    const adapter: DestinationAdapter = {
      type: 'whatsapp-channel',
      label: 'Mock',
      validateConfig: () => {},
      publish: async (_d, payload) => {
        sent.push(payload);
        return { externalMessageId: 'digest-7' };
      },
    };
    const scheduler = new DigestScheduler(repo, './data', () => adapter);
    expect(await scheduler.tick()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('RINGKASAN 2');
    expect(sent[0].text).toContain('Satu');
    expect(sent[0].text).toContain('Dua');
    expect(sent[0].text).not.toContain('Tiga');

    expect(repo.getDelivery(d1.id)!.status).toBe('DELIVERED');
    expect(repo.getDelivery(d2.id)!.status).toBe('DELIVERED');
    expect(repo.getDelivery(d1.id)!.externalMessageId).toBe('digest-7');
    db.close();
  });

  it('flushes when the time window elapses', async () => {
    const { db, repo, source, dest, route } = setup({ digestWindowMin: 15, digestMaxItems: 10 });
    const d1 = enqueue(repo, route.id, source.id, dest.id, '1', 'Lama');
    db.prepare("UPDATE deliveries SET created_at = datetime('now', '-20 minutes') WHERE id = ?").run(d1.id);

    const sent: PublishPayload[] = [];
    const adapter: DestinationAdapter = {
      type: 'whatsapp-channel',
      label: 'Mock',
      validateConfig: () => {},
      publish: async (_d, payload) => {
        sent.push(payload);
        return { externalMessageId: 'digest-time' };
      },
    };
    const scheduler = new DigestScheduler(repo, './data', () => adapter);
    expect(await scheduler.tick()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(repo.getDelivery(d1.id)!.status).toBe('DELIVERED');
    db.close();
  });

  it('worker skips digest-enabled routes; digest scheduler owns them', async () => {
    const { db, repo, source, dest, route } = setup({ digestWindowMin: 60, digestMaxItems: 10 });
    enqueue(repo, route.id, source.id, dest.id, '1', 'Digest item');

    const workerAdapter: DestinationAdapter = {
      type: 'whatsapp-channel',
      label: 'Worker Mock',
      validateConfig: () => {},
      publish: async () => {
        throw new Error('worker must not send digest deliveries individually');
      },
    };
    const worker = new DeliveryWorker(repo, './data', () => workerAdapter);
    expect(await worker.processNext({ skipDelay: true })).toBe(false);
    db.close();
  });

  it('reschedules a rate-limited digest without consuming attempts', async () => {
    const { db, repo, source, dest, route } = setup({ digestWindowMin: 0, digestMaxItems: 1 });
    // digestWindowMin is 0 here → scheduler must ignore the route
    enqueue(repo, route.id, source.id, dest.id, '1', 'Item');

    let calls = 0;
    const adapter: DestinationAdapter = {
      type: 'whatsapp-channel',
      label: 'Mock',
      validateConfig: () => {},
      publish: async () => {
        calls += 1;
        throw new DestinationRateLimitError('rate limited', 30);
      },
    };
    const scheduler = new DigestScheduler(repo, './data', () => adapter);
    expect(await scheduler.tick()).toBe(0);
    expect(calls).toBe(0);

    // now enable digest and force a flush that fails with 429
    repo.updateRoute(route.id, { filters: { digestWindowMin: 60, digestMaxItems: 1 } });
    expect(await scheduler.tick()).toBe(0);
    expect(calls).toBe(1);
    const [delivery] = repo.listDeliveries();
    expect(delivery.status).toBe('PENDING');
    expect(delivery.attempts).toBe(0);
    expect(delivery.lastError).toContain('rate limited');
    db.close();
  });
});
