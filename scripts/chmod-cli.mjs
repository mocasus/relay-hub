import { chmod } from 'node:fs/promises';

const target = new URL('../dist/cli/index.js', import.meta.url);

try {
  await chmod(target, 0o755);
} catch (error) {
  const code = /** @type {NodeJS.ErrnoException} */ (error).code;
  if (code !== 'ENOENT') {
    console.warn(`[relayhub] gagal memberi exec bit di ${target.pathname}: ${code ?? error}`);
  }
}
