import type { DestinationRecord, TelegramConfig } from '../../../shared/types.js';
import type { DestinationAdapter, PublishPayload } from './types.js';
import { DestinationRateLimitError, parseRetryAfterHeader } from './rate-limit.js';

export const telegramAdapter: DestinationAdapter = {
  type: 'telegram',
  label: 'Telegram Channel / Group',

  validateConfig(config) {
    const botToken = String(config.botToken ?? '').trim();
    const chatId = String(config.chatId ?? '').trim();
    if (!botToken || !chatId) {
      throw new Error('Bot Token dan Chat ID Telegram wajib diisi');
    }
  },

  async publish(
    destination: DestinationRecord,
    payload: PublishPayload
  ): Promise<{ externalMessageId: string }> {
    const cfg = destination.config as TelegramConfig;
    const base = `https://api.telegram.org/bot${cfg.botToken}`;
    const mediaItems = payload.media
      .filter((m) => m.type === 'video' || m.type === 'gif' || m.type === 'image')
      .slice(0, 10);

    let res: Response;
    if (mediaItems.length >= 2) {
      const hasBuffers = mediaItems.some((m) => Boolean(m.buffer));
      if (hasBuffers) {
        const form = new FormData();
        form.append('chat_id', cfg.chatId);
        const descriptors = mediaItems.map((item, idx) => {
          const isVideo = item.type === 'video' || item.type === 'gif';
          let mediaRef = item.url;
          if (item.buffer) {
            const fieldName = `file_${idx}`;
            const defaultMime = isVideo ? 'video/mp4' : 'image/jpeg';
            const defaultName = isVideo ? `video-${idx + 1}.mp4` : `image-${idx + 1}.jpg`;
            form.append(
              fieldName,
              new Blob([new Uint8Array(item.buffer)], { type: item.mimeType || defaultMime }),
              item.filename || defaultName
            );
            mediaRef = `attach://${fieldName}`;
          }
          return {
            type: isVideo ? 'video' : 'photo',
            media: mediaRef,
            ...(idx === 0 && payload.text ? { caption: payload.text.slice(0, 1024) } : {}),
          };
        });
        form.append('media', JSON.stringify(descriptors));
        res = await fetch(`${base}/sendMediaGroup`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(45_000),
        });
      } else {
        const descriptors = mediaItems.map((item, idx) => ({
          type: item.type === 'video' || item.type === 'gif' ? 'video' : 'photo',
          media: item.url,
          ...(idx === 0 && payload.text ? { caption: payload.text.slice(0, 1024) } : {}),
        }));
        res = await fetch(`${base}/sendMediaGroup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: cfg.chatId, media: descriptors }),
          signal: AbortSignal.timeout(35_000),
        });
      }
    } else if (mediaItems.length === 1) {
      const primary = mediaItems[0];
      const isVideo = primary.type === 'video' || primary.type === 'gif';
      if (primary.buffer) {
        const form = new FormData();
        form.append('chat_id', cfg.chatId);
        form.append('caption', payload.text.slice(0, 1024));
        form.append(
          isVideo ? 'video' : 'photo',
          new Blob([new Uint8Array(primary.buffer)], {
            type: primary.mimeType || (isVideo ? 'video/mp4' : 'image/jpeg'),
          }),
          primary.filename || (isVideo ? 'video.mp4' : 'watermarked.jpg')
        );
        res = await fetch(`${base}/${isVideo ? 'sendVideo' : 'sendPhoto'}`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(isVideo ? 45_000 : 25_000),
        });
      } else {
        const endpoint = isVideo ? 'sendVideo' : 'sendPhoto';
        const body = isVideo
          ? { chat_id: cfg.chatId, video: primary.url, caption: payload.text.slice(0, 1024) }
          : { chat_id: cfg.chatId, photo: primary.url, caption: payload.text.slice(0, 1024) };
        res = await fetch(`${base}/${endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(25_000),
        });
      }
    } else {
      res = await fetch(`${base}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cfg.chatId,
          text: payload.text,
          disable_web_page_preview: false,
        }),
        signal: AbortSignal.timeout(25_000),
      });
    }

    const data = (await res.json()) as {
      ok?: boolean;
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
      result?: { message_id?: number } | Array<{ message_id?: number }>;
    };
    if (!res.ok || !data.ok) {
      if (res.status === 429 || data.error_code === 429) {
        const retryAfter =
          data.parameters?.retry_after ?? parseRetryAfterHeader(res) ?? 30;
        throw new DestinationRateLimitError(
          `Telegram rate limit (429): ${data.description ?? res.statusText}`,
          retryAfter
        );
      }
      throw new Error(`Telegram error: ${data.description ?? res.statusText}`);
    }

    const firstResult = Array.isArray(data.result) ? data.result[0] : data.result;
    return { externalMessageId: String(firstResult?.message_id ?? Date.now()) };
  },
};
