import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { SelectPrompt } from '@clack/core';
import * as p from '@clack/prompts';
import type { RelayMode } from '../shared/types.js';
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

export interface LauncherTelemetry {
  port: number;
  serverRunning: boolean;
  networkUrl?: string;
  relayMode?: RelayMode;
  waStatus?: string;
  authLocked?: boolean;
  counts?: {
    sources: number;
    routes: number;
    destinations: number;
    drafts: number;
    delivered24h: number;
  };
}

interface ClackLauncherItem {
  key: string;
  value: LauncherAction;
  label: string;
  desc: string;
  tag: string;
  cmdHint: string;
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
  if (maxW <= 0) return '';
  if (text.length <= maxW) return text;
  return maxW > 1 ? `${text.slice(0, maxW - 1)}…` : text.slice(0, maxW);
}

function buildClackLauncherItems(serverRunning: boolean): ClackLauncherItem[] {
  return [
    {
      key: '1',
      value: 'cli',
      label: LAUNCH_OPTIONS[0].label,
      desc: serverRunning
        ? 'Attach ke server aktif tanpa mematikan proses'
        : 'Dashboard terminal real-time (Smart Attach)',
      tag: serverRunning ? 'ATTACH' : 'TUI',
      cmdHint: 'relayhub tui',
    },
    {
      key: '2',
      value: 'gui',
      label: LAUNCH_OPTIONS[1].label,
      desc: 'Dashboard web True-Black + REST/SSE server',
      tag: 'WEB',
      cmdHint: 'relayhub gui',
    },
    {
      key: '3',
      value: 'both',
      label: LAUNCH_OPTIONS[2].label,
      desc: 'Jalankan Web GUI & terminal TUI bersamaan',
      tag: 'SPLIT',
      cmdHint: 'GUI + TUI',
    },
    {
      key: '4',
      value: 'headless',
      label: LAUNCH_OPTIONS[3].label,
      desc: 'Engine & API tanpa Web GUI (hemat RAM VPS)',
      tag: 'VPS',
      cmdHint: 'server --no-gui',
    },
    {
      key: '5',
      value: 'daemon',
      label: LAUNCH_OPTIONS[4].label,
      desc: 'Jalan permanen — tutup terminal tetap aktif',
      tag: serverRunning ? 'DAEMON' : 'RECOMMENDED',
      cmdHint: 'daemon start',
    },
    {
      key: '6',
      value: 'setup',
      label: 'Setup & Quick Ops Wizard',
      desc: 'Panduan sumber, tujuan, route, broadcast & daemon',
      tag: 'WIZARD',
      cmdHint: 'relayhub setup',
    },
  ];
}

