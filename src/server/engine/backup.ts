import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export const BACKUP_DIR_NAME = 'backups';
export const BACKUP_FILE_PREFIX = 'relayhub-';
export const DEFAULT_BACKUP_INTERVAL_HOURS = 24;
export const DEFAULT_BACKUP_KEEP = 7;

export interface BackupInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export function backupsDir(dataDir: string): string {
  return path.join(dataDir, BACKUP_DIR_NAME);
}

function timestampSlug(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

/** Only files this module created are ever listed or deleted. */
export function isBackupFilename(name: string): boolean {
  return /^relayhub-\d{8}-\d{6}(?:-\d+)?\.sqlite$/.test(name);
}

export function listBackups(dataDir: string): BackupInfo[] {
  const dir = backupsDir(dataDir);
  if (!fs.existsSync(dir)) return [];
  const entries = fs
    .readdirSync(dir)
    .filter(isBackupFilename)
    .map((filename) => {
      const stat = fs.statSync(path.join(dir, filename));
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: new Date(stat.mtimeMs).toISOString(),
      };
    });
  entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return entries;
}

/**
 * Consistent online snapshot of the live SQLite database via `VACUUM INTO`
 * (safe while the server is running, includes WAL content, compacted).
 */
export function createBackup(db: DatabaseSync, dataDir: string): BackupInfo {
  const dir = backupsDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });

  let slug = timestampSlug();
  let target = path.join(dir, `${BACKUP_FILE_PREFIX}${slug}.sqlite`);
  let suffix = 1;
  while (fs.existsSync(target)) {
    suffix += 1;
    target = path.join(dir, `${BACKUP_FILE_PREFIX}${slug}-${suffix}.sqlite`);
  }

  db.prepare('VACUUM INTO ?').run(target);
  const stat = fs.statSync(target);
  return {
    filename: path.basename(target),
    sizeBytes: stat.size,
    createdAt: new Date(stat.mtimeMs).toISOString(),
  };
}

export function pruneBackups(dataDir: string, keep = DEFAULT_BACKUP_KEEP): string[] {
  const maxKeep = Math.max(1, Math.floor(keep));
  const backups = listBackups(dataDir);
  const removed: string[] = [];
  for (const old of backups.slice(maxKeep)) {
    try {
      fs.rmSync(path.join(backupsDir(dataDir), old.filename), { force: true });
      removed.push(old.filename);
    } catch {
      // best effort — a locked/unlinkable backup must not abort the backup job
    }
  }
  return removed;
}

export function deleteBackup(dataDir: string, filename: string): boolean {
  if (!isBackupFilename(filename)) return false;
  const target = path.join(backupsDir(dataDir), filename);
  if (!fs.existsSync(target)) return false;
  fs.rmSync(target, { force: true });
  return true;
}

/**
 * Runs a backup only when the newest existing backup is older than
 * `intervalHours` (or there is none). Returns the new backup, or null when
 * nothing was due.
 */
export function backupIfDue(
  db: DatabaseSync,
  dataDir: string,
  intervalHours = DEFAULT_BACKUP_INTERVAL_HOURS,
  keep = DEFAULT_BACKUP_KEEP
): BackupInfo | null {
  const existing = listBackups(dataDir);
  if (existing.length > 0) {
    const newest = Date.parse(existing[0].createdAt);
    const ageMs = Date.now() - newest;
    if (Number.isFinite(newest) && ageMs >= 0 && ageMs < intervalHours * 3600_000) {
      return null;
    }
  }
  const created = createBackup(db, dataDir);
  pruneBackups(dataDir, keep);
  return created;
}

/** Periodic backup loop — checks every 30 minutes, backs up when due. */
export class BackupScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DatabaseSync,
    private readonly dataDir: string,
    private readonly intervalHours = DEFAULT_BACKUP_INTERVAL_HOURS,
    private readonly keep = DEFAULT_BACKUP_KEEP,
    private readonly onBackup?: (info: BackupInfo) => void
  ) {}

  start(): void {
    if (this.timer) return;
    if (!Number.isFinite(this.intervalHours) || this.intervalHours <= 0) return;
    const tick = () => {
      if (this.running) return;
      this.running = true;
      try {
        const created = backupIfDue(this.db, this.dataDir, this.intervalHours, this.keep);
        if (created) this.onBackup?.(created);
      } catch {
        // A failed backup must never crash the runtime; next tick retries.
      } finally {
        this.running = false;
      }
    };
    this.timer = setInterval(tick, 30 * 60_000);
    tick();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
