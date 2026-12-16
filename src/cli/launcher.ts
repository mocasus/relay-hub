import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import * as p from '@clack/prompts';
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
import { ansi, formatKeyValue, stripAnsi } from './format.js';
import type { RuntimeHandle } from './runtime.js';
import { stringDisplayWidth } from './tui/core/buffer.js';
import type { CommandContext } from './commands/index.js';
import { runServerMode } from './commands/core.js';
import { startDaemon } from './daemon.js';
import { copyTextToClipboard, pickPrimaryBrowserUrl } from './network.js';
import {
  canUseClackDisplay,
  formatClackIntroTitle,
  withClackSpinner,
} from './clack-ui.js';
import { runSetupWizard } from './clack-wizard.js';

export type LaunchChoice = 'cli' | 'gui' | 'both' | 'headless' | 'daemon';
export type LauncherAction = LaunchChoice | 'setup';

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
    desc: 'Dashboard interaktif real-time di terminal (Smart Attach)',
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
    desc: 'Jalankan browser & terminal TUI secara bersamaan',
  },
  {
    key: '4',
    id: 'headless',
    label: 'Headless Server (API Only)',
    desc: 'Engine & REST/SSE tanpa Web GUI (hemat RAM untuk VPS)',
  },
  {
    key: '5',
    id: 'daemon',
    label: 'Background Daemon (Permanen)',
    desc: 'Web GUI + Engine di background — tutup terminal tetap aktif',
  },
];

function fitPlain(text: string, maxW: number): string {
  if (text.length <= maxW) return text;
  return maxW > 1 ? `${text.slice(0, maxW - 1)}…` : text.slice(0, maxW);
}

export function renderLauncherMenu(
  selectedIndex: number,
  opts?: { color?: boolean; port?: number; serverRunning?: boolean; width?: number; height?: number }
): string {
  const color = opts?.color ?? false;
  const port = opts?.port ?? envConfig.port;
  const cols = Math.max(54, opts?.width ?? (process.stdout.columns || 80));
  const rows = Math.max(20, opts?.height ?? (process.stdout.rows || 24));
  const innerW = Math.min(68, Math.max(46, cols - 6));
  const boxW = innerW + 4;
  const leftMargin = ' '.repeat(Math.max(1, Math.floor((cols - boxW) / 2)));
  const s = ansi(color);

  const boxRow = (styledContent: string) => {
    const visible = stringDisplayWidth(stripAnsi(styledContent));
    const pad = Math.max(0, innerW - visible);
    return `${leftMargin}${s.muted('│')} ${styledContent}${' '.repeat(pad)} ${s.muted('│')}`;
  };

  const leftBrand = `${s.live('◆')} ${s.bold(s.primary('RELAYHUB'))} ${s.muted('v2.3.0')}`;
  const rightStatusPlain = opts?.serverRunning ? `● :${port} AKTIF` : `○ :${port} SIAP`;
  const rightStatusStyled = opts?.serverRunning ? s.live(rightStatusPlain) : s.muted(rightStatusPlain);
  const headerGap = Math.max(
    2,
    innerW - stringDisplayWidth(stripAnsi(leftBrand)) - stringDisplayWidth(rightStatusPlain)
  );

  const subtitle = opts?.serverRunning
    ? 'Server aktif — pilih [1] untuk attach TUI tanpa mematikan server:'
    : 'Pilih mode tampilan yang ingin dijalankan:';

  const lines: string[] = [
    `${leftMargin}${s.muted(`╭${'─'.repeat(innerW + 2)}╮`)}`,
    boxRow(`${leftBrand}${' '.repeat(headerGap)}${rightStatusStyled}`),
    boxRow(s.secondary(fitPlain(subtitle, innerW))),
    `${leftMargin}${s.muted(`├${'─'.repeat(innerW + 2)}┤`)}`,
    boxRow(''),
  ];

  const descMax = Math.max(20, innerW - 7);
  LAUNCH_OPTIONS.forEach((opt, idx) => {
    const active = idx === selectedIndex;
    const bar = active ? s.live('▎') : ' ';
    const numBadge = active
      ? color
        ? `\x1b[1;38;2;9;9;11;48;2;52;211;153m ${opt.key} \x1b[0m`
        : `[${opt.key}]`
      : s.muted(` ${opt.key} `);
    const titleText = fitPlain(opt.label, innerW - 8);
    const title = active ? s.bold(s.primary(titleText)) : s.secondary(titleText);
    const descText = fitPlain(opt.desc, descMax);
    const desc = active ? s.secondary(descText) : s.muted(descText);

    lines.push(boxRow(`${bar} ${numBadge}  ${title}`));
    lines.push(boxRow(`${bar}      ${desc}`));
    if (idx < LAUNCH_OPTIONS.length - 1) {
      lines.push(boxRow(''));
    }
  });

  const footerText = fitPlain('↑/↓ Gerak   1-5 Cepat   Klik Pilih   Enter Buka   q Keluar', innerW);
  lines.push(boxRow(''));
  lines.push(`${leftMargin}${s.muted(`├${'─'.repeat(innerW + 2)}┤`)}`);
  lines.push(boxRow(s.muted(footerText)));
  lines.push(`${leftMargin}${s.muted(`╰${'─'.repeat(innerW + 2)}╯`)}`);

  const topPad = Math.max(0, Math.floor((rows - lines.length) / 2));
  return `${'\n'.repeat(topPad)}${lines.join('\n')}\n`;
}

