import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface CliPrefs {
  workspaceId?: string;
  defaultUrl?: string;
}

export interface RuntimeDiscoveryRecord {
  pid: number;
  url: string;
  mode: 'embedded' | 'server' | 'gui';
  guiEnabled: boolean;
  startedAt: string;
}

export function resolvePackageRoot(): string {
  let current = import.meta.dirname;
  for (let i = 0; i < 5; i += 1) {
    if (fs.existsSync(path.join(current, 'package.json'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

export function resolveDefaultDataDir(override?: string): string {
  const trimmed = override?.trim();
  if (trimmed) return path.resolve(trimmed);
  const envDir = process.env.DATA_DIR?.trim();
  if (envDir) return path.resolve(envDir);
  return path.join(resolvePackageRoot(), 'data');
}

export function getCliPrefsPath(): string {
  return path.join(os.homedir(), '.relayhub', 'cli.json');
}

export function loadCliPrefs(): CliPrefs {
  const filePath = getCliPrefsPath();
  if (!fs.existsSync(filePath)) return {};
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as CliPrefs;
    }
    return {};
  } catch {
    return {};
  }
}

export function saveCliPrefs(patch: Partial<CliPrefs>): CliPrefs {
  const next: CliPrefs = { ...loadCliPrefs(), ...patch };
  const filePath = getCliPrefsPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

export function getRuntimeFilePath(dataDir: string): string {
  return path.join(dataDir, '.runtime.json');
}

export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

export function readRuntimeFile(dataDir: string): RuntimeDiscoveryRecord | null {
  const filePath = getRuntimeFilePath(dataDir);
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<RuntimeDiscoveryRecord>;
    if (typeof parsed.pid !== 'number' || typeof parsed.url !== 'string') {
      return null;
    }
    return {
      pid: parsed.pid,
      url: parsed.url,
      mode: parsed.mode ?? 'embedded',
      guiEnabled: Boolean(parsed.guiEnabled),
      startedAt: parsed.startedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeRuntimeFile(dataDir: string, record: RuntimeDiscoveryRecord): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(getRuntimeFilePath(dataDir), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
}

export function removeRuntimeFile(dataDir: string, expectedPid?: number): void {
  const filePath = getRuntimeFilePath(dataDir);
  if (!fs.existsSync(filePath)) return;
  if (expectedPid !== undefined) {
    const existing = readRuntimeFile(dataDir);
    if (existing && existing.pid !== expectedPid) return;
  }
  try {
    fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
}
