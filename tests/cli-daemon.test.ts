import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getDaemonStatus, readDaemonLogs, startDaemon, stopDaemon } from '../src/cli/daemon.js';
import { runCli } from '../src/cli/commands/index.js';

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function removeDirWithRetry(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      return;
    } catch {
      if (attempt === 9) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

describe('Background Daemon Manager', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs) {
      await stopDaemon({ dataDir: dir }).catch(() => {});
      await removeDirWithRetry(dir);
    }
    dirs.length = 0;
  });

  it('starts, reports status, reads logs, handles idempotent start, and stops cleanly', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-daemon-'));
    dirs.push(dataDir);
    const port = await getFreePort();

    const initial = await getDaemonStatus(dataDir);
    expect(initial.running).toBe(false);

    const started = await startDaemon({ dataDir, port, serveGui: false, waitTimeoutMs: 25_000 });
    expect(started.alreadyRunning).toBe(false);
    expect(started.status.running).toBe(true);
    expect(started.status.pid).toBeTypeOf('number');
    expect(started.status.url).toBe(`http://127.0.0.1:${port}`);
    expect(started.status.guiEnabled).toBe(false);

    // Second start is idempotent
    const second = await startDaemon({ dataDir, port, serveGui: false });
    expect(second.alreadyRunning).toBe(true);
    expect(second.status.pid).toBe(started.status.pid);

    // CLI status --json reflects running daemon
    let out = '';
    const statusCode = await runCli(['daemon', 'status', '--data-dir', dataDir, '--json'], {
      stdout: (s) => (out += s),
      stderr: () => {},
      isTty: false,
    });
    expect(statusCode).toBe(0);
    const parsedStatus = JSON.parse(out);
    expect(parsedStatus.running).toBe(true);
    expect(parsedStatus.pid).toBe(started.status.pid);

    // Logs file exists, has startup record, and detached child never triggers duplicate clipboard copy
    const logs = readDaemonLogs(dataDir, 20);
    expect(logs).toContain('Starting RelayHub daemon');
    expect(logs).not.toContain('Otomatis disalin');

    // Stop cleanly
    const stopped = await stopDaemon({ dataDir });
    expect(stopped.wasRunning).toBe(true);
    expect(stopped.stopped).toBe(true);

    const afterStop = await getDaemonStatus(dataDir);
    expect(afterStop.running).toBe(false);
  }, 35000);
});
