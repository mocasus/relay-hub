import type { DestinationRecord, TelegramConfig } from '../../../shared/types.js';
import type { DestinationAdapter, PublishPayload } from './types.js';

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
    const video = payload.media.find((m) => m.type === 'video' || m.type === 'gif');
    const image = payload.media.find((m) => m.type === 'image');

    let res: Response;
    if (video?.buffer) {
      const form = new FormData();
      form.append('chat_id', cfg.chatId);
      form.append('caption', payload.text.slice(0, 1024));
      form.append(
        'video',
        new Blob([new Uint8Array(video.buffer)], { type: video.mimeType || 'video/mp4' }),
        video.filename || 'video.mp4'
      );
      res = await fetch(`${base}/sendVideo`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(45_000),
      });
    } else if (!video && image?.buffer) {
      const form = new FormData();
      form.append('chat_id', cfg.chatId);
      form.append('caption', payload.text.slice(0, 1024));
      form.append(
        'photo',
        new Blob([new Uint8Array(image.buffer)], { type: image.mimeType || 'image/jpeg' }),
        image.filename || 'watermarked.jpg'
      );
      res = await fetch(`${base}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(25_000),
      });
    } else {
      let endpoint = 'sendMessage';
      let body: Record<string, unknown> = {
        chat_id: cfg.chatId,
        text: payload.text,
        disable_web_page_preview: false,
      };

      if (video) {
        endpoint = 'sendVideo';
        body = { chat_id: cfg.chatId, video: video.url, caption: payload.text.slice(0, 1024) };
      } else if (image) {
        endpoint = 'sendPhoto';
        body = { chat_id: cfg.chatId, photo: image.url, caption: payload.text.slice(0, 1024) };
      }

      res = await fetch(`${base}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25_000),
      });
    }

    const data = (await res.json()) as { ok?: boolean; description?: string; result?: { message_id?: number } };
    if (!res.ok || !data.ok) {
      throw new Error(`Telegram error: ${data.description ?? res.statusText}`);
    }

    return { externalMessageId: String(data.result?.message_id ?? Date.now()) };
  },
};
