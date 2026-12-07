import QRCode from 'qrcode';
import type {
  AppSettings,
  WhatsAppChannelInfo,
  WhatsAppSessionStatus,
} from '../../../shared/types.js';
import type { PublishPayload } from './types.js';

const REQUEST_TIMEOUT_MS = 35_000;

interface WahaMessageResponse {
  id?: string | { _serialized?: string; id?: string };
  key?: { id?: string; remoteJid?: string };
}

function extractMessageId(res: WahaMessageResponse): string {
  if (typeof res.id === 'string' && res.id) return res.id;
  if (typeof res.id === 'object' && res.id?._serialized) return res.id._serialized;
  if (typeof res.id === 'object' && res.id?.id) return res.id.id;
  if (res.key?.id) return res.key.id;
  return `waha-${Date.now()}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class WahaClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly session: string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  static fromSettings(settings: AppSettings, fetchImpl: typeof fetch = fetch): WahaClient {
    return new WahaClient(
      settings.wahaBaseUrl.replace(/\/+$/, ''),
      settings.wahaApiKey,
      settings.wahaSession || 'default',
      fetchImpl
    );
  }

  private headers(accept = 'application/json'): Record<string, string> {
    const h: Record<string, string> = {
      Accept: accept,
      'Content-Type': 'application/json',
    };
    if (this.apiKey) {
      h['X-Api-Key'] = this.apiKey;
    }
    return h;
  }

  private async requestJson<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: this.headers(),
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new Error(
        `Server WAHA tidak berjalan di ${this.baseUrl}. Jalankan Docker WAHA atau pindah ke Mode Lokal (Baileys) tanpa Docker.`
      );
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`WAHA ${res.status} (${path}): ${text.slice(0, 240)}`);
    }

    return (await res.json()) as T;
  }

  async getSessionStatus(): Promise<WhatsAppSessionStatus> {
    try {
      const res = await this.requestJson<{
        status?: string;
        me?: { id?: string; pushName?: string };
      }>('GET', `/api/sessions/${encodeURIComponent(this.session)}`);

      const raw = (res.status ?? '').toUpperCase();
      if (raw === 'WORKING') {
        return {
          driver: 'waha',
          status: 'CONNECTED',
          phone: res.me?.id?.replace(/@.*$/, ''),
          detail: res.me?.pushName || 'Terhubung via WAHA',
        };
      }
      if (raw === 'SCAN_QR_CODE') {
        return { driver: 'waha', status: 'SCAN_QR', detail: 'Menunggu scan QR WhatsApp' };
      }
      if (raw === 'STARTING') {
        return { driver: 'waha', status: 'CONNECTING', detail: 'Memulai sesi WAHA...' };
      }
      return { driver: 'waha', status: 'DISCONNECTED', detail: `Status WAHA: ${raw || 'STOPPED'}` };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('404')) {
        return { driver: 'waha', status: 'DISCONNECTED', detail: 'Sesi belum dibuat di WAHA' };
      }
      return {
        driver: 'waha',
        status: 'ERROR',
        detail: msg,
      };
    }
  }

  async startSession(): Promise<void> {
    try {
      await this.requestJson('POST', '/api/sessions', {
        name: this.session,
        start: true,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!msg.includes('422') && !msg.includes('already')) {
        throw error;
      }
      await this.requestJson('POST', `/api/sessions/${encodeURIComponent(this.session)}/start`, {});
    }
  }

  async disconnect(wipeAuth = false): Promise<void> {
    const endpoint = wipeAuth
      ? `/api/sessions/${encodeURIComponent(this.session)}/logout`
      : `/api/sessions/${encodeURIComponent(this.session)}/stop`;
    await this.requestJson('POST', endpoint, {});
  }

  async getQr(): Promise<{ qrDataUrl: string | null; qrText: string | null }> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/${encodeURIComponent(this.session)}/auth/qr?format=raw`,
      {
        method: 'GET',
        headers: this.headers(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }
    );

    if (!res.ok) return { qrDataUrl: null, qrText: null };
    const data = (await res.json()) as { value?: string };
    if (!data.value) return { qrDataUrl: null, qrText: null };
    const qrDataUrl = await QRCode.toDataURL(data.value, { margin: 2, width: 280 });
    return { qrDataUrl, qrText: data.value };
  }

  async getQrDataUrl(): Promise<string | null> {
    const { qrDataUrl } = await this.getQr();
    return qrDataUrl;
  }

  async listOwnedChannels(): Promise<WhatsAppChannelInfo[]> {
    const roles = ['OWNER', 'ADMIN'];
    const map = new Map<string, WhatsAppChannelInfo>();

    for (const role of roles) {
      try {
        const list = await this.requestJson<
          Array<{ id: string; name?: string; role?: string; subscribersCount?: number }>
        >('GET', `/api/${encodeURIComponent(this.session)}/channels?role=${role}`);

        for (const ch of list) {
          if (!ch.id) continue;
          map.set(ch.id, {
            id: ch.id,
            name: ch.name || ch.id,
            role: ch.role || role,
            subscribersCount: ch.subscribersCount,
          });
        }
      } catch {
        // Some WAHA engines only accept OWNER filter
      }
    }

    return Array.from(map.values());
  }

  async resolveChannelInfo(rawRef: string): Promise<WhatsAppChannelInfo> {
    const trimmed = rawRef.trim();
    if (trimmed.endsWith('@newsletter')) {
      return { id: trimmed, name: trimmed };
    }

    let code = trimmed;
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const parsed = new URL(trimmed);
      code = parsed.pathname.split('/').filter(Boolean).at(-1) ?? trimmed;
    }

    const res = await this.requestJson<{ id?: string; name?: string; role?: string; subscribersCount?: number }>(
      'GET',
      `/api/${encodeURIComponent(this.session)}/channels/${encodeURIComponent(code)}`
    );

    if (!res.id) {
      throw new Error(`Saluran WA tidak ditemukan untuk referensi: ${rawRef}`);
    }
    return {
      id: res.id,
      name: res.name || res.id,
      role: res.role,
      subscribersCount: res.subscribersCount,
    };
  }

  async resolveChannelJid(rawRef: string): Promise<string> {
    const trimmed = rawRef.trim();
    if (trimmed.endsWith('@newsletter') || trimmed.endsWith('@g.us') || trimmed.endsWith('@c.us')) {
      return trimmed;
    }
    const info = await this.resolveChannelInfo(trimmed);
    return info.id;
  }

  async publish(channelRef: string, payload: PublishPayload): Promise<{ externalMessageId: string }> {
    const chatId = await this.resolveChannelJid(channelRef);
    const videos = payload.media.filter((m) => m.type === 'video' || m.type === 'gif');
    const images = payload.media.filter((m) => m.type === 'image');

    if (videos.length > 0) {
      const primary = videos[0];
      const res = await this.requestJson<WahaMessageResponse>('POST', '/api/sendVideo', {
        session: this.session,
        chatId,
        caption: payload.text,
        file: primary.buffer
          ? {
              mimetype: primary.mimeType || 'video/mp4',
              filename: primary.filename || 'video.mp4',
              data: primary.buffer.toString('base64'),
            }
          : {
              mimetype: primary.mimeType || 'video/mp4',
              filename: primary.filename || 'video.mp4',
              url: primary.url,
            },
      });
      return { externalMessageId: extractMessageId(res) };
    }

    if (images.length > 0) {
      const toWahaFile = (img: (typeof images)[number], fallbackName: string) =>
        img.buffer
          ? {
              mimetype: img.mimeType || 'image/jpeg',
              filename: img.filename || fallbackName,
              data: img.buffer.toString('base64'),
            }
          : {
              mimetype: img.mimeType || 'image/jpeg',
              filename: img.filename || fallbackName,
              url: img.url,
            };

      const firstRes = await this.requestJson<WahaMessageResponse>('POST', '/api/sendImage', {
        session: this.session,
        chatId,
        caption: payload.text,
        file: toWahaFile(images[0], 'image.jpg'),
      });

      for (let i = 1; i < images.length; i += 1) {
        await sleep(1500);
        await this.requestJson<WahaMessageResponse>('POST', '/api/sendImage', {
          session: this.session,
          chatId,
          caption: '',
          file: toWahaFile(images[i], `image-${i + 1}.jpg`),
        });
      }

      return { externalMessageId: extractMessageId(firstRes) };
    }

    const res = await this.requestJson<WahaMessageResponse>('POST', '/api/sendText', {
      session: this.session,
      chatId,
      text: payload.text,
    });
    return { externalMessageId: extractMessageId(res) };
  }
}
