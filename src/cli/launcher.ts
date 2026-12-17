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
  ClackCancelError,
  formatClackIntroTitle,
  withClackSpinner,
} from './clack-ui.js';
import { runSetupWizard } from './clack-wizard.js';
import { runInteractivePhoneLookup } from './commands/phone-lookup.js';

export type LaunchChoice = 'cli' | 'gui' | 'both' | 'headless' | 'daemon';
export type LauncherAction = LaunchChoice | 'setup' | 'lookup' | 'advanced';

export interface LaunchOption {
  key: string;
  id: LaunchChoice;
  label: string;
  desc: string;
}

export interface LauncherTelemetry {
  port: number;
  serverRunning: boolean;
  workspace?: string;
  networkUrl?: string;
  relayMode?: RelayMode;
  waStatus?: string;
  waPhone?: string;
  xConfigured?: boolean;
  authLocked?: boolean;
  counts?: {
    sources: number;
    activeSources?: number;
    routes: number;
    destinations: number;
    drafts: number;
    pending?: number;
    failed?: number;
    delivered24h: number;
  };
}

type AccentTone = 'emerald' | 'cyan' | 'amber' | 'violet' | 'rose';

interface ClackLauncherItem {
  key: string;
  value: LauncherAction;
  glyph: string;
  accent: AccentTone;
  label: string;
  desc: string;
  detailLine1: string;
  detailLine2: string;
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

const ACCENT_RGB: Record<AccentTone, { fg: string; bg: string; softBg: string }> = {
  emerald: { fg: '52;211;153', bg: '52;211;153', softBg: '15;30;25' },
  cyan: { fg: '56;189;248', bg: '56;189;248', softBg: '14;27;36' },
  amber: { fg: '251;191;36', bg: '251;191;36', softBg: '34;27;14' },
  violet: { fg: '167;139;250', bg: '167;139;250', softBg: '26;20;38' },
  rose: { fg: '244;114;182', bg: '244;114;182', softBg: '34;18;28' },
};

function toneFg(tone: AccentTone, text: string, color: boolean, bold = false): string {
  if (!color) return text;
  const rgb = ACCENT_RGB[tone].fg;
  return `\x1b[${bold ? '1;' : ''}38;2;${rgb}m${text}\x1b[0m`;
}

function miniBar(value: number, max: number, width: number, tone: AccentTone, color: boolean): string {
  const safeMax = Math.max(1, max);
  const filled = value <= 0 ? 0 : Math.max(1, Math.min(width, Math.round((value / safeMax) * width)));
  const empty = Math.max(0, width - filled);
  const filledStr = '█'.repeat(filled);
  const emptyStr = '░'.repeat(empty);
  if (!color) return `${filledStr}${emptyStr}`;
  return `${toneFg(tone, filledStr, true)}\x1b[38;2;63;63;70m${emptyStr}\x1b[0m`;
}

function padCell(styled: string, targetW: number): string {
  const vis = stringDisplayWidth(stripAnsi(styled));
  if (vis >= targetW) return styled;
  return `${styled}${' '.repeat(targetW - vis)}`;
}

function splitCell(left: string, right: string, targetW: number): string {
  const lw = stringDisplayWidth(stripAnsi(left));
  const rw = stringDisplayWidth(stripAnsi(right));
  if (!right) return padCell(left, targetW);
  if (lw + rw + 1 > targetW) return padCell(left, targetW);
  return `${left}${' '.repeat(targetW - lw - rw)}${right}`;
}

function buildClackLauncherItems(serverRunning: boolean): ClackLauncherItem[] {
  return [
    {
      key: '1',
      value: 'daemon',
      glyph: '◈',
      accent: 'emerald',
      label: 'Web Dashboard',
      desc: serverRunning
        ? 'URL lokal/LAN, salin link atau restart'
        : 'Jalan permanen di background + Web GUI',
      detailLine1: serverRunning
        ? 'Server aktif di background · salin URL & buka'
        : 'Web GUI + Engine permanen (tutup terminal aman)',
      detailLine2: 'CLI: relayhub daemon start | status | logs',
      tag: serverRunning ? 'ONLINE' : 'RECOMMENDED',
      cmdHint: 'daemon start',
    },
    {
      key: '2',
      value: 'cli',
      glyph: '▣',
      accent: 'cyan',
      label: 'Terminal Ops Console',
      desc: serverRunning
        ? 'Split TUI real-time · Smart Attach'
        : 'Dashboard terminal interaktif penuh',
      detailLine1: 'Pantau Queue, Sources, Routes & Live SSE di CLI',
      detailLine2: 'CLI: relayhub tui · 1-8 pindah tab · ^K palette',
      tag: serverRunning ? 'ATTACH' : 'TUI',
      cmdHint: 'relayhub tui',
    },
    {
      key: '3',
      value: 'setup',
      glyph: '✦',
      accent: 'amber',
      label: 'Setup & Quick Ops',
      desc: 'Wizard Clack source, dest & broadcast',
      detailLine1: 'Panduan interaktif source, tujuan & broadcast',
      detailLine2: 'CLI: relayhub setup · validasi otomatis inline',
      tag: 'WIZARD',
      cmdHint: 'relayhub setup',
    },
    {
      key: '4',
      value: 'lookup',
      glyph: '◎',
      accent: 'violet',
      label: 'Cek Nomor',
      desc: 'Cek WA, bisnis, operator & tag kontak',
      detailLine1: 'Cek WA, PP/Bio, WA Business, operator & tag',
      detailLine2: 'CLI: relayhub lookup 0812... | tag | history',
      tag: 'GETCONTACT',
      cmdHint: 'relayhub lookup',
    },
    {
      key: '5',
      value: 'advanced',
      glyph: '❖',
      accent: 'rose',
      label: 'Mode Server Lanjutan',
      desc: 'Foreground GUI · GUI+TUI · VPS · Stop',
      detailLine1: 'Foreground GUI, Split GUI+TUI & Headless VPS',
      detailLine2: 'CLI: relayhub gui | server --no-gui | stop',
      tag: 'SERVER',
      cmdHint: 'server / stop',
    },
  ];
}

export function renderClackLauncherHeader(opts: {
  color: boolean;
  width?: number;
  telemetry: LauncherTelemetry;
}): string {
  const { color, telemetry } = opts;
  const cols = Math.max(52, opts.width ?? (process.stdout.columns || 100));
  const contentW = Math.min(96, Math.max(48, cols - 4));
  const indent = '  ';
  const s = ansi(color);

  const brandName = color ? '\x1b[1;38;2;250;250;250mRELAYHUB\x1b[0m' : 'RELAYHUB';
  const verPill = color
    ? '\x1b[1;38;2;52;211;153;48;2;15;30;25m v2.3.0 \x1b[0m'
    : 'v2.3.0';

  const statusParts: string[] = [];
  if (telemetry.serverRunning) {
    statusParts.push(s.live('● ONLINE'));
    statusParts.push(s.primary(`localhost:${telemetry.port}`));
    if (telemetry.relayMode) {
      statusParts.push(
        telemetry.relayMode === 'autopilot'
          ? s.live('AUTOPILOT')
          : telemetry.relayMode === 'review'
            ? s.warn('KURASI')
            : s.muted('STANDBY')
      );
    }
    if (telemetry.waStatus) {
      statusParts.push(
        telemetry.waStatus.toUpperCase() === 'CONNECTED'
          ? s.live('WA OK')
          : s.warn(`WA ${fitPlain(telemetry.waStatus.toUpperCase(), 8)}`)
      );
    }
    if (telemetry.counts) {
      const c = telemetry.counts;
      statusParts.push(toneFg('cyan', `${c.sources} Src · ${c.routes} Rte · ${c.destinations} Dest`, color));
    }
  } else {
    statusParts.push(s.muted('○ STANDBY'));
    statusParts.push(s.secondary(`Port :${telemetry.port} siap`));
  }

  const sep = s.muted(' · ');
  const kept: string[] = [statusParts[0]];
  for (let i = 1; i < statusParts.length; i++) {
    const cand = [...kept, statusParts[i]].join(sep);
    if (stringDisplayWidth(stripAnsi(cand)) <= contentW) {
      kept.push(statusParts[i]);
    }
  }

  return [
    `${indent}${s.live('◆')} ${brandName} ${verPill}`,
    `${indent}${kept.join(sep)}`,
  ].join('\n');
}

export function renderClackLauncherFrame(opts: {
  selectedIndex: number;
  state: 'initial' | 'active' | 'submit' | 'cancel' | 'error' | 'validating';
  color: boolean;
  width?: number;
  serverRunning?: boolean;
  telemetry?: LauncherTelemetry;
}): string {
  const { selectedIndex, state, color, serverRunning = false } = opts;
  const telemetry: LauncherTelemetry = opts.telemetry ?? {
    port: envConfig.port,
    serverRunning,
  };
  const cols = Math.max(54, opts.width ?? (process.stdout.columns || 100));
  const boxW = Math.min(98, Math.max(52, cols - 4));
  const innerW = boxW - 4;
  const indent = '  ';
  const s = ansi(color);
  const items = buildClackLauncherItems(telemetry.serverRunning);
  const chosen = items[Math.max(0, Math.min(selectedIndex, items.length - 1))];

  if (state === 'submit') {
    return [
      `${indent}${toneFg(chosen.accent, chosen.glyph, color, true)}  ${s.bold(s.primary(chosen.label))}  ${s.muted(`· ${chosen.tag}`)}`,
      `${indent}${s.muted(chosen.detailLine1)}`,
    ].join('\n');
  }

  if (state === 'cancel') {
    return `${indent}${s.muted('■ Launcher dibatalkan.')}`;
  }

  const borderFg = (t: string) => (color ? `\x1b[38;2;63;63;70m${t}\x1b[0m` : t);
  const dimRule = (w: number) => (color ? `\x1b[38;2;45;45;52m${'─'.repeat(w)}\x1b[0m` : '─'.repeat(w));

  // Top Header Border with brand + live status pills
  const topLeftRaw = ` ◆ RELAYHUB v2.3.0 `;
  const topLeftStyled = ` ${s.live('◆')} ${s.bold(s.primary('RELAYHUB'))} ${toneFg('emerald', 'v2.3.0', color)} `;

  let topRightStyled = '';
  if (telemetry.serverRunning) {
    const modeChip =
      telemetry.relayMode === 'autopilot'
        ? s.live('AUTOPILOT')
        : telemetry.relayMode === 'review'
          ? s.warn('KURASI')
          : telemetry.relayMode === 'paused'
            ? s.muted('STANDBY')
            : '';
    const waChip =
      telemetry.waStatus?.toUpperCase() === 'CONNECTED'
        ? s.live('WA OK')
        : telemetry.waStatus
          ? s.warn('WA OFF')
          : '';
    const parts = [s.live(`● :${telemetry.port} ONLINE`), modeChip, waChip].filter(Boolean);
    topRightStyled = ` ${parts.join(s.muted(' · '))} `;
  } else {
    topRightStyled = ` ${s.muted(`○ :${telemetry.port} STANDBY`)} `;
  }

  const topLeftW = stringDisplayWidth(stripAnsi(topLeftStyled));
  const topRightW = stringDisplayWidth(stripAnsi(topRightStyled));
  const showTopRight = topLeftW + topRightW + 4 <= boxW - 2;
  const topLine = showTopRight
    ? `${indent}${borderFg('╭─')}${topLeftStyled}${borderFg('─'.repeat(Math.max(1, boxW - 4 - topLeftW - topRightW)))}${topRightStyled}${borderFg('─╮')}`
    : `${indent}${borderFg('╭─')}${topLeftStyled}${borderFg('─'.repeat(Math.max(1, boxW - 3 - topLeftRaw.length)))}${borderFg('╮')}`;

  const wrapBoxLine = (inner: string) =>
    `${indent}${borderFg('│')} ${padCell(inner, innerW)} ${borderFg('│')}`;

  const renderMenuItemLines = (w: number): string[] => {
    const out: string[] = [];
    items.forEach((item, idx) => {
      const active = idx === selectedIndex;
      const rgb = ACCENT_RGB[item.accent];
      const tagPlain = item.tag;
      const labelMax = Math.max(14, w - 10 - tagPlain.length);
      const labelFit = fitPlain(item.label, labelMax);

      if (active) {
        const bg = color ? `\x1b[48;2;${rgb.softBg}m` : '';
        const rst = color ? '\x1b[0m' : '';
        const bar = color ? `\x1b[1;38;2;${rgb.fg};48;2;${rgb.softBg}m▎\x1b[0m${bg}` : '▎';
        const keyPill = color
          ? `\x1b[1;38;2;9;9;11;48;2;${rgb.bg}m ${item.key} \x1b[0m${bg}`
          : `[${item.key}]`;
        const glyph = color ? `\x1b[1;38;2;${rgb.fg};48;2;${rgb.softBg}m${item.glyph}\x1b[0m${bg}` : item.glyph;
        const lbl = color ? `\x1b[1;38;2;250;250;250;48;2;${rgb.softBg}m${labelFit}\x1b[0m${bg}` : labelFit;
        const tag = color ? `\x1b[1;38;2;${rgb.fg};48;2;${rgb.softBg}m${tagPlain}\x1b[0m${bg}` : tagPlain;

        const left1 = `${bar} ${keyPill} ${glyph} ${lbl}`;
        const right1 = `${tag} `;
        const gap1 = Math.max(1, w - stringDisplayWidth(stripAnsi(left1)) - stringDisplayWidth(stripAnsi(right1)));
        out.push(`${bg}${left1}${' '.repeat(gap1)}${right1}${rst}`);

        const descFit = fitPlain(item.desc, Math.max(12, w - 8));
        const descStyled = color
          ? `\x1b[38;2;186;196;204;48;2;${rgb.softBg}m${descFit}\x1b[0m${bg}`
          : descFit;
        const left2 = `${bar}     ${descStyled}`;
        const gap2 = Math.max(0, w - stringDisplayWidth(stripAnsi(left2)));
        out.push(`${bg}${left2}${' '.repeat(gap2)}${rst}`);
      } else {
        const keyDim = color
          ? `\x1b[38;2;113;113;122;48;2;24;24;27m ${item.key} \x1b[0m`
          : ` ${item.key} `;
        const glyph = toneFg(item.accent, item.glyph, color);
        const left = `  ${keyDim} ${glyph} ${s.secondary(labelFit)}`;
        const right = `${s.muted(tagPlain)} `;
        out.push(splitCell(left, right, w));
      }
    });
    return out;
  };

  const renderDetailLines = (w: number): string[] => {
    const header = `${toneFg(chosen.accent, '▸', color, true)} ${toneFg(chosen.accent, `DETAIL · ${chosen.label.toUpperCase()}`, color, true)}`;
    const d1 = s.secondary(fitPlain(chosen.detailLine1, w - 2));
    const d2 = s.muted(fitPlain(chosen.detailLine2, w - 2));
    return [header, `  ${d1}`, `  ${d2}`];
  };

  const renderRightTelemetryLines = (w: number): string[] => {
    const out: string[] = [];
    const kv = (k: string, v: string) => `${s.muted(k.padEnd(9))} ${v}`;

    if (telemetry.serverRunning) {
      out.push(toneFg('cyan', 'LIVE TELEMETRY', color, true));
      out.push(dimRule(w));
      out.push(kv('Server', s.primary(`localhost:${telemetry.port}`)));
      const netClean = telemetry.networkUrl
        ? telemetry.networkUrl.replace(/^https?:\/\//, '')
        : 'lokal saja';
      out.push(kv('Network', toneFg('cyan', fitPlain(netClean, w - 10), color)));

      const waUp = (telemetry.waStatus ?? 'UNKNOWN').toUpperCase();
      const waPhoneCompact = telemetry.waPhone
        ? telemetry.waPhone.length > 9
          ? ` (+${telemetry.waPhone.slice(0, 5)}..${telemetry.waPhone.slice(-3)})`
          : ` (+${telemetry.waPhone})`
        : '';
      const waVal =
        waUp === 'CONNECTED'
          ? s.live(`● CONNECTED${waPhoneCompact}`)
          : telemetry.authLocked
            ? s.warn('● LOCKED')
            : s.warn(`○ ${fitPlain(waUp, w - 12)}`);
      out.push(kv('WhatsApp', waVal));

      const xVal = telemetry.authLocked
        ? s.muted('perlu login')
        : telemetry.xConfigured
          ? s.live('● COOKIE AKTIF')
          : s.warn('○ GUEST MODE');
      out.push(kv('X Auth', xVal));
      out.push('');

      out.push(toneFg('emerald', 'PIPELINE & QUEUE', color, true));
      out.push(dimRule(w));
      const c = telemetry.counts;
      if (c) {
        const barW = Math.max(6, Math.min(10, w - 24));
        const maxPipe = Math.max(1, c.sources, c.routes, c.destinations, 5);
        out.push(
          kv('Sources', `${miniBar(c.sources, maxPipe, barW, 'cyan', color)}  ${s.primary(String(c.sources))} sumber`)
        );
        out.push(
          kv('Routes', `${miniBar(c.routes, maxPipe, barW, 'violet', color)}  ${s.primary(String(c.routes))} rute`)
        );
        out.push(
          kv('Dest', `${miniBar(c.destinations, maxPipe, barW, 'amber', color)}  ${s.primary(String(c.destinations))} tujuan`)
        );
        out.push(
          kv('24h Sent', `${miniBar(c.delivered24h, Math.max(10, c.delivered24h), barW, 'emerald', color)}  ${s.live(String(c.delivered24h))} ok`)
        );
        const failText =
          (c.failed ?? 0) > 0 ? s.err(`${c.failed} Fail`) : s.muted('0 Fail');
        const draftText =
          c.drafts > 0 ? s.warn(`${c.drafts} Draft`) : s.muted('0 Draft');
        out.push(kv('Queue', `${draftText} ${s.muted('·')} ${failText}`));
      } else {
        out.push(s.muted('  Login / unlock untuk melihat'));
        out.push(s.muted('  metrik pipeline live.'));
      }
    } else {
      out.push(toneFg('amber', 'RUNTIME STATUS', color, true));
      out.push(dimRule(w));
      out.push(kv('Engine', s.muted('○ STANDBY')));
      out.push(kv('Port', s.primary(`:${telemetry.port} siap`)));
      const netClean = telemetry.networkUrl
        ? telemetry.networkUrl.replace(/^https?:\/\//, '')
        : '127.0.0.1';
      out.push(kv('LAN IP', toneFg('cyan', fitPlain(netClean, w - 10), color)));
      out.push(kv('Workspace', s.secondary(telemetry.workspace || 'default')));
      out.push('');

      out.push(toneFg('violet', 'QUICK COMMANDS', color, true));
      out.push(dimRule(w));
      out.push(`${toneFg('emerald', '▸', color)} ${s.primary('relayhub daemon start')}`);
      out.push(`${toneFg('cyan', '▸', color)} ${s.primary('relayhub tui')}`);
      out.push(`${toneFg('amber', '▸', color)} ${s.primary('relayhub setup')}`);
      out.push(`${toneFg('violet', '▸', color)} ${s.primary('relayhub lookup <nomor>')}`);
      out.push(`${s.muted('  Tips: tekan 1-5 langsung buka')}`);
    }

    return out;
  };

  const lines: string[] = [topLine, wrapBoxLine('')];
  const useTwoCol = boxW >= 88;

  if (useTwoCol) {
    const leftW = Math.floor((innerW - 3) * 0.56);
    const rightW = innerW - 3 - leftW;

    const leftRows: string[] = [
      toneFg('emerald', 'MODE OPERASI', color, true),
      dimRule(leftW),
      ...renderMenuItemLines(leftW),
      '',
      dimRule(leftW),
      ...renderDetailLines(leftW),
    ];

    const rightRows = renderRightTelemetryLines(rightW);
    const totalRows = Math.max(leftRows.length, rightRows.length);
    const midDiv = borderFg('│');

    for (let i = 0; i < totalRows; i++) {
      const l = padCell(leftRows[i] ?? '', leftW);
      const r = padCell(rightRows[i] ?? '', rightW);
      lines.push(wrapBoxLine(`${l} ${midDiv} ${r}`));
    }
  } else {
    // Compact single-column rich card for narrower terminals (< 88 cols)
    lines.push(wrapBoxLine(toneFg('emerald', 'MODE OPERASI', color, true)));
    lines.push(wrapBoxLine(dimRule(innerW)));
    for (const row of renderMenuItemLines(innerW)) {
      lines.push(wrapBoxLine(row));
    }
    lines.push(wrapBoxLine(''));
    lines.push(wrapBoxLine(dimRule(innerW)));
    for (const row of renderDetailLines(innerW)) {
      lines.push(wrapBoxLine(row));
    }
  }

  lines.push(wrapBoxLine(''));

  const footerText = fitPlain(
    '↑/↓ Navigasi · 1-5 Langsung Buka · Enter Jalankan · q Keluar',
    innerW
  );
  lines.push(`${indent}${borderFg(`├${'─'.repeat(boxW - 2)}┤`)}`);
  lines.push(wrapBoxLine(s.muted(footerText)));
  lines.push(`${indent}${borderFg(`╰${'─'.repeat(boxW - 2)}╯`)}`);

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

function lerpRgb(
  from: [number, number, number],
  to: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(from[0] + (to[0] - from[0]) * t),
    Math.round(from[1] + (to[1] - from[1]) * t),
    Math.round(from[2] + (to[2] - from[2]) * t),
  ];
}

const ANSI_SHADOW_LOGO = [
  '██████╗ ███████╗██╗      █████╗ ██╗   ██╗  ██╗  ██╗██╗   ██╗██████╗ ',
  '██╔══██╗██╔════╝██║     ██╔══██╗╚██╗ ██╔╝  ██║  ██║██║   ██║██╔══██╗',
  '██████╔╝█████╗  ██║     ███████║ ╚████╔╝   ███████║██║   ██║██████╔╝',
  '██╔══██╗██╔══╝  ██║     ██╔══██║  ╚██╔╝    ██╔══██║██║   ██║██╔══██╗',
  '██║  ██║███████╗███████╗██║  ██║   ██║     ██║  ██║╚██████╔╝██████╔╝',
  '╚═╝  ╚═╝╚══════╝╚══════╝╚═╝  ╚═╝   ╚═╝     ╚═╝  ╚═╝ ╚═════╝ ╚═════╝ ',
];

const COMPACT_LOGO = [
  '█▀▀▄ █▀▀▀ █    ▄▀▀▄ █   █   █  █ █  █ █▀▀▄',
  '█▀▄  █▀▀  █    █▄▄█  ▀▄▀    █▀▀█ █  █ █▀▀▄',
  '▀  ▀ ▀▀▀▀ ▀▀▀▀ ▀  ▀   ▀     ▀  ▀ ▀▀▀▀ ▀▀▀ ',
];

function renderShadedGradientLine(text: string, color: boolean): string {
  if (!color) return text;
  const stops: Array<[number, number, number]> = [
    [52, 211, 153], // emerald #34D399
    [56, 189, 248], // sky cyan #38BDF8
    [129, 140, 248], // indigo #818CF8
    [192, 132, 252], // purple #C084FC
  ];
  const chars = Array.from(text);
  const len = Math.max(1, chars.length - 1);
  const shadowChars = new Set(['╔', '╗', '║', '╚', '╝', '═']);

  return (
    chars
      .map((ch, idx) => {
        if (ch === ' ') return ' ';
        const pos = (idx / len) * (stops.length - 1);
        const seg = Math.min(stops.length - 2, Math.floor(pos));
        const localT = pos - seg;
        const [r, g, b] = lerpRgb(stops[seg], stops[seg + 1], localT);
        if (shadowChars.has(ch)) {
          // Subtle deeper shade for 3D shadow edges
          const sr = Math.round(r * 0.44);
          const sg = Math.round(g * 0.44);
          const sb = Math.round(b * 0.48);
          return `\x1b[38;2;${sr};${sg};${sb}m${ch}`;
        }
        return `\x1b[1;38;2;${r};${g};${b}m${ch}`;
      })
      .join('') + '\x1b[0m'
  );
}

function renderGradientText(text: string, color: boolean): string {
  return renderShadedGradientLine(text, color);
}

function chipPill(text: string, tone: AccentTone, color: boolean): string {
  if (!color) return `[${text}]`;
  const rgb = ACCENT_RGB[tone];
  return `\x1b[1;38;2;${rgb.fg};48;2;${rgb.softBg}m ${text} \x1b[0m`;
}

export function renderGradientBanner(color: boolean, width?: number): string {
  const cols = Math.max(52, width ?? (process.stdout.columns || 88));
  const s = ansi(color);
  const verPill = chipPill('v2.3.0', 'emerald', color);
  const tagline = s.secondary('Dual-Interface Auto-Post Hub');
  const subRule = renderShadedGradientLine('━'.repeat(Math.min(68, Math.max(36, cols - 6))), color);

  if (cols >= 74) {
    return [
      '',
      ...ANSI_SHADOW_LOGO.map((ln) => `  ${renderShadedGradientLine(ln, color)}`),
      `  ${verPill}  ${tagline}  ${s.muted('·')}  ${toneFg('cyan', 'CLI / TUI + Web GUI', color)}`,
      `  ${subRule}`,
      '',
      '',
    ].join('\n');
  }

  if (cols >= 52) {
    return [
      '',
      ...COMPACT_LOGO.map((ln) => `  ${renderShadedGradientLine(ln, color)}`),
      `  ${verPill}  ${tagline}`,
      '',
      '',
    ].join('\n');
  }

  return `\n  ${renderGradientText('◆ RELAYHUB', color)} ${s.muted('v2.3.0 · Auto-Post Hub')}\n\n`;
}

export function formatClackStatusSummary(
  telemetry: LauncherTelemetry,
  color: boolean
): { headline: string; noteTitle: string; noteBody: string; details: string[] } {
  const s = ansi(color);
  if (!telemetry.serverRunning) {
    const netText = telemetry.networkUrl
      ? telemetry.networkUrl.replace(/^https?:\/\//, '')
      : 'lokal';
    const pills = [
      chipPill('STANDBY', 'amber', color),
      chipPill(`PORT :${telemetry.port}`, 'cyan', color),
      chipPill(`WS: ${telemetry.workspace || 'default'}`, 'violet', color),
    ].join('  ');
    const body = [
      pills,
      '',
      `${s.muted('Network ')} ${toneFg('cyan', netText, color)}`,
      `${s.muted('Saran   ')} ${s.secondary('Pilih Web Dashboard untuk jalan permanen di background')}`,
    ].join('\n');
    return {
      headline: `Engine standby · Port :${telemetry.port} siap dijalankan`,
      noteTitle: toneFg('amber', 'Runtime Status', color, true),
      noteBody: body,
      details: [body],
    };
  }

  const modeTone: AccentTone =
    telemetry.relayMode === 'autopilot'
      ? 'emerald'
      : telemetry.relayMode === 'review'
        ? 'amber'
        : 'violet';
  const modeText =
    telemetry.relayMode === 'autopilot'
      ? 'AUTOPILOT'
      : telemetry.relayMode === 'review'
        ? 'KURASI'
        : telemetry.relayMode === 'paused'
          ? 'STANDBY'
          : 'ONLINE';

  const waUp = (telemetry.waStatus ?? '').toUpperCase();
  const waPhoneCompact = telemetry.waPhone
    ? telemetry.waPhone.length > 9
      ? ` +${telemetry.waPhone.slice(0, 5)}..${telemetry.waPhone.slice(-3)}`
      : ` +${telemetry.waPhone}`
    : '';
  const waChip =
    waUp === 'CONNECTED'
      ? chipPill(`WA OK${waPhoneCompact}`, 'cyan', color)
      : telemetry.authLocked
        ? chipPill('LOCKED', 'amber', color)
        : chipPill(`WA ${waUp || 'OFF'}`, 'amber', color);

  const xChip = telemetry.authLocked
    ? ''
    : telemetry.xConfigured
      ? chipPill('X COOKIE', 'violet', color)
      : chipPill('X GUEST', 'rose', color);

  const pillsLine = [chipPill(modeText, modeTone, color), waChip, xChip].filter(Boolean).join('  ');
  const bodyLines: string[] = [pillsLine];

  if (telemetry.counts) {
    const c = telemetry.counts;
    const maxP = Math.max(1, c.sources, c.routes, c.destinations, 5);
    bodyLines.push('');
    bodyLines.push(
      `${s.muted('Sources ')} ${miniBar(c.sources, maxP, 8, 'cyan', color)} ${s.primary(String(c.sources).padEnd(3))}  ` +
        `${s.muted('Routes')} ${miniBar(c.routes, maxP, 8, 'violet', color)} ${s.primary(String(c.routes))}`
    );
    bodyLines.push(
      `${s.muted('Dest    ')} ${miniBar(c.destinations, maxP, 8, 'amber', color)} ${s.primary(String(c.destinations).padEnd(3))}  ` +
        `${s.muted('24h OK')} ${miniBar(c.delivered24h, Math.max(10, c.delivered24h), 8, 'emerald', color)} ${s.live(String(c.delivered24h))}`
    );
    const qParts = [
      c.drafts > 0 ? s.warn(`${c.drafts} Draft`) : s.muted('0 Draft'),
      (c.pending ?? 0) > 0 ? toneFg('cyan', `${c.pending} Pending`, color) : s.muted('0 Pending'),
      (c.failed ?? 0) > 0 ? s.err(`${c.failed} Fail`) : s.muted('0 Fail'),
    ];
    const netClean = telemetry.networkUrl
      ? `  ${s.muted('·')}  ${s.muted('LAN')} ${toneFg('cyan', telemetry.networkUrl.replace(/^https?:\/\//, ''), color)}`
      : '';
    bodyLines.push(`${s.muted('Queue   ')} ${qParts.join(s.muted(' · '))}${netClean}`);
  } else if (telemetry.authLocked) {
    bodyLines.push('');
    bodyLines.push(s.muted('Password dashboard aktif — otomatis diminta saat buka Cek Nomor / Setup.'));
    if (telemetry.networkUrl) {
      bodyLines.push(`${s.muted('LAN')}  ${toneFg('cyan', telemetry.networkUrl.replace(/^https?:\/\//, ''), color)}`);
    }
  } else if (telemetry.networkUrl) {
    bodyLines.push('');
    bodyLines.push(`${s.muted('LAN')}  ${toneFg('cyan', telemetry.networkUrl.replace(/^https?:\/\//, ''), color)}`);
  }

  const body = bodyLines.join('\n');
  return {
    headline: `Server aktif · ${s.primary(`http://localhost:${telemetry.port}`)}`,
    noteTitle: toneFg('emerald', 'Live Telemetry', color, true),
    noteBody: body,
    details: [body],
  };
}

export function renderClackSelectRail(opts: {
  items: ClackLauncherItem[];
  selectedIndex: number;
  state: 'initial' | 'active' | 'submit' | 'cancel' | 'error' | 'validating';
  color: boolean;
  width?: number;
}): string {
  const { items, selectedIndex, state, color } = opts;
  const cols = Math.max(52, opts.width ?? (process.stdout.columns || 88));
  const rowW = Math.min(72, Math.max(46, cols - 6));
  const s = ansi(color);
  const chosen = items[Math.max(0, Math.min(selectedIndex, items.length - 1))];

  const grayBar = color ? '\x1b[38;2;82;82;91m│\x1b[0m' : '│';
  const cyanBar = color ? '\x1b[38;2;56;189;248m│\x1b[0m' : '│';
  const cyanEnd = color ? '\x1b[38;2;56;189;248m└\x1b[0m' : '└';

  if (state === 'submit') {
    return [
      grayBar,
      `${s.live('◇')}  ${s.bold(s.primary('Mode dipilih'))}`,
      `${grayBar}  ${toneFg(chosen.accent, chosen.label, color, true)}  ${s.muted(`· ${chosen.tag}`)}`,
      grayBar,
    ].join('\n');
  }

  if (state === 'cancel') {
    return [
      grayBar,
      `${s.err('■')}  ${s.secondary('Mau jalankan apa?')}`,
      `${color ? '\x1b[38;2;82;82;91m└\x1b[0m' : '└'}  ${s.muted('Dibatalkan.')}`,
    ].join('\n');
  }

  const lines: string[] = [
    grayBar,
    `${toneFg('cyan', '◆', color, true)}  ${s.bold(s.primary('Mau jalankan apa?'))}`,
  ];

  items.forEach((item, idx) => {
    const active = idx === selectedIndex;
    const rgb = ACCENT_RGB[item.accent];
    const tagPlain = item.tag;
    const labelMax = Math.max(16, rowW - 10 - tagPlain.length);
    const labelFit = fitPlain(item.label, labelMax);

    if (active) {
      const bg = color ? `\x1b[48;2;${rgb.softBg}m` : '';
      const rst = color ? '\x1b[0m' : '';
      const dot = color ? `\x1b[1;38;2;${rgb.fg};48;2;${rgb.softBg}m●\x1b[0m${bg}` : '●';
      const key = color ? `\x1b[1;38;2;${rgb.fg};48;2;${rgb.softBg}m${item.key}\x1b[0m${bg}` : item.key;
      const lbl = color ? `\x1b[1;38;2;250;250;250;48;2;${rgb.softBg}m${labelFit}\x1b[0m${bg}` : labelFit;
      const tag = color ? `\x1b[1;38;2;${rgb.fg};48;2;${rgb.softBg}m${tagPlain}\x1b[0m${bg}` : tagPlain;
      const left1 = ` ${dot} ${key}  ${lbl}`;
      const right1 = `${tag} `;
      const gap1 = Math.max(1, rowW - stringDisplayWidth(stripAnsi(left1)) - stringDisplayWidth(stripAnsi(right1)));
      lines.push(`${cyanBar}  ${bg}${left1}${' '.repeat(gap1)}${right1}${rst}`);

      const descFit = fitPlain(item.desc, Math.max(14, rowW - 8));
      const descStyled = color
        ? `\x1b[38;2;186;196;204;48;2;${rgb.softBg}m${descFit}\x1b[0m${bg}`
        : descFit;
      const left2 = `      ${descStyled}`;
      const gap2 = Math.max(0, rowW - stringDisplayWidth(stripAnsi(left2)));
      lines.push(`${cyanBar}  ${bg}${left2}${' '.repeat(gap2)}${rst}`);
    } else {
      const dot = color ? '\x1b[38;2;82;82;91m○\x1b[0m' : '○';
      const key = s.muted(item.key);
      const lbl = color ? `\x1b[38;2;161;161;170m${labelFit}\x1b[0m` : labelFit;
      const tag = color ? `\x1b[38;2;82;82;91m${tagPlain}\x1b[0m` : tagPlain;
      const left = ` ${dot} ${key}  ${lbl}`;
      const right = `${tag} `;
      const gap = Math.max(1, rowW - stringDisplayWidth(stripAnsi(left)) - stringDisplayWidth(stripAnsi(right)));
      lines.push(`${cyanBar}  ${left}${' '.repeat(gap)}${right}`);
    }
  });

  const footer = fitPlain('↑/↓ navigasi · 1-5 pilih cepat · Enter jalankan · q batal', rowW);
  lines.push(`${cyanEnd}  ${s.muted(footer)}`);

  return lines.join('\n');
}

export async function promptLaunchChoice(opts?: {
  color?: boolean;
  port?: number;
  serverRunning?: boolean;
  telemetry?: LauncherTelemetry;
  alreadyFramed?: boolean;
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

  if (!opts?.alreadyFramed) {
    process.stdout.write(renderGradientBanner(color, process.stdout.columns || 88));
    p.intro(formatClackIntroTitle(color));
    const summary = formatClackStatusSummary(telemetry, color);
    p.log.step(summary.headline);
    p.box(summary.noteBody, ` ${summary.noteTitle} `, {
      rounded: true,
      contentPadding: 2,
      withGuide: true,
      formatBorder: (t) => (color ? `\x1b[38;2;45;110;96m${t}\x1b[0m` : t),
    });
  }

  const prompt = new SelectPrompt<ClackLauncherItem>({
    options: items,
    initialValue,
    render() {
      return renderClackSelectRail({
        items,
        selectedIndex: this.cursor,
        state: this.state,
        color,
        width: process.stdout.columns || 88,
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
    workspace: getStringFlag(parsed.flags, 'workspace') ?? process.env.RELAYHUB_WORKSPACE ?? 'default',
    networkUrl: netInfo.endpoint?.url,
  };
  const probeClient = new RelayHubClient({
    baseUrl: `http://127.0.0.1:${port}`,
    token: getStringFlag(parsed.flags, 'token') ?? process.env.RELAYHUB_TOKEN,
    workspaceId: telemetry.workspace,
  });

  const interactiveBoot = Boolean(!ctx.json && ctx.io.isTty && process.stdin.isTTY && process.stdout.isTTY);
  const spin = interactiveBoot ? p.spinner() : null;
  if (interactiveBoot) {
    process.stdout.write(renderGradientBanner(ctx.color, process.stdout.columns || 88));
    p.intro(formatClackIntroTitle(ctx.color));
    spin?.start(`Memeriksa engine di port :${port}...`);
  }

  const probeStart = Date.now();
  try {
    const health = await probeClient.getHealth(400);
    telemetry.serverRunning = Boolean(health.ok);
    if (telemetry.serverRunning) {
      try {
        const ov = await probeClient.getOverview();
        telemetry.relayMode = ov.relayMode;
        telemetry.waStatus = ov.whatsapp.status;
        telemetry.waPhone = ov.whatsapp.phone;
        telemetry.xConfigured = ov.xAuth.configured;
        telemetry.counts = {
          sources: ov.counts.sources,
          activeSources: ov.counts.activeSources,
          routes: ov.counts.routes,
          destinations: ov.counts.destinations,
          drafts: ov.counts.drafts,
          pending: ov.counts.pending,
          failed: ov.counts.failed,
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

  if (interactiveBoot && spin) {
    const elapsed = Date.now() - probeStart;
    if (elapsed < 320) {
      await new Promise((r) => setTimeout(r, 320 - elapsed));
    }
    const summary = formatClackStatusSummary(telemetry, ctx.color);
    spin.stop(summary.headline);
    p.box(summary.noteBody, ` ${summary.noteTitle} `, {
      rounded: true,
      contentPadding: 2,
      withGuide: true,
      formatBorder: (t) => (ctx.color ? `\x1b[38;2;45;110;96m${t}\x1b[0m` : t),
    });
  }

  const choice = await promptLaunchChoice({
    color: ctx.color,
    port,
    serverRunning: telemetry.serverRunning,
    telemetry,
    alreadyFramed: interactiveBoot,
  });

  if (!choice) return 0;

  if (choice === 'lookup') {
    const rt = await ctx.openRuntime({ startLoops: false, silentLogs: true });
    try {
      await runInteractivePhoneLookup(rt, ctx.color);
      p.outro('Cek nomor selesai.');
      return 0;
    } catch (err) {
      if (err instanceof ClackCancelError) return 0;
      p.log.error(err instanceof Error ? err.message : String(err));
      return 1;
    } finally {
      await rt.close();
    }
  }

  let resolvedChoice: LauncherAction = choice;
  if (resolvedChoice === 'advanced') {
    const sub = await p.select<'gui' | 'both' | 'headless' | 'restart' | 'stop'>({
      message: 'Pilih mode server lanjutan',
      options: [
        { value: 'gui', label: 'Web GUI Foreground', hint: 'Jalan di terminal ini (Ctrl+C untuk stop)' },
        { value: 'both', label: 'Web GUI + CLI TUI Bersamaan', hint: 'Server Web + Terminal Console dalam 1 proses' },
        { value: 'headless', label: 'Headless Server (API Only)', hint: 'Tanpa Web GUI — hemat RAM untuk VPS' },
        { value: 'restart', label: 'Restart Background Daemon', hint: 'Muat ulang daemon di background' },
        { value: 'stop', label: 'Hentikan Background Daemon', hint: 'Matikan daemon aktif' },
      ],
    });
    if (p.isCancel(sub)) {
      p.cancel('Dibatalkan.');
      return 0;
    }
    if (sub === 'stop' || sub === 'restart') {
      const { runDaemonCommand } = await import('./daemon.js');
      return runDaemonCommand(
        { positionals: ['daemon', sub], flags: parsed.flags },
        ctx
      );
    }
    resolvedChoice = sub;
  }

  if (resolvedChoice === 'setup') {
    return runSetupWizard(parsed, ctx);
  }
  if (resolvedChoice === 'gui') {
    return runServerMode(parsed, ctx, { serveGui: true });
  }
  if (resolvedChoice === 'headless') {
    return runServerMode(parsed, ctx, { serveGui: false });
  }
  if (resolvedChoice === 'daemon') {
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
  if (resolvedChoice === 'both') {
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
