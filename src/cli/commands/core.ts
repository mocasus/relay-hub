import { spawn } from 'node:child_process';
import * as p from '@clack/prompts';
import { envConfig } from '../../server/config.js';
import { createApp } from '../../server/index.js';
import { logger } from '../../server/logger.js';
import { localBaileys } from '../../server/adapters/destinations/whatsapp-baileys.js';
import type { RelayMode } from '../../shared/types.js';
import { getBoolFlag, getIntFlag, type ParsedArgs } from '../args.js';
import { RelayHubClient } from '../client.js';
import {
  isPidAlive,
  readRuntimeFile,
  removeRuntimeFile,
  resolveDefaultDataDir,
  saveCliPrefs,
  writeRuntimeFile,
} from '../config.js';
import { ansi, formatKeyValue, formatModeBadge, formatStatusBadge, formatTable } from '../format.js';
import { copyTextToClipboard, pickPrimaryBrowserUrl } from '../network.js';
import type { CommandContext } from './index.js';
import { canUseClackDisplay, formatClackIntroTitle } from '../clack-ui.js';

function openBrowserUrl(url: string): void {
  const platform = process.platform;
  try {
    if (platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // ignore browser launch failure
  }
}

export async function runServerMode(
  parsed: ParsedArgs,
  ctx: CommandContext,
  opts: { serveGui: boolean }
): Promise<number> {
  const port = getIntFlag(parsed.flags, 'port') ?? envConfig.port;
  const dataDir = resolveDefaultDataDir(
    typeof parsed.flags['data-dir'] === 'string' ? parsed.flags['data-dir'] : undefined
  );
  const existing = readRuntimeFile(dataDir);
  if (existing) {
    let alive = false;
    if (isPidAlive(existing.pid)) {
      try {
        const health = await new RelayHubClient({ baseUrl: existing.url }).getHealth(1000);
        alive = Boolean(health.ok);
      } catch {
        alive = false;
      }
    }
    if (alive) {
      const existingUrl = new URL(existing.url);
      if (Number(existingUrl.port) === port) {
        ctx.io.stderr(
          `Engine RelayHub sudah berjalan pada ${existing.url} (PID ${existing.pid}, mode ${existing.mode}). ` +
            `Keluar dari proses tersebut dulu atau gunakan --port <lain>.\n`
        );
        return 1;
      }
    } else {
      removeRuntimeFile(dataDir);
    }
  }

  const { app, db, poller, worker, scheduler, startRuntimeLoops } = createApp({
    dataDir,
    serveGui: opts.serveGui,
    startLoops: false,
  });

  const server = app.listen(port);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
    });
  } catch (err) {
    try {
      db.close();
    } catch {
      // ignore
    }
    throw err;
  }

  startRuntimeLoops();

  const url = `http://localhost:${port}`;
  const netInfo = pickPrimaryBrowserUrl(port);
  writeRuntimeFile(dataDir, {
    pid: process.pid,
    url: `http://127.0.0.1:${port}`,
    mode: opts.serveGui ? 'gui' : 'server',
    guiEnabled: opts.serveGui,
    startedAt: new Date().toISOString(),
  });

  const s = ansi(ctx.color);
  const autoCopyDisabled = getBoolFlag(parsed.flags, 'no-copy');
  const clip =
    opts.serveGui && !autoCopyDisabled
      ? copyTextToClipboard(netInfo.url, { isTty: ctx.io.isTty, writeStdout: ctx.io.stdout })
      : { copied: false, method: null };

  const kvRows: Array<[string, string]> = [['Local', s.primary(url)]];
  if (netInfo.allEndpoints.length > 0) {
    netInfo.allEndpoints.slice(0, 3).forEach((ep, idx) => {
      const tag = ep.kind === 'tailscale' ? 'Tailscale' : ep.kind === 'wifi' ? 'Wi-Fi' : ep.interfaceName;
      kvRows.push([
        idx === 0 ? 'Network' : 'Network (alt)',
        `${s.live(ep.url)} ${s.muted(`(${tag})`)}`,
      ]);
    });
  }
  if (clip.copied) {
    kvRows.push([
      'Clipboard',
      `${s.live('● Otomatis disalin')} ${s.secondary(`${netInfo.url} — tinggal paste di browser`)}`,
    ]);
  }
  kvRows.push(['Data Dir', s.secondary(dataDir)]);
  kvRows.push(['Attach CLI', s.secondary(`npm run cli -- --url ${url}`)]);

  if (canUseClackDisplay(ctx)) {
    const modeTitle = opts.serveGui ? 'Web GUI + API Server' : 'Headless Server';
    p.intro(formatClackIntroTitle(ctx.color, modeTitle));
    p.note(formatKeyValue(kvRows, { color: ctx.color }), opts.serveGui ? '● WEB GUI + API' : '● HEADLESS SERVER');
    p.log.info('Tekan Ctrl+C untuk menghentikan server dengan aman.');
  } else {
    ctx.io.stdout(
      `\n${s.bold('RELAYHUB')} ${s.muted('v2.3.0')} ${opts.serveGui ? s.live('● WEB GUI + API') : s.warn('● HEADLESS SERVER')}\n` +
        `${formatKeyValue(kvRows, { color: ctx.color })}\n\nTekan Ctrl+C untuk menghentikan server.\n`
    );
  }

  if (opts.serveGui && getBoolFlag(parsed.flags, 'open')) {
    openBrowserUrl(url);
  }

  await new Promise<void>((resolve) => {
    const onUnhandledRejection = (reason: unknown) => {
      logger.warn({ err: reason }, 'Unhandled promise rejection in server mode (kept alive)');
    };
    const onUncaughtException = (err: Error) => {
      const msg = err?.message ?? String(err);
      const code = (err as NodeJS.ErrnoException)?.code ?? '';
      const isTransientNet =
        /ECONNRESET|ETIMEDOUT|EPIPE|ENETUNREACH|EHOSTUNREACH|ECONNABORTED|ENOTFOUND|UND_ERR|socket|websocket|1006/i.test(
          `${code} ${msg}`
        );
      if (isTransientNet) {
        logger.warn({ err }, 'Transient uncaught network error in server mode (kept alive)');
        return;
      }
      logger.error({ err }, 'Fatal uncaught exception in server mode');
      shutdown();
    };

    let shuttingDown = false;
    const shutdown = () => {
      if (shuttingDown) return;
      shuttingDown = true;
      process.off('unhandledRejection', onUnhandledRejection);
      process.off('uncaughtException', onUncaughtException);
      poller.stop();
      worker.stop();
      scheduler.stop();
      void localBaileys.disconnectAll(dataDir).finally(() => {
        server.closeAllConnections?.();
        server.close(() => {
          try {
            db.close();
          } catch {
            // ignore
          }
          removeRuntimeFile(dataDir, process.pid);
          resolve();
        });
      });
    };

    process.on('unhandledRejection', onUnhandledRejection);
    process.on('uncaughtException', onUncaughtException);
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });

  return 0;
}

