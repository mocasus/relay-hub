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
    const images = payload.media.filter((m) => m.type === 'image').slice(0, 4);
    const hasBuffers = images.some((img) => Boolean(img.buffer));

    let res: Response;
    if (hasBuffers) {
      const form = new FormData();
      const embeds = images.map((img, idx) => {
        if (img.buffer) {
          const fname = img.filename || `image-${idx}.jpg`;
          form.append(
            `files[${idx}]`,
            new Blob([new Uint8Array(img.buffer)], { type: img.mimeType || 'image/jpeg' }),
            fname
          );
          return { image: { url: `attachment://${fname}` } };
        }
        return { image: { url: img.url } };
      });
      form.append(
        'payload_json',
        JSON.stringify({
          content: payload.text.slice(0, 2000),
          embeds: embeds.length > 0 ? embeds : undefined,
        })
      );
      res = await fetch(`${cfg.webhookUrl}?wait=true`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(25_000),
      });
    } else {
      const embeds = images.map((img) => ({ image: { url: img.url } }));
      res = await fetch(`${cfg.webhookUrl}?wait=true`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: payload.text.slice(0, 2000),
          embeds: embeds.length > 0 ? embeds : undefined,
        }),
        signal: AbortSignal.timeout(20_000),
      });
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Discord Webhook ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { externalMessageId: String(data.id ?? Date.now()) };
  },
};
