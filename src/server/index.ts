import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import compression from 'compression';
import { envConfig } from './config.js';
import { logger } from './logger.js';
import { createDatabase } from './db/client.js';
import { RelayRepository } from './db/repositories.js';
import { SourcePoller } from './engine/poller.js';
import { DeliveryWorker } from './engine/worker.js';
import { BroadcastScheduler } from './engine/broadcast-scheduler.js';
import { WhatsAppCommandBot } from './engine/wa-bot/index.js';
import { XDmLivePoller } from './engine/x-dm.js';
import { XTweetCleaner } from './engine/x-cleaner.js';
import { attachSystemAlertListeners } from './engine/alerts.js';
import { createApiRouter } from './api/routes.js';
import { localBaileys } from './adapters/destinations/whatsapp-baileys.js';
import { BackupScheduler } from './engine/backup.js';
import { DigestScheduler } from './engine/digest.js';

export function createApp(opts?: {
  dbPath?: string;
  dataDir?: string;
  startLoops?: boolean;
  dashboardPassword?: string;
  serveGui?: boolean;
  internalToken?: string;
  xCleaner?: XTweetCleaner;
}) {
  const dataDir = opts?.dataDir ?? envConfig.dataDir;
  const dbPath = opts?.dbPath ?? path.join(dataDir, 'relayhub.db');
  const dashboardPassword = (opts?.dashboardPassword ?? envConfig.dashboardPassword).trim();
  const serveGui = opts?.serveGui !== false;
  const internalToken = opts?.internalToken ?? '';

  const db = createDatabase(dbPath);
  const repo = new RelayRepository(db);
  const poller = new SourcePoller(repo);
  const worker = new DeliveryWorker(repo, dataDir);
  const scheduler = new BroadcastScheduler(repo, dataDir);
  const waBot = new WhatsAppCommandBot({ repo, poller, scheduler, dataDir });
  const xDmPoller = new XDmLivePoller(repo, 30_000, async (event) => {
    await waBot.handleNewXDmNotification(event);
  });
  const backupScheduler = new BackupScheduler(
    db,
    dataDir,
    envConfig.backupIntervalHours,
    envConfig.backupKeep,
    (info) => {
      logger.info({ backup: info.filename, sizeBytes: info.sizeBytes }, 'Database backup created');
    }
  );
  const digestScheduler = new DigestScheduler(repo, dataDir);

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(
    compression({
      filter: (req, res) =>
        req.path === '/api/events' ||
        req.path === '/api/events/' ||
        req.path === '/api/media-proxy' ||
        req.path === '/api/media-proxy/'
          ? false
          : compression.filter(req, res),
    })
  );
  app.use(
    '/api',
    createApiRouter({
      repo,
      db,
      poller,
      scheduler,
      waBot,
      xCleaner: opts?.xCleaner,
      dataDir,
      autoSeedOnCreate: opts?.startLoops !== false,
      dashboardPassword,
      serveGui,
      internalToken,
    })
  );

  const webDistDir = path.resolve(import.meta.dirname, '../web');
  if (serveGui && fs.existsSync(webDistDir)) {
    app.use(
      express.static(webDistDir, {
        setHeaders: (res, filePath) => {
          const normalizedPath = filePath.split(path.sep).join('/');
          if (normalizedPath.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (normalizedPath.endsWith('/index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  let detachAlerts: (() => void) | null = null;
  const startRuntimeLoops = () => {
    if (!detachAlerts) {
      detachAlerts = attachSystemAlertListeners(repo);
    }
    poller.start();
    worker.start();
    scheduler.start();
    waBot.start();
    xDmPoller.start();
    backupScheduler.start();
    digestScheduler.start();

    // Auto-resume all local Baileys accounts that have saved credentials
    const settings = repo.getSettings();
    for (const acc of repo.listWaAccounts()) {
      const effectiveDriver = acc.driver || settings.waDriver;
      if (effectiveDriver === 'baileys' && localBaileys.hasSavedAuth(dataDir, acc.id)) {
        void localBaileys.connect(dataDir, acc.id);
      }
    }
  };

  if (opts?.startLoops !== false) {
    startRuntimeLoops();
  }

  return { app, db, repo, poller, worker, scheduler, waBot, xDmPoller, startRuntimeLoops };
}

const isEntryPoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isEntryPoint) {
  const noGui = process.argv.includes('--no-gui') || process.env.RELAYHUB_NO_GUI === '1';
  const { app, db, poller, worker, scheduler, waBot, xDmPoller } = createApp({ serveGui: !noGui });
  const server = app.listen(envConfig.port, () => {
    logger.info(
      { port: envConfig.port, dataDir: envConfig.dataDir, guiEnabled: !noGui },
      'RelayHub server listening'
    );
  });

  const shutdown = () => {
    logger.info('Shutting down RelayHub...');
    poller.stop();
    worker.stop();
    scheduler.stop();
    waBot.stop();
    xDmPoller.stop();
    void localBaileys.disconnectAll(envConfig.dataDir);
    server.closeAllConnections?.();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.on('unhandledRejection', (reason) => {
    logger.warn({ err: reason }, 'Unhandled promise rejection (kept alive)');
  });

  process.on('uncaughtException', (err) => {
    const msg = err?.message ?? String(err);
    const code = (err as NodeJS.ErrnoException)?.code ?? '';
    if (/ECONNRESET|ETIMEDOUT|EPIPE|ENETUNREACH|EHOSTUNREACH|ECONNABORTED|ENOTFOUND|UND_ERR|socket|websocket|1006/i.test(`${code} ${msg}`)) {
      logger.warn({ err }, 'Transient uncaught network error (kept alive)');
      return;
    }
    logger.error({ err }, 'Fatal uncaught exception');
    shutdown();
  });

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
