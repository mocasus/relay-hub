import { getBoolFlag, getIntFlag, getStringFlag, parseCliArgs, type ParsedArgs } from '../args.js';
import { RelayHubApiError } from '../client.js';
import { ansi, shouldUseColor } from '../format.js';
import { resolveRuntime, type RuntimeHandle, type RuntimeOptions } from '../runtime.js';
import { runLaunchCommand } from '../launcher.js';
import { runDaemonCommand } from '../daemon.js';
import { runSetupWizard } from '../clack-wizard.js';
import { runPhoneLookupCommand } from './phone-lookup.js';
import {
  runLogsCommand,
  runModeCommand,
  runServerMode,
  runStatusCommand,
  runWorkspaceCommand,
} from './core.js';
import { runDestCommand, runRoutesCommand, runSourcesCommand } from './resources.js';
import {
  runAnalyticsCommand,
  runBackupCommand,
  runBroadcastsCommand,
  runComposeCommand,
  runQueueCommand,
  runSettingsCommand,
  runWaCommand,
} from './ops.js';

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  isTty: boolean;
}

export interface CommandContext {
  io: CliIo;
  json: boolean;
  color: boolean;
  printJson: (data: unknown) => void;
  openRuntime: (extra?: Partial<RuntimeOptions>) => Promise<RuntimeHandle>;
  launchTui?: (runtime: RuntimeHandle) => Promise<void>;
}

const DEFAULT_IO: CliIo = {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  isTty: Boolean(process.stdout.isTTY),
};

export function renderHelpText(color: boolean): string {
  const s = ansi(color);
  return [
    `${s.bold('RELAYHUB')} ${s.muted('v2.3.0')} — Dual-Interface Auto-Post Hub (CLI/TUI & Web GUI)`,
    '',
    `${s.secondary('USAGE')}`,
    '  relayhub                        Buka Split Ops Console TUI (Smart Attach / Embedded)',
    '  relayhub launch                 Buka menu interaktif pilih mode (Clack Prompt)',
    '  relayhub setup                  Jalankan Setup & Quick Ops Wizard interaktif (Clack)',
    '  relayhub tui                    Buka Split Ops Console TUI',
    '  relayhub gui [--port N] [--open] Jalankan Web GUI + API server',
    '  relayhub server [--no-gui]      Jalankan server foreground (headless dengan --no-gui)',
    '  relayhub daemon start|stop|restart|status|logs  Kelola background daemon permanen',
    '  relayhub <command> [args]       Jalankan perintah cepat non-interaktif',
    '',
    `${s.secondary('COMMANDS')}`,
    '  status                          Ringkasan koneksi, pipeline, dan antrean',
    '  mode [autopilot|review|paused]  Lihat atau ubah mode operasi workspace aktif',
    '  workspace list|use|create|rm    Kelola workspace',
    '  wa status|qr|accounts|channels|groups|resolve|connect|disconnect',
    '  sources list|add|add-from-catalog|search|bulk|sync|preview|toggle|rm',
    '  dest list|add|test|toggle|rm',
    '  routes list|add|batch|edit|toggle|rm',
    '  queue list|approve|approve-all|retry|retry-all|send-now',
    '  compose --text "..." --dest id  Kirim atau jadwalkan broadcast (+ --file)',
    '  broadcasts list|run|toggle|rm   Kelola jadwal broadcast',
    '  analytics                       Ringkasan analitik 7 hari',
    '  backup list|create|rm           Snapshot database SQLite (backup & retensi)',
    '  lookup [nomor|tag|history]      Cek identitas WA, operator & tag kontak nomor HP',
    '  settings get|set|set-x-cookie|set-proxy|set-password|test-x|cleanup|export|import|diagnostics',
    '  logs [--raw]                    Stream event SSE secara live',
    '',
    `${s.secondary('GLOBAL FLAGS')}`,
    '  --url <url>        Target server RelayHub (lokal/VPS)',
    '  --token <pass>     Dashboard password / Bearer token (atau env RELAYHUB_TOKEN)',
    '  -w, --workspace    Workspace aktif (atau env RELAYHUB_WORKSPACE)',
    '  --data-dir <path>  Override lokasi folder data SQLite/Baileys',
    '  --json             Output JSON murni untuk script / piping',
    '  --no-color         Nonaktifkan warna ANSI (juga menghormati NO_COLOR)',
    '  -h, --help         Tampilkan bantuan ini',
    '  -v, --version      Tampilkan versi',
    '',
  ].join('\n');
}

