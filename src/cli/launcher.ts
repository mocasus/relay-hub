import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { envConfig } from '../server/config.js';
import { createApp } from '../server/index.js';
import { logger } from '../server/logger.js';
import { localBaileys } from '../server/adapters/destinations/whatsapp-baileys.js';
import { getIntFlag, getStringFlag, type ParsedArgs } from './args.js';
import { RelayHubClient } from './client.js';
import {
  loadCliPrefs,
  removeRuntimeFile,
  resolveDefaultDataDir,
  writeRuntimeFile,
} from './config.js';
import { ansi } from './format.js';
import type { RuntimeHandle } from './runtime.js';
import { parseInputChunk } from './tui/core/input.js';
import type { CommandContext } from './commands/index.js';
import { runServerMode } from './commands/core.js';

export type LaunchChoice = 'cli' | 'gui' | 'both' | 'headless';

export interface LaunchOption {
  key: string;
  id: LaunchChoice;
  label: string;
  desc: string;
}

export const LAUNCH_OPTIONS: readonly LaunchOption[] = [
  {
    key: '1',
    id: 'cli',
    label: 'CLI Split Ops Console TUI',
    desc: 'Dashboard interaktif di terminal (Smart Attach / Embedded)',
  },
  {
    key: '2',
    id: 'gui',
    label: 'Web GUI (Browser)',
    desc: 'Dashboard web True-Black Minimal + REST/SSE server',
  },
  {
    key: '3',
    id: 'both',
    label: 'Web GUI + CLI TUI (Keduanya)',
    desc: 'Jalankan Web GUI di browser sekaligus buka TUI di terminal ini',
  },
  {
    key: '4',
    id: 'headless',
    label: 'Headless Server (API Only)',
    desc: 'Engine & REST/SSE tanpa Web GUI (cocok untuk VPS / background)',
  },
];

export function renderLauncherMenu(
  selectedIndex: number,
  opts?: { color?: boolean; port?: number; serverRunning?: boolean; width?: number }
): string {
  const color = opts?.color ?? false;
  const port = opts?.port ?? envConfig.port;
  const cols = Math.max(52, opts?.width ?? (process.stdout.columns || 80));
  const innerW = Math.min(76, Math.max(46, cols - 6));
  const s = ansi(color);

  const padLine = (content: string, visibleLen: number) => {
    const pad = Math.max(0, innerW - visibleLen);
    return `  ${s.muted('│')} ${content}${' '.repeat(pad)} ${s.muted('│')}`;
  };

  const titlePlain = '◆ RELAYHUB v2.0.0 — Pilih Mode Tampilan';
  const statusPlain = opts?.serverRunning
    ? `● Server aktif terdeteksi di http://localhost:${port}`
    : `○ Port lokal default: http://localhost:${port}`;

  const lines: string[] = [
    '',
    `  ${s.muted(`╭${'─'.repeat(innerW + 2)}╮`)}`,
    padLine(
      `${s.live('◆')} ${s.bold(s.primary('RELAYHUB'))} ${s.muted('v2.0.0')} ${s.secondary('— Pilih Mode Tampilan')}`,
      titlePlain.length
    ),
    padLine(
      opts?.serverRunning ? s.live(statusPlain) : s.muted(statusPlain),
      statusPlain.length
    ),
    `  ${s.muted(`├${'─'.repeat(innerW + 2)}┤`)}`,
  ];

  const compact = innerW < 68;
  const labelW = compact ? 24 : 29;
  const descMax = Math.max(10, innerW - labelW - 9);

  LAUNCH_OPTIONS.forEach((opt, idx) => {
    const active = idx === selectedIndex;
    const pointer = active ? s.live('▎▸') : '  ';
    const num = active ? s.bold(s.live(opt.key)) : s.muted(opt.key);
    const labelText =
      opt.label.length > labelW ? `${opt.label.slice(0, labelW - 1)}…` : opt.label.padEnd(labelW);
    const descText =
      opt.desc.length > descMax ? `${opt.desc.slice(0, descMax - 1)}…` : opt.desc;
    const label = active ? s.bold(s.primary(labelText)) : s.secondary(labelText);
    const desc = active ? s.secondary(descText) : s.muted(descText);
    const visibleLen = 2 + 4 + 2 + labelText.length + 2 + descText.length;
    lines.push(padLine(`${pointer} [${num}]  ${label}  ${desc}`, visibleLen));
  });

  const footerPlain = '↑/↓ · j/k · klik · 1-4 pilih cepat · Enter jalankan · q keluar';
  const footerText = footerPlain.length > innerW ? footerPlain.slice(0, innerW) : footerPlain;
  lines.push(`  ${s.muted(`├${'─'.repeat(innerW + 2)}┤`)}`);
  lines.push(padLine(s.muted(footerText), footerText.length));
  lines.push(`  ${s.muted(`╰${'─'.repeat(innerW + 2)}╯`)}`);
  lines.push('');

  return lines.join('\n');
}

