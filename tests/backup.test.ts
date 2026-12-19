import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import {
  backupIfDue,
  backupsDir,
  createBackup,
  deleteBackup,
  isBackupFilename,
  listBackups,
  pruneBackups,
} from '../src/server/engine/backup.js';
import { createApp } from '../src/server/index.js';

describe('SQLite backup engine', () => {
  let tmpDir: string;
  let db: DatabaseSync;
  let repo: RelayRepository;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-backup-'));
    db = createDatabase(path.join(tmpDir, 'relayhub.db'));
    repo = new RelayRepository(db);
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates a readable snapshot that keeps data', () => {
    repo.createSource({ type: 'x', name: '@demo', config: { username: 'demo' } });
    const backup = createBackup(db, tmpDir);

    expect(backup.filename).toMatch(/^relayhub-\d{8}-\d{6}\.sqlite$/);
    expect(backup.sizeBytes).toBeGreaterThan(0);
    expect(listBackups(tmpDir)).toHaveLength(1);

    const restored = new DatabaseSync(path.join(backupsDir(tmpDir), backup.filename));
    const rows = restored.prepare('SELECT name FROM sources').all() as Array<{ name: string }>;
    restored.close();
    expect(rows.map((r) => r.name)).toContain('@demo');
  });

  it('does not overwrite an existing backup with the same timestamp', () => {
    const first = createBackup(db, tmpDir);
    const second = createBackup(db, tmpDir);
    expect(second.filename).not.toBe(first.filename);
    expect(listBackups(tmpDir)).toHaveLength(2);
  });

  it('prunes oldest backups beyond the keep count', () => {
    const names = [createBackup(db, tmpDir).filename];
    names.push(createBackup(db, tmpDir).filename);
    names.push(createBackup(db, tmpDir).filename);

    const removed = pruneBackups(tmpDir, 1);
    expect(removed).toHaveLength(2);
    const left = listBackups(tmpDir);
    expect(left).toHaveLength(1);
    expect(left[0].filename).toBe(names[names.length - 1]);
  });

  it('only treats module-created filenames as backups', () => {
    expect(isBackupFilename('relayhub-20261219-120000.sqlite')).toBe(true);
    expect(isBackupFilename('relayhub-20261219-120000-2.sqlite')).toBe(true);
    expect(isBackupFilename('../relayhub.db')).toBe(false);
    expect(isBackupFilename('relayhub.db')).toBe(false);
    fs.mkdirSync(backupsDir(tmpDir), { recursive: true });
    fs.writeFileSync(path.join(backupsDir(tmpDir), 'foreign.sqlite'), 'x');
    fs.writeFileSync(path.join(backupsDir(tmpDir), 'relayhub.db'), 'x');
    expect(listBackups(tmpDir)).toHaveLength(0);
    expect(deleteBackup(tmpDir, 'relayhub.db')).toBe(false);
  });

  it('deletes a backup by filename and refuses unknown names', () => {
    const backup = createBackup(db, tmpDir);
    expect(deleteBackup(tmpDir, backup.filename)).toBe(true);
    expect(listBackups(tmpDir)).toHaveLength(0);
    expect(deleteBackup(tmpDir, 'nope.sqlite')).toBe(false);
  });

  it('backupIfDue only fires when the newest backup is older than the interval', () => {
    const first = backupIfDue(db, tmpDir, 24, 7);
    expect(first?.filename).toBeTruthy();

    // Immediate second call must be a no-op
    expect(backupIfDue(db, tmpDir, 24, 7)).toBeNull();
  });
});

describe('Backup API endpoints', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-backup-api-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates, lists, and deletes backups over HTTP', async () => {
    const { app, db } = createApp({
      dbPath: path.join(tmpDir, 'relayhub.db'),
      dataDir: tmpDir,
      startLoops: false,
      serveGui: false,
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => {
      if (server.listening) return resolve();
      server.once('listening', () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const created = await fetch(`${baseUrl}/api/maintenance/backups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keep: 2 }),
      });
      expect(created.status).toBe(201);
      const createdBody = (await created.json()) as {
        ok: boolean;
        backup: { filename: string };
        backups: Array<{ filename: string }>;
      };
      expect(createdBody.ok).toBe(true);
      expect(createdBody.backups).toHaveLength(1);

      const listed = await fetch(`${baseUrl}/api/maintenance/backups`).then((r) => r.json()) as {
        backups: Array<{ filename: string; sizeBytes: number }>;
      };
      expect(listed.backups[0].filename).toBe(createdBody.backup.filename);
      expect(listed.backups[0].sizeBytes).toBeGreaterThan(0);

      const deleted = await fetch(
        `${baseUrl}/api/maintenance/backups/${encodeURIComponent(createdBody.backup.filename)}`,
        { method: 'DELETE' }
      );
      expect(deleted.status).toBe(200);
      const afterDelete = await fetch(`${baseUrl}/api/maintenance/backups`).then((r) => r.json()) as {
        backups: unknown[];
      };
      expect(afterDelete.backups).toHaveLength(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    }
  });
});