export async function runCli(
  argv: string[],
  io: CliIo = DEFAULT_IO,
  opts?: { launchTui?: (runtime: RuntimeHandle) => Promise<void> }
): Promise<number> {
  const parsed: ParsedArgs = parseCliArgs(argv);
  const json = getBoolFlag(parsed.flags, 'json');
  const noColor = getBoolFlag(parsed.flags, 'no-color');
  const color = !json && shouldUseColor(noColor, io.isTty);

  if (getBoolFlag(parsed.flags, 'version')) {
    io.stdout(json ? '{"version":"2.3.0"}\n' : 'relayhub v2.3.0\n');
    return 0;
  }

  const cmd = parsed.positionals[0];
  if (getBoolFlag(parsed.flags, 'help') || cmd === 'help') {
    io.stdout(renderHelpText(color));
    return 0;
  }

  const ctx: CommandContext = {
    io,
    json,
    color,
    printJson: (data) => io.stdout(`${JSON.stringify(data, null, 2)}\n`),
    openRuntime: (extra) =>
      resolveRuntime({
        url: getStringFlag(parsed.flags, 'url'),
        token: getStringFlag(parsed.flags, 'token'),
        workspaceId: getStringFlag(parsed.flags, 'workspace'),
        dataDir: getStringFlag(parsed.flags, 'data-dir'),
        port: getIntFlag(parsed.flags, 'port'),
        noEmbedded: getBoolFlag(parsed.flags, 'no-embedded'),
        ...extra,
      }),
    launchTui: opts?.launchTui,
  };

  try {
    if (!cmd || cmd === 'tui') {
      if (!ctx.launchTui) {
        io.stderr('TUI launcher belum tersedia pada build ini.\n');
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

    switch (cmd) {
      case 'launch':
      case 'start':
        return await runLaunchCommand(parsed, ctx);
      case 'setup':
      case 'wizard':
      case 'init':
        return await runSetupWizard(parsed, ctx);
      case 'gui':
        return await runServerMode(parsed, ctx, { serveGui: true });
      case 'server':
        return await runServerMode(parsed, ctx, { serveGui: !getBoolFlag(parsed.flags, 'no-gui') });
      case 'daemon':
        return await runDaemonCommand(parsed, ctx);
      case 'status':
        return await runStatusCommand(parsed, ctx);
      case 'mode':
        return await runModeCommand(parsed, ctx);
      case 'workspace':
      case 'workspaces':
      case 'ws':
        return await runWorkspaceCommand(parsed, ctx);
      case 'logs':
        return await runLogsCommand(parsed, ctx);
      case 'sources':
      case 'source':
        return await runSourcesCommand(parsed, ctx);
      case 'dest':
      case 'destinations':
      case 'destination':
        return await runDestCommand(parsed, ctx);
      case 'routes':
      case 'route':
        return await runRoutesCommand(parsed, ctx);
      case 'wa':
      case 'whatsapp':
        return await runWaCommand(parsed, ctx);
      case 'queue':
      case 'deliveries':
        return await runQueueCommand(parsed, ctx);
      case 'compose':
        return await runComposeCommand(parsed, ctx);
      case 'broadcasts':
      case 'broadcast':
        return await runBroadcastsCommand(parsed, ctx);
      case 'analytics':
        return await runAnalyticsCommand(parsed, ctx);
      case 'backup':
      case 'backups':
        return await runBackupCommand(parsed, ctx);
      case 'lookup':
      case 'cek':
      case 'phone':
        return await runPhoneLookupCommand(parsed, ctx);
      case 'settings':
        return await runSettingsCommand(parsed, ctx);
      default:
        io.stderr(`Perintah tidak dikenal: "${cmd}". Jalankan "relayhub --help" untuk daftar perintah.\n`);
        return 2;
    }
  } catch (err) {
    if (err instanceof RelayHubApiError && err.authRequired) {
      const msg = 'Server membutuhkan autentikasi. Kirim --token <password> atau set env RELAYHUB_TOKEN.';
      if (json) io.stdout(`${JSON.stringify({ ok: false, error: msg, authRequired: true })}\n`);
      else io.stderr(`Error: ${msg}\n`);
      return 1;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (json) io.stdout(`${JSON.stringify({ ok: false, error: msg })}\n`);
    else io.stderr(`Error: ${msg}\n`);
    return 1;
  }
}
