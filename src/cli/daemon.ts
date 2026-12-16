import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as p from '@clack/prompts';
import { envConfig } from '../server/config.js';
import { getBoolFlag, getIntFlag, getStringFlag, type ParsedArgs } from './args.js';
import { RelayHubClient } from './client.js';
import {
  isPidAlive,
  readRuntimeFile,
  removeRuntimeFile,
  resolveDefaultDataDir,
  resolvePackageRoot,
} from './config.js';
import { ansi, formatKeyValue } from './format.js';
import { copyTextToClipboard, detectLanEndpoints, pickPrimaryBrowserUrl } from './network.js';
import type { CommandContext } from './commands/index.js';
import {
  canUseClackDisplay,
  formatClackIntroTitle,
  withClackSpinner,
} from './clack-ui.js';

export interface DaemonStatus {
  running: boolean;
  pid?: number;
  url?: string;
  lanUrls?: string[];
  primaryUrl?: string;
  mode?: 'embedded' | 'server' | 'gui';
  guiEnabled?: boolean;
  startedAt?: string;
  uptimeSec?: number;
  logPath: string;
}

export interface DaemonStartResult {
  alreadyRunning: boolean;
  status: DaemonStatus;
}

export interface DaemonStopResult {
  wasRunning: boolean;
  stopped: boolean;
  pid?: number;
  url?: string;
}

export function getDaemonLogPath(dataDir: string): string {
  return path.join(dataDir, 'daemon.log');
}

export function readDaemonLogs(dataDir: string, maxLines = 50): string {
  const logPath = getDaemonLogPath(dataDir);
  if (!fs.existsSync(logPath)) return '';
  const raw = fs.readFileSync(logPath, 'utf8');
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  const limit = Math.max(1, maxLines);
  return lines.slice(-limit).join('\n');
}

