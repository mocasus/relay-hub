import { describe, expect, it, afterAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server/index.js';

describe('HTTP API smoke tests', () => {
  const { app, db, repo } = createApp({ dbPath: ':memory:', startLoops: false });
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

    // v2.0: Multi-Workspace isolation & independent relayMode
    const wsCreateRes = await fetch(`${baseUrl}/api/workspaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Brand Kedua' }),
    });
    expect(wsCreateRes.status).toBe(201);
    const { workspace: ws2 } = (await wsCreateRes.json()) as { workspace: { id: string; name: string } };

    const ws2SrcRes = await fetch(`${baseUrl}/api/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Workspace-Id': ws2.id },
      body: JSON.stringify({ type: 'github-releases', config: { repo: 'mocasus/relay-hub' } }),
    });
    expect(ws2SrcRes.status).toBe(201);

    const ws2ListRes = await fetch(`${baseUrl}/api/sources`, {
      headers: { 'X-Workspace-Id': ws2.id },
    });
    const ws2List = (await ws2ListRes.json()) as { sources: Array<{ type: string }> };
    expect(ws2List.sources).toHaveLength(1);

    // Ensure new workspace has its own isolated WhatsApp account (never leaks 'primary' from default workspace)
    const ws2WaRes = await fetch(`${baseUrl}/api/wa-accounts`, {
      headers: { 'X-Workspace-Id': ws2.id },
    });
    expect(ws2WaRes.status).toBe(200);
    const ws2Wa = (await ws2WaRes.json()) as {
      accounts: Array<{ id: string; workspaceId: string; status: string }>;
    };
    expect(ws2Wa.accounts).toHaveLength(1);
    expect(ws2Wa.accounts[0].workspaceId).toBe(ws2.id);
    expect(ws2Wa.accounts[0].id).not.toBe('primary');
    expect(ws2List.sources[0].type).toBe('github-releases');

    const defaultListRes = await fetch(`${baseUrl}/api/sources`);
    const defaultList = (await defaultListRes.json()) as { sources: Array<{ type: string }> };
    expect(defaultList.sources.some((s) => s.type === 'github-releases')).toBe(false);

    // v2.0: Multi-Account WhatsApp Pool CRUD
    const waAccRes = await fetch(`${baseUrl}/api/wa-accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'WA Promo' }),
    });
    expect(waAccRes.status).toBe(201);
    const { account: wa2 } = (await waAccRes.json()) as { account: { id: string; label: string } };
    expect(wa2.label).toBe('WA Promo');

    // v2.0: Local PNG Logo Upload + Logo-Text Sharp Watermark Preview
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFElEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
    const uploadRes = await fetch(`${baseUrl}/api/uploads?kind=logo&filename=brand-logo.png`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: Buffer.from(tinyPngBase64, 'base64'),
    });
    expect(uploadRes.status).toBe(201);
    const { upload } = (await uploadRes.json()) as { upload: { id: string; filename: string; url: string } };
    expect(upload.url.startsWith('/api/uploads/file/')).toBe(true);

    const logoWmRes = await fetch(`${baseUrl}/api/watermark/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        watermark: {
          mode: 'logo-text',
          logoFilename: upload.filename,
          text: '@brand_v2',
          position: 'bottom-right',
        },
        tone: 'dark',
      }),
    });
    expect(logoWmRes.status).toBe(200);
    const logoWm = (await logoWmRes.json()) as { dataUrl: string };
    expect(logoWm.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);

    // v2.0: Outbound Webhook & WhatsApp Group destinations with per-destination watermark override
    const outWhRes = await fetch(`${baseUrl}/api/destinations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'webhook-out',
        name: 'n8n Outbound',
        config: { url: 'https://example.com/hook', secretValue: 'topsecret' },
        watermarkMode: 'off',
      }),
    });
    expect(outWhRes.status).toBe(201);
    const { destination: outWh } = (await outWhRes.json()) as {
      destination: { watermarkMode: string; type: string };
    };
    expect(outWh.type).toBe('webhook-out');
    expect(outWh.watermarkMode).toBe('off');

    const waGroupRes = await fetch(`${baseUrl}/api/destinations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'whatsapp-group',
        name: 'Grup Komunitas',
        waAccountId: wa2.id,
        config: { groupJid: '120363000000000123@g.us' },
        watermarkMode: 'custom',
        watermarkConfig: { mode: 'text', text: '@grup_khusus', position: 'top-right' },
      }),
    });
    expect(waGroupRes.status).toBe(201);
    const { destination: waGroup } = (await waGroupRes.json()) as {
      destination: { waAccountId: string; watermarkMode: string; watermarkConfig: { text: string } };
    };
    expect(waGroup.waAccountId).toBe(wa2.id);
    expect(waGroup.watermarkMode).toBe('custom');
    expect(waGroup.watermarkConfig.text).toBe('@grup_khusus');

    // xProxyUrl validation & persistence
    const badProxyRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xProxyUrl: 'ftp://invalid-proxy:21' }),
    });
    expect(badProxyRes.status).toBe(400);

    const goodProxyRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xProxyUrl: 'socks5://127.0.0.1:1080' }),
    });
    expect(goodProxyRes.status).toBe(200);
    const goodProxy = (await goodProxyRes.json()) as { settings: { xProxyUrl: string } };
    expect(goodProxy.settings.xProxyUrl).toBe('socks5://127.0.0.1:1080');
  }, 35_000);

  it('enforces optional DASHBOARD_PASSWORD auth gate with login cookie, logout, and health bypass', async () => {
    const authApp = createApp({
      dbPath: ':memory:',
      startLoops: false,
      dashboardPassword: 'secret-relay-pass',
    });
    const authServer = authApp.app.listen(0);
    const addr = authServer.address();
    const authUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

    try {
      // Health and auth status stay reachable while unauthenticated
      const health = await fetch(`${authUrl}/api/health`);
      expect(health.status).toBe(200);

      const statusLocked = (await (await fetch(`${authUrl}/api/auth/status`)).json()) as {
        enabled: boolean;
        authenticated: boolean;
        source: string;
      };
      expect(statusLocked).toEqual({ enabled: true, authenticated: false, source: 'env' });

      // Protected API returns 401 when locked
      const lockedOverview = await fetch(`${authUrl}/api/overview`);
      expect(lockedOverview.status).toBe(401);

      // Wrong password rejected
      const badLogin = await fetch(`${authUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' }),
      });
      expect(badLogin.status).toBe(401);

      // Correct password issues HttpOnly session cookie
      const okLogin = await fetch(`${authUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'secret-relay-pass' }),
      });
      expect(okLogin.status).toBe(200);
      const setCookie = okLogin.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain('relayhub_session=');
      const cookieHeader = setCookie.split(';')[0];

      // Authenticated with session cookie
      const unlockedOverview = await fetch(`${authUrl}/api/overview`, {
        headers: { Cookie: cookieHeader },
      });
      expect(unlockedOverview.status).toBe(200);

      // Bearer token auth also works for scripts
      const bearerOverview = await fetch(`${authUrl}/api/overview`, {
        headers: { Authorization: 'Bearer secret-relay-pass' },
      });
      expect(bearerOverview.status).toBe(200);

      // Logout clears cookie
      const logoutRes = await fetch(`${authUrl}/api/auth/logout`, { method: 'POST' });
      expect(logoutRes.status).toBe(200);
      expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');
    } finally {
      await new Promise<void>((resolve) => authServer.close(() => resolve()));
      authApp.db.close();
    }
  });

  it('supports enabling, changing, and disabling dashboard password via Settings UI (SQLite scrypt)', async () => {
    const dynApp = createApp({
      dbPath: ':memory:',
      startLoops: false,
      dashboardPassword: '',
    });
    const dynServer = dynApp.app.listen(0);
    const addr = dynServer.address();
    const dynUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

    try {
      const initial = (await (await fetch(`${dynUrl}/api/auth/status`)).json()) as {
        enabled: boolean;
        source: string;
      };
      expect(initial).toMatchObject({ enabled: false, source: 'none' });

      // Enable password directly from Settings UI
      const enableRes = await fetch(`${dynUrl}/api/auth/password`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'my-pass-2026' }),
      });
      expect(enableRes.status).toBe(200);
      const enableData = (await enableRes.json()) as { enabled: boolean; source: string };
      expect(enableData).toMatchObject({ enabled: true, source: 'settings' });
      const cookie = (enableRes.headers.get('set-cookie') ?? '').split(';')[0];
      expect(cookie).toContain('relayhub_session=');

      // Unauthenticated requests are now blocked
      expect((await fetch(`${dynUrl}/api/overview`)).status).toBe(401);

      // Session issued on enable works immediately
      expect((await fetch(`${dynUrl}/api/overview`, { headers: { Cookie: cookie } })).status).toBe(200);

      // Wrong current password cannot disable
      const badDisable = await fetch(`${dynUrl}/api/auth/password`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ password: '', currentPassword: 'wrong' }),
      });
      expect(badDisable.status).toBe(400);

      // Correct current password disables lock
      const okDisable = await fetch(`${dynUrl}/api/auth/password`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ password: '', currentPassword: 'my-pass-2026' }),
      });
      expect(okDisable.status).toBe(200);
      expect((await fetch(`${dynUrl}/api/overview`)).status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => dynServer.close(() => resolve()));
      dynApp.db.close();
    }
  });

  it('supports headless serveGui=false, qrText field, health metadata, and loopback internalToken', async () => {
    const headless = createApp({
      dbPath: ':memory:',
      startLoops: false,
      serveGui: false,
      dashboardPassword: 'secret-password',
      internalToken: 'ephemeral-internal-token',
    });
    const hServer = headless.app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => hServer.once('listening', () => resolve()));
    const hPort = (hServer.address() as AddressInfo).port;
    const hUrl = `http://127.0.0.1:${hPort}`;

    try {
      const health = (await (await fetch(`${hUrl}/api/health`)).json()) as {
        ok: boolean;
        version: string;
        guiEnabled: boolean;
      };
      expect(health.ok).toBe(true);
      expect(health.version).toBe('2.3.0');
      expect(health.guiEnabled).toBe(false);

      // Root does not serve SPA when serveGui is false
      const rootRes = await fetch(`${hUrl}/`);
      expect(rootRes.status).toBe(404);

      // Without auth -> 401
      expect((await fetch(`${hUrl}/api/overview`)).status).toBe(401);

      // With loopback internalToken -> allowed, while auth/status still reports enabled: true
      const statusRes = (await (
        await fetch(`${hUrl}/api/auth/status`, {
          headers: { Authorization: 'Bearer ephemeral-internal-token' },
        })
      ).json()) as { enabled: boolean; authenticated: boolean };
      expect(statusRes).toMatchObject({ enabled: true, authenticated: true });

      const ovRes = await fetch(`${hUrl}/api/overview`, {
        headers: { Authorization: 'Bearer ephemeral-internal-token' },
      });
      expect(ovRes.status).toBe(200);

      // QR endpoints include qrText alongside qrDataUrl
      const qr1 = (await (
        await fetch(`${hUrl}/api/whatsapp/qr`, {
          headers: { Authorization: 'Bearer ephemeral-internal-token' },
        })
      ).json()) as { qrDataUrl: string | null; qrText?: string | null };
      expect(qr1).toHaveProperty('qrDataUrl');
      expect(qr1).toHaveProperty('qrText', null);

      const qr2 = (await (
        await fetch(`${hUrl}/api/wa-accounts/primary/qr`, {
          headers: { Authorization: 'Bearer ephemeral-internal-token' },
        })
      ).json()) as { qrDataUrl: string | null; qrText?: string | null };
      expect(qr2).toHaveProperty('qrDataUrl');
      expect(qr2).toHaveProperty('qrText', null);
    } finally {
      await new Promise<void>((resolve) => hServer.close(() => resolve()));
      headless.db.close();
    }
  });

  it('supports POST /api/sources/sync-all skipping disabled and webhook sources cleanly', async () => {
    const fresh = createApp({ dbPath: ':memory:', startLoops: false });
    const sServer = fresh.app.listen(0);
    const sPort = (sServer.address() as AddressInfo).port;
    const sUrl = `http://127.0.0.1:${sPort}`;
    try {
      // Create a webhook source and a disabled RSS source -> neither should be polled
      await fetch(`${sUrl}/api/sources`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'webhook', name: 'Push Only', config: {} }),
      });
      await fetch(`${sUrl}/api/sources`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'rss',
          name: 'Paused RSS',
          config: { feedUrl: 'https://example.invalid/rss.xml' },
          enabled: false,
        }),
      });

      const res = await fetch(`${sUrl}/api/sources/sync-all`, { method: 'POST' });
      expect(res.status).toBe(200);
      const data = (await res.json()) as { total: number; succeeded: number; failed: number; results: unknown[] };
      expect(data.total).toBe(0);
      expect(data.succeeded).toBe(0);
      expect(data.failed).toBe(0);
      expect(data.results).toEqual([]);
    } finally {
      await new Promise<void>((resolve) => sServer.close(() => resolve()));
      fresh.db.close();
    }
  });

  it('switches WhatsApp driver cleanly between baileys and waha across settings, wa_accounts, and overview', async () => {
    const fresh = createApp({ dbPath: ':memory:', startLoops: false });
    const sServer = fresh.app.listen(0);
    const sPort = (sServer.address() as AddressInfo).port;
    const sUrl = `http://127.0.0.1:${sPort}`;
    try {
      // Point WAHA to a fast-refusing loopback port so status checks fail fast without network
      const putWaha = await fetch(`${sUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          waDriver: 'waha',
          wahaBaseUrl: 'http://127.0.0.1:1',
          wahaSession: 'ops-main',
        }),
      });
      expect(putWaha.status).toBe(200);
      const putData = (await putWaha.json()) as {
        settings: { waDriver: string; wahaBaseUrl: string; wahaSession: string };
      };
      expect(putData.settings.waDriver).toBe('waha');
      expect(putData.settings.wahaSession).toBe('ops-main');

      // Primary account and overview must immediately reflect WAHA (not stuck on baileys)
      const waAccountsAfterPut = (await (await fetch(`${sUrl}/api/wa-accounts`)).json()) as {
        accounts: Array<{ id: string; driver: string; wahaSession: string }>;
      };
      expect(waAccountsAfterPut.accounts[0]?.driver).toBe('waha');
      expect(waAccountsAfterPut.accounts[0]?.wahaSession).toBe('ops-main');

      const overviewWaha = (await (await fetch(`${sUrl}/api/overview`)).json()) as {
        whatsapp: { driver: string; status: string };
      };
      expect(overviewWaha.whatsapp.driver).toBe('waha');

      // Newly created WA accounts while in WAHA mode must inherit driver='waha'
      const createdRes = await fetch(`${sUrl}/api/wa-accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'WAHA Backup' }),
      });
      expect(createdRes.status).toBe(201);
      const created = (await createdRes.json()) as { account: { driver: string } };
      expect(created.account.driver).toBe('waha');

      // Switch back to baileys via POST /api/whatsapp/switch-driver
      const backRes = await fetch(`${sUrl}/api/whatsapp/switch-driver`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driver: 'baileys' }),
      });
      expect(backRes.status).toBe(200);
      const backData = (await backRes.json()) as {
        settings: { waDriver: string };
        whatsapp: { driver: string };
      };
      expect(backData.settings.waDriver).toBe('baileys');
      expect(backData.whatsapp.driver).toBe('baileys');

      // Switch to waha via POST /api/whatsapp/switch-driver
      const switchWahaRes = await fetch(`${sUrl}/api/whatsapp/switch-driver`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driver: 'waha' }),
      });
      expect(switchWahaRes.status).toBe(200);
      const switchWahaData = (await switchWahaRes.json()) as {
        settings: { waDriver: string };
        whatsapp: { driver: string };
      };
      expect(switchWahaData.settings.waDriver).toBe('waha');
      expect(switchWahaData.whatsapp.driver).toBe('waha');
    } finally {
      await new Promise<void>((resolve) => sServer.close(() => resolve()));
      fresh.db.close();
    }
  });

  it('supports catalog search and creating a source from catalog', async () => {
    const searchRes = await fetch(`${baseUrl}/api/catalog/search?q=MLBB`);
    expect(searchRes.status).toBe(200);
    const searchData = (await searchRes.json()) as {
      topic: { id: string } | null;
      recommendations: Array<{ platform: string; catalogId: string }>;
    };
    expect(searchData.topic?.id).toBe('mlbb');
    expect(searchData.recommendations.length).toBeGreaterThanOrEqual(5);
    expect(searchData.recommendations.some((rec) => rec.platform === 'x')).toBe(true);

    const emptyRes = await fetch(`${baseUrl}/api/catalog/search`);
    expect(emptyRes.status).toBe(200);
    const emptyData = (await emptyRes.json()) as {
      recommendations: unknown[];
      topics?: Array<{ id: string }>;
    };
    expect(emptyData.recommendations).toEqual([]);
    expect((emptyData.topics ?? []).some((topic) => topic.id === 'mlbb')).toBe(true);

    const topicsRes = await fetch(`${baseUrl}/api/catalog/topics`);
    expect(topicsRes.status).toBe(200);
    const topicsData = (await topicsRes.json()) as { topics: Array<{ id: string }> };
    expect(topicsData.topics.some((topic) => topic.id === 'mlbb')).toBe(true);

    const badRes = await fetch(`${baseUrl}/api/sources/from-catalog`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalogId: 'tidak-ada' }),
    });
    expect(badRes.status).toBe(404);
    const badData = (await badRes.json()) as { error?: string };
    expect(badData.error).toBeTruthy();

    const createRes = await fetch(`${baseUrl}/api/sources/from-catalog`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalogId: 'mlbb-x-esports' }),
    });
    expect(createRes.status).toBe(201);
    const createData = (await createRes.json()) as {
      source: {
        id: string;
        type: string;
        name: string;
        pollIntervalSec: number;
        config: { username?: string };
      };
    };
    expect(createData.source.type).toBe('x');
    expect(createData.source.name).toBe('MLBB Esports');
    expect(createData.source.config.username).toBe('MLBB_esports');
    expect(createData.source.pollIntervalSec).toBe(120);

    const smartDestRes = await fetch(`${baseUrl}/api/destinations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'telegram',
        name: 'Smart Add TG',
        config: { botToken: '12345:TEST', chatId: '@smartadd' },
      }),
    });
    expect(smartDestRes.status).toBe(201);
    const { destination: smartDest } = (await smartDestRes.json()) as { destination: { id: string } };

    const smartBatchRes = await fetch(`${baseUrl}/api/routes/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceIds: [createData.source.id], destinationIds: [smartDest.id] }),
    });
    expect(smartBatchRes.status).toBe(201);
    const smartBatch = (await smartBatchRes.json()) as {
      created: Array<{ sourceId: string; destinationId: string }>;
      skippedExisting: number;
    };
    expect(smartBatch.created).toHaveLength(1);
    expect(smartBatch.skippedExisting).toBe(0);

    const routesRes = await fetch(`${baseUrl}/api/routes`);
    const routesData = (await routesRes.json()) as {
      routes: Array<{ sourceId: string; destinationId: string }>;
    };
    expect(
      routesData.routes.some(
        (route) => route.sourceId === createData.source.id && route.destinationId === smartDest.id
      )
    ).toBe(true);

    const xRes = await fetch(`${baseUrl}/api/discover/x?q=MLBB`);
    expect(xRes.status).toBe(200);
    const xData = (await xRes.json()) as { results: unknown[]; unavailable?: string };
    expect(xData.results).toEqual([]);
    expect(xData.unavailable).toBe('no_x_cookie');
  });

  it('supports accurate delivery counts across filters plus skip, delete, and batch curation actions', async () => {
    const destsRes = (await fetch(`${baseUrl}/api/destinations`).then((r) => r.json())) as {
      destinations: Array<{ id: string }>;
    };
    const destId = destsRes.destinations[0].id;

    const srcRes = await fetch(`${baseUrl}/api/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'webhook', name: 'Queue Test Source', config: {} }),
    });
    expect(srcRes.status).toBe(201);
    const { source } = (await srcRes.json()) as { source: { id: string } };

    // Enqueue 2 DRAFT items and 1 PENDING item
    for (const [idx, asDraft] of [true, true, false].entries()) {
      const pub = await fetch(`${baseUrl}/api/sources/${source.id}/publish-post`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destinationId: destId,
          asDraft,
          customText: `Queue test post #${idx + 1}`,
          post: {
            externalId: `queue-batch-item-${idx + 1}`,
            sourceType: 'webhook',
            authorHandle: 'tester',
            authorName: 'Tester',
            text: `Queue test post #${idx + 1}`,
            url: `https://example.org/q/${idx + 1}`,
            publishedAt: new Date().toISOString(),
            media: [],
          },
        }),
      });
      expect(pub.status).toBe(201);
    }

    // Filtered GET /api/deliveries?status=DRAFT must still report accurate counts across all statuses
    const draftOnlyRes = (await fetch(`${baseUrl}/api/deliveries?status=DRAFT`).then((r) =>
      r.json()
    )) as {
      deliveries: Array<{ id: string; status: string }>;
      counts: { all: number; draft: number; pending: number; skipped: number };
    };
    expect(draftOnlyRes.deliveries.every((d) => d.status === 'DRAFT')).toBe(true);
    expect(draftOnlyRes.counts.draft).toBeGreaterThanOrEqual(2);
    expect(draftOnlyRes.counts.pending).toBeGreaterThanOrEqual(1);
    expect(draftOnlyRes.counts.all).toBeGreaterThanOrEqual(3);

    const [firstDraft, secondDraft] = draftOnlyRes.deliveries;

    // Single skip
    const skipRes = await fetch(`${baseUrl}/api/deliveries/${firstDraft.id}/skip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Kurasi manual: tidak relevan' }),
    });
    expect(skipRes.status).toBe(200);
    const skippedData = (await skipRes.json()) as { delivery: { status: string; lastError: string } };
    expect(skippedData.delivery.status).toBe('SKIPPED');
    expect(skippedData.delivery.lastError).toContain('tidak relevan');

    // Batch retry on skipped + batch approve on remaining draft
    const batchRetry = await fetch(`${baseUrl}/api/deliveries/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [firstDraft.id], action: 'retry' }),
    });
    expect(batchRetry.status).toBe(200);
    expect(((await batchRetry.json()) as { count: number }).count).toBe(1);

    const batchApprove = await fetch(`${baseUrl}/api/deliveries/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [secondDraft.id], action: 'approve' }),
    });
    expect(batchApprove.status).toBe(200);
    expect(((await batchApprove.json()) as { count: number }).count).toBe(1);

    // Single delete + batch delete
    const delOne = await fetch(`${baseUrl}/api/deliveries/${firstDraft.id}`, { method: 'DELETE' });
    expect(delOne.status).toBe(200);

    const batchDel = await fetch(`${baseUrl}/api/deliveries/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [secondDraft.id], action: 'delete' }),
    });
    expect(batchDel.status).toBe(200);
    expect(((await batchDel.json()) as { count: number }).count).toBe(1);
  });

  it('supports range-filtered analytics (24h, 7d, 30d), platform breakdown, and top failure reasons', async () => {
    const src = repo.createSource({
      type: 'webhook',
      name: 'Analytics Hook',
      config: { webhookSecret: 'an-sec' },
    });
    const dst = repo.createDestination({
      type: 'telegram',
      name: 'Analytics TG',
      config: { telegramBotToken: '123:abc', telegramChatId: '@an_tg' },
    });
    const route = repo.createRoute({
      sourceId: src.id,
      destinationId: dst.id,
      autoPublish: true,
    });
    const item1 = repo.insertItemIfNew(src.id, {
      externalId: 'an-1',
      authorHandle: '@an',
      authorName: 'An',
      text: 'Hello analytics ok',
      url: 'https://example.com/1',
      media: [],
      metadata: { isReply: false, isRepost: false, isQuote: false },
      publishedAt: new Date().toISOString(),
    });
    const item2 = repo.insertItemIfNew(src.id, {
      externalId: 'an-2',
      authorHandle: '@an',
      authorName: 'An',
      text: 'Hello analytics fail',
      url: 'https://example.com/2',
      media: [],
      metadata: { isReply: false, isRepost: false, isQuote: false },
      publishedAt: new Date().toISOString(),
    });
    const d1 = repo.enqueueDelivery({
      routeId: route.id,
      itemId: item1.item!.id,
      destinationId: dst.id,
      renderedText: 'ok text',
      status: 'PENDING',
    });
    repo.markDeliverySucceeded(d1!.id, 'ext-ok');
    const d2 = repo.enqueueDelivery({
      routeId: route.id,
      itemId: item2.item!.id,
      destinationId: dst.id,
      renderedText: 'fail text',
      status: 'PENDING',
    });
    repo.markDeliveryFailed(d2!.id, 'Telegram API timeout 504');

    const res24 = await fetch(`${baseUrl}/api/analytics?range=24h`);
    expect(res24.status).toBe(200);
    const data24 = (await res24.json()) as {
      range: string;
      daily: unknown[];
      platformBreakdown: Array<{ type: string; delivered: number; failed: number }>;
      topFailureReasons: Array<{ reason: string; count: number }>;
      hourlyHeatmap: Array<{ hour: number; count: number }>;
    };
    expect(data24.range).toBe('24h');
    expect(data24.daily.length).toBe(24);
    expect(data24.hourlyHeatmap.length).toBe(24);
    expect(data24.platformBreakdown.some((p) => p.type === 'telegram' && p.delivered >= 1)).toBe(true);
    expect(data24.topFailureReasons.some((f) => f.reason.includes('Telegram API timeout 504'))).toBe(true);

    const res30 = await fetch(`${baseUrl}/api/analytics?range=30d`);
    expect(res30.status).toBe(200);
    const data30 = (await res30.json()) as { range: string; daily: unknown[] };
    expect(data30.range).toBe('30d');
    expect(data30.daily.length).toBe(30);
  });

  it('evaluates route filters and renders templates via POST /api/routes/preview', async () => {
    const src = repo.createSource({
      type: 'webhook',
      name: 'Preview Src',
      config: { webhookSecret: 'pv-sec' },
    });
    repo.insertItemIfNew(src.id, {
      externalId: 'pv-1',
      authorHandle: '@previewer',
      authorName: 'Preview Author',
      text: 'Promo diskon #GadgetMurah mantap banget',
      url: 'https://example.com/pv',
      media: [],
      metadata: { isReply: false, isRepost: false, isQuote: false },
      publishedAt: new Date().toISOString(),
    });

    const okRes = await fetch(`${baseUrl}/api/routes/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceId: src.id,
        template: '[{{authorHandle}}] {{text}}',
        filters: { hashtagMode: 'remove', includeKeywords: ['diskon'] },
      }),
    });
    expect(okRes.status).toBe(200);
    const okData = (await okRes.json()) as {
      allowed: boolean;
      renderedText: string;
      sourcePost: { isFallback: boolean };
    };
    expect(okData.allowed).toBe(true);
    expect(okData.sourcePost.isFallback).toBe(false);
    expect(okData.renderedText).toBe('[@previewer] Promo diskon mantap banget');

    const blockedRes = await fetch(`${baseUrl}/api/routes/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceId: src.id,
        template: '{{text}}',
        filters: { excludeKeywords: ['promo'] },
      }),
    });
    expect(blockedRes.status).toBe(200);
    const blockedData = (await blockedRes.json()) as { allowed: boolean; reason?: string };
    expect(blockedData.allowed).toBe(false);
    expect(blockedData.reason).toContain('promo');
  });
});
