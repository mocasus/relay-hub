import { describe, expect, it } from 'vitest';
import {
  LAUNCH_OPTIONS,
  renderClackLauncherFrame,
  renderClackLauncherHeader,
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
    expect(title).toContain('RELAYHUB v2.3.0');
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

  it('renders flagship Clack launcher header and selector with uniform borders, constant height, and zero emojis', () => {
    const headerOnline = renderClackLauncherHeader({
      color: false,
      width: 96,
      telemetry: {
        port: 3001,
        serverRunning: true,
        relayMode: 'autopilot',
        waStatus: 'CONNECTED',
        counts: { sources: 4, routes: 3, destinations: 2, drafts: 1, delivered24h: 19 },
      },
    });
    expect(headerOnline).toContain('RUNTIME');
    expect(headerOnline).toContain('ONLINE');
    expect(headerOnline).toContain('http://localhost:3001');
    expect(headerOnline).toContain('4 Src · 3 Rte · 2 Dest');
    expect(/\p{Extended_Pictographic}/u.test(headerOnline)).toBe(false);

    // Every runtime box line must share identical width
    const runtimeBoxLines = headerOnline
      .split('\n')
      .filter((line) => /[╭╰]/.test(line) || line.includes('│  │ '));
    const boxWidths = new Set(runtimeBoxLines.map((l) => l.length));
    expect(boxWidths.size).toBe(1);

    // Selector frame maintains zero layout shift (identical line count for every cursor index 0..5)
    const lineCounts = new Set<number>();
    for (let idx = 0; idx < 6; idx++) {
      const frame = renderClackLauncherFrame({
        selectedIndex: idx,
        state: 'active',
        color: false,
        width: 96,
        serverRunning: true,
      });
      expect(/\p{Extended_Pictographic}/u.test(frame)).toBe(false);
      lineCounts.add(frame.split('\n').length);
    }
    expect(lineCounts.size).toBe(1);

    // Submit and cancel states collapse cleanly
    const submitted = renderClackLauncherFrame({
      selectedIndex: 0,
      state: 'submit',
      color: false,
      width: 96,
      serverRunning: true,
    });
    expect(submitted).toContain('Mode dipilih');
    expect(submitted).toContain('CLI Split Ops Console TUI');

    const cancelled = renderClackLauncherFrame({
      selectedIndex: 0,
      state: 'cancel',
      color: false,
      width: 96,
    });
    expect(cancelled).toContain('Launcher dibatalkan');

    // Narrow 60-col terminal switches to compact header cleanly without overflowing
    const narrowHeader = renderClackLauncherHeader({
      color: false,
      width: 60,
      telemetry: { port: 3001, serverRunning: false },
    });
    expect(narrowHeader).toContain('RELAYHUB');
    expect(narrowHeader).toContain('STANDBY');
    for (const line of narrowHeader.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(60);
    }
  });
});
