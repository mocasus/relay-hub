import { describe, expect, it } from 'vitest';
import {
  formatClackStatusSummary,
  LAUNCH_OPTIONS,
  renderClackLauncherFrame,
  renderClackLauncherHeader,
  renderClackSelectRail,
  renderGradientBanner,
  renderLauncherMenu,
} from '../src/cli/launcher.js';
import { parseEditorCommandLine } from '../src/cli/tui/core/editor.js';
import { runCli } from '../src/cli/commands/index.js';
import {
  formatClackIntroTitle,
  validateBroadcastText,
  validateGitHubRepo,
  validateHandleInput,
  validateHttpUrl,
  validateIntervalSeconds,
  validateWhatsAppTarget,
} from '../src/cli/clack-ui.js';

describe('Interactive RelayHub Launcher & Polish', () => {
  it('renders clean zero-emoji launcher menu with all 5 interface modes and narrow truncation', () => {
    expect(LAUNCH_OPTIONS.map((o) => o.id)).toEqual(['cli', 'gui', 'both', 'headless', 'daemon']);

    const output = renderLauncherMenu(1, { color: false, port: 3001, serverRunning: true, width: 100 });
    expect(output).toContain('RELAYHUB');
    expect(output).toContain('1');
    expect(output).toContain('2');
    expect(output).toContain('3');
    expect(output).toContain('4');
    expect(output).toContain('5');
    expect(output).toContain('▎');
    expect(output).toContain('3001');
    expect(/\p{Extended_Pictographic}/u.test(output)).toBe(false);

    // Every card border line has identical width (zero misaligned right border)
    const boxLines = output.split('\n').filter((l) => /[╭│├╰]/.test(l));
    const widths = new Set(boxLines.map((l) => l.length));
    expect(widths.size).toBe(1);

    // Narrow 64-col terminal stays tidy without overflowing lines
    const narrow = renderLauncherMenu(0, { color: false, port: 3001, width: 64 });
    for (const line of narrow.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(66);
    }
  });

  it('parses quoted Windows editor paths with spaces cleanly', () => {
    expect(parseEditorCommandLine('"C:\\Program Files\\VS Code\\Code.exe" --wait')).toEqual({
      cmd: 'C:\\Program Files\\VS Code\\Code.exe',
      args: ['--wait'],
    });
    expect(parseEditorCommandLine('nvim -u NONE')).toEqual({
      cmd: 'nvim',
      args: ['-u', 'NONE'],
    });
  });

  it('documents launch/start and setup wizard commands in --help output', async () => {
    let stdout = '';
    const code = await runCli(['--help', '--no-color'], {
      stdout: (s) => (stdout += s),
      stderr: () => {},
      isTty: false,
    });
    expect(code).toBe(0);
    expect(stdout).toContain('launch');
    expect(stdout).toContain('setup');
  });

  it('rejects interactive setup wizard cleanly in non-TTY or --json mode', async () => {
    let stderr = '';
    const code = await runCli(['setup'], {
      stdout: () => {},
      stderr: (s) => (stderr += s),
      isTty: false,
    });
    expect(code).toBe(2);
    expect(stderr).toContain('TTY');
  });

  it('validates Clack wizard fields accurately with zero emojis in chrome', () => {
    const title = formatClackIntroTitle(false, 'Setup Wizard');
    expect(title).toContain('relayhub v2.3.0');
    expect(/\p{Extended_Pictographic}/u.test(title)).toBe(false);

    expect(validateHandleInput('@openai')).toBeUndefined();
    expect(validateHandleInput('bad handle')).toBeDefined();
    expect(validateHandleInput('')).toBeDefined();

    expect(validateHttpUrl('https://example.com/rss.xml')).toBeUndefined();
    expect(validateHttpUrl('ftp://invalid.com')).toBeDefined();
    expect(validateHttpUrl('not-a-url')).toBeDefined();

    expect(validateGitHubRepo('vercel/next.js')).toBeUndefined();
    expect(validateGitHubRepo('missing-slash')).toBeDefined();

    expect(validateIntervalSeconds('180')).toBeUndefined();
    expect(validateIntervalSeconds('5')).toBeDefined();
    expect(validateIntervalSeconds('abc')).toBeDefined();

    expect(validateWhatsAppTarget('1203630000000@newsletter', 'channel')).toBeUndefined();
    expect(validateWhatsAppTarget('https://whatsapp.com/channel/abc123', 'channel')).toBeUndefined();
    expect(validateWhatsAppTarget('12345', 'channel')).toBeDefined();
    expect(validateWhatsAppTarget('1203630000000@g.us', 'group')).toBeUndefined();
    expect(validateWhatsAppTarget('1203630000000@newsletter', 'group')).toBeDefined();

    expect(validateBroadcastText('Halo semuanya')).toBeUndefined();
    expect(validateBroadcastText('   ')).toBeDefined();
    expect(validateBroadcastText('a'.repeat(4097))).toBeDefined();
  });

  it('renders rich 2-column Cyber-Ops Clack launcher with uniform borders, live telemetry, constant height, and zero emojis', () => {
    const telemetryOnline = {
      port: 3001,
      serverRunning: true,
      workspace: 'default',
      networkUrl: 'http://192.168.1.12:3001',
      relayMode: 'autopilot' as const,
      waStatus: 'CONNECTED',
      waPhone: '6283191853153',
      xConfigured: true,
      counts: { sources: 4, routes: 3, destinations: 2, drafts: 1, pending: 0, failed: 0, delivered24h: 19 },
    };

    const headerOnline = renderClackLauncherHeader({
      color: false,
      width: 100,
      telemetry: telemetryOnline,
    });
    expect(headerOnline).toContain('RELAYHUB');
    expect(headerOnline).toContain('ONLINE');
    expect(headerOnline).toContain('localhost:3001');
    expect(/\p{Extended_Pictographic}/u.test(headerOnline)).toBe(false);

    // 2-column Cyber-Ops frame maintains zero layout shift & identical border width across all 5 indices
    const lineCounts = new Set<number>();
    for (let idx = 0; idx < 5; idx++) {
      const frame = renderClackLauncherFrame({
        selectedIndex: idx,
        state: 'active',
        color: false,
        width: 100,
        serverRunning: true,
        telemetry: telemetryOnline,
      });
      expect(frame).toContain('MODE OPERASI');
      expect(frame).toContain('LIVE TELEMETRY');
      expect(frame).toContain('PIPELINE & QUEUE');
      expect(frame).toContain('Web Dashboard');
      expect(frame).toContain('Terminal Ops Console');
      expect(frame).toContain('Cek Nomor');
      expect(/\p{Extended_Pictographic}/u.test(frame)).toBe(false);

      const frameLines = frame.split('\n');
      lineCounts.add(frameLines.length);
      const widths = new Set(frameLines.map((l) => l.length));
      expect(widths.size).toBe(1);
    }
    expect(lineCounts.size).toBe(1);

    // Submit and cancel states collapse cleanly
    const submitted = renderClackLauncherFrame({
      selectedIndex: 0,
      state: 'submit',
      color: false,
      width: 100,
      serverRunning: true,
      telemetry: telemetryOnline,
    });
    expect(submitted).toContain('Web Dashboard');

    const cancelled = renderClackLauncherFrame({
      selectedIndex: 0,
      state: 'cancel',
      color: false,
      width: 100,
    });
    expect(cancelled).toContain('Launcher dibatalkan');

    // Narrow 62-col terminal collapses to clean single-column rich card without overflowing
    const narrowFrame = renderClackLauncherFrame({
      selectedIndex: 0,
      state: 'active',
      color: false,
      width: 62,
      serverRunning: false,
      telemetry: { port: 3001, serverRunning: false },
    });
    expect(narrowFrame).toContain('RELAYHUB');
    expect(narrowFrame).toContain('MODE OPERASI');
    const narrowWidths = new Set(narrowFrame.split('\n').map((l) => l.length));
    expect(narrowWidths.size).toBe(1);

    // Native Clack boot status summary formats both online and standby cleanly with zero emojis
    const onlineSummary = formatClackStatusSummary(telemetryOnline, false);
    expect(onlineSummary.headline).toContain('Server aktif');
    expect(onlineSummary.headline).toContain('http://localhost:3001');
    expect(onlineSummary.noteBody).toContain('AUTOPILOT');
    expect(onlineSummary.noteBody).toContain('Sources');
    expect(/\p{Extended_Pictographic}/u.test(onlineSummary.headline + onlineSummary.noteBody)).toBe(false);

    const standbySummary = formatClackStatusSummary({ port: 3001, serverRunning: false }, false);
    expect(standbySummary.headline).toContain('standby');

    // ANSI Shadow banner & compact banner stay clean with zero emojis
    const wideBanner = renderGradientBanner(false, 96);
    expect(wideBanner).toContain('██████╗');
    expect(wideBanner).toContain('v2.3.0');
    expect(/\p{Extended_Pictographic}/u.test(wideBanner)).toBe(false);

    const compactBanner = renderGradientBanner(false, 60);
    expect(compactBanner).toContain('█▀▀▄');
    expect(/\p{Extended_Pictographic}/u.test(compactBanner)).toBe(false);

    // Clack select rail maintains constant height across all 5 cursor indices with zero emojis
    const mockItems = [
      { key: '1', value: 'daemon' as const, glyph: '◈', accent: 'emerald' as const, label: 'Web Dashboard', desc: 'Online', detailLine1: '', detailLine2: '', tag: 'ONLINE', cmdHint: '' },
      { key: '2', value: 'cli' as const, glyph: '▣', accent: 'cyan' as const, label: 'Terminal Ops Console', desc: 'TUI', detailLine1: '', detailLine2: '', tag: 'ATTACH', cmdHint: '' },
      { key: '3', value: 'setup' as const, glyph: '✦', accent: 'amber' as const, label: 'Setup & Quick Ops', desc: 'Wizard', detailLine1: '', detailLine2: '', tag: 'WIZARD', cmdHint: '' },
      { key: '4', value: 'lookup' as const, glyph: '◎', accent: 'violet' as const, label: 'Cek Nomor', desc: 'Lookup', detailLine1: '', detailLine2: '', tag: 'GETCONTACT', cmdHint: '' },
      { key: '5', value: 'advanced' as const, glyph: '❖', accent: 'rose' as const, label: 'Mode Server Lanjutan', desc: 'Server', detailLine1: '', detailLine2: '', tag: 'SERVER', cmdHint: '' },
    ];
    const railHeights = new Set<number>();
    for (let i = 0; i < mockItems.length; i++) {
      const out = renderClackSelectRail({ items: mockItems, selectedIndex: i, state: 'active', color: false, width: 92 });
      expect(/\p{Extended_Pictographic}/u.test(out)).toBe(false);
      railHeights.add(out.split('\n').length);
    }
    expect(railHeights.size).toBe(1);
  });
});
