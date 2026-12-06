import express, { type Request, type Response } from 'express';
import { Rettiwt } from 'rettiwt-api';
import { z } from 'zod';
import type { DeliveryStatus, DestinationType, SourceType } from '../../shared/types.js';
import { parseXCookieInput } from '../../shared/x-cookie.js';
import type { RelayRepository } from '../db/repositories.js';
import type { SourcePoller } from '../engine/poller.js';
import { getSourceAdapter, listSourceAdapters } from '../adapters/sources/registry.js';
import { buildRettiwtApiKey, cleanUsername } from '../adapters/sources/x-rettiwt.js';
import { getDestinationAdapter, listDestinationAdapters } from '../adapters/destinations/registry.js';
import { WahaClient } from '../adapters/destinations/whatsapp-waha.js';
import { localBaileys } from '../adapters/destinations/whatsapp-baileys.js';
import { hubEvents, type HubEvent } from '../engine/events.js';

const createSourceSchema = z.object({
  type: z.enum(['x', 'rss']),
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.unknown()),
  pollIntervalSec: z.number().int().min(30).max(86400).optional(),
  enabled: z.boolean().optional(),
});

const updateSourceSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.unknown()).optional(),
  pollIntervalSec: z.number().int().min(30).max(86400).optional(),
  enabled: z.boolean().optional(),
});

const createDestinationSchema = z.object({
  type: z.enum(['whatsapp-channel', 'telegram', 'discord']),
  name: z.string().trim().min(1).max(120),
  config: z.record(z.unknown()),
  enabled: z.boolean().optional(),
});

const updateDestinationSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.unknown()).optional(),
  enabled: z.boolean().optional(),
});

const filtersSchema = z
  .object({
    skipReplies: z.boolean().optional(),
    skipReposts: z.boolean().optional(),
    skipQuotes: z.boolean().optional(),
    mediaOnly: z.boolean().optional(),
    mediaTypes: z.enum(['all', 'image', 'video']).optional(),
    includeKeywords: z.array(z.string()).optional(),
    excludeKeywords: z.array(z.string()).optional(),
    regexInclude: z.string().max(300).optional(),
    regexExclude: z.string().max(300).optional(),
    minTextLength: z.number().int().min(0).max(5000).optional(),
    maxTextLength: z.number().int().min(0).max(5000).optional(),
    stripUrls: z.boolean().optional(),
    replaceRules: z
      .array(z.object({ find: z.string().max(200), replace: z.string().max(200) }))
      .max(20)
      .optional(),
    quietHoursStart: z.string().max(5).optional(),
    quietHoursEnd: z.string().max(5).optional(),
  })
  .optional();

const bulkSourcesSchema = z.object({
  usernames: z.array(z.string().trim().min(1)).min(1).max(100),
  pollIntervalSec: z.number().int().min(30).max(86400).optional(),
  destinationId: z.string().trim().optional(),
  autoPublish: z.boolean().optional(),
  template: z.string().max(4000).optional(),
  filters: filtersSchema,
});

const createRouteSchema = z.object({
  sourceId: z.string().min(1),
  destinationId: z.string().min(1),
  enabled: z.boolean().optional(),
  autoPublish: z.boolean().optional(),
  template: z.string().max(4000).optional(),
  filters: filtersSchema,
});

const updateRouteSchema = z.object({
  enabled: z.boolean().optional(),
  autoPublish: z.boolean().optional(),
  template: z.string().max(4000).optional(),
  filters: filtersSchema,
});

const updateSettingsSchema = z.object({
  waDriver: z.enum(['waha', 'baileys']).optional(),
  relayMode: z.enum(['autopilot', 'review', 'paused']).optional(),
  wahaBaseUrl: z.string().trim().optional(),
  wahaApiKey: z.string().optional(),
  wahaSession: z.string().trim().optional(),
  xAuthToken: z.string().trim().optional(),
  xCt0: z.string().trim().optional(),
  xRawCookie: z.string().optional(),
  minSendDelayMs: z.number().int().min(0).max(300_000).optional(),
});

