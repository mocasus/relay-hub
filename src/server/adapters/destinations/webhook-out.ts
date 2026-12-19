import type { DestinationRecord, OutboundWebhookConfig } from '../../../shared/types.js';
import type { DestinationAdapter, PublishPayload } from './types.js';
import { DestinationRateLimitError, parseRetryAfterHeader } from './rate-limit.js';

export const outboundWebhookAdapter: DestinationAdapter = {
  type: 'webhook-out',
  label: 'Custom Outbound Webhook (JSON)',

  validateConfig(config) {
    const url = String(config.url ?? '').trim();
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      throw new Error('URL Outbound Webhook harus diawali http:// atau https://');
    }
  },

  async publish(
    destination: DestinationRecord,
    payload: PublishPayload
  ): Promise<{ externalMessageId: string }> {
    const cfg = destination.config as OutboundWebhookConfig;
    const targetUrl = cfg.url?.trim();
    if (!targetUrl) throw new Error('URL Outbound Webhook belum diisi');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'RelayHub/2.0',
    };

    const secretHeader = cfg.secretHeader?.trim() || 'X-RelayHub-Secret';
    if (cfg.secretValue?.trim()) {
      headers[secretHeader] = cfg.secretValue.trim();
    }

    const body = {
      event: 'relayhub.post',
      timestamp: new Date().toISOString(),
      destination: {
        id: destination.id,
        name: destination.name,
        workspaceId: destination.workspaceId,
      },
      text: payload.text,
      sourceUrl: payload.sourceUrl ?? null,
      media: payload.media.map((m) => ({
        type: m.type,
        url: m.url,
        mimeType: m.mimeType,
        filename: m.filename,
      })),
    };

    const res = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (res.status === 429) {
        throw new DestinationRateLimitError(
          `Webhook rate limited (429): ${errText.slice(0, 200)}`,
          parseRetryAfterHeader(res) ?? 30
        );
      }
      throw new Error(`Webhook HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string };
    return { externalMessageId: String(data.id ?? data.messageId ?? `wh-${Date.now()}`) };
  },
};