export function renderClackLauncherHeader(opts: {
  color: boolean;
  width?: number;
  telemetry: LauncherTelemetry;
}): string {
  const { color, telemetry } = opts;
  const cols = Math.max(52, opts.width ?? (process.stdout.columns || 88));
  const cardW = Math.min(72, Math.max(48, cols - 6));
  const innerW = cardW - 4;
  const s = ansi(color);

  const rail = s.muted('│');
  const topCap = s.muted('┌');
  const brandFg = (t: string) => (color ? `\x1b[1;38;2;250;250;250m${t}\x1b[0m` : t);
  const accentFg = (t: string) => (color ? `\x1b[1;38;2;52;211;153m${t}\x1b[0m` : t);
  const verPill = color
    ? `\x1b[1;38;2;52;211;153;48;2;16;36;29m v2.3.0 \x1b[0m`
    : '[v2.3.0]';

  const padRow = (left: string, right = ''): string => {
    const leftW = stringDisplayWidth(stripAnsi(left));
    const rightW = stringDisplayWidth(stripAnsi(right));
    if (!right) {
      const trail = Math.max(0, innerW - leftW);
      return `${rail}  ${s.muted('│')} ${left}${' '.repeat(trail)} ${s.muted('│')}`;
    }
    const gap = Math.max(1, innerW - leftW - rightW);
    return `${rail}  ${s.muted('│')} ${left}${' '.repeat(gap)}${right} ${s.muted('│')}`;
  };

  const lines: string[] = [topCap];

  if (cols >= 74) {
    lines.push(`${rail}  ${brandFg('▄▀▀▄ ▄▀▀▀ █    ▄▀▀▄ █  █')}  ${accentFg('█  █ █  █ █▀▀▄')}`);
    lines.push(`${rail}  ${brandFg('█▀▀▄ █▀▀  █    █▀▀█ ▀▄▄█')}  ${accentFg('█▀▀█ █  █ █▀▀▄')}   ${verPill}`);
    lines.push(
      `${rail}  ${brandFg('▀  ▀ ▀▀▀▀ ▀▀▀▀ ▀  ▀ ▄▄▄▀')}  ${accentFg('▀  ▀ ▀▀▀▀ ▀▀▀ ')}   ${s.secondary('Dual-Interface Auto-Post Hub')}`
    );
  } else {
    lines.push(
      `${rail}  ${accentFg('◆')} ${brandFg('RELAYHUB')} ${verPill} ${s.muted('·')} ${s.secondary(fitPlain('Auto-Post Hub', Math.max(12, cols - 28)))}`
    );
  }

  lines.push(rail);

  // Runtime Telemetry Card
  const cardTitle = ' RUNTIME ';
  const topFill = Math.max(2, cardW - 3 - cardTitle.length);
  lines.push(`${rail}  ${s.muted('╭─')}${s.secondary(cardTitle)}${s.muted(`${'─'.repeat(topFill)}╮`)}`);

  if (telemetry.serverRunning) {
    const urlText = `http://localhost:${telemetry.port}`;
    const left1 = `${s.live('● ONLINE')}  ${s.primary(urlText)}`;
    let right1 = '';
    if (telemetry.authLocked) {
      right1 = s.warn('● LOCKED');
    } else if (telemetry.relayMode) {
      const mLabel =
        telemetry.relayMode === 'autopilot'
          ? s.live('● AUTOPILOT')
          : telemetry.relayMode === 'review'
            ? s.warn('● KURASI')
            : s.muted('○ STANDBY');
      const waUp = (telemetry.waStatus ?? '').toUpperCase();
      const waChip =
        waUp === 'CONNECTED'
          ? s.live('WA OK')
          : waUp
            ? s.warn(`WA ${fitPlain(waUp, 10)}`)
            : '';
      right1 = waChip ? `${mLabel} ${s.muted('·')} ${waChip}` : mLabel;
    } else {
      right1 = s.live(`:${telemetry.port}`);
    }
    const right1Fits =
      stringDisplayWidth(stripAnsi(left1)) + stringDisplayWidth(stripAnsi(right1)) + 2 <= innerW;
    lines.push(padRow(left1, right1Fits ? right1 : ''));

    if (telemetry.counts) {
      const c = telemetry.counts;
      const pipeLeft = `${s.muted('◇')} ${s.secondary(`${c.sources} Src · ${c.routes} Rte · ${c.destinations} Dest`)}`;
      const pipeRight = s.muted(`Draft ${c.drafts} · 24h OK ${c.delivered24h}`);
      const fits =
        stringDisplayWidth(stripAnsi(pipeLeft)) + stringDisplayWidth(stripAnsi(pipeRight)) + 2 <= innerW;
      lines.push(padRow(pipeLeft, fits ? pipeRight : ''));
    } else if (telemetry.networkUrl) {
      lines.push(padRow(`${s.muted('◇ LAN')}     ${s.secondary(fitPlain(telemetry.networkUrl, innerW - 10))}`));
    }
  } else {
    const left1 = `${s.muted('○ STANDBY')}  ${s.secondary(`Port :${telemetry.port} siap dijalankan`)}`;
    const right1 = s.muted('READY');
    const fits =
      stringDisplayWidth(stripAnsi(left1)) + stringDisplayWidth(stripAnsi(right1)) + 2 <= innerW;
    lines.push(padRow(left1, fits ? right1 : ''));
    const tip = fitPlain('Pilih [5] Daemon permanen atau [6] Setup Wizard', innerW - 9);
    lines.push(padRow(`${s.live('◇')} ${s.muted('SARAN')}  ${s.secondary(tip)}`));
  }

  lines.push(`${rail}  ${s.muted(`╰${'─'.repeat(cardW - 2)}╯`)}`);
  lines.push(rail);

  return `${lines.join('\n')}\n`;
}

