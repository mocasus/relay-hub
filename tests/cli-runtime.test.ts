import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index.js';
import { resolveDefaultDataDir, readRuntimeFile } from '../src/cli/config.js';
import { resolveRuntime } from '../src/cli/runtime.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('CLI config and Smart Attach / Embedded runtime', () => {
  it('resolves default data dir relative to package root regardless of cwd, and honors override', () => {
    const def = resolveDefaultDataDir();
    expect(path.basename(def)).toBe('data');
    expect(fs.existsSync(path.dirname(def))).toBe(true);

    const custom = resolveDefaultDataDir('./custom-data-dir');
    expect(custom).toBe(path.resolve('./custom-data-dir'));
  });

  it('attaches to an already running server and passes workspace & bearer token headers', async () => {
    const { app, db } = createApp({
      dbPath: ':memory:',
      startLoops: false,
      serveGui: false,
      dashboardPassword: 'cli-test-password',
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${port}`;

    try {
      const rt = await resolveRuntime({
        url,
        token: 'cli-test-password',
        workspaceId: 'default',
      });
      try {
        expect(rt.mode).toBe('attached');
        expect(rt.authRequired).toBe(false);
        const ov = await rt.client.getOverview();
        expect(ov.relayMode).toBe('autopilot');
      } finally {
        await rt.close();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    }
  });

  it('fails fast when an explicit --url is unreachable instead of spawning embedded mode', async () => {
    await expect(
      resolveRuntime({
        url: 'http://127.0.0.1:19',
        dataDir: makeTempDir('relayhub-failfast-'),
      })
    ).rejects.toThrow(/Tidak dapat terhubung|unreachable/i);
  });

  it('starts embedded engine with single-owner .runtime.json, bypasses SQLite password via internalToken, allows second CLI to attach, and cleans up', async () => {
    const dataDir = makeTempDir('relayhub-embedded-');

    // Write a stale .runtime.json with a dead PID first (Review Focus #1)
    fs.writeFileSync(
      path.join(dataDir, '.runtime.json'),
      JSON.stringify({ pid: 999999, url: 'http://127.0.0.1:19', mode: 'embedded', startedAt: new Date().toISOString() })
    );

    const rt1 = await resolveRuntime({
      dataDir,
      port: 0,
      startLoops: false,
      silentLogs: true,
    });

    try {
      expect(rt1.mode).toBe('embedded');
      const rtFile = readRuntimeFile(dataDir);
      expect(rtFile).not.toBeNull();
      expect(rtFile?.pid).toBe(process.pid);
      expect(rtFile?.url).toBe(rt1.url);

      // Enable SQLite Dashboard Password while embedded
      await rt1.client.updateDashboardPassword({ password: 'local-owner-pass' });
      const authStatus = await rt1.client.getAuthStatus();
      expect(authStatus.enabled).toBe(true);
      expect(authStatus.authenticated).toBe(true);

      // Second CLI against same dataDir discovers .runtime.json and attaches!
      const rt2 = await resolveRuntime({
        dataDir,
        token: 'local-owner-pass',
      });
      try {
        expect(rt2.mode).toBe('attached');
        expect(rt2.url).toBe(rt1.url);
        const ov = await rt2.client.getOverview();
        expect(ov.counts.sources).toBe(0);
      } finally {
        await rt2.close();
      }
    } finally {
      await rt1.close();
    }

    // .runtime.json removed on close
    expect(readRuntimeFile(dataDir)).toBeNull();
  });
});