function errorMessage(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  }
  return err instanceof Error ? err.message : String(err);
}

export function createApiRouter(deps: {
  repo: RelayRepository;
  poller: SourcePoller;
  dataDir: string;
  autoSeedOnCreate?: boolean;
}) {
  const { repo, poller, dataDir, autoSeedOnCreate = true } = deps;
  const router = express.Router();

  async function getWhatsAppStatus() {
    const settings = repo.getSettings();
    if (settings.waDriver === 'baileys') {
      return localBaileys.getStatus();
    }
    return WahaClient.fromSettings(settings).getSessionStatus();
  }

  router.get('/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  router.get('/diagnostics', async (_req, res) => {
    const whatsapp = await getWhatsAppStatus();
    const settings = repo.getSettings();
    const authToken = settings.xAuthToken.trim();
    const ct0 = settings.xCt0.trim();
    const configured = Boolean(authToken && ct0);
    const looksValid = authToken.length >= 20 && ct0.length >= 20 && !/\s/.test(authToken) && !/\s/.test(ct0);
    const hint = !configured
      ? 'Cookie X belum dipasang (Guest Mode). Tempel Export JSON Cookie-Editor atau Copy as cURL di Settings.'
      : !looksValid
        ? 'Panjang atau format auth_token/ct0 terlihat tidak normal. Salin ulang dari x.com.'
        : 'Format auth_token & ct0 valid. Klik Tes Koneksi X untuk uji langsung ke server X.';

    const sourceErrors = repo
      .listSources()
      .filter((s) => Boolean(s.lastError))
      .map((s) => ({ id: s.id, name: s.name, lastError: s.lastError! }));

    res.json({
      ok: true,
      nodeVersion: process.version,
      uptimeSec: Math.floor(process.uptime()),
      relayMode: settings.relayMode,
      whatsapp,
      xCookie: {
        configured,
        authTokenLength: authToken.length,
        ct0Length: ct0.length,
        looksValid,
        hint,
      },
      sourceErrors,
    });
  });

  router.get('/meta/adapters', (_req, res) => {
    res.json({
      sources: listSourceAdapters(),
      destinations: listDestinationAdapters(),
    });
  });

  router.get('/overview', async (_req, res) => {
    const whatsapp = await getWhatsAppStatus();
    const settings = repo.getSettings();
    const xConfigured = Boolean(settings.xAuthToken.trim() && settings.xCt0.trim());
    const counts = repo.getOverviewCounts();
    const recentDeliveries = repo.listDeliveries(15);
    res.json({
      whatsapp,
      relayMode: settings.relayMode,
      xAuth: {
        configured: xConfigured,
        mode: xConfigured ? 'cookie' : 'guest',
      },
      counts,
      recentDeliveries,
    });
  });

  router.get('/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const onEvent = (evt: HubEvent) => {
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    };

    hubEvents.on('event', onEvent);
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      hubEvents.off('event', onEvent);
    });
  });

  // WhatsApp connection & channel discovery
  router.get('/whatsapp/status', async (_req, res) => {
    res.json(await getWhatsAppStatus());
  });

  router.post('/whatsapp/connect', async (_req, res) => {
    try {
      const settings = repo.getSettings();
      if (settings.waDriver === 'baileys') {
        await localBaileys.connect(dataDir);
      } else {
        await WahaClient.fromSettings(settings).startSession();
      }
      hubEvents.publish('whatsapp.updated', { driver: settings.waDriver });
      res.json(await getWhatsAppStatus());
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/whatsapp/qr', async (_req, res) => {
    try {
      const settings = repo.getSettings();
      const qrDataUrl =
        settings.waDriver === 'baileys'
          ? localBaileys.getQrDataUrl()
          : await WahaClient.fromSettings(settings).getQrDataUrl();
      res.json({ qrDataUrl });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/whatsapp/channels', async (_req, res) => {
    try {
      const settings = repo.getSettings();
      const channels =
        settings.waDriver === 'baileys'
          ? await localBaileys.listOwnedChannels()
          : await WahaClient.fromSettings(settings).listOwnedChannels();
      res.json({ channels });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/whatsapp/disconnect', async (req, res) => {
    try {
      const wipeAuth = Boolean(req.body?.wipeAuth);
      const settings = repo.getSettings();
      if (settings.waDriver === 'baileys') {
        await localBaileys.disconnect(dataDir, wipeAuth);
      } else {
        await WahaClient.fromSettings(settings).disconnect(wipeAuth);
      }
      res.json(await getWhatsAppStatus());
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/whatsapp/switch-driver', async (req, res) => {
    try {
      const driver = z.enum(['baileys', 'waha']).parse(req.body?.driver);
      repo.updateSettings({ waDriver: driver });
      hubEvents.publish('whatsapp.updated', { driver });
      res.json({ settings: repo.getSettings(), whatsapp: await getWhatsAppStatus() });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/whatsapp/resolve-channel', async (req, res) => {
    try {
      const ref = z.string().trim().min(1).parse(req.body?.ref);
      const settings = repo.getSettings();
      const channel =
        settings.waDriver === 'baileys'
          ? await localBaileys.resolveChannel(ref)
          : await WahaClient.fromSettings(settings).resolveChannelInfo(ref);
      res.json({ channel });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Sources CRUD & manual triggers
  router.get('/sources', (_req, res) => {
    res.json({ sources: repo.listSources() });
  });

  router.post('/sources', (req, res) => {
    try {
      const body = createSourceSchema.parse(req.body);
      const adapter = getSourceAdapter(body.type as SourceType);

      const normalizedConfig = { ...body.config };
      let defaultName = body.name;
      if (body.type === 'x') {
        const handle = cleanUsername(String(normalizedConfig.username ?? ''));
        normalizedConfig.username = handle;
        defaultName = defaultName || `@${handle}`;
      } else if (body.type === 'rss') {
        defaultName = defaultName || String(normalizedConfig.feedUrl ?? 'RSS Feed');
      }

      adapter.validateConfig(normalizedConfig);
      const created = repo.createSource({
        type: body.type,
        name: defaultName || body.type,
        config: normalizedConfig,
        pollIntervalSec: body.pollIntervalSec,
        enabled: body.enabled,
      });

      // Kick off initial baseline seed asynchronously
      if (autoSeedOnCreate) {
        void poller.pollSource(created.id).catch(() => {});
      }

      res.status(201).json({ source: created });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/sources/bulk', (req, res) => {
    try {
      const body = bulkSourcesSchema.parse(req.body);
      const adapter = getSourceAdapter('x');
      const existingHandles = new Set(
        repo
          .listSources()
          .filter((s) => s.type === 'x')
          .map((s) => cleanUsername(String((s.config as { username?: string }).username ?? '')).toLowerCase())
      );

      const destination = body.destinationId ? repo.getDestination(body.destinationId) : null;
      if (body.destinationId && !destination) {
        return res.status(400).json({ error: 'Destination tidak ditemukan' });
      }

      const createdSources = [];
      const skipped: Array<{ input: string; reason: string }> = [];
      let routesCreated = 0;

      for (const raw of body.usernames) {
        const handle = cleanUsername(raw);
        if (!handle) {
          skipped.push({ input: raw, reason: 'Username kosong' });
          continue;
        }
        try {
          adapter.validateConfig({ username: handle });
        } catch (err) {
          skipped.push({ input: raw, reason: errorMessage(err) });
          continue;
        }

        const key = handle.toLowerCase();
        if (existingHandles.has(key)) {
          skipped.push({ input: `@${handle}`, reason: 'Sudah terdaftar' });
          continue;
        }

        existingHandles.add(key);
        const src = repo.createSource({
          type: 'x',
          name: `@${handle}`,
          config: { username: handle },
          pollIntervalSec: body.pollIntervalSec ?? 120,
        });
        createdSources.push(src);

        if (destination) {
          repo.createRoute({
            sourceId: src.id,
            destinationId: destination.id,
            autoPublish: body.autoPublish ?? true,
            template: body.template ?? '{{text}}\n\nSumber: {{url}}',
            filters: body.filters,
          });
          routesCreated += 1;
        }
      }

      // Stagger initial baseline seeds so bulk imports never burst X simultaneously
      if (autoSeedOnCreate) {
        createdSources.forEach((src, idx) => {
          setTimeout(() => {
            void poller.pollSource(src.id).catch(() => {});
          }, idx * 2500);
        });
      }

      res.status(201).json({
        created: createdSources,
        skipped,
        routesCreated,
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.patch('/sources/:id', (req, res) => {
    try {
      const body = updateSourceSchema.parse(req.body);
      const updated = repo.updateSource(req.params.id, body);
      if (!updated) return res.status(404).json({ error: 'Source tidak ditemukan' });
      res.json({ source: updated });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.delete('/sources/:id', (req, res) => {
    const ok = repo.deleteSource(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Source tidak ditemukan' });
    res.json({ deleted: true });
  });

  router.post('/sources/:id/sync', async (req, res) => {
    try {
      const forceEnqueueLatest = Boolean(req.body?.forceEnqueueLatest);
      const result = await poller.pollSource(req.params.id, { forceEnqueueLatest });
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/sources/:id/test', async (req, res) => {
    try {
      const posts = await poller.testFetch(req.params.id);
      res.json({ posts: posts.slice(-5).reverse(), totalFetched: posts.length });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Destinations CRUD & test send
  router.get('/destinations', (_req, res) => {
    res.json({ destinations: repo.listDestinations() });
  });

  router.post('/destinations', (req, res) => {
    try {
      const body = createDestinationSchema.parse(req.body);
      const adapter = getDestinationAdapter(body.type as DestinationType);
      adapter.validateConfig(body.config);
      const created = repo.createDestination(body);
      res.status(201).json({ destination: created });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.patch('/destinations/:id', (req, res) => {
    try {
      const body = updateDestinationSchema.parse(req.body);
      const updated = repo.updateDestination(req.params.id, body);
      if (!updated) return res.status(404).json({ error: 'Destination tidak ditemukan' });
      res.json({ destination: updated });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.delete('/destinations/:id', (req, res) => {
    const ok = repo.deleteDestination(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Destination tidak ditemukan' });
    res.json({ deleted: true });
  });

  router.post('/destinations/:id/test', async (req, res) => {
    try {
      const dest = repo.getDestination(req.params.id);
      if (!dest) return res.status(404).json({ error: 'Destination tidak ditemukan' });

      const text =
        typeof req.body?.text === 'string' && req.body.text.trim()
          ? req.body.text.trim()
          : `Tes koneksi dari RelayHub (${new Date().toLocaleTimeString('id-ID')})`;

      const adapter = getDestinationAdapter(dest.type);
      const result = await adapter.publish(
        dest,
        { text, media: [] },
        { settings: repo.getSettings(), dataDir }
      );
      res.json({ ok: true, externalMessageId: result.externalMessageId });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Routes CRUD
  router.get('/routes', (_req, res) => {
    res.json({ routes: repo.listRoutes() });
  });

  router.post('/routes', (req, res) => {
    try {
      const body = createRouteSchema.parse(req.body);
      if (!repo.getSource(body.sourceId)) {
        return res.status(400).json({ error: 'Source tidak ditemukan' });
      }
      if (!repo.getDestination(body.destinationId)) {
        return res.status(400).json({ error: 'Destination tidak ditemukan' });
      }
      const created = repo.createRoute(body);
      res.status(201).json({ route: created });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.patch('/routes/:id', (req, res) => {
    try {
      const body = updateRouteSchema.parse(req.body);
      const updated = repo.updateRoute(req.params.id, body);
      if (!updated) return res.status(404).json({ error: 'Route tidak ditemukan' });
      res.json({ route: updated });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.delete('/routes/:id', (req, res) => {
    const ok = repo.deleteRoute(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Route tidak ditemukan' });
    res.json({ deleted: true });
  });

  // Deliveries & Queue
  router.get('/deliveries', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
    const status = typeof req.query.status === 'string' && req.query.status
      ? (req.query.status as DeliveryStatus)
      : undefined;
    res.json({ deliveries: repo.listDeliveries(limit, status) });
  });

  router.post('/deliveries/:id/retry', (req, res) => {
    const updated = repo.retryDelivery(req.params.id);
    if (!updated) return res.status(404).json({ error: 'Delivery tidak ditemukan' });
    hubEvents.publish('delivery.updated', { deliveryId: updated.id, status: updated.status });
    res.json({ delivery: updated });
  });

  router.post('/deliveries/:id/approve', (req, res) => {
    const renderedText =
      typeof req.body?.renderedText === 'string' ? req.body.renderedText : undefined;
    const updated = repo.approveDraftDelivery(req.params.id, renderedText);
    if (!updated) return res.status(404).json({ error: 'Draft tidak ditemukan' });
    hubEvents.publish('delivery.updated', { deliveryId: updated.id, status: updated.status });
    res.json({ delivery: updated });
  });

  // Settings & Live Connectivity Tests
  router.get('/settings', (_req, res) => {
    res.json({ settings: repo.getSettings() });
  });

  router.put('/settings', (req, res) => {
    try {
      const { xRawCookie, ...rest } = updateSettingsSchema.parse(req.body);
      const patch = { ...rest };
      if (xRawCookie && xRawCookie.trim()) {
        const parsed = parseXCookieInput(xRawCookie);
        if (!parsed.authToken || !parsed.ct0) {
          return res.status(400).json({
            error:
              'Cookie X belum lengkap. Pastikan teks yang ditempel mengandung auth_token dan ct0.',
          });
        }
        patch.xAuthToken = parsed.authToken;
        patch.xCt0 = parsed.ct0;
      }
      const updated = repo.updateSettings(patch);
      if (patch.relayMode) {
        hubEvents.publish('settings.updated', { relayMode: updated.relayMode });
      }
      res.json({ settings: updated });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/settings/test-x', async (req, res) => {
    try {
      const current = repo.getSettings();
      let authToken = typeof req.body?.xAuthToken === 'string' ? req.body.xAuthToken : current.xAuthToken;
      let ct0 = typeof req.body?.xCt0 === 'string' ? req.body.xCt0 : current.xCt0;

      if (typeof req.body?.xRawCookie === 'string' && req.body.xRawCookie.trim()) {
        const parsed = parseXCookieInput(req.body.xRawCookie);
        if (parsed.authToken) authToken = parsed.authToken;
        if (parsed.ct0) ct0 = parsed.ct0;
      }

      const apiKey = buildRettiwtApiKey(authToken, ct0);
      const client = apiKey ? new Rettiwt({ apiKey }) : new Rettiwt();
      const probe = await client.user.details('X');
      res.json({
        ok: true,
        mode: apiKey ? 'Cookie Session (Stabil)' : 'Guest Mode (Terbatas)',
        detail: probe?.fullName ? `Koneksi X aktif (teruji pada @${probe.userName}).` : 'Koneksi X aktif.',
      });
    } catch (err) {
      const msg = errorMessage(err);
      const hint =
        !req.body?.xAuthToken && !repo.getSettings().xAuthToken
          ? ' Guest Mode sering dibatasi X — tempel Cookie X di atas agar stabil.'
          : '';
      res.status(400).json({ error: `Gagal menghubungi X: ${msg}.${hint}` });
    }
  });

  router.post('/settings/test-waha', async (req, res) => {
    try {
      const current = repo.getSettings();
      const testSettings = {
        ...current,
        wahaBaseUrl: typeof req.body?.wahaBaseUrl === 'string' ? req.body.wahaBaseUrl : current.wahaBaseUrl,
        wahaApiKey: typeof req.body?.wahaApiKey === 'string' ? req.body.wahaApiKey : current.wahaApiKey,
        wahaSession: typeof req.body?.wahaSession === 'string' ? req.body.wahaSession : current.wahaSession,
      };
      const status = await WahaClient.fromSettings(testSettings).getSessionStatus();
      if (status.status === 'ERROR') {
        return res.status(400).json({ error: status.detail || 'WAHA tidak dapat dijangkau.' });
      }
      res.json({ ok: true, status });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  return router;
}
