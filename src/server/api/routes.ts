import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import type {
  AnalyticsRange,
  DeliveryStatus,
  DestinationType,
  MediaAttachment,
  RouteFilters,
  SourceType,
} from '../../shared/types.js';
import { parseXCookieInput } from '../../shared/x-cookie.js';
import type { RelayRepository } from '../db/repositories.js';
import type { DatabaseSync } from 'node:sqlite';
import {
  createBackup as createDatabaseBackupSnapshot,
  deleteBackup,
  listBackups,
  pruneBackups,
  DEFAULT_BACKUP_KEEP,
} from '../engine/backup.js';
import type { SourcePoller } from '../engine/poller.js';
import type { BroadcastScheduler } from '../engine/broadcast-scheduler.js';
import { getSourceAdapter, listSourceAdapters } from '../adapters/sources/registry.js';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSessionToken,
  hashDashboardPassword,
  isRequestAuthenticated,
  verifyDashboardPassword,
} from '../auth.js';
import {
  buildRettiwtApiKey,
  cleanUsername,
  createRettiwtClient,
  formatXErrorMessage,
  withXRetry,
} from '../adapters/sources/x-rettiwt.js';
import { normalizeYoutubeInput } from '../adapters/sources/youtube.js';
import { cleanTelegramChannelUsername } from '../adapters/sources/telegram-public.js';
import { cleanBlueskyHandle } from '../adapters/sources/bluesky.js';
import { cleanInstagramUsername } from '../adapters/sources/instagram.js';
import { cleanTikTokUsername } from '../adapters/sources/tiktok.js';
import {
  extractTikTokAuthorFromUrl,
  invalidateTikTokAuthorEmbedCache,
  isTikTokVideoUrl,
  resolveTikTokStreamTarget,
} from '../engine/tiktok-media.js';
import { cleanThreadsUsername } from '../adapters/sources/threads.js';
import { cleanGitHubRepo } from '../adapters/sources/github-releases.js';
import { getDestinationAdapter, listDestinationAdapters } from '../adapters/destinations/registry.js';
import { WahaClient } from '../adapters/destinations/whatsapp-waha.js';
import { localBaileys } from '../adapters/destinations/whatsapp-baileys.js';
import {
  clearXAccountState,
  getXCookieHealth,
  recordXVerificationFailure,
  recordXVerificationSuccess,
  resolveXAccountProfile,
} from '../engine/x-health.js';
import {
  appendXSessionEvent,
  createXSessionFetch,
  discoverXGraphqlQueryIds,
  getCachedXGraphqlQueryIds,
  healXCt0FromAuthToken,
  resetXSafetyFuse,
  withXSessionHealing,
} from '../engine/x-session.js';
import { XTweetCleaner } from '../engine/x-cleaner.js';
import { hubEvents, type HubEvent } from '../engine/events.js';
import { computeContentFingerprint, computeMediaDHashes } from '../engine/dedup.js';
import { passesRouteFilters, renderTemplate } from '../engine/template.js';
import { resolveEffectiveHashtagFilters } from '../../shared/types.js';
import {
  getWatermarkCapabilities,
  renderWatermarkPreviewBuffer,
  renderWatermarkVideoPreviewBuffer,
  sanitizeFilename,
  sanitizeWatermarkConfig,
} from '../engine/watermark.js';
import {
  configPreviewFor,
  getCatalogEntry,
  listPopularTopics,
  searchCatalog,
} from '../catalog/index.js';
import {
  assessPhoneRisk,
  buildAutoTags,
  buildOsintLinks,
  fetchExternalLookupIntel,
  normalizePhoneInput,
  resolveDisplayName,
  summarizePhoneTags,
} from '../engine/phone-lookup.js';
import type { WhatsAppCommandBot } from '../engine/wa-bot/index.js';
import { normalizeBotPhone } from '../engine/wa-bot/access.js';
import { hasYtDlp } from '../engine/wa-bot/downloader.js';
import {
  fetchXDmConversation,
  fetchXDmInbox,
  getXDmBridgeConfig,
  getXDmBridgeTrackedCount,
  getXDmXChatStatus,
  lockXDmXChat,
  markXDmConversationRead,
  resetXDmRateLimitCooldown,
  saveXDmBridgeConfig,
  sendXDmReply,
  unlockXDmXChat,
} from '../engine/x-dm.js';

const ALLOWED_UPLOAD_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const createSourceSchema = z.object({
  type: z.enum([
    'x',
    'rss',
    'youtube',
    'webhook',
    'telegram-public',
    'bluesky',
    'instagram',
    'tiktok',
    'threads',
    'github-releases',
  ]),
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.unknown()),
  pollIntervalSec: z.number().int().min(30).max(86400).optional(),
  enabled: z.boolean().optional(),
});

const createFromCatalogSchema = z
  .object({
    catalogId: z.string().trim().min(1).optional(),
    platform: z.enum([
      'x',
      'rss',
      'youtube',
      'webhook',
      'telegram-public',
      'bluesky',
      'instagram',
      'tiktok',
      'threads',
      'github-releases',
    ]).optional(),
    handle: z.string().trim().min(1).max(500).optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    pollIntervalSec: z.number().int().min(30).max(86400).optional(),
  })
  .refine((value) => Boolean(value.catalogId) || Boolean(value.platform && value.handle), {
    message: 'catalogId atau platform+handle wajib diisi',
  });

const updateSourceSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.unknown()).optional(),
  pollIntervalSec: z.number().int().min(30).max(86400).optional(),
  enabled: z.boolean().optional(),
});

const watermarkSchema = z
  .object({
    enabled: z.boolean().optional(),
    applyToVideo: z.boolean().optional(),
    mode: z.enum(['text', 'logo', 'logo-text']).optional(),
    text: z.string().max(80).optional(),
    logoFilename: z.string().max(120).optional(),
    logoScale: z.number().int().min(1).max(10).optional(),
    fontFamily: z.enum(['sans', 'mono', 'serif', 'display', 'rounded', 'signature']).optional(),
    position: z
      .enum(['top-left', 'top-right', 'bottom-left', 'bottom-right', 'center', 'tile', 'custom'])
      .optional(),
    customX: z.number().min(5).max(95).optional(),
    customY: z.number().min(5).max(95).optional(),
    opacity: z.number().min(0.1).max(1).optional(),
    size: z.number().int().min(1).max(10).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    bgEnabled: z.boolean().optional(),
    backdropStyle: z.enum(['none', 'pill', 'outline']).optional(),
    pillColor: z
      .string()
      .refine((v) => v === '' || /^#[0-9a-fA-F]{6}$/.test(v), 'Warna pill tidak valid')
      .optional(),
    shadowEnabled: z.boolean().optional(),
    tileSpacing: z.number().int().min(1).max(10).optional(),
    padding: z.number().int().min(6).max(80).optional(),
    rotation: z.number().int().min(-45).max(45).optional(),
  })
  .optional();

const createDestinationSchema = z.object({
  type: z.enum(['whatsapp-channel', 'whatsapp-group', 'telegram', 'discord', 'webhook-out']),
  name: z.string().trim().min(1).max(120),
  config: z.record(z.unknown()),
  waAccountId: z.string().trim().max(60).optional(),
  watermarkMode: z.enum(['inherit', 'custom', 'off']).optional(),
  watermarkConfig: watermarkSchema.nullable().optional(),
  hashtagMode: z.enum(['inherit', 'keep', 'remove', 'unhash']).optional(),
  hashtagAllowlist: z.array(z.string().max(100)).max(50).optional(),
  enabled: z.boolean().optional(),
});

const updateDestinationSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.unknown()).optional(),
  waAccountId: z.string().trim().max(60).optional(),
  watermarkMode: z.enum(['inherit', 'custom', 'off']).optional(),
  watermarkConfig: watermarkSchema.nullable().optional(),
  hashtagMode: z.enum(['inherit', 'keep', 'remove', 'unhash']).optional(),
  hashtagAllowlist: z.array(z.string().max(100)).max(50).optional(),
  enabled: z.boolean().optional(),
});

const filtersSchema = z
  .object({
    skipReplies: z.boolean().optional(),
    skipReposts: z.boolean().optional(),
    skipQuotes: z.boolean().optional(),
    combineThreads: z.boolean().optional(),
    deduplicate: z.boolean().optional(),
    stripRtPrefix: z.boolean().optional(),
    mediaOnly: z.boolean().optional(),
    mediaTypes: z.enum(['all', 'image', 'video']).optional(),
    includeKeywords: z.array(z.string()).optional(),
    excludeKeywords: z.array(z.string()).optional(),
    regexInclude: z.string().max(300).optional(),
    regexExclude: z.string().max(300).optional(),
    minTextLength: z.number().int().min(0).max(5000).optional(),
    maxTextLength: z.number().int().min(0).max(5000).optional(),
    stripUrls: z.boolean().optional(),
    stripHashtags: z.boolean().optional(),
    hashtagMode: z.enum(['keep', 'remove', 'unhash']).optional(),
    hashtagAllowlist: z.array(z.string().max(100)).max(50).optional(),
    replaceRules: z
      .array(z.object({ find: z.string().max(200), replace: z.string().max(200) }))
      .max(20)
      .optional(),
    quietHoursStart: z.string().max(5).optional(),
    quietHoursEnd: z.string().max(5).optional(),
    digestWindowMin: z.number().int().min(0).max(1440).optional(),
    digestMaxItems: z.number().int().min(1).max(50).optional(),
    digestHeader: z.string().max(200).optional(),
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

const batchRoutesSchema = z.object({
  sourceIds: z.array(z.string().min(1)).min(1).max(100),
  destinationIds: z.array(z.string().min(1)).min(1).max(50),
  enabled: z.boolean().optional(),
  autoPublish: z.boolean().optional(),
  template: z.string().max(4000).optional(),
  filters: filtersSchema,
});

const updateRouteSchema = z.object({
  destinationId: z.string().min(1).optional(),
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
  xTwid: z.string().trim().max(40).optional(),
  xProxyUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => !val || /^(https?|socks4a?|socks5h?|socks):\/\/.+/i.test(val),
      'URL proxy harus diawali http://, https://, atau socks5://'
    )
    .optional(),
  xRawCookie: z.string().optional(),
  minSendDelayMs: z.number().int().min(0).max(300_000).optional(),
  maxSendJitterMs: z.number().int().min(0).max(60_000).optional(),
  maxDeliveryAttempts: z.number().int().min(1).max(10).optional(),
  defaultPollIntervalSec: z.number().int().min(30).max(86_400).optional(),
  retentionDays: z.number().int().min(1).max(365).optional(),
  alertWebhookUrl: z.string().trim().max(500).optional(),
  dedupEnabled: z.boolean().optional(),
  dedupWindowHours: z.number().int().min(1).max(168).optional(),
  watermark: watermarkSchema,
});

function errorMessage(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  }
  return err instanceof Error ? err.message : String(err);
}

