import type { DestinationRecord, DiscordConfig } from '../../../shared/types.js';
import type { DestinationAdapter, PreparedMediaAttachment, PublishPayload } from './types.js';
import { DestinationRateLimitError, parseRetryAfterHeader } from './rate-limit.js';

export const MAX_DISCORD_UPLOAD_BYTES = 10 * 1024 * 1024;

export const discordAdapter: DestinationAdapter = {
  type: 'discord',
  label: 'Discord Webhook',

  validateConfig(config) {
    const webhookUrl = String(config.webhookUrl ?? '').trim();
    if (
      !webhookUrl.startsWith('https://discord.com/api/webhooks/') &&
      !webhookUrl.startsWith('https://discordapp.com/api/webhooks/')
    ) {
      throw new Error('URL Discord Webhook tidak valid');
    }
  },

  async publish(
    destination: DestinationRecord,
    payload: PublishPayload
  ): Promise<{ externalMessageId: string }> {
    const cfg = destination.config as DiscordConfig;
    const images = payload.media.filter((m) => m.type === 'image').slice(0, 4);
    const videos = payload.media.filter((m) => m.type === 'video' || m.type === 'gif').slice(0, 2);

    const uploadableVideos: PreparedMediaAttachment[] = [];
    const fallbackThumbs: string[] = [];
    let needsSourceLinkFallback = false;

    for (const vid of videos) {
      if (vid.buffer && vid.buffer.byteLength > 0 && vid.buffer.byteLength <= MAX_DISCORD_UPLOAD_BYTES) {
        uploadableVideos.push(vid);
      } else {
        needsSourceLinkFallback = true;
        if (vid.thumbnailUrl && /^https?:\/\//i.test(vid.thumbnailUrl)) {
          fallbackThumbs.push(vid.thumbnailUrl);
        }
      }
    }

    let content = payload.text;
    if (needsSourceLinkFallback && payload.sourceUrl && !content.includes(payload.sourceUrl)) {
      content = `${content}\n\n${payload.sourceUrl}`.trim();
    }
    content = content.slice(0, 2000);

    const hasFileUploads =
      uploadableVideos.length > 0 || images.some((img) => Boolean(img.buffer));

    let res: Response;
    if (hasFileUploads) {
      const form = new FormData();
      let fileIndex = 0;
      const embeds: Array<{ image: { url: string } }> = [];

      for (const vid of uploadableVideos) {
        const fname = vid.filename || `video-${fileIndex + 1}.mp4`;
        form.append(
          `files[${fileIndex}]`,
          new Blob([new Uint8Array(vid.buffer!)], { type: vid.mimeType || 'video/mp4' }),
          fname
        );
        fileIndex += 1;
      }

      for (const img of images) {
        if (img.buffer) {
          const fname = img.filename || `image-${fileIndex + 1}.jpg`;
          form.append(
            `files[${fileIndex}]`,
            new Blob([new Uint8Array(img.buffer)], { type: img.mimeType || 'image/jpeg' }),
            fname
          );
          embeds.push({ image: { url: `attachment://${fname}` } });
          fileIndex += 1;
        } else {
          embeds.push({ image: { url: img.url } });
        }
      }

      for (const thumbUrl of fallbackThumbs) {
        embeds.push({ image: { url: thumbUrl } });
      }

      form.append(
        'payload_json',
        JSON.stringify({
          content,
          embeds: embeds.length > 0 ? embeds.slice(0, 4) : undefined,
        })
      );

      res = await fetch(`${cfg.webhookUrl}?wait=true`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(uploadableVideos.length > 0 ? 45_000 : 25_000),
      });
    } else {
      const embeds = [
        ...images.map((img) => ({ image: { url: img.url } })),
        ...fallbackThumbs.map((url) => ({ image: { url } })),
      ].slice(0, 4);
      res = await fetch(`${cfg.webhookUrl}?wait=true`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content,
          embeds: embeds.length > 0 ? embeds : undefined,
        }),
        signal: AbortSignal.timeout(20_000),
      });
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (res.status === 429) {
        let bodyRetryAfter: number | null = null;
        try {
          const parsed = JSON.parse(errText) as { retry_after?: number };
          if (typeof parsed?.retry_after === 'number') bodyRetryAfter = parsed.retry_after;
        } catch {
          // not JSON — fall back to the Retry-After header below
        }
        const retryAfter = parseRetryAfterHeader(res) ?? bodyRetryAfter ?? 30;
        throw new DestinationRateLimitError(
          `Discord Webhook rate limited (429): ${errText.slice(0, 200)}`,
          retryAfter
        );
      }
      throw new Error(`Discord Webhook ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { externalMessageId: String(data.id ?? Date.now()) };
  },
};
