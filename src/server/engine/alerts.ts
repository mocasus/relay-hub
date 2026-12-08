import { hubEvents, type HubEvent } from './events.js';
import type { RelayRepository } from '../db/repositories.js';

export const DEFAULT_ALERT_COOLDOWN_MS = 30 * 60 * 1000;

const lastAlertSentAt = new Map<string, number>();

export interface SystemAlertOptions {
  webhookUrl: string;
  eventKey: string;
  event: string;
  content: string;
  meta?: Record<string, unknown>;
  cooldownMs?: number;
  fetchImpl?: typeof fetch;
}

export function resetAlertCooldowns(): void {
  lastAlertSentAt.clear();
}

export function isXAuthFailure(message: string): boolean {
  return /\b(401|403)\b|unauthorized|cookie|expired|unauthenticated|auth_token|ct0|login required|guest token/i.test(
    message
  );
}

export async function sendSystemAlert(opts: SystemAlertOptions): Promise<boolean> {
  const url = opts.webhookUrl.trim();
  if (!url) return false;

  const cooldownMs = opts.cooldownMs ?? DEFAULT_ALERT_COOLDOWN_MS;
  const now = Date.now();
  if (cooldownMs > 0) {
    const prev = lastAlertSentAt.get(opts.eventKey) ?? 0;
    if (prev > 0 && now - prev < cooldownMs) {
      return false;
    }
    lastAlertSentAt.set(opts.eventKey, now);
  }

  const doFetch = opts.fetchImpl ?? fetch;
  try {
    const res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: opts.content,
        event: opts.event,
        ...opts.meta,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok;
  } catch {
    if (cooldownMs > 0) {
      lastAlertSentAt.delete(opts.eventKey);
    }
    return false;
  }
}

export function attachSystemAlertListeners(
  repo: RelayRepository,
  opts?: { fetchImpl?: typeof fetch; cooldownMs?: number }
): () => void {
  const listener = (evt: HubEvent) => {
    if (evt.type !== 'whatsapp.updated') return;
    if (evt.payload.reason !== 'logged_out') return;

    const accountId = String(evt.payload.accountId ?? 'primary');
    let webhookUrl = '';
    try {
      webhookUrl = repo.getSettings().alertWebhookUrl.trim();
    } catch {
      return;
    }
    if (!webhookUrl) return;

    void sendSystemAlert({
      webhookUrl,
      eventKey: `whatsapp.logged_out:${accountId}`,
      event: 'whatsapp.logged_out',
      content: `[RelayHub Alert] Sesi WhatsApp (${accountId}) logout dari HP. Buka RelayHub dan Scan QR ulang agar auto-post tetap berjalan.`,
      meta: { accountId, status: 'DISCONNECTED', reason: 'logged_out' },
      cooldownMs: opts?.cooldownMs,
      fetchImpl: opts?.fetchImpl,
    });
  };
  hubEvents.on('event', listener);
  return () => {
    hubEvents.off('event', listener);
  };
}
