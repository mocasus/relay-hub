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

function resolveEditorCommand(): { cmd: string; args: string[] } {
  const raw = (process.env.VISUAL || process.env.EDITOR || '').trim();
  if (raw) {
    const parts = raw.split(/\s+/).filter(Boolean);
    return { cmd: parts[0], args: parts.slice(1) };
  }
  if (process.platform === 'win32') {
    return { cmd: 'notepad', args: [] };
  }
  return { cmd: 'nano', args: [] };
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
    const { cmd, args } = resolveEditorCommand();
    const res = spawnSync(cmd, [...args, tmpFile], {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    if (res.error) {
      return {
        text: initialText,
        changed: false,
        cancelled: true,
        error: `Gagal menjalankan editor "${cmd}": ${res.error.message}`,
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