export function createApiRouter(deps: {
  repo: RelayRepository;
  db: DatabaseSync;
  poller: SourcePoller;
  scheduler?: BroadcastScheduler;
  waBot?: WhatsAppCommandBot;
  xCleaner?: XTweetCleaner;
  dataDir: string;
  autoSeedOnCreate?: boolean;
  dashboardPassword?: string;
  serveGui?: boolean;
  internalToken?: string;
}) {
  const {
    repo,
    db,
    poller,
    scheduler,
    waBot,
    dataDir,
    autoSeedOnCreate = true,
    dashboardPassword = '',
    serveGui = true,
    internalToken = '',
  } = deps;
  const xCleaner = deps.xCleaner ?? new XTweetCleaner();
  const router = express.Router();

  function getActiveAuthConfig(): {
    enabled: boolean;
    source: 'env' | 'settings' | 'none';
    secret: string;
  } {
    if (dashboardPassword) {
      return { enabled: true, source: 'env', secret: dashboardPassword };
    }
    const storedHash = repo.getDashboardPasswordHash();
    if (storedHash) {
      return { enabled: true, source: 'settings', secret: storedHash };
    }
    return { enabled: false, source: 'none', secret: '' };
  }

  // Optional dashboard passcode auth (configurable via DASHBOARD_PASSWORD env or Settings UI)
  router.get('/auth/status', (req, res) => {
    const cfg = getActiveAuthConfig();
    res.json({
      enabled: cfg.enabled,
      source: cfg.source,
      authenticated: cfg.enabled ? isRequestAuthenticated(req, cfg.secret, internalToken) : true,
    });
  });

  router.post('/auth/login', (req, res) => {
    const cfg = getActiveAuthConfig();
    if (!cfg.enabled) {
      return res.json({ ok: true, enabled: false, source: 'none' });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyDashboardPassword(password, cfg.secret)) {
      return res.status(401).json({ error: 'Password salah.' });
    }
    const token = createSessionToken(cfg.secret);
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', buildSessionCookie(token, { secure: isHttps }));
    return res.json({ ok: true, enabled: true, source: cfg.source });
  });

  router.post('/auth/logout', (_req, res) => {
    res.setHeader('Set-Cookie', buildClearSessionCookie());
    res.json({ ok: true });
  });

  router.use((req, res, next) => {
    const cfg = getActiveAuthConfig();
    if (!cfg.enabled) return next();
    if (
      req.path === '/health' ||
      req.path === '/auth/status' ||
      req.path === '/auth/login' ||
      req.path === '/auth/logout' ||
      req.path.startsWith('/webhooks/in/')
    ) {
      return next();
    }
    if (isRequestAuthenticated(req, cfg.secret, internalToken)) {
      return next();
    }
    return res.status(401).json({ error: 'Autentikasi diperlukan.', authRequired: true });
  });

  router.put('/auth/password', (req, res) => {
    const cfg = getActiveAuthConfig();
    if (cfg.source === 'env') {
      return res.status(400).json({
        error: 'Password dikelola lewat DASHBOARD_PASSWORD di file .env. Hapus dari .env untuk mengatur lewat Settings.',
      });
    }

    const nextPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';

    if (cfg.source === 'settings' && !verifyDashboardPassword(currentPassword, cfg.secret)) {
      return res.status(400).json({ error: 'Password saat ini tidak cocok.' });
    }

    if (!nextPassword) {
      repo.setDashboardPasswordHash('');
      res.setHeader('Set-Cookie', buildClearSessionCookie());
      return res.json({ ok: true, enabled: false, source: 'none' });
    }

    if (nextPassword.length < 4) {
      return res.status(400).json({ error: 'Password baru minimal 4 karakter.' });
    }

    const hash = hashDashboardPassword(nextPassword);
    repo.setDashboardPasswordHash(hash);
    const token = createSessionToken(hash);
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', buildSessionCookie(token, { secure: isHttps }));
    return res.json({ ok: true, enabled: true, source: 'settings' });
  });

  function getWorkspaceId(req: Request): string {
    const raw = String(req.headers['x-workspace-id'] ?? req.query.workspaceId ?? 'default').trim();
    if (!raw || raw === 'default') return 'default';
    return repo.getWorkspace(raw) ? raw : 'default';
  }

  function getWaAccountId(req: Request): string {
    const raw = String(req.params.accountId ?? req.query.accountId ?? req.body?.accountId ?? '').trim();
    if (raw) return raw;
    return repo.getPrimaryWaAccountId(getWorkspaceId(req));
  }

  function resolveWaContext(accountId = 'primary') {
    const settings = repo.getSettings();
    const acc = repo.getWaAccount(accountId);
    const driver = acc?.driver ?? settings.waDriver;
    const wahaSession = acc?.wahaSession || settings.wahaSession || 'default';
    return {
      settings,
      acc,
      driver,
      wahaSettings: { ...settings, wahaSession },
    };
  }

  async function applyWaDriverTransition(prevDriver: 'baileys' | 'waha', nextDriver: 'baileys' | 'waha') {
    if (prevDriver === 'baileys' && nextDriver === 'waha') {
      await localBaileys.disconnectAll(dataDir).catch(() => {});
    } else if (prevDriver === 'waha' && nextDriver === 'baileys') {
      for (const acc of repo.listWaAccounts()) {
        if (acc.driver === 'baileys' && localBaileys.hasSavedAuth(dataDir, acc.id)) {
          void localBaileys.connect(dataDir, acc.id);
        }
      }
    }
    hubEvents.publish('whatsapp.updated', { driver: nextDriver });
  }

  async function getWhatsAppStatus(accountId = 'primary') {
    const { driver, wahaSettings } = resolveWaContext(accountId);
    if (driver === 'baileys') {
      return localBaileys.getStatus(accountId);
    }
    return WahaClient.fromSettings(wahaSettings).getSessionStatus();
  }

  // Workspaces CRUD
  router.get('/workspaces', (_req, res) => {
    res.json({ workspaces: repo.listWorkspaces() });
  });

  router.post('/workspaces', (req, res) => {
    try {
      const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(req.body);
      const workspace = repo.createWorkspace(name);
      res.status(201).json({ workspace });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.patch('/workspaces/:id', (req, res) => {
    try {
      const body = z
        .object({
          name: z.string().trim().min(1).max(60).optional(),
          relayMode: z.enum(['autopilot', 'review', 'paused']).optional(),
          watermark: watermarkSchema,
        })
        .parse(req.body);
      const updated = repo.updateWorkspace(req.params.id, body);
      if (!updated) return res.status(404).json({ error: 'Workspace tidak ditemukan' });
      hubEvents.publish('settings.updated', { workspaceId: updated.id, relayMode: updated.relayMode });
      res.json({ workspace: updated });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.delete('/workspaces/:id', async (req, res) => {
    try {
      const wsId = req.params.id;
      if (wsId === 'default') {
        return res.status(400).json({ error: 'Default Workspace tidak dapat dihapus' });
      }
      const wsAccounts = repo.listWaAccounts(wsId);
      for (const acc of wsAccounts) {
        await localBaileys.disconnect(dataDir, true, acc.id).catch(() => {});
      }
      const ok = repo.deleteWorkspace(wsId);
      if (!ok) return res.status(404).json({ error: 'Workspace tidak ditemukan' });
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Multi-Account WhatsApp Pool CRUD & Session Controls (isolated per workspace)
  router.get('/wa-accounts', async (req, res) => {
    const wsId = getWorkspaceId(req);
    const rows = repo.listWaAccounts(wsId);
    const accounts = await Promise.all(
      rows.map(async (acc) => {
        const st = await getWhatsAppStatus(acc.id);
        return {
          ...acc,
          status: st.status,
          phone: st.phone,
          detail: st.detail,
        };
      })
    );
    res.json({ accounts });
  });

  router.post('/wa-accounts', async (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = z
        .object({
          label: z.string().trim().min(1).max(60),
          driver: z.enum(['baileys', 'waha']).optional(),
          wahaSession: z.string().trim().max(60).optional(),
        })
        .parse(req.body);
      const created = repo.createWaAccount({ ...body, workspaceId: wsId });
      const st = await getWhatsAppStatus(created.id);
      res.status(201).json({
        account: { ...created, status: st.status, phone: st.phone, detail: st.detail },
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.delete('/wa-accounts/:accountId', async (req, res) => {
    try {
      const accId = req.params.accountId;
      const existing = repo.getWaAccount(accId);
      if (!existing) return res.status(404).json({ error: 'Akun WhatsApp tidak ditemukan' });
      const primaryId = repo.getPrimaryWaAccountId(existing.workspaceId);
      if (accId === 'primary' || accId === primaryId) {
        return res.status(400).json({ error: 'Akun WhatsApp Utama pada workspace ini tidak dapat dihapus' });
      }
      await localBaileys.disconnect(dataDir, true, accId).catch(() => {});
      const ok = repo.deleteWaAccount(accId);
      if (!ok) return res.status(404).json({ error: 'Akun WhatsApp tidak ditemukan' });
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/wa-accounts/:accountId/connect', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const acc = repo.getWaAccount(accId);
      const settings = repo.getSettings();
      const driver = acc?.driver ?? settings.waDriver;
      if (driver === 'baileys') {
        await localBaileys.connect(dataDir, accId);
      } else {
        await WahaClient.fromSettings({
          ...settings,
          wahaSession: acc?.wahaSession || settings.wahaSession,
        }).startSession();
      }
      hubEvents.publish('whatsapp.updated', { accountId: accId, driver });
      res.json(await getWhatsAppStatus(accId));
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/wa-accounts/:accountId/disconnect', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const wipeAuth = Boolean(req.body?.wipeAuth);
      const acc = repo.getWaAccount(accId);
      const settings = repo.getSettings();
      const driver = acc?.driver ?? settings.waDriver;
      if (driver === 'baileys') {
        await localBaileys.disconnect(dataDir, wipeAuth, accId);
      } else {
        await WahaClient.fromSettings({
          ...settings,
          wahaSession: acc?.wahaSession || settings.wahaSession,
        }).disconnect(wipeAuth);
      }
      res.json(await getWhatsAppStatus(accId));
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/wa-accounts/:accountId/qr', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const acc = repo.getWaAccount(accId);
      const settings = repo.getSettings();
      const driver = acc?.driver ?? settings.waDriver;
      const qr =
        driver === 'baileys'
          ? {
              qrDataUrl: localBaileys.getQrDataUrl(accId),
              qrText: localBaileys.getQrText(accId),
            }
          : await WahaClient.fromSettings({
              ...settings,
              wahaSession: acc?.wahaSession || settings.wahaSession,
            }).getQr();
      res.json(qr);
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/wa-accounts/:accountId/channels', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const acc = repo.getWaAccount(accId);
      const settings = repo.getSettings();
      const driver = acc?.driver ?? settings.waDriver;
      const channels =
        driver === 'baileys'
          ? await localBaileys.listOwnedChannels(accId)
          : await WahaClient.fromSettings({
              ...settings,
              wahaSession: acc?.wahaSession || settings.wahaSession,
            }).listOwnedChannels();
      res.json({ channels });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/wa-accounts/:accountId/groups', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const { driver, wahaSettings } = resolveWaContext(accId);
      const groups =
        driver === 'baileys'
          ? await localBaileys.listJoinedGroups(accId)
          : await WahaClient.fromSettings(wahaSettings).listJoinedGroups();
      res.json({ groups });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Local Media & Logo Upload Library
  router.get('/uploads', (req, res) => {
    const wsId = getWorkspaceId(req);
    const kind = req.query.kind === 'logo' ? 'logo' : req.query.kind === 'media' ? 'media' : undefined;
    res.json({ uploads: repo.listMediaUploads(wsId, kind) });
  });

  router.post(
    '/uploads',
    express.raw({
      limit: '55mb',
      type: ['image/*', 'video/mp4', 'video/webm', 'application/octet-stream'],
    }),
    (req, res) => {
      try {
        const wsId = getWorkspaceId(req);
        const kind = req.query.kind === 'logo' ? 'logo' : 'media';
        const rawMime = String(req.headers['content-type'] ?? '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const ext = ALLOWED_UPLOAD_MIME_EXT[rawMime];
        if (!ext) {
          return res.status(400).json({
            error: 'Format file tidak didukung. Gunakan foto (JPG/PNG/WebP/GIF) atau video MP4.',
          });
        }
        if (kind === 'logo' && !rawMime.startsWith('image/')) {
          return res.status(400).json({ error: 'Logo watermark harus berupa file gambar (PNG/WebP/JPG).' });
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (buf.length === 0) {
          return res.status(400).json({ error: 'File kosong.' });
        }
        const maxBytes = rawMime.startsWith('video/') ? 50 * 1024 * 1024 : 15 * 1024 * 1024;
        if (buf.length > maxBytes) {
          return res.status(400).json({
            error: `Ukuran file terlalu besar (maks ${Math.round(maxBytes / (1024 * 1024))} MB).`,
          });
        }

        const uploadsDir = path.join(dataDir, 'uploads');
        fs.mkdirSync(uploadsDir, { recursive: true });
        const filename = `${kind}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        fs.writeFileSync(path.join(uploadsDir, filename), buf);

        const rawOrig = decodeURIComponent(String(req.query.filename ?? filename)).slice(0, 120);
        const upload = repo.createMediaUpload({
          workspaceId: wsId,
          kind,
          filename,
          originalName: path.basename(rawOrig) || filename,
          mimeType: rawMime,
          sizeBytes: buf.length,
        });

        res.status(201).json({ upload });
      } catch (err) {
        res.status(400).json({ error: errorMessage(err) });
      }
    }
  );

  router.delete('/uploads/:id', (req, res) => {
    const deleted = repo.deleteMediaUpload(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'File tidak ditemukan' });
    const fullPath = path.join(dataDir, 'uploads', sanitizeFilename(deleted.filename));
    if (fullPath && fs.existsSync(fullPath)) {
      fs.rmSync(fullPath, { force: true });
    }
    res.json({ deleted: true });
  });

  router.get('/uploads/file/:filename', (req, res) => {
    const safeName = sanitizeFilename(req.params.filename);
    if (!safeName) return res.status(400).end();
    const fullPath = path.join(dataDir, 'uploads', safeName);
    if (!fs.existsSync(fullPath)) return res.status(404).end();
    const ext = path.extname(safeName).toLowerCase();
    res.setHeader('Content-Type', EXT_TO_MIME[ext] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(path.resolve(fullPath));
  });

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      time: new Date().toISOString(),
      version: '2.3.0',
      guiEnabled: serveGui,
    });
  });

  // Cached GitHub repository star counter for dashboard header badge
  let githubStatsCache: {
    stars: number | null;
    forks: number | null;
    repo: string;
    url: string;
    fetchedAt: number;
  } | null = null;

  router.get('/github/stats', async (_req, res) => {
    const repoSlug = 'mocasus/relay-hub';
    const repoUrl = `https://github.com/${repoSlug}`;
    const now = Date.now();
    if (githubStatsCache && now - githubStatsCache.fetchedAt < 5 * 60_000) {
      return res.json({
        stars: githubStatsCache.stars,
        forks: githubStatsCache.forks,
        repo: repoSlug,
        url: repoUrl,
      });
    }

    try {
      const ghRes = await fetch(`https://api.github.com/repos/${repoSlug}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'RelayHub/1.5',
        },
        signal: AbortSignal.timeout(5_000),
      });
      if (!ghRes.ok) throw new Error(`HTTP ${ghRes.status}`);
      const payload = (await ghRes.json()) as {
        stargazers_count?: number;
        forks_count?: number;
      };
      githubStatsCache = {
        stars: typeof payload.stargazers_count === 'number' ? payload.stargazers_count : null,
        forks: typeof payload.forks_count === 'number' ? payload.forks_count : null,
        repo: repoSlug,
        url: repoUrl,
        fetchedAt: now,
      };
    } catch {
      if (!githubStatsCache) {
        githubStatsCache = { stars: null, forks: null, repo: repoSlug, url: repoUrl, fetchedAt: now - 4 * 60_000 };
      }
    }

    res.json({
      stars: githubStatsCache.stars,
      forks: githubStatsCache.forks,
      repo: repoSlug,
      url: repoUrl,
    });
  });

  router.get('/analytics', (req, res) => {
    const rawRange = typeof req.query.range === 'string' ? req.query.range : '7d';
    const range: AnalyticsRange =
      rawRange === '24h' || rawRange === '30d' ? rawRange : '7d';
    res.json(repo.getAnalytics(getWorkspaceId(req), range));
  });

  router.get('/watermark/capabilities', async (_req, res) => {
    try {
      const capabilities = await getWatermarkCapabilities();
      res.json({ capabilities });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/watermark/preview', async (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = z
        .object({
          watermark: watermarkSchema,
          tone: z.enum(['dark', 'light']).optional(),
          aspect: z.enum(['16:9', '1:1', '9:16']).optional(),
        })
        .parse(req.body ?? {});
      const current = repo.getSettings(wsId).watermark;
      const merged = sanitizeWatermarkConfig({ ...current, ...(body.watermark ?? {}) });
      const buf = await renderWatermarkPreviewBuffer(
        merged,
        body.tone ?? 'dark',
        dataDir,
        body.aspect ?? '16:9'
      );
      res.json({ dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/watermark/preview-video', async (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = z
        .object({
          watermark: watermarkSchema,
          tone: z.enum(['dark', 'light']).optional(),
          aspect: z.enum(['16:9', '1:1', '9:16']).optional(),
        })
        .parse(req.body ?? {});
      const current = repo.getSettings(wsId).watermark;
      const merged = sanitizeWatermarkConfig({ ...current, ...(body.watermark ?? {}) });
      const buf = await renderWatermarkVideoPreviewBuffer(
        merged,
        body.tone ?? 'dark',
        dataDir,
        body.aspect ?? '16:9'
      );
      res.json({
        dataUrl: `data:video/mp4;base64,${buf.toString('base64')}`,
        sizeBytes: buf.byteLength,
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Manual Compose & Recurring Broadcast Scheduler
  router.get('/broadcasts', (req, res) => {
    res.json({ broadcasts: repo.listScheduledPosts(getWorkspaceId(req)) });
  });

  router.post('/broadcasts', async (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = z
        .object({
          title: z.string().trim().min(1).max(120).optional(),
          text: z.string().trim().min(1).max(4000),
          mediaUrl: z
            .string()
            .trim()
            .refine(
              (v) => v === '' || v.startsWith('/api/uploads/file/') || /^https?:\/\//i.test(v),
              'URL media tidak valid'
            )
            .optional(),
          mediaType: z.enum(['image', 'video']).optional(),
          destinationIds: z.array(z.string().min(1)).min(1),
          repeatEveryHours: z.number().int().min(0).max(720).optional(),
          nextRunAt: z.string().optional(),
          sendNow: z.boolean().optional(),
        })
        .parse(req.body);

      const repeatHours = body.repeatEveryHours ?? 0;
      const nextRunAt =
        body.nextRunAt && !Number.isNaN(Date.parse(body.nextRunAt))
          ? new Date(body.nextRunAt).toISOString()
          : new Date().toISOString();

      const created = repo.createScheduledPost({
        workspaceId: wsId,
        title: body.title || body.text.slice(0, 48),
        text: body.text,
        mediaUrl: body.mediaUrl ? body.mediaUrl : null,
        mediaType: body.mediaUrl ? (body.mediaType ?? 'image') : null,
        destinationIds: body.destinationIds,
        repeatEveryHours: repeatHours,
        nextRunAt,
        enabled: true,
      });

      if (body.sendNow && scheduler) {
        const result = await scheduler.runBroadcast(created.id);
        return res.status(201).json({
          broadcast: repo.getScheduledPost(created.id) ?? created,
          runResult: result,
        });
      }

      res.status(201).json({ broadcast: created });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.patch('/broadcasts/:id', (req, res) => {
    try {
      const body = z
        .object({
          enabled: z.boolean().optional(),
          repeatEveryHours: z.number().int().min(0).max(720).optional(),
          nextRunAt: z.string().optional(),
        })
        .parse(req.body);
      const updated = repo.updateScheduledPost(req.params.id, body);
      if (!updated) return res.status(404).json({ error: 'Broadcast tidak ditemukan' });
      res.json({ broadcast: updated });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/broadcasts/:id/run', async (req, res) => {
    try {
      if (!scheduler) {
        return res.status(400).json({ error: 'Scheduler tidak aktif' });
      }
      const result = await scheduler.runBroadcast(req.params.id);
      res.json({ ok: true, ...result, broadcast: repo.getScheduledPost(req.params.id) });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.delete('/broadcasts/:id', (req, res) => {
    const ok = repo.deleteScheduledPost(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Broadcast tidak ditemukan' });
    res.json({ deleted: true });
  });

  router.get('/diagnostics', async (req, res) => {
    const wsId = getWorkspaceId(req);
    const whatsapp = await getWhatsAppStatus(repo.getPrimaryWaAccountId(wsId));
    const settings = repo.getSettings(wsId);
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

    const storageStats = repo.getStorageStats();
    let dbSizeKb = 0;
    try {
      const dbPath = path.join(dataDir, 'relayhub.db');
      if (fs.existsSync(dbPath)) {
        dbSizeKb = Math.round(fs.statSync(dbPath).size / 1024);
      }
    } catch {
      // Ignore stat error in in-memory test DB
    }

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
      storage: {
        dbSizeKb,
        ...storageStats,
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

  router.get('/overview', async (req, res) => {
    const wsId = getWorkspaceId(req);
    const whatsapp = await getWhatsAppStatus(repo.getPrimaryWaAccountId(wsId));
    const settings = repo.getSettings(wsId);
    const xConfigured = Boolean(settings.xAuthToken.trim() && settings.xCt0.trim());
    const xHealth = getXCookieHealth(repo);
    const counts = repo.getOverviewCounts(wsId);
    const recentDeliveries = repo.listDeliveries(15, undefined, wsId);
    res.json({
      whatsapp,
      relayMode: settings.relayMode,
      xAuth: {
        configured: xConfigured,
        mode: xConfigured ? 'cookie' : 'guest',
        profile: xHealth.profile,
        health: xHealth,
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
  router.get('/whatsapp/status', async (req, res) => {
    res.json(await getWhatsAppStatus(getWaAccountId(req)));
  });

  router.post('/whatsapp/connect', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const { driver, wahaSettings } = resolveWaContext(accId);
      if (driver === 'baileys') {
        await localBaileys.connect(dataDir, accId);
      } else {
        await WahaClient.fromSettings(wahaSettings).startSession();
      }
      hubEvents.publish('whatsapp.updated', { accountId: accId, driver });
      res.json(await getWhatsAppStatus(accId));
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/whatsapp/qr', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const { driver, wahaSettings } = resolveWaContext(accId);
      const qr =
        driver === 'baileys'
          ? {
              qrDataUrl: localBaileys.getQrDataUrl(accId),
              qrText: localBaileys.getQrText(accId),
            }
          : await WahaClient.fromSettings(wahaSettings).getQr();
      res.json(qr);
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/whatsapp/channels', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const { driver, wahaSettings } = resolveWaContext(accId);
      const channels =
        driver === 'baileys'
          ? await localBaileys.listOwnedChannels(accId)
          : await WahaClient.fromSettings(wahaSettings).listOwnedChannels();
      res.json({ channels });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/whatsapp/groups', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const { driver, wahaSettings } = resolveWaContext(accId);
      const groups =
        driver === 'baileys'
          ? await localBaileys.listJoinedGroups(accId)
          : await WahaClient.fromSettings(wahaSettings).listJoinedGroups();
      res.json({ groups });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/whatsapp/disconnect', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const wipeAuth = Boolean(req.body?.wipeAuth);
      const { driver, wahaSettings } = resolveWaContext(accId);
      if (driver === 'baileys') {
        await localBaileys.disconnect(dataDir, wipeAuth, accId);
      } else {
        await WahaClient.fromSettings(wahaSettings).disconnect(wipeAuth);
      }
      res.json(await getWhatsAppStatus(accId));
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/whatsapp/switch-driver', async (req, res) => {
    try {
      const prevDriver = repo.getSettings().waDriver;
      const driver = z.enum(['baileys', 'waha']).parse(req.body?.driver);
      repo.updateSettings({ waDriver: driver });
      await applyWaDriverTransition(prevDriver, driver);
      res.json({
        settings: repo.getSettings(getWorkspaceId(req)),
        whatsapp: await getWhatsAppStatus(getWaAccountId(req)),
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/whatsapp/resolve-channel', async (req, res) => {
    try {
      const accId = getWaAccountId(req);
      const ref = z.string().trim().min(1).parse(req.body?.ref);
      const { driver, wahaSettings } = resolveWaContext(accId);
      const channel =
        driver === 'baileys'
          ? await localBaileys.resolveChannel(ref, accId)
          : await WahaClient.fromSettings(wahaSettings).resolveChannelInfo(ref);
      res.json({ channel });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Sources CRUD & manual triggers
  router.get('/sources', (req, res) => {
    res.json({ sources: repo.listSources(getWorkspaceId(req)) });
  });

  function parseDiscoverLimit(raw: unknown): number {
    const parsed = Number.parseInt(String(raw ?? ''), 10);
    if (!Number.isFinite(parsed)) return 10;
    return Math.min(25, Math.max(1, parsed));
  }

  async function fetchJsonWithTimeout(
    url: string,
    headers: Record<string, string>
  ): Promise<{ ok: boolean; status: number; data: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      const data = (await res.json().catch(() => ({}))) as unknown;
      return { ok: res.ok, status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  function createCatalogSource(
    wsId: string,
    input: {
      type: SourceType;
      name?: string;
      config: Record<string, unknown>;
      pollIntervalSec?: number;
    }
  ) {
    const adapter = getSourceAdapter(input.type);
    const normalizedConfig: Record<string, unknown> = { ...input.config };
    let defaultName = input.name;
    if (input.type === 'x') {
      const handle = cleanUsername(String(normalizedConfig.username ?? ''));
      normalizedConfig.username = handle;
      defaultName = defaultName || `@${handle}`;
    } else if (input.type === 'rss') {
      defaultName = defaultName || String(normalizedConfig.feedUrl ?? 'RSS Feed');
    } else if (input.type === 'youtube') {
      const ytInput = normalizeYoutubeInput(
        String(normalizedConfig.channelInput ?? normalizedConfig.channelId ?? '')
      );
      normalizedConfig.channelInput = ytInput;
      defaultName = defaultName || `YouTube ${ytInput}`;
    } else if (input.type === 'telegram-public') {
      const handle = cleanTelegramChannelUsername(String(normalizedConfig.channelUsername ?? ''));
      normalizedConfig.channelUsername = handle;
      defaultName = defaultName || `t.me/${handle}`;
    } else if (input.type === 'bluesky') {
      const handle = cleanBlueskyHandle(String(normalizedConfig.handle ?? ''));
      normalizedConfig.handle = handle;
      defaultName = defaultName || `@${handle}`;
    } else if (input.type === 'instagram') {
      const handle = cleanInstagramUsername(String(normalizedConfig.username ?? ''));
      normalizedConfig.username = handle;
      defaultName = defaultName || `IG @${handle}`;
    } else if (input.type === 'tiktok') {
      const handle = cleanTikTokUsername(String(normalizedConfig.username ?? ''));
      normalizedConfig.username = handle;
      defaultName = defaultName || `TikTok @${handle}`;
    } else if (input.type === 'threads') {
      const handle = cleanThreadsUsername(String(normalizedConfig.username ?? ''));
      normalizedConfig.username = handle;
      defaultName = defaultName || `Threads @${handle}`;
    } else if (input.type === 'github-releases') {
      const repoSlug = cleanGitHubRepo(String(normalizedConfig.repo ?? ''));
      normalizedConfig.repo = repoSlug;
      defaultName = defaultName || `GitHub ${repoSlug}`;
    } else if (input.type === 'webhook') {
      const secret =
        String(normalizedConfig.secret ?? '').trim() || crypto.randomBytes(16).toString('hex');
      normalizedConfig.secret = secret;
      defaultName = defaultName || 'Custom Webhook';
    }

    adapter.validateConfig(normalizedConfig);
    const created = repo.createSource({
      workspaceId: wsId,
      type: input.type,
      name: defaultName || input.type,
      config: normalizedConfig,
      pollIntervalSec: input.pollIntervalSec ?? 120,
      enabled: true,
    });

    if (input.type === 'webhook') {
      repo.updateSource(created.id, { seeded: true });
    } else if (autoSeedOnCreate) {
      void poller.pollSource(created.id).catch(() => {});
    }

    return repo.getSource(created.id) ?? created;
  }

  router.get('/catalog/search', (req, res) => {
    const q = String(req.query.q ?? '');
    const platformsRaw = String(req.query.platforms ?? '');
    const platforms = platformsRaw
      ? platformsRaw.split(',').map((item) => item.trim()).filter(Boolean)
      : undefined;
    const parsedLimit = Number.parseInt(String(req.query.limit ?? ''), 10);
    const limit = Number.isFinite(parsedLimit) ? parsedLimit : 20;
    if (!q.trim()) {
      return res.json({ topic: null, recommendations: [], topics: listPopularTopics() });
    }
    const result = searchCatalog(q, platforms, limit);
    return res.json({ topic: result.topic, recommendations: result.recommendations });
  });

  router.get('/catalog/topics', (_req, res) => {
    res.json({ topics: listPopularTopics() });
  });

  router.post('/sources/from-catalog', (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = createFromCatalogSchema.parse(req.body ?? {});
      let type: SourceType;
      let config: Record<string, string>;
      let defaultDisplayName: string;
      if (body.catalogId) {
        const entry = getCatalogEntry(body.catalogId);
        if (!entry) {
          return res.status(404).json({ error: 'Entry katalog tidak ditemukan' });
        }
        type = entry.platform;
        config = { ...configPreviewFor(entry) };
        defaultDisplayName = entry.displayName;
      } else {
        if (!body.platform || !body.handle) {
          return res.status(400).json({ error: 'catalogId atau platform+handle wajib diisi' });
        }
        if (body.platform === 'webhook') {
          return res.status(400).json({ error: 'Platform webhook tidak dapat dibuat dari katalog' });
        }
        type = body.platform;
        config = {
          ...configPreviewFor({
            id: 'live',
            topicIds: [],
            platform: type,
            handle: body.handle,
            displayName: body.displayName ?? body.handle,
            description: '',
            tags: [],
            verified: false,
          }),
        };
        defaultDisplayName = body.displayName ?? body.handle;
      }
      const source = createCatalogSource(wsId, {
        type,
        name: body.name ?? defaultDisplayName,
        config,
        pollIntervalSec: body.pollIntervalSec ?? 120,
      });
      return res.status(201).json({ source });
    } catch (err) {
      return res.status(400).json({ error: errorMessage(err) });
    }
  });

  const blueskyDiscoverCache = new Map<string, { expiresAt: number; results: unknown[] }>();
  const githubDiscoverCache = new Map<string, { expiresAt: number; results: unknown[] }>();
  const xDiscoverCache = new Map<string, { expiresAt: number; results: unknown[] }>();

  router.get('/discover/bluesky', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const limit = parseDiscoverLimit(req.query.limit);
    if (!q) return res.json({ results: [] });
    const cacheKey = `${q.toLowerCase()}:${limit}`;
    const cached = blueskyDiscoverCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ results: cached.results });
    }
    try {
      const url = `https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?q=${encodeURIComponent(q)}&limit=${limit}`;
      const { ok, status, data } = await fetchJsonWithTimeout(url, { Accept: 'application/json' });
      if (!ok) {
        return res.status(502).json({ error: `Pencarian Bluesky gagal (HTTP ${status})` });
      }
      const actors =
        ((data as { actors?: Array<Record<string, unknown>> }).actors ?? []).filter(
          (actor) => typeof actor.handle === 'string' && actor.handle.length > 0
        );
      const results = actors.map((actor) => {
        const handle = String(actor.handle);
        const displayName =
          typeof actor.displayName === 'string' && actor.displayName.trim()
            ? actor.displayName
            : handle;
        return {
          platform: 'bluesky' as const,
          handle,
          displayName,
          description: typeof actor.description === 'string' ? actor.description : '',
          ...(typeof actor.avatar === 'string' && actor.avatar
            ? { avatar: actor.avatar }
            : {}),
          ...(typeof actor.followersCount === 'number'
            ? { followersCount: actor.followersCount }
            : {}),
          verified: false,
          tags: [] as string[],
          configPreview: { handle },
        };
      });
      blueskyDiscoverCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60_000, results });
      return res.json({ results });
    } catch (err) {
      return res.status(502).json({ error: `Pencarian Bluesky gagal: ${errorMessage(err)}` });
    }
  });

  router.get('/discover/github', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const limit = parseDiscoverLimit(req.query.limit);
    if (!q) return res.json({ results: [] });
    const cacheKey = `${q.toLowerCase()}:${limit}`;
    const cached = githubDiscoverCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ results: cached.results });
    }
    try {
      const searchQuery = `${q} in:name,description`;
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(searchQuery)}&sort=stars&per_page=${limit}`;
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'RelayHub/2.1',
      };
      if (process.env.GITHUB_TOKEN) {
        headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
      }
      const { ok, status, data } = await fetchJsonWithTimeout(url, headers);
      if (!ok) {
        return res.status(502).json({ error: `Pencarian GitHub gagal (HTTP ${status})` });
      }
      const items =
        ((data as { items?: Array<Record<string, unknown>> }).items ?? []).filter(
          (item) => typeof item.full_name === 'string' && item.full_name.length > 0
        );
      const results = items.map((item) => {
        const fullName = String(item.full_name);
        return {
          platform: 'github-releases' as const,
          handle: fullName,
          displayName:
            typeof item.name === 'string' && item.name.trim() ? item.name : fullName,
          description: typeof item.description === 'string' ? item.description : '',
          stars: typeof item.stargazers_count === 'number' ? item.stargazers_count : 0,
          verified: false,
          tags: [] as string[],
          configPreview: { repo: fullName },
        };
      });
      githubDiscoverCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60_000, results });
      return res.json({ results });
    } catch (err) {
      return res.status(502).json({ error: `Pencarian GitHub gagal: ${errorMessage(err)}` });
    }
  });

  router.get('/discover/x', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const limit = Math.min(parseDiscoverLimit(req.query.limit), 20);
    if (!q) return res.json({ results: [] });
    const settings = repo.getSettings();
    const apiKey = buildRettiwtApiKey(settings.xAuthToken, settings.xCt0, settings.xTwid);
    if (!apiKey) {
      return res.json({ results: [], unavailable: 'no_x_cookie' });
    }
    const cacheKey = `${q.toLowerCase()}:${limit}`;
    const cached = xDiscoverCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ results: cached.results });
    }
    try {
      const client = createRettiwtClient(apiKey, {
        proxyUrl: settings.xProxyUrl?.trim() || undefined,
      });
      const data = await client.user.search(q, limit);
      const users = ((data?.list ?? []) as unknown as Array<Record<string, any>>).filter(
        (user) => user && typeof user === 'object'
      );
      const pickText = (record: Record<string, any> | undefined, ...keys: string[]): string => {
        if (!record) return '';
        for (const key of keys) {
          const value = record[key];
          if (typeof value === 'string' && value.trim()) return value;
        }
        return '';
      };
      const results = users.flatMap((user) => {
        const handle =
          pickText(user, 'userName', 'screenName', 'screen_name', 'handle') ||
          pickText(user.core, 'screen_name', 'screenName') ||
          pickText(user.legacy, 'screen_name', 'screenName');
        if (!handle) return [];
        const displayName =
          pickText(user, 'fullName', 'name') || pickText(user.core, 'name') || handle;
        const description =
          pickText(user, 'description', 'bio') || pickText(user.legacy, 'description');
        const followersRaw = user.followersCount ?? user.legacy?.followers_count;
        const avatar =
          pickText(user, 'avatarUrl', 'profileImageUrl', 'avatar') ||
          pickText(user.avatar, 'image_url', 'imageUrl');
        return [
          {
            platform: 'x' as const,
            handle,
            displayName,
            description,
            ...(avatar ? { avatar } : {}),
            ...(typeof followersRaw === 'number' ? { followersCount: followersRaw } : {}),
            verified:
              user.isBlueVerified === true ||
              user.verified === true ||
              user.legacy?.verified === true,
            tags: [] as string[],
            configPreview: { username: handle },
          },
        ];
      });
      xDiscoverCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60_000, results });
      return res.json({ results });
    } catch (err) {
      return res.status(502).json({ error: `Pencarian X gagal: ${formatXErrorMessage(err)}` });
    }
  });

  router.post('/sources', (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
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
      } else if (body.type === 'youtube') {
        const input = normalizeYoutubeInput(String(normalizedConfig.channelInput ?? normalizedConfig.channelId ?? ''));
        normalizedConfig.channelInput = input;
        defaultName = defaultName || `YouTube ${input}`;
      } else if (body.type === 'telegram-public') {
        const handle = cleanTelegramChannelUsername(String(normalizedConfig.channelUsername ?? ''));
        normalizedConfig.channelUsername = handle;
        defaultName = defaultName || `t.me/${handle}`;
      } else if (body.type === 'bluesky') {
        const handle = cleanBlueskyHandle(String(normalizedConfig.handle ?? ''));
        normalizedConfig.handle = handle;
        defaultName = defaultName || `@${handle}`;
      } else if (body.type === 'instagram') {
        const handle = cleanInstagramUsername(String(normalizedConfig.username ?? ''));
        normalizedConfig.username = handle;
        defaultName = defaultName || `IG @${handle}`;
      } else if (body.type === 'tiktok') {
        const handle = cleanTikTokUsername(String(normalizedConfig.username ?? ''));
        normalizedConfig.username = handle;
        defaultName = defaultName || `TikTok @${handle}`;
      } else if (body.type === 'threads') {
        const handle = cleanThreadsUsername(String(normalizedConfig.username ?? ''));
        normalizedConfig.username = handle;
        defaultName = defaultName || `Threads @${handle}`;
      } else if (body.type === 'github-releases') {
        const repoSlug = cleanGitHubRepo(String(normalizedConfig.repo ?? ''));
        normalizedConfig.repo = repoSlug;
        defaultName = defaultName || `GitHub ${repoSlug}`;
      } else if (body.type === 'webhook') {
        const secret = String(normalizedConfig.secret ?? '').trim() || crypto.randomBytes(16).toString('hex');
        normalizedConfig.secret = secret;
        defaultName = defaultName || 'Custom Webhook';
      }

      adapter.validateConfig(normalizedConfig);
      const settings = repo.getSettings(wsId);
      const created = repo.createSource({
        workspaceId: wsId,
        type: body.type,
        name: defaultName || body.type,
        config: normalizedConfig,
        pollIntervalSec: body.pollIntervalSec ?? settings.defaultPollIntervalSec,
        enabled: body.enabled,
      });

      if (body.type === 'webhook') {
        repo.updateSource(created.id, { seeded: true });
      } else if (autoSeedOnCreate) {
        // Kick off initial baseline seed asynchronously
        void poller.pollSource(created.id).catch(() => {});
      }

      res.status(201).json({ source: repo.getSource(created.id) ?? created });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/sources/bulk', (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = bulkSourcesSchema.parse(req.body);
      const adapter = getSourceAdapter('x');
      const existingHandles = new Set(
        repo
          .listSources(wsId)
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
          workspaceId: wsId,
          type: 'x',
          name: `@${handle}`,
          config: { username: handle },
          pollIntervalSec: body.pollIntervalSec ?? 120,
        });
        createdSources.push(src);

        if (destination) {
          repo.createRoute({
            workspaceId: wsId,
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

  router.post('/sources/sync-all', async (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const targets = repo
        .listSources(wsId)
        .filter((s) => s.enabled && s.type !== 'webhook');

      const results: Array<{
        sourceId: string;
        sourceName: string;
        ok: boolean;
        fetchedCount: number;
        newItemsCount: number;
        enqueuedCount: number;
        seededNow: boolean;
        error?: string;
      }> = [];

      const runOne = async (src: (typeof targets)[number]) => {
        try {
          const r = await poller.pollSource(src.id);
          results.push({
            sourceId: src.id,
            sourceName: src.name,
            ok: true,
            fetchedCount: r.fetchedCount,
            newItemsCount: r.newItemsCount,
            enqueuedCount: r.enqueuedCount,
            seededNow: r.seededNow,
          });
        } catch (err) {
          results.push({
            sourceId: src.id,
            sourceName: src.name,
            ok: false,
            fetchedCount: 0,
            newItemsCount: 0,
            enqueuedCount: 0,
            seededNow: false,
            error: errorMessage(err),
          });
        }
      };

      const nonX = targets.filter((s) => s.type !== 'x');
      const xSources = targets.filter((s) => s.type === 'x');

      // Poll non-X sources in small parallel batches (3 at a time)
      for (let i = 0; i < nonX.length; i += 3) {
        await Promise.all(nonX.slice(i, i + 3).map(runOne));
      }
      // Poll X sources sequentially to avoid concurrent socket resets
      for (let i = 0; i < xSources.length; i += 1) {
        await runOne(xSources[i]);
        if (i < xSources.length - 1) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }

      const succeeded = results.filter((r) => r.ok).length;
      const failed = results.length - succeeded;
      const fetchedCount = results.reduce((sum, r) => sum + r.fetchedCount, 0);
      const newItemsCount = results.reduce((sum, r) => sum + r.newItemsCount, 0);
      const enqueuedCount = results.reduce((sum, r) => sum + r.enqueuedCount, 0);

      res.json({
        total: results.length,
        succeeded,
        failed,
        fetchedCount,
        newItemsCount,
        enqueuedCount,
        results,
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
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
      const rawPosts = await poller.testFetch(req.params.id);
      const latest = rawPosts.slice(-12).reverse();
      const statusMap = repo.getDeliveryStatusByExternalIds(
        req.params.id,
        latest.map((p) => p.externalId)
      );
      const posts = latest.map((p) => {
        const deliveryStatus = statusMap.get(p.externalId) ?? null;
        return {
          ...p,
          deliveryStatus,
          alreadyPosted: deliveryStatus === 'DELIVERED',
        };
      });
      res.json({ posts, totalFetched: rawPosts.length });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Selective publish of a previewed post directly from the Preview Drawer
  router.post('/sources/:id/publish-post', async (req, res) => {
    try {
      const source = repo.getSource(req.params.id);
      if (!source) return res.status(404).json({ error: 'Source tidak ditemukan' });

      const body = z
        .object({
          post: z.object({
            externalId: z.string().min(1),
            sourceType: z.enum([
              'x',
              'rss',
              'youtube',
              'webhook',
              'telegram-public',
              'bluesky',
              'instagram',
              'tiktok',
              'threads',
              'github-releases',
            ]),
            authorHandle: z.string(),
            authorName: z.string(),
            text: z.string(),
            url: z.string(),
            publishedAt: z.string(),
            media: z.array(
              z.object({
                type: z.enum(['image', 'video', 'gif']),
                url: z.string().url(),
                mimeType: z.string().optional(),
                filename: z.string().optional(),
                thumbnailUrl: z.string().optional(),
              })
            ),
            metadata: z.record(z.unknown()).optional(),
          }),
          destinationId: z.string().optional(),
          customText: z.string().optional(),
          asDraft: z.boolean().optional(),
        })
        .parse(req.body);

      const { item } = repo.insertItemIfNew(source.id, {
        ...body.post,
        metadata: (body.post.metadata ?? {}) as Record<string, never>,
      });

      const targetRoutes = [];
      if (body.destinationId) {
        const dest = repo.getDestination(body.destinationId);
        if (!dest) return res.status(400).json({ error: 'Tujuan tidak ditemukan' });
        let route = repo.findRouteByPair(source.id, dest.id);
        if (!route) {
          route = repo.createRoute({
            sourceId: source.id,
            destinationId: dest.id,
            enabled: false,
            autoPublish: true,
            template: '{{text}}\n\nSumber: {{url}}',
          });
        }
        targetRoutes.push({ route, dest });
      } else {
        const activeRoutes = repo.listRoutesForSource(source.id);
        for (const r of activeRoutes) {
          const dest = repo.getDestination(r.destinationId);
          if (dest && dest.enabled) targetRoutes.push({ route: r, dest });
        }
      }

      if (targetRoutes.length === 0) {
        return res.status(400).json({
          error: 'Pilih tujuan terlebih dahulu atau buat Route aktif untuk sumber ini.',
        });
      }

      const status = body.asDraft ? 'DRAFT' : 'PENDING';
      const postFp = computeContentFingerprint({
        text: body.post.text,
        url: body.post.url,
        media: body.post.media,
      });
      const postMediaHashes =
        body.post.media.length > 0 ? await computeMediaDHashes(body.post.media, { dataDir }) : [];
      let enqueuedCount = 0;

      for (const { route, dest } of targetRoutes) {
        const destForFilters = repo.getDestination(route.destinationId) ?? dest;
        const renderedText =
          body.customText !== undefined && body.customText.trim() !== ''
            ? body.customText.trim()
            : renderTemplate(route.template, body.post, resolveEffectiveHashtagFilters(route.filters, destForFilters));

        const created = repo.enqueueDelivery({
          routeId: route.id,
          itemId: item.id,
          destinationId: dest.id,
          status,
          renderedText,
          forceReset: true,
          contentHash: postFp.textHash,
          titleHash: postFp.titleHash,
          canonicalUrl: postFp.canonicalUrl,
          mediaHashes: postMediaHashes,
        });
        if (created) {
          enqueuedCount += 1;
          hubEvents.publish('delivery.updated', { deliveryId: created.id, status: created.status });
        }
      }

      res.status(201).json({ ok: true, enqueuedCount, status });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Safe HTTPS media proxy for previewing X/YouTube/Telegram/Bluesky images & videos cleanly
  router.get('/media-proxy', async (req, res) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      if (!rawUrl) return res.status(400).end();
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return res.status(400).end();

      const host = parsed.hostname.toLowerCase();
      const isPrivateHost =
        host === 'localhost' ||
        host.endsWith('.local') ||
        /^127\.|^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(host);
      if (isPrivateHost) return res.status(403).end();

      let targetUrl = parsed.toString();
      let fetchHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (compatible; RelayHub/1.3)',
        ...(req.headers.range ? { Range: String(req.headers.range) } : {}),
      };
      const isTikTok = isTikTokVideoUrl(targetUrl);

      const controller = new AbortController();
      const abortUpstream = () => {
        if (!controller.signal.aborted) controller.abort();
      };
      const onResClose = () => {
        if (!res.writableEnded) abortUpstream();
      };
      res.on('close', onResClose);

      const fetchUpstream = async (url: string, headers: Record<string, string>, connectMs: number) => {
        const timer = setTimeout(abortUpstream, connectMs);
        try {
          return await fetch(url, {
            headers,
            redirect: 'follow',
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      };

      let streaming = false;
      try {
        let upstream: globalThis.Response;
        if (isTikTok) {
          const resolved = await resolveTikTokStreamTarget(targetUrl);
          if (!resolved) return res.status(502).end();
          targetUrl = resolved.url;
          fetchHeaders = {
            ...resolved.headers,
            ...(req.headers.range ? { Range: String(req.headers.range) } : {}),
          };
          upstream = await fetchUpstream(targetUrl, fetchHeaders, 15_000);
          // Retry once with refreshed embed cookie if TikTok CDN rejected stale cached signature
          if ((upstream.status === 403 || upstream.status === 410) && !controller.signal.aborted) {
            const author = extractTikTokAuthorFromUrl(parsed.toString());
            if (author) invalidateTikTokAuthorEmbedCache(author);
            const refreshed = await resolveTikTokStreamTarget(parsed.toString(), fetch, true);
            if (refreshed) {
              upstream = await fetchUpstream(
                refreshed.url,
                {
                  ...refreshed.headers,
                  ...(req.headers.range ? { Range: String(req.headers.range) } : {}),
                },
                15_000
              );
            }
          }
        } else {
          upstream = await fetchUpstream(targetUrl, fetchHeaders, 15_000);
        }

        const ct = upstream.headers.get('content-type') || '';
        if (!ct.startsWith('image/') && !ct.startsWith('video/') && !ct.startsWith('application/octet-stream')) {
          return res.status(415).end();
        }

        res.status(upstream.status);
        res.setHeader('Content-Type', ct.startsWith('application/octet-stream') && isTikTok ? 'video/mp4' : ct);
        res.setHeader('Cache-Control', isTikTok ? 'private, max-age=120' : 'public, max-age=600');
        const cl = upstream.headers.get('content-length');
        if (cl) res.setHeader('Content-Length', cl);
        const cr = upstream.headers.get('content-range');
        if (cr) res.setHeader('Content-Range', cr);
        const ar = upstream.headers.get('accept-ranges');
        if (ar) res.setHeader('Accept-Ranges', ar);

        if (upstream.body && (ct.startsWith('video/') || isTikTok)) {
          streaming = true;
          const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream);
          nodeStream.on('error', () => {
            res.off('close', onResClose);
            if (!res.headersSent) res.status(502).end();
            else res.end();
          });
          res.once('finish', () => res.off('close', onResClose));
          nodeStream.pipe(res);
          return;
        }

        const buf = Buffer.from(await upstream.arrayBuffer());
        res.send(buf);
      } finally {
        if (!streaming) res.off('close', onResClose);
      }
    } catch {
      res.status(502).end();
    }
  });

  // Custom Inbound Webhook ingestion (n8n, Make, Zapier, IG/TikTok bridges, custom scripts)
  router.post('/webhooks/in/:sourceId', async (req, res) => {
    try {
      const source = repo.getSource(req.params.sourceId);
      if (!source || source.type !== 'webhook') {
        return res.status(404).json({ error: 'Sumber webhook tidak ditemukan' });
      }
      if (!source.enabled) {
        return res.status(403).json({ error: 'Sumber webhook sedang dijeda' });
      }

      const expectedSecret = String((source.config as { secret?: string }).secret ?? '').trim();
      const providedToken = String(
        req.headers['x-webhook-token'] ?? req.query.token ?? req.body?.token ?? ''
      ).trim();

      if (!expectedSecret || providedToken !== expectedSecret) {
        return res.status(401).json({ error: 'Token webhook tidak valid' });
      }

      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const text = title && rawText && title !== rawText ? `${title}\n\n${rawText}` : rawText || title;
      if (!text) {
        return res.status(400).json({ error: 'Payload wajib menyertakan field "text" atau "title".' });
      }

      const rawMedia = Array.isArray(req.body?.media) ? req.body.media : [];
      const media: MediaAttachment[] = rawMedia
        .filter((m: unknown): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .map((m: Record<string, unknown>) => ({
          type: m.type === 'video' ? ('video' as const) : m.type === 'gif' ? ('gif' as const) : ('image' as const),
          url: String(m.url ?? '').trim(),
          mimeType: typeof m.mimeType === 'string' ? m.mimeType : undefined,
        }))
        .filter((m: MediaAttachment) => Boolean(m.url));

      const defaultAuthor = String((source.config as { defaultAuthor?: string }).defaultAuthor ?? '').trim();
      const authorName =
        (typeof req.body?.author === 'string' && req.body.author.trim()) ||
        defaultAuthor ||
        source.name;
      const authorHandle =
        (typeof req.body?.authorHandle === 'string' && req.body.authorHandle.trim()) ||
        authorName.replace(/\s+/g, '').toLowerCase();

      const externalId =
        (typeof req.body?.externalId === 'string' && req.body.externalId.trim()) ||
        `wh-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

      const result = await poller.ingestExternalPost(source.id, {
        externalId,
        sourceType: 'webhook',
        authorHandle,
        authorName,
        text,
        url: typeof req.body?.url === 'string' ? req.body.url.trim() : '',
        publishedAt:
          typeof req.body?.publishedAt === 'string' && !Number.isNaN(Date.parse(req.body.publishedAt))
            ? new Date(req.body.publishedAt).toISOString()
            : new Date().toISOString(),
        media,
        metadata: {},
      });

      res.status(201).json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Destinations CRUD & test send
  router.get('/destinations', (req, res) => {
    res.json({ destinations: repo.listDestinations(getWorkspaceId(req)) });
  });

  router.post('/destinations', (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = createDestinationSchema.parse(req.body);
      const adapter = getDestinationAdapter(body.type as DestinationType);
      adapter.validateConfig(body.config);
      const created = repo.createDestination({
        ...body,
        workspaceId: wsId,
        waAccountId: body.waAccountId || repo.getPrimaryWaAccountId(wsId),
      });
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
        { settings: repo.getSettings(dest.workspaceId), dataDir }
      );
      res.json({ ok: true, externalMessageId: result.externalMessageId });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Routes CRUD
  router.get('/routes', (req, res) => {
    res.json({ routes: repo.listRoutes(getWorkspaceId(req)) });
  });

  router.post('/routes', (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = createRouteSchema.parse(req.body);
      if (!repo.getSource(body.sourceId)) {
        return res.status(400).json({ error: 'Source tidak ditemukan' });
      }
      if (!repo.getDestination(body.destinationId)) {
        return res.status(400).json({ error: 'Destination tidak ditemukan' });
      }
      const created = repo.createRoute({ ...body, workspaceId: wsId });
      res.status(201).json({ route: created });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/routes/batch', (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = batchRoutesSchema.parse(req.body);
      const uniqueSources = Array.from(new Set(body.sourceIds));
      const uniqueDests = Array.from(new Set(body.destinationIds));

      for (const sid of uniqueSources) {
        if (!repo.getSource(sid)) return res.status(400).json({ error: `Source ${sid} tidak ditemukan` });
      }
      for (const did of uniqueDests) {
        if (!repo.getDestination(did)) return res.status(400).json({ error: `Destination ${did} tidak ditemukan` });
      }

      const created = [];
      let skippedExisting = 0;

      for (const sourceId of uniqueSources) {
        for (const destinationId of uniqueDests) {
          if (repo.findRouteByPair(sourceId, destinationId)) {
            skippedExisting += 1;
            continue;
          }
          created.push(
            repo.createRoute({
              workspaceId: wsId,
              sourceId,
              destinationId,
              enabled: body.enabled,
              autoPublish: body.autoPublish,
              template: body.template,
              filters: body.filters,
            })
          );
        }
      }

      res.status(201).json({ created, skippedExisting });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/routes/preview', (req, res) => {
    try {
      const body = z
        .object({
          sourceId: z.string().optional(),
          destinationId: z.string().optional(),
          template: z.string().default('{{text}}'),
          filters: z.record(z.unknown()).optional(),
          customText: z.string().optional(),
        })
        .parse(req.body);

      const source = body.sourceId ? repo.getSource(body.sourceId) : null;
      const dest = body.destinationId ? repo.getDestination(body.destinationId) : null;
      const latestItem = source ? repo.listItemsBySource(source.id, 1)[0] ?? null : null;

      const fallbackPost = {
        authorName: source?.name || 'Kuliner Semarang',
        authorHandle: source?.name ? `@${source.name.toLowerCase().replace(/[^a-z0-9_]+/g, '')}` : '@kulinersemarang',
        text: 'Rekomendasi bakmi godog legendaris di Semarang, buka sampai jam 23.00 WIB! #KulinerSemarang #BakmiJawa https://x.com/kulinersemarang/status/1900123456',
        url: 'https://x.com/kulinersemarang/status/1900123456',
        publishedAt: new Date().toISOString(),
        media: [{ type: 'image' as const, url: 'https://example.com/sample.jpg' }],
        metadata: { isReply: false, isRepost: false, isQuote: false },
      };

      const usingCustom = typeof body.customText === 'string' && body.customText.trim().length > 0;
      const sample = usingCustom
        ? {
            authorName: latestItem?.authorName || fallbackPost.authorName,
            authorHandle: latestItem?.authorHandle || fallbackPost.authorHandle,
            text: body.customText!.trim(),
            url: latestItem?.url || fallbackPost.url,
            publishedAt: latestItem?.publishedAt || fallbackPost.publishedAt,
            media: latestItem?.media ?? fallbackPost.media,
            metadata: latestItem?.metadata ?? fallbackPost.metadata,
          }
        : latestItem
          ? {
              authorName: latestItem.authorName,
              authorHandle: latestItem.authorHandle,
              text: latestItem.text,
              url: latestItem.url,
              publishedAt: latestItem.publishedAt,
              media: latestItem.media,
              metadata: latestItem.metadata,
            }
          : fallbackPost;

      const baseFilters: RouteFilters = {
        skipReplies: true,
        skipReposts: true,
        skipQuotes: false,
        mediaOnly: false,
        mediaTypes: 'all',
        includeKeywords: [],
        excludeKeywords: [],
        combineThreads: false,
        deduplicate: true,
        stripRtPrefix: true,
        stripUrls: false,
        hashtagMode: 'keep',
        hashtagAllowlist: [],
        replaceRules: [],
        ...(body.filters as Partial<RouteFilters> | undefined),
      };

      const effectiveFilters = dest
        ? resolveEffectiveHashtagFilters(baseFilters, dest)
        : baseFilters;

      const evaluation = passesRouteFilters(sample, effectiveFilters);
      const renderedText = renderTemplate(body.template, sample, effectiveFilters);

      res.json({
        allowed: evaluation.allowed,
        reason: evaluation.reason,
        renderedText,
        sourcePost: {
          authorName: sample.authorName,
          authorHandle: sample.authorHandle,
          text: sample.text,
          url: sample.url,
          publishedAt: sample.publishedAt,
          mediaCount: sample.media.length,
          isFallback: !latestItem && !usingCustom,
        },
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.patch('/routes/:id', (req, res) => {
    try {
      const body = updateRouteSchema.parse(req.body);
      if (body.destinationId && !repo.getDestination(body.destinationId)) {
        return res.status(400).json({ error: 'Destination tidak ditemukan' });
      }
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
    const wsId = getWorkspaceId(req);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
    const status = typeof req.query.status === 'string' && req.query.status
      ? (req.query.status as DeliveryStatus)
      : undefined;
    res.json({
      deliveries: repo.listDeliveries(limit, status, wsId),
      counts: repo.getDeliveryCounts(wsId),
    });
  });

  router.post('/deliveries/:id/retry', (req, res) => {
    const updated = repo.retryDelivery(req.params.id);
    if (!updated) return res.status(404).json({ error: 'Delivery tidak ditemukan' });
    hubEvents.publish('delivery.updated', { deliveryId: updated.id, status: updated.status });
    res.json({ delivery: updated });
  });

  router.post('/deliveries/:id/send-now', (req, res) => {
    const updated = repo.sendDeliveryNow(req.params.id);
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

  router.post('/deliveries/:id/skip', (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 200) : undefined;
    const updated = repo.skipDelivery(req.params.id, reason);
    if (!updated) return res.status(404).json({ error: 'Delivery tidak ditemukan' });
    hubEvents.publish('delivery.updated', { deliveryId: updated.id, status: updated.status });
    res.json({ delivery: updated });
  });

  router.delete('/deliveries/:id', (req, res) => {
    const ok = repo.deleteDelivery(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Delivery tidak ditemukan' });
    hubEvents.publish('delivery.updated', { deliveryId: req.params.id, deleted: true });
    res.json({ deleted: true });
  });

  router.post('/deliveries/batch', (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const body = z
        .object({
          ids: z.array(z.string().min(1)).min(1).max(200),
          action: z.enum(['approve', 'retry', 'skip', 'delete']),
        })
        .parse(req.body ?? {});
      const count = repo.batchDeliveries(body.ids, body.action, wsId);
      hubEvents.publish('delivery.updated', { batchAction: body.action, count });
      res.json({ ok: true, count });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/deliveries/approve-all', (req, res) => {
    const count = repo.approveAllDrafts(getWorkspaceId(req));
    hubEvents.publish('delivery.updated', { approvedAll: count });
    res.json({ ok: true, count });
  });

  router.post('/deliveries/retry-failed', (req, res) => {
    const count = repo.retryAllFailed(getWorkspaceId(req));
    hubEvents.publish('delivery.updated', { retriedFailed: count });
    res.json({ ok: true, count });
  });

  // Settings & Live Connectivity Tests
  router.get('/settings', (req, res) => {
    res.json({ settings: repo.getSettings(getWorkspaceId(req)) });
  });

  router.get('/settings/x-health', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const current = repo.getSettings();
      const configured = Boolean(current.xAuthToken.trim() && current.xCt0.trim());
      if (refresh && configured) {
        const profile = await withXSessionHealing(
          repo,
          (liveSettings) =>
            resolveXAccountProfile({
              authToken: liveSettings.xAuthToken,
              ct0: liveSettings.xCt0,
              twid: liveSettings.xTwid,
              proxyUrl: liveSettings.xProxyUrl,
              repo,
            }),
          { context: 'x-health', bypassGuards: true }
        );
        if (profile) {
          const health = recordXVerificationSuccess(repo, profile);
          return res.json({ health });
        }
      }
      res.json({ health: getXCookieHealth(repo) });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.put('/settings', async (req, res) => {
    try {
      const wsId = getWorkspaceId(req);
      const prevSettings = repo.getSettings(wsId);
      const { xRawCookie, ...rest } = updateSettingsSchema.parse(req.body);
      const patch = { ...rest };
      if (patch.wahaBaseUrl !== undefined) {
        const cleaned = patch.wahaBaseUrl.trim().replace(/\/+$/, '');
        if (cleaned && !/^https?:\/\/.+/i.test(cleaned)) {
          return res.status(400).json({
            error: 'WAHA Base URL harus diawali http:// atau https:// (contoh: http://localhost:3000).',
          });
        }
        patch.wahaBaseUrl = cleaned;
      }
      if (xRawCookie && xRawCookie.trim()) {
        const parsed = parseXCookieInput(xRawCookie);
        if (!parsed.authToken) {
          return res.status(400).json({
            error:
              'Cookie X belum lengkap. Pastikan teks yang ditempel mengandung auth_token (ct0 akan diambil otomatis jika kosong).',
          });
        }
        patch.xAuthToken = parsed.authToken;
        if (parsed.ct0) {
          patch.xCt0 = parsed.ct0;
        } else {
          const healed = await healXCt0FromAuthToken(repo, {
            authToken: parsed.authToken,
            twid: parsed.twid,
            persist: false,
            reason: 'auto-bootstrap saat simpan cookie',
          });
          if (!healed.ok || !healed.ct0) {
            return res.status(400).json({
              error:
                'auth_token ditemukan, tapi ct0 gagal diambil otomatis dari x.com. Salin Cookie-Editor JSON atau Copy as cURL yang menyertakan ct0.',
            });
          }
          patch.xCt0 = healed.ct0;
        }
        if (parsed.twid) {
          patch.xTwid = parsed.twid;
        }
      }

      const clearedCookie =
        (patch.xAuthToken !== undefined && !patch.xAuthToken.trim()) ||
        (patch.xCt0 !== undefined && !patch.xCt0.trim());
      const changedCookie =
        (patch.xAuthToken !== undefined && patch.xAuthToken !== prevSettings.xAuthToken) ||
        (patch.xCt0 !== undefined && patch.xCt0 !== prevSettings.xCt0);

      if (clearedCookie) {
        clearXAccountState(repo);
      } else if (changedCookie) {
        clearXAccountState(repo);
      }

      const updated = repo.updateSettings(patch, wsId);
      if (patch.waDriver && patch.waDriver !== prevSettings.waDriver) {
        await applyWaDriverTransition(prevSettings.waDriver, updated.waDriver);
      } else if (
        patch.wahaBaseUrl !== undefined ||
        patch.wahaApiKey !== undefined ||
        patch.wahaSession !== undefined
      ) {
        hubEvents.publish('whatsapp.updated', { driver: updated.waDriver });
      }
      if (patch.relayMode) {
        hubEvents.publish('settings.updated', { workspaceId: wsId, relayMode: updated.relayMode });
      }
      res.json({ settings: updated, xHealth: getXCookieHealth(repo) });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Dangerous Action: Bulk Delete All X Tweets Except Pinned (with Advanced Filters & Cherry-Pick)
  const xCleanerFilterSchema = z.object({
    includeTweets: z.boolean().optional(),
    includeReplies: z.boolean().optional(),
    includeRetweets: z.boolean().optional(),
    olderThanDays: z.number().int().min(0).max(3650).optional(),
    minLikesProtect: z.number().int().min(0).max(1_000_000).optional(),
    excludeKeywords: z.array(z.string().max(80)).max(40).optional(),
    includeKeywords: z.array(z.string().max(80)).max(40).optional(),
    mediaFilter: z.enum(['all', 'with-media', 'text-only']).optional(),
    excludeIds: z.array(z.string().max(40)).max(500).optional(),
    onlyIds: z.array(z.string().max(40)).max(500).optional(),
  });

  router.get('/settings/x-cleaner/status', (_req, res) => {
    res.json({ status: xCleaner.getStatus() });
  });

  // Auto-Sync Cookie X (Extension / 1-Click Clipboard / Auth-Token-Only Auto-Bootstrap)
  router.post('/settings/x-cookie-sync', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        raw?: string;
        authToken?: string;
        ct0?: string;
        twid?: string;
        source?: 'manual' | 'clipboard' | 'extension';
        verify?: boolean;
      };

      const source: 'manual' | 'clipboard' | 'extension' =
        body.source === 'extension' || body.source === 'clipboard' ? body.source : 'manual';

      let authToken = typeof body.authToken === 'string' ? body.authToken.trim() : '';
      let ct0 = typeof body.ct0 === 'string' ? body.ct0.trim() : '';
      let twid = typeof body.twid === 'string' ? body.twid.trim() : '';

      if (typeof body.raw === 'string' && body.raw.trim()) {
        const rawTrimmed = body.raw.trim();
        const parsed = parseXCookieInput(rawTrimmed);
        if (parsed.authToken) authToken = parsed.authToken;
        if (parsed.ct0) ct0 = parsed.ct0;
        if (parsed.twid) twid = parsed.twid;
        // Support pasting a bare 40-char hex auth_token directly
        if (!authToken && /^[a-f0-9]{32,64}$/i.test(rawTrimmed)) {
          authToken = rawTrimmed;
        }
      }

      if (!authToken) {
        return res.status(400).json({
          error:
            'auth_token tidak ditemukan. Tempel Export JSON Cookie-Editor, Copy as cURL, header Cookie, atau nilai auth_token.',
        });
      }

      let ct0Bootstrapped = false;
      if (!ct0) {
        const healed = await healXCt0FromAuthToken(repo, {
          authToken,
          twid: twid || undefined,
          persist: false,
          reason: `sync ${source}`,
        });
        if (!healed.ok || !healed.ct0) {
          return res.status(400).json({
            error:
              'auth_token ditemukan, namun pengambilan ct0 otomatis gagal. Pastikan auth_token masih valid atau sertakan ct0.',
          });
        }
        ct0 = healed.ct0;
        ct0Bootstrapped = true;
      }

      const prev = repo.getSettings();
      const authChanged = authToken !== prev.xAuthToken.trim();
      const ct0Changed = ct0 !== prev.xCt0.trim();

      if (authChanged) {
        clearXAccountState(repo);
      }

      const updated = repo.updateSettings({
        xAuthToken: authToken,
        xCt0: ct0,
        ...(twid ? { xTwid: twid } : {}),
      });

      const eventType =
        source === 'extension'
          ? 'extension_synced'
          : source === 'clipboard'
            ? 'clipboard_synced'
            : 'ct0_refreshed';
      const label =
        source === 'extension'
          ? 'Sinkronisasi otomatis dari Ekstensi Browser'
          : source === 'clipboard'
            ? 'Cookie ditempel otomatis dari Clipboard (1-Klik)'
            : 'Cookie X diperbarui';
      const suffix = ct0Bootstrapped ? ' (ct0 diambil otomatis)' : '';

      appendXSessionEvent(repo, eventType, `${label}${suffix}.`, {
        safetyFuseActive: false,
        safetyFuseReason: null,
        safetyFuseAt: null,
        rateLimitResetAt: null,
        lastSyncSource: source,
        ...(ct0Changed || ct0Bootstrapped
          ? { ct0RefreshedAt: new Date().toISOString() }
          : {}),
      });

      let profile = null;
      if (body.verify !== false) {
        try {
          profile = await resolveXAccountProfile({
            authToken: updated.xAuthToken,
            ct0: updated.xCt0,
            twid: updated.xTwid,
            proxyUrl: updated.xProxyUrl,
            repo,
          });
          if (profile) {
            recordXVerificationSuccess(repo, profile);
          }
        } catch (verifyErr) {
          recordXVerificationFailure(repo, formatXErrorMessage(verifyErr));
        }
      }

      hubEvents.publish('settings.updated', { xCookieSynced: true, source });
      res.json({
        ok: true,
        changed: authChanged || ct0Changed,
        ct0Bootstrapped,
        source,
        settings: updated,
        profile,
        health: getXCookieHealth(repo),
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Self-Healing Control: Refresh ct0, Reset Safety Fuse & Optional GraphQL Auto-Discovery
  router.post('/settings/x-session/heal', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        resetFuse?: boolean;
        refreshCt0?: boolean;
        discoverGraphql?: boolean;
        verify?: boolean;
      };

      const settings = repo.getSettings();
      if (!settings.xAuthToken.trim()) {
        return res.status(400).json({
          error: 'Cookie X (auth_token) belum terpasang. Tempel cookie X terlebih dahulu.',
        });
      }

      if (body.resetFuse !== false) {
        resetXSafetyFuse(repo, 'Safety Fuse & cooldown direset oleh pengguna.');
      }

      let ct0Result = null;
      if (body.refreshCt0 !== false) {
        ct0Result = await healXCt0FromAuthToken(repo, { reason: 'manual self-heal' });
      }

      let graphqlOpsCount = Object.keys(getCachedXGraphqlQueryIds(repo)?.operations ?? {}).length;
      if (body.discoverGraphql) {
        const discovered = await discoverXGraphqlQueryIds(repo, { force: true });
        graphqlOpsCount = Object.keys(discovered.operations).length;
      }

      const fresh = repo.getSettings();
      let profile = null;
      if (body.verify !== false && fresh.xAuthToken.trim() && fresh.xCt0.trim()) {
        try {
          profile = await resolveXAccountProfile({
            authToken: fresh.xAuthToken,
            ct0: fresh.xCt0,
            twid: fresh.xTwid,
            proxyUrl: fresh.xProxyUrl,
            repo,
          });
          if (profile) {
            recordXVerificationSuccess(repo, profile);
          }
        } catch (verifyErr) {
          recordXVerificationFailure(repo, formatXErrorMessage(verifyErr));
        }
      }

      res.json({
        ok: true,
        ct0Result,
        graphqlOpsCount,
        profile,
        health: getXCookieHealth(repo),
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/settings/x-cleaner/preview', async (req, res) => {
    try {
      const body = xCleanerFilterSchema.parse(req.body ?? {});
      const preview = await withXSessionHealing(
        repo,
        (liveSettings) => xCleaner.preview(liveSettings, body),
        { context: 'x-cleaner:preview', bypassGuards: true }
      );
      res.json({ preview, status: xCleaner.getStatus() });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/settings/x-cleaner/start', async (req, res) => {
    try {
      const body = xCleanerFilterSchema
        .extend({
          confirmText: z.string().trim().min(1),
        })
        .parse(req.body ?? {});
      const status = await withXSessionHealing(
        repo,
        (liveSettings) => xCleaner.startCleanup(liveSettings, body),
        { context: 'x-cleaner:start', bypassGuards: true }
      );
      res.status(202).json({ status });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/settings/x-cleaner/cancel', (_req, res) => {
    res.json({ status: xCleaner.cancel() });
  });

  router.post('/settings/test-x', async (req, res) => {
    try {
      const current = repo.getSettings();
      let authToken = typeof req.body?.xAuthToken === 'string' ? req.body.xAuthToken : current.xAuthToken;
      let ct0 = typeof req.body?.xCt0 === 'string' ? req.body.xCt0 : current.xCt0;
      let twid = typeof req.body?.xTwid === 'string' ? req.body.xTwid : (current.xTwid ?? '');
      const proxyUrl =
        typeof req.body?.xProxyUrl === 'string' ? req.body.xProxyUrl.trim() : current.xProxyUrl;

      if (typeof req.body?.xRawCookie === 'string' && req.body.xRawCookie.trim()) {
        const parsed = parseXCookieInput(req.body.xRawCookie);
        if (parsed.authToken) authToken = parsed.authToken;
        if (parsed.ct0) ct0 = parsed.ct0;
        if (parsed.twid) twid = parsed.twid;
      }

      const apiKey = buildRettiwtApiKey(authToken, ct0, twid);
      const matchesSaved =
        Boolean(apiKey) &&
        authToken.trim() === current.xAuthToken.trim() &&
        ct0.trim() === current.xCt0.trim();

      const profile = apiKey
        ? matchesSaved
          ? await withXSessionHealing(
              repo,
              (liveSettings) =>
                resolveXAccountProfile({
                  authToken: liveSettings.xAuthToken,
                  ct0: liveSettings.xCt0,
                  twid: liveSettings.xTwid,
                  proxyUrl: proxyUrl || liveSettings.xProxyUrl,
                  repo,
                }),
              { context: 'test-x', bypassGuards: true }
            )
          : await resolveXAccountProfile({ authToken, ct0, twid, proxyUrl })
        : null;

      let probeName = profile?.userName ?? '';
      if (!profile) {
        const probe = await withXRetry((attempt) =>
          createRettiwtClient(apiKey, {
            useFetchAdapter: attempt > 0 || matchesSaved,
            proxyUrl: proxyUrl || undefined,
            ...(matchesSaved ? { fetchImpl: createXSessionFetch(repo, 'test-x') } : {}),
          }).user.details('X')
        );
        probeName = probe?.userName ?? '';
      }

      const health = matchesSaved
        ? recordXVerificationSuccess(repo, profile)
        : getXCookieHealth(repo);

      const detail = profile
        ? `Terhubung sebagai @${profile.userName} (${profile.fullName}).`
        : probeName
          ? `Koneksi X aktif (teruji pada @${probeName}).`
          : 'Koneksi X aktif.';

      res.json({
        ok: true,
        mode: apiKey ? 'Cookie Session (Stabil)' : 'Guest Mode (Terbatas)',
        detail,
        profile,
        health,
      });
    } catch (err) {
      const msg = formatXErrorMessage(err);
      const current = repo.getSettings();
      if (current.xAuthToken.trim() && current.xCt0.trim()) {
        recordXVerificationFailure(repo, msg);
      }
      const hint =
        !req.body?.xAuthToken && !current.xAuthToken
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

  // Alert webhook test
  router.post('/settings/test-alert', async (req, res) => {
    try {
      const url = String(req.body?.alertWebhookUrl ?? repo.getSettings().alertWebhookUrl ?? '').trim();
      if (!url) {
        return res.status(400).json({ error: 'Masukkan URL Webhook Alert terlebih dahulu.' });
      }
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('URL Webhook Alert harus diawali http:// atau https://');
      }
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: `[RelayHub] Tes notifikasi kesehatan sistem berhasil (${new Date().toLocaleTimeString('id-ID')}).`,
          event: 'alert.test',
          time: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        throw new Error(`Endpoint webhook merespons HTTP ${response.status}`);
      }
      res.json({ ok: true, detail: 'Notifikasi alert tes berhasil dikirim.' });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Maintenance & database cleanup
  router.post('/maintenance/cleanup', (req, res) => {
    try {
      const settings = repo.getSettings();
      const olderThanDays =
        req.body?.olderThanDays !== undefined
          ? Math.max(0, Math.min(365, Number(req.body.olderThanDays)))
          : settings.retentionDays;
      const includeFailed = Boolean(req.body?.includeFailed);
      const result = repo.cleanupOldRecords({ olderThanDays, includeFailed });
      hubEvents.publish('delivery.updated', { cleanup: true });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Database snapshots (SQLite VACUUM INTO) — safe while the server is running
  router.get('/maintenance/backups', (_req, res) => {
    res.json({ backups: listBackups(dataDir) });
  });

  router.post('/maintenance/backups', (req, res) => {
    try {
      const keepRaw = req.body?.keep;
      const keep =
        keepRaw !== undefined && Number.isFinite(Number(keepRaw))
          ? Math.max(1, Math.min(100, Math.floor(Number(keepRaw))))
          : DEFAULT_BACKUP_KEEP;
      const backup = createDatabaseBackupSnapshot(db, dataDir);
      const removed = pruneBackups(dataDir, keep);
      res.status(201).json({ ok: true, backup, removed, backups: listBackups(dataDir) });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.delete('/maintenance/backups/:filename', (req, res) => {
    const deleted = deleteBackup(dataDir, req.params.filename);
    if (!deleted) return res.status(404).json({ error: 'Backup tidak ditemukan' });
    res.json({ ok: true, deleted: req.params.filename, backups: listBackups(dataDir) });
  });

  // Config Backup Export / Import (secrets stripped by default)
  router.get('/config/export', (_req, res) => {
    const settings = repo.getSettings();
    const sources = repo.listSources().map((s) => ({
      type: s.type,
      name: s.name,
      config:
        s.type === 'webhook'
          ? { ...s.config, secret: '[REDACTED]' }
          : s.config,
      pollIntervalSec: s.pollIntervalSec,
      enabled: s.enabled,
    }));
    const destinations = repo.listDestinations().map((d) => ({
      type: d.type,
      name: d.name,
      config:
        d.type === 'telegram'
          ? { ...d.config, botToken: '[REDACTED]' }
          : d.type === 'discord'
            ? { webhookUrl: '[REDACTED]' }
            : d.config,
      enabled: d.enabled,
    }));
    const sourceNames = new Map(repo.listSources().map((s) => [s.id, s.name]));
    const destNames = new Map(repo.listDestinations().map((d) => [d.id, d.name]));
    const routes = repo.listRoutes().map((r) => ({
      sourceName: sourceNames.get(r.sourceId) ?? r.sourceId,
      destinationName: destNames.get(r.destinationId) ?? r.destinationId,
      enabled: r.enabled,
      autoPublish: r.autoPublish,
      template: r.template,
      filters: r.filters,
    }));

    res.json({
      version: '1.3.0',
      exportedAt: new Date().toISOString(),
      settings: {
        waDriver: settings.waDriver,
        relayMode: settings.relayMode,
        minSendDelayMs: settings.minSendDelayMs,
        maxSendJitterMs: settings.maxSendJitterMs,
        maxDeliveryAttempts: settings.maxDeliveryAttempts,
        defaultPollIntervalSec: settings.defaultPollIntervalSec,
        retentionDays: settings.retentionDays,
      },
      sources,
      destinations,
      routes,
    });
  });

  router.post('/config/import', (req, res) => {
    try {
      const payload = req.body as {
        settings?: Record<string, unknown>;
        sources?: Array<{
          type: SourceType;
          name: string;
          config: Record<string, unknown>;
          pollIntervalSec?: number;
          enabled?: boolean;
        }>;
        destinations?: Array<{
          type: DestinationType;
          name: string;
          config: Record<string, unknown>;
          enabled?: boolean;
        }>;
        routes?: Array<{
          sourceName: string;
          destinationName: string;
          enabled?: boolean;
          autoPublish?: boolean;
          template?: string;
          filters?: Record<string, unknown>;
        }>;
      };

      if (payload.settings && typeof payload.settings === 'object') {
        const parsedSettings = updateSettingsSchema.safeParse(payload.settings);
        if (parsedSettings.success) {
          const { xRawCookie: _ignored, ...cleanSettings } = parsedSettings.data;
          repo.updateSettings(cleanSettings);
        }
      }

      const existingSources = new Map(repo.listSources().map((s) => [s.name.toLowerCase(), s]));
      let importedSources = 0;
      for (const s of payload.sources ?? []) {
        if (!s?.name || !s?.type || existingSources.has(s.name.toLowerCase())) continue;
        const cfg = { ...(s.config ?? {}) };
        if (s.type === 'webhook' && (!cfg.secret || cfg.secret === '[REDACTED]')) {
          cfg.secret = crypto.randomBytes(16).toString('hex');
        }
        try {
          getSourceAdapter(s.type).validateConfig(cfg);
          const created = repo.createSource({
            type: s.type,
            name: s.name,
            config: cfg,
            pollIntervalSec: s.pollIntervalSec,
            enabled: s.enabled,
          });
          existingSources.set(created.name.toLowerCase(), created);
          importedSources += 1;
        } catch {
          // Skip invalid source entries
        }
      }

      const existingDests = new Map(repo.listDestinations().map((d) => [d.name.toLowerCase(), d]));
      let importedDestinations = 0;
      for (const d of payload.destinations ?? []) {
        if (!d?.name || !d?.type || existingDests.has(d.name.toLowerCase())) continue;
        const rawStr = JSON.stringify(d.config ?? {});
        if (rawStr.includes('[REDACTED]')) continue;
        try {
          getDestinationAdapter(d.type).validateConfig(d.config ?? {});
          const created = repo.createDestination({
            type: d.type,
            name: d.name,
            config: d.config ?? {},
            enabled: d.enabled,
          });
          existingDests.set(created.name.toLowerCase(), created);
          importedDestinations += 1;
        } catch {
          // Skip invalid destination entries
        }
      }

      const existingRoutePairs = new Set(
        repo.listRoutes().map((r) => `${r.sourceId}::${r.destinationId}`)
      );
      let importedRoutes = 0;
      for (const r of payload.routes ?? []) {
        const src = existingSources.get(String(r.sourceName ?? '').toLowerCase());
        const dst = existingDests.get(String(r.destinationName ?? '').toLowerCase());
        if (!src || !dst) continue;
        const pairKey = `${src.id}::${dst.id}`;
        if (existingRoutePairs.has(pairKey)) continue;
        repo.createRoute({
          sourceId: src.id,
          destinationId: dst.id,
          enabled: r.enabled,
          autoPublish: r.autoPublish,
          template: r.template,
          filters: r.filters,
        });
        existingRoutePairs.add(pairKey);
        importedRoutes += 1;
      }

      res.json({
        ok: true,
        importedSources,
        importedDestinations,
        importedRoutes,
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // Phone Lookup (GetContact-style WhatsApp Identity + Carrier + Local Tag Book)
  const phoneLookupSchema = z.object({
    phone: z.string().trim().min(4, 'Nomor telepon terlalu pendek').max(40),
    accountId: z.string().trim().min(1).max(64).optional(),
  });

  const phoneTagCreateSchema = z.object({
    phone: z.string().trim().min(4).max(40),
    label: z.string().trim().min(1, 'Label tag wajib diisi').max(64),
    category: z.enum(['personal', 'business', 'courier', 'vip', 'spam', 'scam', 'other']).optional(),
    note: z.string().trim().max(240).optional(),
  });

  const maskSecret = (val: string): string => {
    const clean = val.trim();
    if (!clean) return '';
    if (clean.length <= 6) return '••••••';
    return `${clean.slice(0, 3)}••••${clean.slice(-3)}`;
  };

  const buildPublicLookupConfig = () => {
    const cfg = repo.getPhoneLookupConfig();
    const effectiveIpqs = cfg.ipqsApiKey || process.env.IPQS_API_KEY?.trim() || '';
    const effectiveAbstract = cfg.abstractApiKey || process.env.ABSTRACT_PHONE_API_KEY?.trim() || '';
    return {
      hasIpqsKey: Boolean(effectiveIpqs),
      ipqsKeyPreview: maskSecret(effectiveIpqs),
      hasAbstractKey: Boolean(effectiveAbstract),
      abstractKeyPreview: maskSecret(effectiveAbstract),
      customLookupUrl: cfg.customLookupUrl,
      customLookupHeaderName: cfg.customLookupHeaderName,
      hasCustomHeaderValue: Boolean(cfg.customLookupHeaderValue),
      waCachedContacts: localBaileys.getCachedContactCount('primary', dataDir),
    };
  };

  const phoneLookupConfigSchema = z.object({
    ipqsApiKey: z.string().max(200).optional(),
    abstractApiKey: z.string().max(200).optional(),
    customLookupUrl: z.string().max(500).optional(),
    customLookupHeaderName: z.string().max(100).optional(),
    customLookupHeaderValue: z.string().max(300).optional(),
  });

  router.get('/phone-lookup/config', (_req: Request, res: Response) => {
    res.json({ config: buildPublicLookupConfig() });
  });

  router.put('/phone-lookup/config', (req: Request, res: Response) => {
    try {
      const parsed = phoneLookupConfigSchema.parse(req.body ?? {});
      if (parsed.customLookupUrl && parsed.customLookupUrl.trim()) {
        const u = new URL(parsed.customLookupUrl.trim().replace(/\{\{phone\}\}|\{\{e164\}\}/g, '6281234567890'));
        if (u.protocol !== 'http:' && u.protocol !== 'https:') {
          res.status(400).json({ error: 'Custom Lookup URL harus diawali http:// atau https://' });
          return;
        }
      }
      repo.savePhoneLookupConfig(parsed);
      res.json({ ok: true, config: buildPublicLookupConfig() });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/phone-lookup', async (req: Request, res: Response) => {
    try {
      const parsed = phoneLookupSchema.parse(req.body ?? {});
      const workspaceId = getWorkspaceId(req);
      const norm = normalizePhoneInput(parsed.phone);
      if (!norm.valid) {
        res.status(400).json({ error: 'Format nomor telepon tidak valid. Masukkan 8–15 digit angka.' });
        return;
      }

      // Resolve target WhatsApp account (prefer connected Baileys account in workspace, then primary)
      const wsAccounts = repo.listWaAccounts(workspaceId);
      const preferredAccountId =
        parsed.accountId ||
        wsAccounts.find((a) => localBaileys.getStatus(a.id).status === 'CONNECTED')?.id ||
        (localBaileys.getStatus('primary').status === 'CONNECTED' ? 'primary' : undefined) ||
        wsAccounts[0]?.id ||
        'primary';

      const providerCfg = repo.getPhoneLookupConfig();
      const [whatsapp, external] = await Promise.all([
        localBaileys.lookupNumber(norm.normalizedPhone, preferredAccountId, dataDir),
        fetchExternalLookupIntel(norm.normalizedPhone, norm.e164, providerCfg),
      ]);

      const effectiveCarrier =
        external?.carrier && norm.carrier.lineType === 'unknown'
          ? { ...norm.carrier, brand: external.carrier, name: external.carrier }
          : norm.carrier;

      const tags = repo.listPhoneTags(norm.normalizedPhone, workspaceId);
      const tagSummary = summarizePhoneTags(tags);
      const autoTags = buildAutoTags({ normalizedPhone: norm.normalizedPhone, whatsapp, external });
      const displayName = resolveDisplayName({ normalizedPhone: norm.normalizedPhone, whatsapp, external, tags });
      const osintLinks = buildOsintLinks(norm);
      const risk = assessPhoneRisk({
        normalizedPhone: norm.normalizedPhone,
        whatsapp,
        tags,
        carrier: effectiveCarrier,
        external,
      });

      const waBizName =
        displayName ||
        whatsapp.businessProfile?.category ||
        whatsapp.businessProfile?.description?.slice(0, 60) ||
        null;
      repo.recordPhoneLookupHistory({
        workspaceId,
        normalizedPhone: norm.normalizedPhone,
        displayPhone: norm.formatted,
        countryName: norm.country.name,
        carrierName: effectiveCarrier.brand,
        waRegistered: whatsapp.registered,
        waBusinessName: waBizName,
      });

      res.json({
        input: parsed.phone,
        valid: true,
        normalizedPhone: norm.normalizedPhone,
        e164: norm.e164,
        formatted: norm.formatted,
        nationalNumber: norm.nationalNumber,
        displayName,
        country: norm.country,
        carrier: effectiveCarrier,
        whatsapp,
        external,
        risk,
        autoTags,
        tags,
        tagSummary,
        osintLinks,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/phone-lookup/history', (req: Request, res: Response) => {
    const workspaceId = getWorkspaceId(req);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25) || 25));
    res.json({ history: repo.listPhoneLookupHistory(workspaceId, limit) });
  });

  router.get('/phone-lookup/tags', (req: Request, res: Response) => {
    const workspaceId = getWorkspaceId(req);
    const rawPhone = typeof req.query.phone === 'string' ? req.query.phone.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (rawPhone) {
      const norm = normalizePhoneInput(rawPhone);
      const tags = repo.listPhoneTags(norm.normalizedPhone, workspaceId);
      res.json({ normalizedPhone: norm.normalizedPhone, tags, tagSummary: summarizePhoneTags(tags) });
      return;
    }
    res.json({ tags: repo.searchPhoneTags(q, workspaceId, 60) });
  });

  router.post('/phone-lookup/tags', (req: Request, res: Response) => {
    try {
      const parsed = phoneTagCreateSchema.parse(req.body ?? {});
      const workspaceId = getWorkspaceId(req);
      const norm = normalizePhoneInput(parsed.phone);
      if (!norm.valid) {
        res.status(400).json({ error: 'Format nomor telepon tidak valid.' });
        return;
      }
      const tag = repo.addPhoneTag({
        workspaceId,
        normalizedPhone: norm.normalizedPhone,
        label: parsed.label,
        category: parsed.category ?? 'other',
        note: parsed.note,
      });
      const tags = repo.listPhoneTags(norm.normalizedPhone, workspaceId);
      res.status(201).json({ tag, tags, tagSummary: summarizePhoneTags(tags) });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.delete('/phone-lookup/tags/:id', (req: Request, res: Response) => {
    const workspaceId = getWorkspaceId(req);
    const deleted = repo.deletePhoneTag(String(req.params.id), workspaceId);
    res.json({ deleted });
  });

  // ── WhatsApp Command Bot (.menu / Owner / User / Group Allowlist) ─────────
  const waBotUpdateSchema = z.object({
    enabled: z.boolean().optional(),
    accountId: z.string().trim().min(1).max(60).optional(),
    prefix: z.string().trim().min(1).max(2).optional(),
    ownerPhones: z.array(z.string().trim().min(6).max(32)).min(1).max(30).optional(),
    allowSelfAccount: z.boolean().optional(),
    allowedUsers: z
      .array(
        z.object({
          phone: z.string().trim().min(6).max(32),
          label: z.string().trim().max(60).optional(),
        })
      )
      .max(200)
      .optional(),
    allowedGroups: z
      .array(
        z.object({
          jid: z.string().trim().min(5).max(120),
          name: z.string().trim().max(100).optional(),
          allowAllMembers: z.boolean().optional(),
        })
      )
      .max(100)
      .optional(),
    postDestinationIds: z.array(z.string().trim().min(1)).max(50).optional(),
    autoDownloadLinks: z.boolean().optional(),
    interactiveButtons: z.boolean().optional(),
    modules: z
      .object({
        relayControl: z.boolean().optional(),
        downloader: z.boolean().optional(),
        stickers: z.boolean().optional(),
        phoneLookup: z.boolean().optional(),
        groupTools: z.boolean().optional(),
      })
      .optional(),
    stickerPackName: z.string().trim().min(1).max(48).optional(),
    stickerAuthor: z.string().trim().min(1).max(48).optional(),
    sendReactions: z.boolean().optional(),
  });

  router.get('/wa-bot/config', async (_req: Request, res: Response) => {
    const config = repo.getWaBotConfig();
    const [wmCaps, ytDlp] = await Promise.all([getWatermarkCapabilities(), hasYtDlp(dataDir)]);
    res.json({
      config,
      whatsapp: localBaileys.getStatus(config.accountId),
      capabilities: {
        sharp: wmCaps.sharp,
        ffmpeg: wmCaps.ffmpeg,
        ytDlp,
      },
    });
  });

  router.put('/wa-bot/config', async (req: Request, res: Response) => {
    try {
      const parsed = waBotUpdateSchema.parse(req.body ?? {});
      const current = repo.getWaBotConfig();
      const nextOwners = parsed.ownerPhones
        ? Array.from(new Set(parsed.ownerPhones.map((p) => normalizeBotPhone(p)).filter((d) => d.length >= 8)))
        : undefined;
      if (nextOwners && nextOwners.length === 0) {
        res.status(400).json({ error: 'Minimal 1 nomor Owner yang valid harus tetap ada.' });
        return;
      }
      const nextUsers = parsed.allowedUsers
        ? parsed.allowedUsers
            .map((u) => ({
              phone: normalizeBotPhone(u.phone),
              label: u.label?.trim() || undefined,
            }))
            .filter((u) => u.phone.length >= 8)
        : undefined;
      const nextGroups = parsed.allowedGroups
        ? parsed.allowedGroups
            .map((g) => ({
              jid: g.jid.trim(),
              name: g.name?.trim() || g.jid.trim(),
              allowAllMembers: Boolean(g.allowAllMembers),
            }))
            .filter((g) => g.jid.endsWith('@g.us'))
        : undefined;

      const { allowedGroups: _rawG, allowedUsers: _rawU, ownerPhones: _rawO, modules: _rawM, ...rest } = parsed;
      const saved = repo.saveWaBotConfig({
        ...rest,
        ...(nextOwners ? { ownerPhones: nextOwners } : {}),
        ...(nextUsers ? { allowedUsers: nextUsers } : {}),
        ...(nextGroups ? { allowedGroups: nextGroups } : {}),
        modules: parsed.modules
          ? {
              ...current.modules,
              ...parsed.modules,
            }
          : current.modules,
      });
      waBot?.rebind();
      const [wmCaps, ytDlp] = await Promise.all([getWatermarkCapabilities(), hasYtDlp(dataDir)]);
      res.json({
        ok: true,
        config: saved,
        whatsapp: localBaileys.getStatus(saved.accountId),
        capabilities: {
          sharp: wmCaps.sharp,
          ffmpeg: wmCaps.ffmpeg,
          ytDlp,
        },
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.get('/wa-bot/logs', (req: Request, res: Response) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 40) || 40));
    res.json({ logs: repo.listWaBotLogs(limit) });
  });

  router.delete('/wa-bot/logs', (_req: Request, res: Response) => {
    repo.clearWaBotLogs();
    res.json({ ok: true });
  });

  // Live WhatsApp DM / Group Inbox & Direct Reply API
  router.get('/wa-inbox/chats', (req: Request, res: Response) => {
    const rawType = String(req.query.type ?? 'all');
    const type: 'all' | 'dm' | 'group' =
      rawType === 'dm' ? 'dm' : rawType === 'group' ? 'group' : 'all';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
    const config = repo.getWaBotConfig();
    res.json({
      chats: repo.listWaInboxChats({ type, limit }),
      unreadTotal: repo.getWaInboxUnreadTotal(),
      whatsapp: localBaileys.getStatus(config.accountId || 'primary'),
    });
  });

  router.get('/wa-inbox/messages', (req: Request, res: Response) => {
    const chatJid = String(req.query.chatJid ?? '').trim();
    if (!chatJid) {
      res.status(400).json({ error: 'chatJid wajib diisi.' });
      return;
    }
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 80) || 80));
    const markRead = String(req.query.markRead ?? 'true') !== 'false';
    if (markRead) {
      repo.markWaInboxChatRead(chatJid);
    }
    res.json({
      messages: repo.listWaInboxMessages(chatJid, limit),
      unreadTotal: repo.getWaInboxUnreadTotal(),
    });
  });

  const waInboxReplySchema = z.object({
    chatJid: z.string().trim().min(3).max(160),
    text: z.string().trim().min(1).max(4000),
    accountId: z.string().trim().min(1).max(64).optional(),
    senderName: z.string().trim().max(100).optional(),
  });

  router.post('/wa-inbox/reply', async (req: Request, res: Response) => {
    try {
      const parsed = waInboxReplySchema.parse(req.body ?? {});
      const config = repo.getWaBotConfig();
      const accountId = parsed.accountId || config.accountId || 'primary';

      let targetJid = parsed.chatJid;
      let targetPhone: string | null = null;
      if (!targetJid.includes('@')) {
        const normalized = normalizeBotPhone(targetJid);
        if (!normalized || normalized.length < 8) {
          res.status(400).json({ error: 'Nomor WhatsApp tujuan tidak valid (contoh: 08123456789).' });
          return;
        }
        targetJid = `${normalized}@s.whatsapp.net`;
        targetPhone = normalized;
      } else if (targetJid.endsWith('@s.whatsapp.net')) {
        targetPhone = targetJid.split('@')[0]?.replace(/\D/g, '') || null;
      }

      const sent = await localBaileys.sendBotMessage(targetJid, { text: parsed.text }, undefined, accountId);
      repo.markWaInboxChatRead(targetJid);
      const saved = repo.recordWaInboxMessage({
        id: sent?.key?.id ?? undefined,
        accountId,
        chatJid: targetJid,
        chatType: targetJid.endsWith('@g.us') ? 'group' : 'dm',
        senderPhone: targetPhone,
        senderName: parsed.senderName || (targetPhone ? `+${targetPhone}` : targetJid.split('@')[0]),
        direction: 'out',
        body: parsed.text,
        isRead: true,
      });
      hubEvents.publish('wa_inbox.updated', {
        accountId,
        chatJid: targetJid,
        direction: 'out',
      });
      res.json({ ok: true, message: saved, unreadTotal: repo.getWaInboxUnreadTotal() });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/wa-inbox/mark-read', (req: Request, res: Response) => {
    const chatJid = typeof req.body?.chatJid === 'string' ? req.body.chatJid.trim() : '';
    if (!chatJid) {
      res.status(400).json({ error: 'chatJid wajib diisi.' });
      return;
    }
    repo.markWaInboxChatRead(chatJid);
    hubEvents.publish('wa_inbox.updated', { chatJid, direction: 'read' });
    res.json({ ok: true, unreadTotal: repo.getWaInboxUnreadTotal() });
  });

  router.delete('/wa-inbox/chats', (_req: Request, res: Response) => {
    repo.clearWaInbox();
    hubEvents.publish('wa_inbox.updated', { cleared: true });
    res.json({ ok: true, unreadTotal: 0 });
  });

  // Live X (Twitter) DM Inbox & Direct Reply API (uses configured X Cookie session)
  router.get('/x-dm/inbox', async (req: Request, res: Response) => {
    try {
      const workspaceId = getWorkspaceId(req);
      const forceRefresh = req.query.force === '1' || req.query.force === 'true';
      const inbox = await fetchXDmInbox(repo, workspaceId, { forceRefresh });
      res.json(inbox);
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/x-dm/reset-cooldown', (_req: Request, res: Response) => {
    res.json(resetXDmRateLimitCooldown(repo));
  });

  router.get('/x-dm/conversation/:conversationId', async (req: Request, res: Response) => {
    try {
      const workspaceId = getWorkspaceId(req);
      const conversationId = String(req.params.conversationId ?? '').trim();
      const forceRefresh = req.query.force === '1' || req.query.force === 'true';
      if (!conversationId) {
        res.status(400).json({ error: 'conversationId wajib diisi.' });
        return;
      }
      const data = await fetchXDmConversation(repo, conversationId, workspaceId, { forceRefresh });
      if (data.lastMessageId && String(req.query.markRead ?? 'true') !== 'false') {
        void markXDmConversationRead(repo, conversationId, data.lastMessageId, workspaceId);
      }
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  const xDmSendSchema = z.object({
    conversationId: z.string().trim().min(1).max(160).optional(),
    recipientHandle: z.string().trim().min(1).max(60).optional(),
    text: z.string().trim().min(1).max(10_000),
  });

  router.post('/x-dm/send', async (req: Request, res: Response) => {
    try {
      const workspaceId = getWorkspaceId(req);
      const parsed = xDmSendSchema.parse(req.body ?? {});
      const sent = await sendXDmReply(repo, {
        conversationId: parsed.conversationId,
        recipientHandle: parsed.recipientHandle,
        text: parsed.text,
        workspaceId,
      });
      res.json({ ok: true, ...sent });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/x-dm/mark-read', async (req: Request, res: Response) => {
    const workspaceId = getWorkspaceId(req);
    const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : '';
    const lastReadEventId = typeof req.body?.lastReadEventId === 'string' ? req.body.lastReadEventId.trim() : '';
    if (!conversationId || !lastReadEventId) {
      res.status(400).json({ error: 'conversationId dan lastReadEventId wajib diisi.' });
      return;
    }
    await markXDmConversationRead(repo, conversationId, lastReadEventId, workspaceId);
    res.json({ ok: true });
  });

  // XChat E2EE unlock/lock/status endpoints (official @xdevplatform/chat-xdk)
  router.get('/x-dm/xchat/status', async (req: Request, res: Response) => {
    try {
      const workspaceId = getWorkspaceId(req);
      const status = await getXDmXChatStatus(repo, workspaceId);
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/x-dm/xchat/unlock', async (req: Request, res: Response) => {
    try {
      const workspaceId = getWorkspaceId(req);
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      const persist = req.body?.persist !== false;
      if (!pin) {
        res.status(400).json({ error: 'PIN XChat wajib diisi.' });
        return;
      }
      const status = await unlockXDmXChat(repo, pin, workspaceId, persist);
      res.json({ ok: true, status });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/x-dm/xchat/lock', (req: Request, res: Response) => {
    const clearPin = req.body?.clearPin !== false;
    const status = lockXDmXChat(repo, clearPin);
    res.json({ ok: true, status });
  });

  // Feature #1 Advance: Real-Time X DM -> WhatsApp Owner Bridge Config & Test
  const xDmBridgePatchSchema = z.object({
    enabled: z.boolean().optional(),
    recipientPhones: z.array(z.string().max(30)).max(20).optional(),
    includeRequests: z.boolean().optional(),
    includeGroups: z.boolean().optional(),
    forwardMedia: z.boolean().optional(),
    interactiveButtons: z.boolean().optional(),
    autoMarkReadOnReply: z.boolean().optional(),
    mutedHandles: z.array(z.string().max(40)).max(100).optional(),
    quietHoursEnabled: z.boolean().optional(),
    quietStartHour: z.number().int().min(0).max(23).optional(),
    quietEndHour: z.number().int().min(0).max(23).optional(),
  });

  router.get('/x-dm/bridge', (_req: Request, res: Response) => {
    const config = getXDmBridgeConfig(repo);
    const activeReplyBindings = waBot ? waBot.loadXDmReplyBindings().length : 0;
    const effectiveRecipients = waBot ? waBot.getEffectiveXDmBridgeRecipients() : config.recipientPhones;
    res.json({
      config,
      stats: {
        activeReplyBindings,
        trackedConversations: getXDmBridgeTrackedCount(repo),
        effectiveRecipients,
      },
    });
  });

  router.put('/x-dm/bridge', (req: Request, res: Response) => {
    try {
      const parsed = xDmBridgePatchSchema.parse(req.body ?? {});
      const updated = saveXDmBridgeConfig(repo, parsed);
      const activeReplyBindings = waBot ? waBot.loadXDmReplyBindings().length : 0;
      const effectiveRecipients = waBot ? waBot.getEffectiveXDmBridgeRecipients() : updated.recipientPhones;
      res.json({
        ok: true,
        config: updated,
        stats: {
          activeReplyBindings,
          trackedConversations: getXDmBridgeTrackedCount(repo),
          effectiveRecipients,
        },
      });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  router.post('/x-dm/bridge/test', async (_req: Request, res: Response) => {
    try {
      if (!waBot) {
        res.status(400).json({ error: 'WA Bot engine belum aktif.' });
        return;
      }
      const result = await waBot.sendXDmBridgeTestNotification();
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  return router;
}