export function renderClackLauncherFrame(opts: {
  selectedIndex: number;
  state: 'initial' | 'active' | 'submit' | 'cancel' | 'error' | 'validating';
  color: boolean;
  width?: number;
  serverRunning?: boolean;
}): string {
  const { selectedIndex, state, color, serverRunning = false } = opts;
  const cols = Math.max(52, opts.width ?? (process.stdout.columns || 88));
  const cardW = Math.min(72, Math.max(48, cols - 6));
  const s = ansi(color);
  const items = buildClackLauncherItems(serverRunning);
  const chosen = items[Math.max(0, Math.min(selectedIndex, items.length - 1))];

  if (state === 'submit') {
    return [
      `${s.live('◇')}  ${s.bold(s.primary('Mode dipilih'))}`,
      `${s.muted('│')}  ${s.live(chosen.label)}  ${s.muted(`· ${chosen.tag}`)}`,
      `${s.muted('│')}`,
    ].join('\n');
  }

  if (state === 'cancel') {
    return [
      `${s.err('■')}  ${s.secondary('Mode operasi')}`,
      `${s.muted('└')}  ${s.muted('Launcher dibatalkan.')}`,
    ].join('\n');
  }

  const rail = s.muted('│');
  const activeBgStart = color ? '\x1b[48;2;18;28;24m' : '';
  const bgReset = color ? '\x1b[0m' : '';
  const activeKeycap = (k: string) =>
    color ? `\x1b[1;38;2;9;9;11;48;2;52;211;153m ${k} \x1b[0m${activeBgStart}` : `[${k}]`;
  const inactiveKeycap = (k: string) =>
    color ? `\x1b[38;2;113;113;122;48;2;24;24;27m ${k} \x1b[0m` : ` ${k} `;
  const activeTagPill = (t: string) =>
    color ? `\x1b[1;38;2;52;211;153;48;2;18;28;24m${t}\x1b[0m${activeBgStart}` : t;

  const lines: string[] = [
    `${s.live('◆')}  ${s.bold(s.primary('Pilih Mode Operasi'))}`,
    rail,
  ];

  items.forEach((item, idx) => {
    const active = idx === selectedIndex;
    const tagPlain = item.tag;
    const maxLabelW = Math.max(16, cardW - 10 - tagPlain.length);
    const labelFit = fitPlain(item.label, maxLabelW);

    if (active) {
      const leftPart = `${s.live('▎')}${activeBgStart} ${activeKeycap(item.key)}  ${
        color ? `\x1b[1;38;2;250;250;250;48;2;18;28;24m${labelFit}\x1b[0m${activeBgStart}` : labelFit
      }`;
      const rightPart = `${activeTagPill(tagPlain)} `;
      const visLeft = stringDisplayWidth(stripAnsi(leftPart));
      const visRight = stringDisplayWidth(stripAnsi(rightPart));
      const gap = Math.max(1, cardW - visLeft - visRight);

      lines.push(`${rail}  ${leftPart}${' '.repeat(gap)}${rightPart}${bgReset}`);

      // Expanded detail row for active selection only (progressive disclosure)
      const cmdSuffix = cardW >= 62 ? `  ${item.cmdHint}` : '';
      const descMax = Math.max(16, cardW - 9 - cmdSuffix.length);
      const descFit = fitPlain(item.desc, descMax);
      const descLeft = `${s.live('▎')}${activeBgStart}      ${
        color ? `\x1b[38;2;161;161;170;48;2;18;28;24m${descFit}\x1b[0m${activeBgStart}` : descFit
      }`;
      const descRight = cmdSuffix
        ? `${color ? `\x1b[38;2;113;113;122;48;2;18;28;24m${item.cmdHint}\x1b[0m${activeBgStart}` : item.cmdHint} `
        : ' ';
      const dVisLeft = stringDisplayWidth(stripAnsi(descLeft));
      const dVisRight = stringDisplayWidth(stripAnsi(descRight));
      const dGap = Math.max(1, cardW - dVisLeft - dVisRight);

      lines.push(`${rail}  ${descLeft}${' '.repeat(dGap)}${descRight}${bgReset}`);
    } else {
      const leftPart = `  ${inactiveKeycap(item.key)}  ${s.secondary(labelFit)}`;
      const rightPart = `${s.muted(tagPlain)} `;
      const visLeft = stringDisplayWidth(stripAnsi(leftPart));
      const visRight = stringDisplayWidth(stripAnsi(rightPart));
      const gap = Math.max(1, cardW - visLeft - visRight);
      lines.push(`${rail}  ${leftPart}${' '.repeat(gap)}${rightPart}`);
    }
  });

  const footerPlain = fitPlain(
    '↑/↓ Navigasi  ·  1-6 Langsung Buka  ·  Enter Jalankan  ·  q Batal',
    cardW
  );
  lines.push(rail);
  lines.push(`${s.muted('└')}  ${s.muted(footerPlain)}`);

  return lines.join('\n');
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
  telemetry?: LauncherTelemetry;
}): Promise<LauncherAction | null> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return 'gui';
  }

  const color = opts?.color ?? true;
  const port = opts?.port ?? envConfig.port;
  const serverRunning = Boolean(opts?.serverRunning);
  const telemetry: LauncherTelemetry = opts?.telemetry ?? { port, serverRunning };
  const items = buildClackLauncherItems(serverRunning);
  const initialValue: LauncherAction = serverRunning ? 'cli' : 'daemon';

  process.stdout.write(
    `\n${renderClackLauncherHeader({
      color,
      width: process.stdout.columns || 88,
      telemetry,
    })}`
  );

  const prompt = new SelectPrompt<ClackLauncherItem>({
    options: items,
    initialValue,
    render() {
      return renderClackLauncherFrame({
        selectedIndex: this.cursor,
        state: this.state,
        color,
        width: process.stdout.columns || 88,
        serverRunning,
      });
    },
  });

  prompt.on('key', (char) => {
    if (!char) return;
    if (char === 'q' || char === 'Q') {
      prompt.state = 'cancel';
      return;
    }
    const quickIdx = items.findIndex((item) => item.key === char);
    if (quickIdx >= 0) {
      prompt.cursor = quickIdx;
      prompt.value = items[quickIdx].value;
      prompt.state = 'submit';
    }
  });

  const selected = await prompt.prompt();
  if (p.isCancel(selected) || !selected) {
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
  const netInfo = pickPrimaryBrowserUrl(port);
  const telemetry: LauncherTelemetry = {
    port,
    serverRunning: false,
    networkUrl: netInfo.endpoint?.url,
  };
  const probeClient = new RelayHubClient({
    baseUrl: `http://127.0.0.1:${port}`,
    token: getStringFlag(parsed.flags, 'token') ?? process.env.RELAYHUB_TOKEN,
    workspaceId: getStringFlag(parsed.flags, 'workspace') ?? process.env.RELAYHUB_WORKSPACE,
  });

  try {
    const health = await probeClient.getHealth(350);
    telemetry.serverRunning = Boolean(health.ok);
    if (telemetry.serverRunning) {
      try {
        const ov = await probeClient.getOverview();
        telemetry.relayMode = ov.relayMode;
        telemetry.waStatus = ov.whatsapp.status;
        telemetry.counts = {
          sources: ov.counts.sources,
          routes: ov.counts.routes,
          destinations: ov.counts.destinations,
          drafts: ov.counts.drafts,
          delivered24h: ov.counts.delivered24h,
        };
      } catch (err) {
        if (err instanceof Error && /401|auth|password/i.test(err.message)) {
          telemetry.authLocked = true;
        }
      }
    }
  } catch {
    telemetry.serverRunning = false;
  }

  const choice = await promptLaunchChoice({
    color: ctx.color,
    port,
    serverRunning: telemetry.serverRunning,
    telemetry,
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