export async function getDaemonStatus(dataDirOverride?: string): Promise<DaemonStatus> {
  const dataDir = resolveDefaultDataDir(dataDirOverride);
  const logPath = getDaemonLogPath(dataDir);
  const record = readRuntimeFile(dataDir);
  if (!record) {
    return { running: false, logPath };
  }

  if (!isPidAlive(record.pid)) {
    removeRuntimeFile(dataDir, record.pid);
    return { running: false, logPath };
  }

  let healthy = false;
  try {
    const health = await new RelayHubClient({ baseUrl: record.url }).getHealth(1000);
    healthy = Boolean(health.ok);
  } catch {
    healthy = false;
  }

  if (!healthy) {
    return { running: false, logPath };
  }

  const startedMs = Date.parse(record.startedAt);
  const uptimeSec = Number.isFinite(startedMs)
    ? Math.max(0, Math.floor((Date.now() - startedMs) / 1000))
    : undefined;
  let parsedPort = envConfig.port;
  try {
    const u = new URL(record.url);
    if (u.port) parsedPort = Number(u.port);
  } catch {
    // ignore
  }
  const lanUrls = detectLanEndpoints(parsedPort).map((ep) => ep.url);
  const primaryUrl = lanUrls[0] ?? record.url.replace('127.0.0.1', 'localhost');

  return {
    running: true,
    pid: record.pid,
    url: record.url,
    lanUrls,
    primaryUrl,
    mode: record.mode,
    guiEnabled: record.guiEnabled,
    startedAt: record.startedAt,
    uptimeSec,
    logPath,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function startDaemon(opts?: {
  port?: number;
  dataDir?: string;
  serveGui?: boolean;
  waitTimeoutMs?: number;
}): Promise<DaemonStartResult> {
  const dataDir = resolveDefaultDataDir(opts?.dataDir);
  const port = opts?.port ?? envConfig.port;
  const serveGui = opts?.serveGui ?? true;
  const waitTimeoutMs = opts?.waitTimeoutMs ?? 12000;

  const existing = await getDaemonStatus(dataDir);
  if (existing.running) {
    return { alreadyRunning: true, status: existing };
  }

  // Guard against another RelayHub instance already occupying the port
  try {
    const portHealth = await new RelayHubClient({ baseUrl: `http://127.0.0.1:${port}` }).getHealth(500);
    if (portHealth.ok) {
      throw new Error(
        `Port ${port} sudah dipakai oleh server RelayHub lain. Hentikan proses tersebut dulu atau gunakan --port <lain>.`
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('sudah dipakai')) {
      throw err;
    }
  }

  const cliEntry = path.join(resolvePackageRoot(), 'dist', 'cli', 'index.js');
  if (!fs.existsSync(cliEntry)) {
    throw new Error('Build dist/cli/index.js tidak ditemukan. Jalankan "npm run build" terlebih dahulu.');
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const logPath = getDaemonLogPath(dataDir);
  const logFd = fs.openSync(logPath, 'a');
  try {
    fs.writeSync(
      logFd,
      `\n[${new Date().toISOString()}] Starting RelayHub daemon (port=${port}, gui=${serveGui ? 'on' : 'off'})\n`
    );
  } catch {
    // ignore log header failure
  }

  const args = [
    '--no-warnings=ExperimentalWarning',
    cliEntry,
    'server',
    '--port',
    String(port),
    '--data-dir',
    dataDir,
    '--no-copy',
    ...(serveGui ? [] : ['--no-gui']),
  ];

  const child = spawn(process.execPath, args, {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
    },
  });
  child.unref();
  fs.closeSync(logFd);

  const pid = child.pid;
  if (!pid) {
    throw new Error('Gagal menjalankan proses background daemon RelayHub.');
  }

  const deadline = Date.now() + waitTimeoutMs;
  const baseUrl = `http://127.0.0.1:${port}`;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) {
      const tail = readDaemonLogs(dataDir, 12);
      throw new Error(
        `Proses daemon berhenti sebelum siap.${tail ? `\nLog terakhir:\n${tail}` : ''}`
      );
    }
    try {
      const health = await new RelayHubClient({ baseUrl }).getHealth(400);
      if (health.ok) {
        const status = await getDaemonStatus(dataDir);
        if (status.running) {
          return { alreadyRunning: false, status };
        }
        return {
          alreadyRunning: false,
          status: {
            running: true,
            pid,
            url: baseUrl,
            mode: serveGui ? 'gui' : 'server',
            guiEnabled: serveGui,
            startedAt: new Date().toISOString(),
            uptimeSec: 0,
            logPath,
          },
        };
      }
    } catch {
      // still booting
    }
    await sleep(200);
  }

  throw new Error(
    `Daemon tidak merespons di ${baseUrl} dalam ${Math.round(waitTimeoutMs / 1000)} detik. Cek log: ${logPath}`
  );
}

export async function stopDaemon(opts?: {
  dataDir?: string;
  timeoutMs?: number;
}): Promise<DaemonStopResult> {
  const dataDir = resolveDefaultDataDir(opts?.dataDir);
  const timeoutMs = opts?.timeoutMs ?? 6000;
  const record = readRuntimeFile(dataDir);

  if (!record) {
    return { wasRunning: false, stopped: false };
  }

  if (!isPidAlive(record.pid)) {
    removeRuntimeFile(dataDir, record.pid);
    return { wasRunning: false, stopped: false, pid: record.pid, url: record.url };
  }

  try {
    process.kill(record.pid, 'SIGTERM');
  } catch {
    // fallback below if still alive
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(record.pid)) {
      removeRuntimeFile(dataDir, record.pid);
      return { wasRunning: true, stopped: true, pid: record.pid, url: record.url };
    }
    await sleep(150);
  }

  // Force kill if graceful shutdown timed out
  try {
    process.kill(record.pid, 'SIGKILL');
  } catch {
    // ignore
  }
  await sleep(250);
  const alive = isPidAlive(record.pid);
  if (!alive) {
    removeRuntimeFile(dataDir, record.pid);
  }
  return { wasRunning: true, stopped: !alive, pid: record.pid, url: record.url };
}