export async function promptLaunchChoice(opts?: {
  color?: boolean;
  port?: number;
  serverRunning?: boolean;
}): Promise<LauncherAction | null> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return 'gui';
  }

  const color = opts?.color ?? true;
  const port = opts?.port ?? envConfig.port;
  const serverRunning = Boolean(opts?.serverRunning);
  const s = ansi(color);

  const statusTag = serverRunning
    ? s.live(`● :${port} AKTIF`)
    : s.muted(`○ :${port} SIAP`);
  p.intro(`${formatClackIntroTitle(color)}  ${statusTag}`);

  if (serverRunning) {
    p.log.info(
      `Server aktif terdeteksi di ${s.primary(`http://localhost:${port}`)} — pilih CLI TUI untuk attach tanpa mematikan server.`
    );
  }

  const selected = await p.select<LauncherAction>({
    message: 'Pilih mode RelayHub yang ingin dijalankan',
    initialValue: serverRunning ? 'cli' : 'daemon',
    options: [
      ...LAUNCH_OPTIONS.map((opt) => ({
        value: opt.id as LauncherAction,
        label: `[${opt.key}] ${opt.label}`,
        hint: opt.desc,
      })),
      {
        value: 'setup',
        label: '[6] Setup & Quick Ops Wizard',
        hint: 'Konfigurasi interaktif sumber, tujuan, route, broadcast & daemon',
      },
    ],
  });

  if (p.isCancel(selected)) {
    p.cancel('Launcher dibatalkan.');
    return null;
  }

  return selected;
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

  if (choice === 'setup') {
    return runSetupWizard(parsed, ctx);
  }
  if (choice === 'gui') {
    return runServerMode(parsed, ctx, { serveGui: true });
  }
  if (choice === 'headless') {
    return runServerMode(parsed, ctx, { serveGui: false });
  }
  if (choice === 'daemon') {
    const dataDir = resolveDefaultDataDir(getStringFlag(parsed.flags, 'data-dir'));
    const useClack = canUseClackDisplay(ctx);
    const res = await withClackSpinner(
      useClack,
      `Menyalakan RelayHub daemon di :${port}...`,
      (r) =>
        r.alreadyRunning
          ? `RelayHub daemon sudah berjalan (PID ${r.status.pid ?? '-'})`
          : `RelayHub daemon aktif di background (PID ${r.status.pid ?? '-'})`,
      () => startDaemon({ port, dataDir, serveGui: true })
    );
    const s = ansi(ctx.color);
    const displayUrl = res.status.url?.replace('127.0.0.1', 'localhost') ?? `http://localhost:${port}`;
    const netInfo = pickPrimaryBrowserUrl(port);
    const clip = copyTextToClipboard(netInfo.url, { isTty: ctx.io.isTty, writeStdout: ctx.io.stdout });

    if (useClack) {
      const rows: Array<[string, string]> = [
        ['Status', res.alreadyRunning ? s.warn('● SUDAH AKTIF') : s.live('● BERJALAN DI BACKGROUND')],
        ['PID', String(res.status.pid ?? '-')],
        ['Local', s.primary(displayUrl)],
        ...(netInfo.endpoint
          ? [['Network', `${s.live(netInfo.endpoint.url)} ${s.muted(`(${netInfo.endpoint.interfaceName})`)}`] as [string, string]]
          : []),
        ...(clip.copied
          ? [['Clipboard', `${s.live('● Otomatis disalin')} ${s.secondary(netInfo.url)}`] as [string, string]]
          : []),
        ['Log File', s.secondary(res.status.logPath)],
        ['Attach TUI', s.secondary('relayhub  (keluar TUI tidak mematikan daemon)')],
        ['Hentikan', s.secondary('relayhub daemon stop')],
      ];
      p.note(formatKeyValue(rows, { color: ctx.color }), 'RelayHub Background Daemon');
      p.outro(`Buka dashboard di ${s.primary(displayUrl)} atau jalankan ${s.bold('relayhub setup')}.`);
      return 0;
    }

    const badge = res.alreadyRunning ? s.warn('● SUDAH AKTIF') : s.live('● BERJALAN DI BACKGROUND');
    const netLine = netInfo.endpoint
      ? `  Network    : ${s.live(netInfo.endpoint.url)} ${s.muted(`(${netInfo.endpoint.interfaceName})`)}\n`
      : '';
    const clipLine = clip.copied
      ? `  Clipboard  : ${s.live('● Otomatis disalin')} ${s.secondary(`${netInfo.url} — tinggal paste di browser`)}\n`
      : '';
    ctx.io.stdout(
      `\n${s.bold('RELAYHUB DAEMON')}  ${badge}\n` +
        `  PID        : ${res.status.pid ?? '-'}\n` +
        `  Local      : ${s.primary(displayUrl)}\n` +
        netLine +
        clipLine +
        `  Log File   : ${s.secondary(res.status.logPath)}\n` +
        `  Attach TUI : ${s.secondary('npm start  (pilih [1] — keluar TUI tidak mematikan daemon)')}\n` +
        `  Hentikan   : ${s.secondary('npm run daemon -- stop')}\n\n`
    );
    return 0;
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
