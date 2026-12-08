import { describe, expect, it } from 'vitest';
import { LAUNCH_OPTIONS, renderLauncherMenu } from '../src/cli/launcher.js';
import { parseEditorCommandLine } from '../src/cli/tui/core/editor.js';
import { runCli } from '../src/cli/commands/index.js';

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

  it('documents launch/start command in --help output', async () => {
    let stdout = '';
    const code = await runCli(['--help', '--no-color'], {
      stdout: (s) => (stdout += s),
      stderr: () => {},
      isTty: false,
    });
    expect(code).toBe(0);
    expect(stdout).toContain('launch');
  });
});