export async function promptLaunchChoice(opts?: {
  color?: boolean;
  port?: number;
  serverRunning?: boolean;
}): Promise<LaunchChoice | null> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return 'gui';
  }

  let selected = 0;
  // Option rows start on 0-based terminal row 5 (blank, title, status, rule, blank -> row 5..8)
  const FIRST_OPTION_ROW = 5;

  const draw = () => {
    process.stdout.write('\x1b[?2026h\x1b[2J\x1b[H');
    process.stdout.write(renderLauncherMenu(selected, { ...opts, width: process.stdout.columns || 80 }));
    process.stdout.write('\x1b[?2026l');
  };

  return new Promise<LaunchChoice | null>((resolve) => {
    const onResize = () => draw();

    const cleanup = () => {
      process.stdin.off('data', onData);
      process.stdout.off('resize', onResize);
      process.off('SIGINT', onCancel);
      process.off('SIGTERM', onCancel);
      try {
        process.stdout.write('\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[0m\x1b[?1049l');
      } catch {
        // ignore
      }
      try {
        if (process.stdin.isTTY && typeof process.stdin.setRawMode === 'function') {
          process.stdin.setRawMode(false);
        }
        process.stdin.pause();
      } catch {
        // ignore
      }
    };

    const finish = (choice: LaunchChoice | null) => {
      cleanup();
      resolve(choice);
    };

    const onCancel = () => finish(null);

    const onData = (chunk: Buffer) => {
      const events = parseInputChunk(chunk);
      for (const evt of events) {
        if (evt.type === 'mouse') {
          if (evt.action === 'wheelUp') {
            selected = (selected - 1 + LAUNCH_OPTIONS.length) % LAUNCH_OPTIONS.length;
            draw();
            return;
          }
          if (evt.action === 'wheelDown') {
            selected = (selected + 1) % LAUNCH_OPTIONS.length;
            draw();
            return;
          }
          if (evt.action === 'left' && !evt.release) {
            const idx = evt.y - FIRST_OPTION_ROW;
            if (idx >= 0 && idx < LAUNCH_OPTIONS.length) {
              finish(LAUNCH_OPTIONS[idx].id);
              return;
            }
          }
          continue;
        }
        if (evt.type !== 'key') continue;
        if ((evt.ctrl && evt.name === 'c') || evt.name === 'q' || evt.name === 'escape') {
          finish(null);
          return;
        }
        if (evt.name === 'up' || evt.name === 'k') {
          selected = (selected - 1 + LAUNCH_OPTIONS.length) % LAUNCH_OPTIONS.length;
          draw();
          return;
        }
        if (evt.name === 'down' || evt.name === 'j') {
          selected = (selected + 1) % LAUNCH_OPTIONS.length;
          draw();
          return;
        }
        if (evt.name === 'enter') {
          finish(LAUNCH_OPTIONS[selected].id);
          return;
        }
        const quickIdx = LAUNCH_OPTIONS.findIndex((o) => o.key === evt.name);
        if (quickIdx >= 0) {
          finish(LAUNCH_OPTIONS[quickIdx].id);
          return;
        }
      }
    };

    process.stdout.write('\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h');
    if (process.stdin.isTTY && typeof process.stdin.setRawMode === 'function') {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdin.on('data', onData);
    process.stdout.on('resize', onResize);
    process.once('SIGINT', onCancel);
    process.once('SIGTERM', onCancel);
    draw();
  });
}

