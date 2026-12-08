import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { TerminalSession } from './terminal.js';

export interface EditorResult {
  text: string;
  changed: boolean;
  cancelled: boolean;
  error?: string;
}

export function parseEditorCommandLine(raw: string): { cmd: string; args: string[] } {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return { cmd: tokens[0] ?? '', args: tokens.slice(1) };
}

function resolveEditorCandidates(): Array<{ cmd: string; args: string[] }> {
  const raw = (process.env.VISUAL || process.env.EDITOR || '').trim();
  if (raw) {
    const parsed = parseEditorCommandLine(raw);
    if (parsed.cmd) return [parsed];
  }
  if (process.platform === 'win32') {
    return [{ cmd: 'notepad', args: [] }];
  }
  return [
    { cmd: 'nano', args: [] },
    { cmd: 'vi', args: [] },
  ];
}

export async function openExternalEditor(
  session: TerminalSession,
  initialText: string,
  ext = '.txt'
): Promise<EditorResult> {
  const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
  const tmpFile = path.join(
    os.tmpdir(),
    `relayhub-edit-${crypto.randomBytes(6).toString('hex')}${safeExt}`
  );

  fs.writeFileSync(tmpFile, initialText, 'utf8');
  session.suspend();

  try {
    const candidates = resolveEditorCandidates();
    let res: ReturnType<typeof spawnSync> | null = null;
    let usedCmd = candidates[0].cmd;

    for (const candidate of candidates) {
      usedCmd = candidate.cmd;
      res = spawnSync(candidate.cmd, [...candidate.args, tmpFile], {
        stdio: 'inherit',
        shell: false,
      });
      const errCode = (res.error as NodeJS.ErrnoException | undefined)?.code;
      if (errCode === 'ENOENT') continue;
      break;
    }

    if (!res || res.error) {
      return {
        text: initialText,
        changed: false,
        cancelled: true,
        error: `Gagal menjalankan editor "${usedCmd}": ${res?.error?.message ?? 'tidak ditemukan'}`,
      };
    }

    if (typeof res.status === 'number' && res.status !== 0) {
      return {
        text: initialText,
        changed: false,
        cancelled: true,
        error: `Editor keluar dengan kode ${res.status}.`,
      };
    }

    const updated = fs.existsSync(tmpFile) ? fs.readFileSync(tmpFile, 'utf8') : initialText;
    return {
      text: updated,
      changed: updated !== initialText,
      cancelled: false,
    };
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup errors
    }
    session.resume();
  }
}
