import { execFileSync } from 'node:child_process';
import { constants, accessSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = resolve(process.cwd(), 'scripts/install-global.sh');

describe('scripts/install-global.sh', () => {
  it('is executable and passes bash syntax check', () => {
    accessSync(SCRIPT, constants.X_OK);
    expect(() => execFileSync('bash', ['-n', SCRIPT], { stdio: 'pipe' })).not.toThrow();
  });

  it('--help documents install and uninstall', () => {
    const out = execFileSync('bash', [SCRIPT, '--help'], { encoding: 'utf8' });
    expect(out).toContain('--uninstall');
    expect(out).toContain('--help');
  });

  it('rejects unknown arguments', () => {
    expect(() => execFileSync('bash', [SCRIPT, '--nope'], { stdio: 'pipe' })).toThrow();
  });
});
