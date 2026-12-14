import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import { SourcePoller } from '../src/server/engine/poller.js';
import { DeliveryWorker } from '../src/server/engine/worker.js';
import type { NormalizedPost } from '../src/shared/types.js';
import type { SourceAdapter } from '../src/server/adapters/sources/types.js';
import type { DestinationAdapter, PublishPayload } from '../src/server/adapters/destinations/types.js';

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

describe('Poller baseline seeding, deduplication, and worker delivery', () => {
  it('seeds existing posts without spamming, then auto-enqueues and delivers new posts', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);

    const source = repo.createSource({
      type: 'x',
      name: '@demo_user',
      config: { username: 'demo_user' },
    });
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Demo',
      config: { channelJid: '120363000000@newsletter' },
    });
    repo.createRoute({
      sourceId: source.id,
      destinationId: dest.id,
      autoPublish: true,
      template: '{{text}} ({{url}})',
    });

    let feed: NormalizedPost[] = [makePost('100', 'Old tweet 1'), makePost('101', 'Old tweet 2')];
    const mockSourceAdapter: SourceAdapter = {
      type: 'x',
      label: 'Mock X',
      validateConfig: () => {},
      fetchLatest: async () => feed,
    };

    const poller = new SourcePoller(repo, () => mockSourceAdapter);

    // First poll seeds baseline only -> 0 deliveries
    const first = await poller.pollSource(source.id);
    expect(first.seededNow).toBe(true);
    expect(first.enqueuedCount).toBe(0);
    expect(repo.listDeliveries()).toHaveLength(0);

    // Second poll with same posts -> still 0 new deliveries (dedup)
    const second = await poller.pollSource(source.id);
    expect(second.newItemsCount).toBe(0);
    expect(second.enqueuedCount).toBe(0);

    // New tweet arrives -> enqueued as PENDING
    feed = [...feed, makePost('102', 'Fresh breaking tweet!')];
    const third = await poller.pollSource(source.id);
    expect(third.newItemsCount).toBe(1);
    expect(third.enqueuedCount).toBe(1);

    const deliveries = repo.listDeliveries();
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].status).toBe('PENDING');

    // Worker delivers job to destination
    const sentPayloads: PublishPayload[] = [];
    const mockDestAdapter: DestinationAdapter = {
      type: 'whatsapp-channel',
      label: 'Mock WA',
      validateConfig: () => {},
      publish: async (_d, payload) => {
        sentPayloads.push(payload);
        return { externalMessageId: 'msg-999' };
      },
    };

    const worker = new DeliveryWorker(repo, './data', () => mockDestAdapter);
    const worked = await worker.processNext({ skipDelay: true });
    expect(worked).toBe(true);
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0].text).toContain('Fresh breaking tweet!');

    const after = repo.listDeliveries();
    expect(after[0].status).toBe('DELIVERED');
    expect(after[0].externalMessageId).toBe('msg-999');

    db.close();
  });

  it('schedules retry backoff when destination temporarily fails', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);

    const source = repo.createSource({ type: 'x', name: '@demo', config: { username: 'demo' } });
    repo.updateSource(source.id, { seeded: true });
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Retry',
      config: { channelJid: '120363000001@newsletter' },
    });
    const route = repo.createRoute({ sourceId: source.id, destinationId: dest.id });
    const { item } = repo.insertItemIfNew(source.id, makePost('200', 'Transient fail test'));
    repo.enqueueDelivery({
      routeId: route.id,
      itemId: item.id,
      destinationId: dest.id,
      status: 'PENDING',
      renderedText: 'Transient fail test',
    });

    const failingAdapter: DestinationAdapter = {
      type: 'whatsapp-channel',
      label: 'Failing WA',
      validateConfig: () => {},
      publish: async () => {
        throw new Error('WAHA timeout');
      },
    };

    const worker = new DeliveryWorker(repo, './data', () => failingAdapter);
    await worker.processNext({ skipDelay: true });

    const [job] = repo.listDeliveries();
    expect(job.status).toBe('PENDING');
    expect(job.attempts).toBe(1);
    expect(job.lastError).toContain('WAHA timeout');

    db.close();
  });

  it('forceEnqueueLatest enqueues the latest already-seen post after baseline seeding', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);

    const source = repo.createSource({ type: 'x', name: '@demo', config: { username: 'demo' } });
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Force',
      config: { channelJid: '120363000002@newsletter' },
    });
    repo.createRoute({ sourceId: source.id, destinationId: dest.id, autoPublish: true });

    const feed: NormalizedPost[] = [makePost('301', 'Older post'), makePost('302', 'Latest post')];
    const mockAdapter: SourceAdapter = {
      type: 'x',
      label: 'Mock X',
      validateConfig: () => {},
      fetchLatest: async () => feed,
    };

    const poller = new SourcePoller(repo, () => mockAdapter);
    await poller.pollSource(source.id);
    expect(repo.listDeliveries()).toHaveLength(0);

    const forced = await poller.pollSource(source.id, { forceEnqueueLatest: true });
    expect(forced.enqueuedCount).toBe(1);
    expect(repo.listDeliveries()).toHaveLength(1);
    expect(repo.listDeliveries()[0].renderedText).toContain('Latest post');

    db.close();
  });

  it('respects global relayMode review (forces DRAFT) and paused (holds worker)', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);

    repo.updateSettings({ relayMode: 'review' });
    const source = repo.createSource({ type: 'x', name: '@mode_demo', config: { username: 'mode_demo' } });
    repo.updateSource(source.id, { seeded: true });
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Mode',
      config: { channelJid: '120363000003@newsletter' },
    });
    repo.createRoute({ sourceId: source.id, destinationId: dest.id, autoPublish: true });

    const mockAdapter: SourceAdapter = {
      type: 'x',
      label: 'Mock X',
      validateConfig: () => {},
      fetchLatest: async () => [makePost('401', 'Review mode post')],
    };

    const poller = new SourcePoller(repo, () => mockAdapter);
    await poller.pollSource(source.id);
    const [draft] = repo.listDeliveries();
    expect(draft.status).toBe('DRAFT');

    repo.approveDraftDelivery(draft.id);
    repo.updateSettings({ relayMode: 'paused' });
    const worker = new DeliveryWorker(repo, './data', () => ({
      type: 'whatsapp-channel',
      label: 'Mock WA',
      validateConfig: () => {},
      publish: async () => ({ externalMessageId: 'should-not-send' }),
    }));
    expect(await worker.processNext({ skipDelay: true })).toBe(false);

    db.close();
  });

  it('staggers concurrent X source polls in tick() to avoid connection storms', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);

    repo.createSource({ type: 'x', name: '@acc_one', config: { username: 'acc_one' } });
    repo.createSource({ type: 'x', name: '@acc_two', config: { username: 'acc_two' } });

    const polledNames: string[] = [];
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const mockAdapter: SourceAdapter = {
      type: 'x',
      label: 'Mock X',
      validateConfig: () => {},
      fetchLatest: async (source) => {
        polledNames.push(source.name);
        if (source.name === '@acc_one') {
          await firstBlocked;
        }
        return [];
      },
    };

    const poller = new SourcePoller(repo, () => mockAdapter);
    await poller.tick();
    expect(polledNames).toEqual(['@acc_one']);

    // While first X poll is still in flight, another tick must not launch the second X source
    await poller.tick();
    expect(polledNames).toEqual(['@acc_one']);

    // Once first completes, next tick polls the second X source
    releaseFirst();
    await new Promise((r) => setTimeout(r, 15));
    await poller.tick();
    expect(polledNames).toEqual(['@acc_one', '@acc_two']);

    db.close();
  });

  it('sendDeliveryNow immediately releases a delayed PENDING job for claiming', () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);

    const source = repo.createSource({ type: 'x', name: '@delay_demo', config: { username: 'delay_demo' } });
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Delay',
      config: { channelJid: '120363000099@newsletter' },
    });
    const route = repo.createRoute({ sourceId: source.id, destinationId: dest.id });
    const { item } = repo.insertItemIfNew(source.id, makePost('901', 'Quiet hours post'));
    const job = repo.enqueueDelivery({
      routeId: route.id,
      itemId: item.id,
      destinationId: dest.id,
      status: 'PENDING',
      renderedText: 'Quiet hours post',
      delaySec: 3600,
    });
    expect(job).toBeTruthy();

    // Delayed job must not be claimed yet
    expect(repo.claimNextPendingDelivery()).toBeNull();

    // Releasing via sendDeliveryNow makes it immediately claimable
    const released = repo.sendDeliveryNow(job!.id);
    expect(released?.status).toBe('PENDING');
    const claimed = repo.claimNextPendingDelivery();
    expect(claimed?.id).toBe(job!.id);

    db.close();
  });

  it('stores a Jam tenang reason on quiet-hours delayed deliveries', async () => {
    const db = createDatabase(':memory:');
    const repo = new RelayRepository(db);

    const source = repo.createSource({ type: 'x', name: '@quiet_demo', config: { username: 'quiet_demo' } });
    repo.updateSource(source.id, { seeded: true });
    const dest = repo.createDestination({
      type: 'whatsapp-channel',
      name: 'Saluran Quiet',
      config: { channelJid: '120363000098@newsletter' },
    });

    repo.createRoute({
      sourceId: source.id,
      destinationId: dest.id,
      autoPublish: true,
      filters: {
        quietHoursStart: '00:00',
        quietHoursEnd: '23:59',
      },
    });

    const mockAdapter: SourceAdapter = {
      type: 'x',
      label: 'Mock X',
      validateConfig: () => {},
      fetchLatest: async () => [makePost('501', 'Quiet hours poller post')],
    };

    const poller = new SourcePoller(repo, () => mockAdapter);
    const result = await poller.pollSource(source.id);
    expect(result.enqueuedCount).toBe(1);

    const [delivery] = repo.listDeliveries();
    expect(delivery.status).toBe('PENDING');
    expect(delivery.lastError).toContain('Jam tenang: pengiriman ditunda');

    db.close();
  });
});
