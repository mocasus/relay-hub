import { describe, expect, it } from 'vitest';
import { LAUNCH_OPTIONS, renderLauncherMenu } from '../src/cli/launcher.js';
import { runCli } from '../src/cli/commands/index.js';

describe('Interactive RelayHub Launcher', () => {
  it('renders clean zero-emoji launcher menu with all 4 interface modes and server detection hint', () => {
    expect(LAUNCH_OPTIONS.map((o) => o.id)).toEqual(['cli', 'gui', 'both', 'headless']);

    const output = renderLauncherMenu(1, { color: false, port: 3001, serverRunning: true });
    expect(output).toContain('RELAYHUB');
    expect(output).toContain('1');
    expect(output).toContain('2');
    expect(output).toContain('3');
    expect(output).toContain('4');
    expect(output).toContain('▸');
    expect(output).toContain('3001');
    expect(/\p{Extended_Pictographic}/u.test(output)).toBe(false);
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
