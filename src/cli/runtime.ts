import crypto from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { envConfig } from '../server/config.js';
import { logger } from '../server/logger.js';
import { createApp } from '../server/index.js';
import { localBaileys } from '../server/adapters/destinations/whatsapp-baileys.js';
import type { WhatsAppSessionStatus } from '../shared/types.js';
import { RelayHubClient } from './client.js';
import {
  isPidAlive,
  loadCliPrefs,
  readRuntimeFile,
  removeRuntimeFile,
  resolveDefaultDataDir,
  writeRuntimeFile,
} from './config.js';

export interface RuntimeOptions {
  url?: string;
  token?: string;
  workspaceId?: string;
  dataDir?: string;
  port?: number;
  startLoops?: boolean;
  silentLogs?: boolean;
  noEmbedded?: boolean;
}

export interface RuntimeHandle {
  client: RelayHubClient;
  mode: 'attached' | 'embedded';
  url: string;
  dataDir: string;
  authRequired: boolean;
  waitForWhatsAppConnected: (accountId?: string, timeoutMs?: number) => Promise<WhatsAppSessionStatus>;
  close: () => Promise<void>;
}

async function probeHealth(baseUrl: string, timeoutMs = 1200): Promise<boolean> {
  try {
    const client = new RelayHubClient({ baseUrl });
    const health = await client.getHealth(timeoutMs);
    return Boolean(health.ok);
  } catch {
    return false;
  }
}

async function listenWithFallback(
  app: ReturnType<typeof createApp>['app'],
  preferredPort: number
): Promise<{ server: Server; port: number }> {
  const tryListen = (port: number) =>
    new Promise<Server>((resolve, reject) => {
      const server = app.listen(port, '127.0.0.1');
      const onError = (err: NodeJS.ErrnoException) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve(server);
      };
      server.once('error', onError);
      server.once('listening', onListening);
    });

  try {
    const server = await tryListen(preferredPort);
    const boundPort = (server.address() as AddressInfo).port;
    return { server, port: boundPort };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EADDRINUSE' && preferredPort !== 0) {
      const server = await tryListen(0);
      const boundPort = (server.address() as AddressInfo).port;
      return { server, port: boundPort };
    }
    throw err;
  }
}

export async function resolveRuntime(opts: RuntimeOptions = {}): Promise<RuntimeHandle> {
  const prefs = loadCliPrefs();
  const dataDir = resolveDefaultDataDir(opts.dataDir);
  const workspaceId =
    opts.workspaceId?.trim() ||
    process.env.RELAYHUB_WORKSPACE?.trim() ||
    prefs.workspaceId?.trim() ||
    'default';
  const explicitUrl = (opts.url?.trim() || process.env.RELAYHUB_URL?.trim() || '').replace(/\/+$/, '');
  const token = opts.token?.trim() || process.env.RELAYHUB_TOKEN?.trim() || '';

  const buildAttached = async (url: string): Promise<RuntimeHandle> => {
    const client = new RelayHubClient({ baseUrl: url, workspaceId, token });
    let authRequired = false;
    try {
      const auth = await client.getAuthStatus();
      authRequired = auth.enabled && !auth.authenticated;
    } catch {
      // let caller handle
    }
    return {
      client,
      mode: 'attached',
      url,
      dataDir,
      authRequired,
      waitForWhatsAppConnected: async (accountId = 'primary') => {
        return client.getWhatsAppStatus(accountId);
      },
      close: async () => {},
    };
  };

  // Case 1: Explicit remote/target URL — never silently fall back to embedded DB
  if (explicitUrl) {
    const ok = await probeHealth(explicitUrl, 2000);
    if (!ok) {
      throw new Error(
        `Tidak dapat terhubung ke server RelayHub di ${explicitUrl}. Pastikan server berjalan dan URL benar.`
      );
    }
    return buildAttached(explicitUrl);
  }

  // Case 2a: Discover running local instance via <dataDir>/.runtime.json
  const discovered = readRuntimeFile(dataDir);
  if (discovered) {
    if (isPidAlive(discovered.pid) && (await probeHealth(discovered.url, 1200))) {
      return buildAttached(discovered.url);
    }
    // Stale discovery file from crashed/killed process — remove cleanly
    removeRuntimeFile(dataDir);
  }

  // Case 2b: Probe default local port (skip when opts.port === 0 or custom --data-dir was explicitly requested)
  const targetPort = opts.port ?? (opts.dataDir ? 0 : envConfig.port);
  if (opts.port !== 0 && !opts.dataDir) {
    const defaultLocalUrl = `http://127.0.0.1:${targetPort}`;
    if (await probeHealth(defaultLocalUrl, 1200)) {
      return buildAttached(defaultLocalUrl);
    }
  }

  if (opts.noEmbedded) {
    throw new Error(
      `Tidak ada server RelayHub aktif di http://127.0.0.1:${targetPort} (dan --no-embedded aktif).`
    );
  }

  // Case 3: Start single-owner embedded headless engine
  if (opts.silentLogs) {
    process.env.RELAYHUB_SILENT_LOGS = '1';
    logger.level = 'silent';
  }

  const internalToken = crypto.randomBytes(24).toString('hex');
  const startLoops = opts.startLoops ?? false;
  const appCtx = createApp({
    dataDir,
    startLoops,
    serveGui: false,
    internalToken,
  });

  const { server, port } = await listenWithFallback(appCtx.app, targetPort);
  const url = `http://127.0.0.1:${port}`;
  writeRuntimeFile(dataDir, {
    pid: process.pid,
    url,
    mode: 'embedded',
    guiEnabled: false,
    startedAt: new Date().toISOString(),
  });

  const client = new RelayHubClient({
    baseUrl: url,
    workspaceId,
    token: internalToken,
  });

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    appCtx.poller.stop();
    appCtx.worker.stop();
    appCtx.scheduler.stop();
    await localBaileys.disconnectAll(dataDir).catch(() => {});
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      appCtx.db.close();
    } catch {
      // already closed
    }
    removeRuntimeFile(dataDir, process.pid);
  };

  const waitForWhatsAppConnected = async (
    accountId = 'primary',
    timeoutMs = 15_000
  ): Promise<WhatsAppSessionStatus> => {
    const settings = appCtx.repo.getSettings();
    if (settings.waDriver !== 'baileys') {
      return client.getWhatsAppStatus(accountId);
    }
    const current = localBaileys.getStatus(accountId);
    if (current.status === 'CONNECTED') return current;

    if (!localBaileys.hasSavedAuth(dataDir, accountId)) {
      throw new Error(
        `Akun WhatsApp "${accountId}" belum ditautkan. Jalankan "relayhub wa qr" atau buka TUI untuk scan QR dulu.`
      );
    }

    await localBaileys.connect(dataDir, accountId);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const st = localBaileys.getStatus(accountId);
      if (st.status === 'CONNECTED') return st;
      if (st.status === 'ERROR') {
        throw new Error(`WhatsApp gagal terhubung: ${st.detail}`);
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    throw new Error(`Timeout menunggu koneksi WhatsApp (${Math.round(timeoutMs / 1000)}d).`);
  };

  return {
    client,
    mode: 'embedded',
    url,
    dataDir,
    authRequired: false,
    waitForWhatsAppConnected,
    close,
  };
}