export async function runStatusCommand(_parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    const ov = await rt.client.getOverview();
    if (ctx.json) {
      ctx.printJson({ mode: rt.mode, url: rt.url, workspace: rt.client.getWorkspaceId(), ...ov });
      return 0;
    }

    const s = ansi(ctx.color);
    const waLabel = ov.whatsapp.phone ? `${ov.whatsapp.status} (${ov.whatsapp.phone})` : ov.whatsapp.status;
    const kv = formatKeyValue(
      [
        ['Server', rt.url],
        ['Workspace', rt.client.getWorkspaceId()],
        ['WhatsApp', `${formatStatusBadge(ov.whatsapp.status, ctx.color)}  ${s.secondary(waLabel)}`],
        ['X Auth', ov.xAuth.configured ? s.live('● COOKIE AKTIF') : s.warn('● GUEST MODE')],
        ['Pipeline', `${ov.counts.sources} Sources -> ${ov.counts.routes} Routes -> ${ov.counts.destinations} Destinations`],
        ['Queue', `Draft: ${ov.counts.drafts}  Pending: ${ov.counts.pending}  Delivered 24h: ${ov.counts.delivered24h}  Failed: ${ov.counts.failed}`],
      ],
      { color: ctx.color }
    );
    if (canUseClackDisplay(ctx)) {
      p.intro(formatClackIntroTitle(ctx.color, `Status · ${rt.mode.toUpperCase()}`));
      p.note(kv, formatModeBadge(ov.relayMode, ctx.color));
      p.outro(`Jalankan ${s.bold('relayhub')} untuk TUI atau ${s.bold('relayhub setup')} untuk wizard.`);
      return 0;
    }
    ctx.io.stdout(
      `${s.bold('RELAYHUB STATUS')}  ${s.muted(`[${rt.mode.toUpperCase()}]`)}  ${formatModeBadge(ov.relayMode, ctx.color)}\n` +
        `${s.muted('─'.repeat(56))}\n` +
        `${kv}\n`
    );
    return 0;
  } finally {
    await rt.close();
  }
}