function formatUptime(sec?: number): string {
  if (sec === undefined) return '-';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export async function runDaemonCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'status';
  const dataDir = resolveDefaultDataDir(getStringFlag(parsed.flags, 'data-dir'));
  const port = getIntFlag(parsed.flags, 'port') ?? envConfig.port;
  const serveGui = !getBoolFlag(parsed.flags, 'no-gui');
  const s = ansi(ctx.color);
  const useClack = canUseClackDisplay(ctx);

  if (action === 'status') {
    const status = await getDaemonStatus(dataDir);
    if (ctx.json) {
      ctx.printJson(status);
      return status.running ? 0 : 1;
    }
    if (!status.running) {
      if (useClack) {
        p.intro(formatClackIntroTitle(ctx.color, 'Daemon Status'));
        p.log.warn(`Daemon saat ini ${s.muted('○ STOPPED')}`);
        p.note(
          [
            `Mulai   : ${s.primary('relayhub daemon start')}`,
            ...(fs.existsSync(status.logPath) ? [`Cek log : ${s.secondary('relayhub daemon logs')}`] : []),
          ].join('\n'),
          'Langkah Berikutnya'
        );
        p.outro('Daemon tidak aktif.');
        return 0;
      }
      ctx.io.stdout(`${s.bold('RELAYHUB DAEMON')}  ${s.muted('○ STOPPED')}\n`);
      ctx.io.stdout(`${s.muted('Jalankan:')} npm run daemon -- start\n`);
      if (fs.existsSync(status.logPath)) {
        ctx.io.stdout(`${s.muted('Cek log :')} npm run daemon -- logs\n`);
      }
      return 0;
    }
    const displayUrl = status.url?.replace('127.0.0.1', 'localhost') ?? `http://localhost:${port}`;
    const rows: Array<[string, string]> = [
      ['Status', s.live('● RUNNING')],
      ['PID', String(status.pid)],
      ['Local', s.primary(displayUrl)],
    ];
    if (status.lanUrls && status.lanUrls.length > 0) {
      rows.push(['Network', s.live(status.lanUrls[0])]);
    }
    rows.push(
      ['Mode', status.guiEnabled ? 'Web GUI + Engine' : 'Headless Engine'],
      ['Uptime', formatUptime(status.uptimeSec)],
      ['Log File', s.secondary(status.logPath)]
    );
    if (useClack) {
      p.intro(formatClackIntroTitle(ctx.color, 'Daemon Status'));
      p.note(formatKeyValue(rows, { color: ctx.color }), 'Background Daemon');
      p.outro(`Attach TUI: ${s.bold('relayhub')} · Hentikan: ${s.secondary('relayhub daemon stop')}`);
      return 0;
    }
    ctx.io.stdout(
      `${s.bold('RELAYHUB DAEMON')}  ${s.live('● RUNNING')}\n` +
        `${formatKeyValue(rows.slice(1), { color: ctx.color })}\n`
    );
    return 0;
  }

  if (action === 'start') {
    if (useClack) {
      p.intro(formatClackIntroTitle(ctx.color, 'Start Daemon'));
    }
    const res = await withClackSpinner(
      useClack,
      `Menyalakan RelayHub daemon di :${port}...`,
      (r) =>
        r.alreadyRunning
          ? `Daemon sudah berjalan (PID ${r.status.pid ?? '-'})`
          : `Daemon aktif di background (PID ${r.status.pid ?? '-'})`,
      () => startDaemon({ port, dataDir, serveGui })
    );
    if (ctx.json) {
      ctx.printJson(res);
      return 0;
    }
    const displayUrl = res.status.url?.replace('127.0.0.1', 'localhost') ?? `http://localhost:${port}`;
    const netInfo = pickPrimaryBrowserUrl(port);
    const clip =
      res.status.guiEnabled && !getBoolFlag(parsed.flags, 'no-copy')
        ? copyTextToClipboard(netInfo.url, { isTty: ctx.io.isTty, writeStdout: ctx.io.stdout })
        : { copied: false, method: null };
    const badge = res.alreadyRunning ? s.warn('● ALREADY RUNNING') : s.live('● STARTED');
    const rows: Array<[string, string]> = [
      ['PID', String(res.status.pid ?? '-')],
      ['Local', s.primary(displayUrl)],
    ];
    if (netInfo.allEndpoints.length > 0) {
      netInfo.allEndpoints.slice(0, 3).forEach((ep, idx) => {
        const tag = ep.kind === 'tailscale' ? 'Tailscale' : ep.kind === 'wifi' ? 'Wi-Fi' : ep.interfaceName;
        rows.push([
          idx === 0 ? 'Network' : 'Network (alt)',
          `${s.live(ep.url)} ${s.muted(`(${tag})`)}`,
        ]);
      });
    }
    if (clip.copied) {
      rows.push([
        'Clipboard',
        `${s.live('● Otomatis disalin')} ${s.secondary(`${netInfo.url} — tinggal paste di browser`)}`,
      ]);
    }
    rows.push(
      ['Mode', res.status.guiEnabled ? 'Web GUI + Engine' : 'Headless Engine'],
      ['Log File', s.secondary(res.status.logPath)],
      ['Attach TUI', s.secondary('relayhub  (atau npm start)')],
      ['Hentikan', s.secondary('relayhub daemon stop')]
    );
    if (useClack) {
      p.note(formatKeyValue([['Status', badge], ...rows], { color: ctx.color }), 'RelayHub Daemon');
      p.outro(`Dashboard siap di ${s.primary(displayUrl)}`);
      return 0;
    }
    ctx.io.stdout(
      `\n${s.bold('RELAYHUB DAEMON')}  ${badge}\n` +
        `${formatKeyValue(rows, { color: ctx.color })}\n`
    );
    return 0;
  }

  if (action === 'stop') {
    if (useClack) {
      p.intro(formatClackIntroTitle(ctx.color, 'Stop Daemon'));
    }
    const res = await withClackSpinner(
      useClack,
      'Menghentikan RelayHub daemon...',
      (r) =>
        !r.wasRunning
          ? 'Daemon tidak sedang berjalan.'
          : r.stopped
            ? `Daemon PID ${r.pid} dihentikan.`
            : `Gagal menghentikan PID ${r.pid}.`,
      () => stopDaemon({ dataDir })
    );
    if (ctx.json) {
      ctx.printJson(res);
      return 0;
    }
    if (useClack) {
      if (!res.wasRunning) {
        p.outro('Tidak ada proses daemon yang aktif.');
        return 0;
      }
      if (res.stopped) {
        p.outro(`Daemon berhenti bersih (PID ${res.pid}).`);
        return 0;
      }
      p.log.error(`Gagal menghentikan daemon PID ${res.pid}.`);
      return 1;
    }
    if (!res.wasRunning) {
      ctx.io.stdout(`${s.muted('Daemon RelayHub tidak sedang berjalan.')}\n`);
      return 0;
    }
    if (res.stopped) {
      ctx.io.stdout(`${s.live('●')} Daemon RelayHub dihentikan ${s.muted(`(PID ${res.pid})`)}.\n`);
      return 0;
    }
    ctx.io.stderr(`Gagal menghentikan daemon PID ${res.pid}.\n`);
    return 1;
  }

  if (action === 'restart') {
    if (useClack) {
      p.intro(formatClackIntroTitle(ctx.color, 'Restart Daemon'));
    }
    await withClackSpinner(
      useClack,
      'Menghentikan daemon lama...',
      'Daemon lama dihentikan.',
      () => stopDaemon({ dataDir })
    );
    const res = await withClackSpinner(
      useClack,
      `Menyalakan ulang daemon di :${port}...`,
      (r) => `Daemon aktif kembali (PID ${r.status.pid ?? '-'}).`,
      () => startDaemon({ port, dataDir, serveGui })
    );
    if (ctx.json) {
      ctx.printJson({ restarted: true, ...res });
      return 0;
    }
    const displayUrl = res.status.url?.replace('127.0.0.1', 'localhost') ?? `http://localhost:${port}`;
    const netInfo = pickPrimaryBrowserUrl(port);
    const clip =
      res.status.guiEnabled && !getBoolFlag(parsed.flags, 'no-copy')
        ? copyTextToClipboard(netInfo.url, { isTty: ctx.io.isTty, writeStdout: ctx.io.stdout })
        : { copied: false, method: null };
    if (useClack) {
      const rows: Array<[string, string]> = [
        ['PID', String(res.status.pid ?? '-')],
        ['Local', s.primary(displayUrl)],
        ...(netInfo.endpoint ? [['Network', s.live(netInfo.endpoint.url)] as [string, string]] : []),
        ...(clip.copied ? [['Clipboard', `${s.live('● Disalin')} ${s.secondary(netInfo.url)}`] as [string, string]] : []),
      ];
      p.note(formatKeyValue(rows, { color: ctx.color }), 'Daemon Restarted');
      p.outro(`Dashboard siap di ${s.primary(displayUrl)}`);
      return 0;
    }
    const netNote = netInfo.endpoint ? ` · Network ${netInfo.endpoint.url}` : '';
    const clipNote = clip.copied ? ' · URL disalin ke clipboard' : '';
    ctx.io.stdout(
      `${s.live('●')} Daemon RelayHub di-restart ${s.muted(`(PID ${res.status.pid}, ${displayUrl}${netNote}${clipNote})`)}.\n`
    );
    return 0;
  }

  if (action === 'logs') {
    const lines = getIntFlag(parsed.flags, 'lines') ?? getIntFlag(parsed.flags, 'n') ?? 50;
    const text = readDaemonLogs(dataDir, lines);
    if (ctx.json) {
      ctx.printJson({ logPath: getDaemonLogPath(dataDir), lines: text ? text.split('\n') : [] });
      return 0;
    }
    if (!text) {
      ctx.io.stdout(`${s.muted(`Belum ada log daemon di ${getDaemonLogPath(dataDir)}`)}\n`);
      return 0;
    }
    ctx.io.stdout(`${text}\n`);
    return 0;
  }

  ctx.io.stderr(`Subcommand daemon tidak dikenal: "${action}". Gunakan: start | stop | restart | status | logs\n`);
  return 2;
}
