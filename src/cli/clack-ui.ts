import * as p from '@clack/prompts';
import { ansi } from './format.js';
import type { RuntimeHandle } from './runtime.js';
import type { CommandContext } from './commands/index.js';

export class ClackCancelError extends Error {
  constructor(message = 'Operasi dibatalkan.') {
    super(message);
    this.name = 'ClackCancelError';
  }
}

export function canUseClackPrompts(ctx: Pick<CommandContext, 'json' | 'io'>): boolean {
  return Boolean(!ctx.json && ctx.io.isTty && process.stdin.isTTY && process.stdout.isTTY);
}

export function canUseClackDisplay(ctx: Pick<CommandContext, 'json' | 'io'>): boolean {
  return Boolean(!ctx.json && ctx.io.isTty && process.stdout.isTTY);
}

export function formatClackIntroTitle(color: boolean, subtitle?: string): string {
  const s = ansi(color);
  const badge = color
    ? `\x1b[1;38;2;9;9;11;48;2;56;189;248m relayhub \x1b[0m ${s.muted('v2.3.0')}`
    : 'relayhub v2.3.0';
  if (!subtitle) return badge;
  return `${badge}  ${s.muted('·')}  ${s.secondary(subtitle)}`;
}

export function unwrapPrompt<T>(
  value: T,
  cancelMessage = 'Dibatalkan oleh pengguna.'
): Exclude<T, symbol> {
  if (p.isCancel(value)) {
    p.cancel(cancelMessage);
    throw new ClackCancelError(cancelMessage);
  }
  return value as Exclude<T, symbol>;
}

export async function ensureClackAuth(rt: RuntimeHandle): Promise<void> {
  if (!rt.authRequired) return;

  p.log.warn('Server RelayHub ini dikunci dengan Dashboard Password.');
  while (rt.authRequired) {
    const pwd = unwrapPrompt(
      await p.password({
        message: 'Masukkan Dashboard Password untuk melanjutkan',
        validate: (v) => (!v || !v.trim() ? 'Password wajib diisi.' : undefined),
      }),
      'Autentikasi dibatalkan.'
    ).trim();

    try {
      await withClackSpinner(
        true,
        'Memverifikasi password...',
        'Autentikasi berhasil.',
        async () => {
          await rt.client.login(pwd);
          rt.client.setToken(pwd);
          rt.authRequired = false;
        },
        'Password salah.'
      );
    } catch {
      p.log.error('Password salah — silakan coba lagi (atau tekan Esc untuk batal).');
    }
  }
}

export async function withClackSpinner<T>(
  enabled: boolean,
  startMessage: string,
  stopMessage: string | ((result: T) => string),
  task: () => Promise<T>,
  errorMessage?: string
): Promise<T> {
  if (!enabled) {
    return task();
  }
  const spin = p.spinner();
  spin.start(startMessage);
  try {
    const result = await task();
    const doneMsg = typeof stopMessage === 'function' ? stopMessage(result) : stopMessage;
    spin.stop(doneMsg);
    return result;
  } catch (err) {
    const msg = errorMessage ?? (err instanceof Error ? err.message : String(err));
    spin.error(msg);
    throw err;
  }
}

// Reusable field-level validators for Clack prompts (pure & unit-testable)

export function validateRequiredText(raw: string | undefined, label = 'Input'): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return `${label} wajib diisi.`;
  return undefined;
}

export function validateHandleInput(raw: string | undefined, label = 'Handle'): string | undefined {
  const trimmed = (raw ?? '').trim().replace(/^@+/, '');
  if (!trimmed) return `${label} wajib diisi (contoh: @username).`;
  if (/\s/.test(trimmed)) return `${label} tidak boleh mengandung spasi.`;
  if (trimmed.length < 2) return `${label} terlalu pendek (minimal 2 karakter).`;
  return undefined;
}

export function validateHttpUrl(raw: string | undefined, label = 'URL'): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return `${label} wajib diisi.`;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return `${label} harus diawali http:// atau https://.`;
    }
    return undefined;
  } catch {
    return `Format ${label} tidak valid (contoh: https://example.com/feed.xml).`;
  }
}

export function validateGitHubRepo(raw: string | undefined): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'Repo GitHub wajib diisi (format: owner/repo).';
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)) {
    return 'Gunakan format owner/repo (contoh: vercel/next.js).';
  }
  return undefined;
}

export function validateIntervalSeconds(raw: string | undefined): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return undefined; // default applies
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 15 || n > 86400) {
    return 'Interval harus angka bulat antara 15 sampai 86400 detik.';
  }
  return undefined;
}

export function validateWhatsAppTarget(
  raw: string | undefined,
  kind: 'channel' | 'group'
): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return kind === 'channel'
      ? 'Masukkan JID Channel (@newsletter) atau link whatsapp.com/channel/...'
      : 'Masukkan JID Group (@g.us).';
  }
  if (kind === 'channel') {
    const ok =
      trimmed.endsWith('@newsletter') ||
      /whatsapp\.com\/channel\/[A-Za-z0-9_-]+/i.test(trimmed);
    if (!ok) {
      return 'Gunakan JID @newsletter atau URL https://whatsapp.com/channel/...';
    }
    return undefined;
  }
  if (!trimmed.endsWith('@g.us')) {
    return 'JID WhatsApp Group harus berakhiran @g.us.';
  }
  return undefined;
}

export function validateBroadcastText(raw: string | undefined): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'Isi pesan broadcast tidak boleh kosong.';
  if (trimmed.length > 4096) return 'Pesan terlalu panjang (maksimal 4096 karakter).';
  return undefined;
}