async function runBothGuiAndTui(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  if (!ctx.launchTui) {
    ctx.io.stderr('TUI launcher belum tersedia pada build ini.\n');
    return 1;
  }

  const port = getIntFlag(parsed.flags, 'port') ?? envConfig.port;
  const dataDir = resolveDefaultDataDir(getStringFlag(parsed.flags, 'data-dir'));
  const prefs = loadCliPrefs();
  const workspaceId =
    getStringFlag(parsed.flags, 'workspace') ||
    process.env.RELAYHUB_WORKSPACE?.trim() ||
    prefs.workspaceId?.trim() ||
    'default';

  // If a RelayHub server is already running on target port, just attach TUI to it
  try {
    const existingHealth = await new RelayHubClient({ baseUrl: `http://127.0.0.1:${port}` }).getHealth(800);
    if (existingHealth.ok) {
      const rt = await ctx.openRuntime({ startLoops: true, silentLogs: true });
      try {
        await ctx.launchTui(rt);
        return 0;
      } finally {
        await rt.close();
      }
    }
  } catch {
    // not running -> start Web GUI + TUI together below
  }

  process.env.RELAYHUB_SILENT_LOGS = '1';
  logger.level = 'silent';

  const internalToken = crypto.randomBytes(24).toString('hex');
  const appCtx = createApp({
    dataDir,
    serveGui: true,
    startLoops: false,
    internalToken,
  });

  const server = appCtx.app.listen(port);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
    });
  } catch (err) {
    try {
      appCtx.db.close();
    } catch {
      // ignore
    }
    throw err;
  }

  appCtx.startRuntimeLoops();

  const boundPort = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${boundPort}`;
  writeRuntimeFile(dataDir, {
    pid: process.pid,
    url,
    mode: 'gui',
    guiEnabled: true,
    startedAt: new Date().toISOString(),
  });

  const client = new RelayHubClient({
    baseUrl: url,
    workspaceId,
    token: internalToken,
  });

  let closed = false;
  const runtime: RuntimeHandle = {
    client,
    mode: 'embedded',
    url: `http://localhost:${boundPort} (GUI+TUI)`,
    dataDir,
    authRequired: false,
    waitForWhatsAppConnected: async (accountId = 'primary') => client.getWhatsAppStatus(accountId),
    close: async () => {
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
        // ignore
      }
      removeRuntimeFile(dataDir, process.pid);
    },
  };

  try {
    await ctx.launchTui(runtime);
    return 0;
  } finally {
    await runtime.close();
  }
}

export async function runLaunchCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const port = getIntFlag(parsed.flags, 'port') ?? envConfig.port;
  let serverRunning = false;
  try {
    const health = await new RelayHubClient({ baseUrl: `http://127.0.0.1:${port}` }).getHealth(350);
    serverRunning = Boolean(health.ok);
  } catch {
    serverRunning = false;
  }

  const choice = await promptLaunchChoice({
    color: ctx.color,
    port,
    serverRunning,
  });

  if (!choice) return 0;

  if (choice === 'gui') {
    return runServerMode(parsed, ctx, { serveGui: true });
  }
  if (choice === 'headless') {
    return runServerMode(parsed, ctx, { serveGui: false });
  }
  if (choice === 'both') {
    return runBothGuiAndTui(parsed, ctx);
  }

  if (!ctx.launchTui) {
    ctx.io.stderr('TUI launcher belum tersedia pada build ini.\n');
    return 1;
  }
  const rt = await ctx.openRuntime({ startLoops: true, silentLogs: true });
  try {
    await ctx.launchTui(rt);
    return 0;
  } finally {
    await rt.close();
  }
}
