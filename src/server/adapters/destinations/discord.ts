import type { DestinationRecord, DiscordConfig } from '../../../shared/types.js';
import type { DestinationAdapter, PublishPayload } from './types.js';

export const discordAdapter: DestinationAdapter = {
  type: 'discord',
  label: 'Discord Webhook',

  validateConfig(config) {
    const webhookUrl = String(config.webhookUrl ?? '').trim();
    if (!webhookUrl.startsWith('https://discord.com/api/webhooks/') && !webhookUrl.startsWith('https://discordapp.com/api/webhooks/')) {
      throw new Error('URL Discord Webhook tidak valid');
    }
  },

  async publish(
    destination: DestinationRecord,
    payload: PublishPayload
  ): Promise<{ externalMessageId: string }> {
    const cfg = destination.config as DiscordConfig;
    const images = payload.media.filter((m) => m.type === 'image');
    const embeds = images.slice(0, 4).map((img) => ({ image: { url: img.url } }));

    const res = await fetch(`${cfg.webhookUrl}?wait=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: payload.text.slice(0, 2000),
        embeds: embeds.length > 0 ? embeds : undefined,
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Discord Webhook ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { externalMessageId: String(data.id ?? Date.now()) };
  },
};