export async function runModeCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const nextMode = parsed.positionals[1] as RelayMode | undefined;
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (!nextMode) {
      const ov = await rt.client.getOverview();
      if (ctx.json) {
        ctx.printJson({ workspace: rt.client.getWorkspaceId(), relayMode: ov.relayMode });
      } else {
        ctx.io.stdout(`${formatModeBadge(ov.relayMode, ctx.color)} (${rt.client.getWorkspaceId()})\n`);
      }
      return 0;
    }

    if (!['autopilot', 'review', 'paused'].includes(nextMode)) {
      ctx.io.stderr('Mode tidak valid. Gunakan: autopilot | review | paused\n');
      return 2;
    }

    const res = await rt.client.updateWorkspace(rt.client.getWorkspaceId(), { relayMode: nextMode });
    if (ctx.json) {
      ctx.printJson({ workspace: res.workspace });
    } else {
      ctx.io.stdout(`Mode workspace "${res.workspace.name}" diubah ke ${formatModeBadge(res.workspace.relayMode, ctx.color)}\n`);
    }
    return 0;
  } finally {
    await rt.close();
  }
}

export async function runWorkspaceCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'list';
  if (action === 'use') {
    const id = parsed.positionals[2];
    if (!id) {
      ctx.io.stderr('Gunakan: relayhub workspace use <workspaceId>\n');
      return 2;
    }
    saveCliPrefs({ workspaceId: id });
    if (ctx.json) {
      ctx.printJson({ ok: true, workspaceId: id });
    } else {
      ctx.io.stdout(`Workspace default CLI diset ke "${id}".\n`);
    }
    return 0;
  }

  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'list') {
      const { workspaces } = await rt.client.listWorkspaces();
      if (ctx.json) {
        ctx.printJson({ active: rt.client.getWorkspaceId(), workspaces });
      } else {
        const active = rt.client.getWorkspaceId();
        const rows = workspaces.map((w) => [
          w.id === active ? `▸ ${w.id}` : `  ${w.id}`,
          w.name,
          formatModeBadge(w.relayMode, ctx.color),
          w.watermark.enabled ? w.watermark.mode : 'off',
        ]);
        ctx.io.stdout(`${formatTable(['ID', 'NAME', 'MODE', 'WATERMARK'], rows, { color: ctx.color })}\n`);
      }
      return 0;
    }

    if (action === 'create') {
      const name = parsed.positionals.slice(2).join(' ').trim();
      if (!name) {
        ctx.io.stderr('Gunakan: relayhub workspace create <nama>\n');
        return 2;
      }
      const res = await rt.client.createWorkspace(name);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Workspace dibuat: ${res.workspace.id} (${res.workspace.name})\n`);
      return 0;
    }

    if (action === 'delete' || action === 'rm') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub workspace delete <id>\n');
        return 2;
      }
      const res = await rt.client.deleteWorkspace(id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Workspace "${id}" dihapus.\n`);
      return 0;
    }

    ctx.io.stderr(`Subcommand workspace tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}

export async function runLogsCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const raw = getBoolFlag(parsed.flags, 'raw') || ctx.json;
  const rt = await ctx.openRuntime({ startLoops: true, silentLogs: true });
  if (rt.authRequired) {
    await rt.close();
    ctx.io.stderr('Server membutuhkan autentikasi. Kirim --token <password> atau set env RELAYHUB_TOKEN.\n');
    return 1;
  }
  const s = ansi(ctx.color);

  if (!raw) {
    ctx.io.stdout(`${s.bold('LIVE STREAM')} ${s.muted(`(${rt.url}/api/events) — Ctrl+C untuk keluar`)}\n`);
  }

  return new Promise<number>((resolve) => {
    let finished = false;
    const stop = (code = 0) => {
      if (finished) return;
      finished = true;
      sub.close();
      void rt.close().finally(() => resolve(code));
    };

    const sub = rt.client.subscribeEvents(
      (evt) => {
        if (raw) {
          ctx.io.stdout(`${JSON.stringify(evt)}\n`);
          return;
        }
        const time = new Date(evt.at).toTimeString().slice(0, 8);
        const tag = evt.type.toUpperCase().padEnd(16);
        const detail = JSON.stringify(evt.payload);
        ctx.io.stdout(`${s.muted(time)}  ${s.live(tag)}  ${s.secondary(detail)}\n`);
      },
      (st) => {
        if (st.error?.includes('401')) {
          ctx.io.stderr('Autentikasi ditolak (401). Kirim --token <password> atau set env RELAYHUB_TOKEN.\n');
          stop(1);
          return;
        }
        if (!raw && st.error) {
          ctx.io.stderr(`${s.err('SSE terputus:')} ${st.error}\n`);
        }
      }
    );

    process.once('SIGINT', () => stop(0));
    process.once('SIGTERM', () => stop(0));
  });
}
