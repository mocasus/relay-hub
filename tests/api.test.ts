import { describe, expect, it, afterAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server/index.js';

describe('HTTP API smoke tests', () => {
  const { app, db } = createApp({ dbPath: ':memory:', startLoops: false });
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('serves health, settings, and full source->destination->route lifecycle', async () => {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    expect(health.ok).toBe(true);

    const srcRes = await fetch(`${baseUrl}/api/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'x', config: { username: '@tech_updates' } }),
    });
    expect(srcRes.status).toBe(201);
    const { source } = (await srcRes.json()) as { source: { id: string; name: string } };
    expect(source.name).toBe('@tech_updates');

    const dstRes = await fetch(`${baseUrl}/api/destinations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'whatsapp-channel',
        name: 'Saluran Utama',
        config: { channelJid: '120363999999@newsletter' },
      }),
    });
    expect(dstRes.status).toBe(201);
    const { destination } = (await dstRes.json()) as { destination: { id: string } };

    const routeRes = await fetch(`${baseUrl}/api/routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceId: source.id,
        destinationId: destination.id,
        autoPublish: true,
        template: '{{text}}',
      }),
    });
    expect(routeRes.status).toBe(201);

    const overview = await fetch(`${baseUrl}/api/overview`).then((r) => r.json());
    expect(overview.counts.sources).toBe(1);
    expect(overview.counts.destinations).toBe(1);
    expect(overview.counts.routes).toBe(1);
  });

  it('supports custom inbound webhook ingestion, config export, and maintenance cleanup', async () => {
    const whRes = await fetch(`${baseUrl}/api/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'webhook', name: 'IG Scraper', config: {} }),
    });
    expect(whRes.status).toBe(201);
    const { source: whSource } = (await whRes.json()) as {
      source: { id: string; config: { secret: string } };
    };
    expect(whSource.config.secret.length).toBeGreaterThanOrEqual(8);

    const dests = (await fetch(`${baseUrl}/api/destinations`).then((r) => r.json())) as {
      destinations: Array<{ id: string }>;
    };
    const destId = dests.destinations[0].id;

    await fetch(`${baseUrl}/api/routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceId: whSource.id,
        destinationId: destId,
        autoPublish: true,
        template: '{{text}}',
      }),
    });

    const badToken = await fetch(`${baseUrl}/api/webhooks/in/${whSource.id}?token=wrong`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Unauthorized' }),
    });
    expect(badToken.status).toBe(401);

    const pushOk = await fetch(
      `${baseUrl}/api/webhooks/in/${whSource.id}?token=${encodeURIComponent(whSource.config.secret)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Promo IG', text: 'Diskon 30% hari ini!' }),
      }
    );
    expect(pushOk.status).toBe(201);
    const pushData = (await pushOk.json()) as { ok: boolean; enqueuedCount: number };
    expect(pushData.ok).toBe(true);
    expect(pushData.enqueuedCount).toBe(1);

    const exported = (await fetch(`${baseUrl}/api/config/export`).then((r) => r.json())) as {
      version: string;
      sources: Array<{ type: string; config: { secret?: string } }>;
    };
    expect(exported.version).toBe('1.3.0');
    const whExported = exported.sources.find((s) => s.type === 'webhook');
    expect(whExported?.config.secret).toBe('[REDACTED]');

    const cleanupRes = await fetch(`${baseUrl}/api/maintenance/cleanup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ olderThanDays: 30, includeFailed: false }),
    });
    expect(cleanupRes.status).toBe(200);

    const publishRes = await fetch(`${baseUrl}/api/sources/${whSource.id}/publish-post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        destinationId: destId,
        customText: 'Caption pilihan dari Pratinjau!',
        asDraft: true,
        post: {
          externalId: 'preview-manual-1',
          sourceType: 'webhook',
          authorHandle: 'igscraper',
          authorName: 'IG Scraper',
          text: 'Original caption',
          url: 'https://example.org/post/1',
          publishedAt: new Date().toISOString(),
          media: [{ type: 'image', url: 'https://example.org/img.jpg' }],
        },
      }),
    });
    expect(publishRes.status).toBe(201);
    const publishData = (await publishRes.json()) as { ok: boolean; enqueuedCount: number; status: string };
    expect(publishData.ok).toBe(true);
    expect(publishData.enqueuedCount).toBe(1);
    expect(publishData.status).toBe('DRAFT');

    const approveAllRes = await fetch(`${baseUrl}/api/deliveries/approve-all`, { method: 'POST' });
    expect(approveAllRes.status).toBe(200);
    const approveAllData = (await approveAllRes.json()) as { ok: boolean; count: number };
    expect(approveAllData.count).toBeGreaterThanOrEqual(1);

    const bcastRes = await fetch(`${baseUrl}/api/broadcasts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Promo Kuliner Berkala',
        text: 'Yuk join saluran kuliner Gunpat!',
        destinationIds: [destId],
        repeatEveryHours: 6,
      }),
    });
    expect(bcastRes.status).toBe(201);

    const analyticsRes = await fetch(`${baseUrl}/api/analytics`);
    expect(analyticsRes.status).toBe(200);
    const analytics = (await analyticsRes.json()) as {
      summary: { activeBroadcasts: number };
      daily: Array<{ date: string }>;
    };
    expect(analytics.summary.activeBroadcasts).toBe(1);
    expect(analytics.daily).toHaveLength(7);

    // Multi-destination batch route creation + skip existing pairs
    const dst2Res = await fetch(`${baseUrl}/api/destinations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'telegram',
        name: 'Channel TG Cadangan',
        config: { botToken: '12345:TEST', chatId: '@cadangan' },
      }),
    });
    expect(dst2Res.status).toBe(201);
    const { destination: dst2 } = (await dst2Res.json()) as { destination: { id: string } };

    const batchRes = await fetch(`${baseUrl}/api/routes/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceIds: [whSource.id],
        destinationIds: [destId, dst2.id],
        autoPublish: true,
        template: '{{text}}',
        filters: { deduplicate: true },
      }),
    });
    expect(batchRes.status).toBe(201);
    const batchData = (await batchRes.json()) as { created: unknown[]; skippedExisting: number };
    expect(batchData.created).toHaveLength(1);
    expect(batchData.skippedExisting).toBe(1);

    // Cross-source auto-detect anti-double-post check
    const wh2Res = await fetch(`${baseUrl}/api/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'webhook', name: 'IG Mirror', config: {} }),
    });
    const { source: wh2 } = (await wh2Res.json()) as {
      source: { id: string; config: { secret: string } };
    };
    await fetch(`${baseUrl}/api/routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceId: wh2.id,
        destinationId: destId,
        autoPublish: true,
        template: '{{text}}',
        filters: { deduplicate: true },
      }),
    });

    const dupPush = await fetch(
      `${baseUrl}/api/webhooks/in/${wh2.id}?token=${encodeURIComponent(wh2.config.secret)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Promo IG',
          text: 'Diskon 30% hari ini!!!',
        }),
      }
    );
    expect(dupPush.status).toBe(201);
    const dupPushData = (await dupPush.json()) as { enqueuedCount: number };
    // Duplicate of earlier Promo IG post to destId must be auto-skipped (0 newly queued)
    expect(dupPushData.enqueuedCount).toBe(0);

    // Watermark settings persistence & live Sharp preview rendering
    const wmSaveRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        watermark: {
          enabled: true,
          text: '@relayhub_test',
          fontFamily: 'signature',
          position: 'bottom-right',
          opacity: 0.8,
          size: 5,
          color: '#FFFFFF',
          bgEnabled: true,
          padding: 24,
          rotation: 0,
        },
      }),
    });
    expect(wmSaveRes.status).toBe(200);
    const wmSaved = (await wmSaveRes.json()) as {
      settings: { watermark: { enabled: boolean; text: string; fontFamily: string; opacity: number; size: number } };
    };
    expect(wmSaved.settings.watermark.enabled).toBe(true);
    expect(wmSaved.settings.watermark.text).toBe('@relayhub_test');
    expect(wmSaved.settings.watermark.fontFamily).toBe('signature');
    expect(wmSaved.settings.watermark.size).toBe(5);

    const wmPreviewRes = await fetch(`${baseUrl}/api/watermark/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        watermark: { text: '@relayhub_test', fontFamily: 'mono', position: 'tile', opacity: 0.65, size: 4 },
        tone: 'dark',
      }),
    });
    expect(wmPreviewRes.status).toBe(200);
    const wmPreview = (await wmPreviewRes.json()) as { dataUrl: string };
    expect(wmPreview.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(wmPreview.dataUrl.length).toBeGreaterThan(2000);
  });
});
