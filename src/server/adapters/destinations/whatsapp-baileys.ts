import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  getBinaryNodeChild,
  S_WHATSAPP_NET,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';
import type { WhatsAppChannelInfo, WhatsAppSessionStatus } from '../../../shared/types.js';
import type { PublishPayload } from './types.js';
import { hubEvents } from '../../engine/events.js';
import { logger } from '../../logger.js';

const MEX_QUERY_SUBSCRIBED_NEWSLETTERS = '6388546374527196';
// PlatformType.CHROME preserves custom `os` inside "Google Chrome (Relayhub mocasus)" even on WhatsApp Business
const DEVICE_BROWSER: [string, string, string] = ['Relayhub mocasus', 'Chrome', '122.0.0'];

interface RawMexNewsletter {
  id?: string;
  name?: string;
  subscribers?: number;
  thread_metadata?: {
    name?: { text?: string };
    subscribers_count?: string | number;
    invite?: string;
  };
  viewer_metadata?: {
    role?: string;
  };
}

function mapRawNewsletter(raw: RawMexNewsletter): WhatsAppChannelInfo | null {
  if (!raw?.id) return null;
  const name = raw.thread_metadata?.name?.text || raw.name || raw.id;
  const rawSubs = raw.thread_metadata?.subscribers_count ?? raw.subscribers;
  const subscribersCount = rawSubs !== undefined && rawSubs !== null ? Number(rawSubs) : undefined;
  const role = raw.viewer_metadata?.role?.toUpperCase();
  return {
    id: raw.id,
    name,
    role,
    subscribersCount: Number.isFinite(subscribersCount) ? subscribersCount : undefined,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function parseChannelRef(rawRef: string): { kind: 'jid' | 'invite'; value: string } {
  const trimmed = rawRef.trim();
  if (trimmed.endsWith('@newsletter') || trimmed.endsWith('@g.us') || trimmed.endsWith('@s.whatsapp.net')) {
    return { kind: 'jid', value: trimmed };
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const parsed = new URL(trimmed);
    const code = parsed.pathname.split('/').filter(Boolean).at(-1) ?? trimmed;
    return { kind: 'invite', value: code };
  }
  return { kind: 'invite', value: trimmed };
}

class LocalBaileysManager {
  private sock: WASocket | null = null;
  private status: WhatsAppSessionStatus['status'] = 'DISCONNECTED';
  private detail = 'Siap dihubungkan (mode lokal tanpa Docker). Klik Scan QR untuk mulai.';
  private phone: string | undefined;
  private latestQrDataUrl: string | null = null;
  private connecting = false;
  private manualDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;

  hasSavedAuth(dataDir: string): boolean {
    return fs.existsSync(path.join(dataDir, 'baileys-auth', 'creds.json'));
  }

  getStatus(): WhatsAppSessionStatus {
    return {
      driver: 'baileys',
      status: this.status,
      phone: this.phone,
      detail: this.detail,
    };
  }

  getQrDataUrl(): string | null {
    return this.latestQrDataUrl;
  }

  async connect(dataDir: string): Promise<void> {
    if (this.connecting || this.status === 'CONNECTED') return;
    this.manualDisconnect = false;
    this.connecting = true;
    this.status = 'CONNECTING';
    this.detail = 'Membuat koneksi WhatsApp Web lokal...';
    hubEvents.publish('whatsapp.updated', { status: this.status });

    const authDir = path.join(dataDir, 'baileys-auth');
    fs.mkdirSync(authDir, { recursive: true });

    try {
      const { state, saveCreds } = await useMultiFileAuthState(authDir);
      // Prefer live WhatsApp Web version; GitHub baileys-version.json can 404 and cause WA 405 rejections
      let version: [number, number, number];
      try {
        const waWeb = await fetchLatestWaWebVersion({});
        version = waWeb.version;
      } catch {
        const fallback = await fetchLatestBaileysVersion();
        version = fallback.version;
      }

      const sock = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: false,
        logger: pino({ level: 'silent' }),
        browser: DEVICE_BROWSER,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        // RelayHub only publishes to WhatsApp Channels; skip noisy personal/group session decrypts
        shouldIgnoreJid: (jid) => Boolean(jid && !jid.endsWith('@newsletter')),
      });

      this.sock = sock;
      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.status = 'SCAN_QR';
          this.detail = 'Scan QR Code menggunakan WhatsApp di HP kamu';
          this.latestQrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 280 });
          hubEvents.publish('whatsapp.updated', { status: 'SCAN_QR' });
        }

        if (connection === 'open') {
          this.status = 'CONNECTED';
          this.latestQrDataUrl = null;
          this.phone = sock.user?.id?.split(':')[0];
          this.detail = `Terhubung sebagai ${sock.user?.name || this.phone || 'WhatsApp'} (Mode Lokal)`;
          this.connecting = false;
          hubEvents.publish('whatsapp.updated', { status: 'CONNECTED', phone: this.phone });
        }

        if (connection === 'close') {
          this.connecting = false;
          if (this.manualDisconnect) {
            this.status = 'DISCONNECTED';
            this.latestQrDataUrl = null;
            this.phone = undefined;
            this.detail = 'Sesi WhatsApp diputus.';
            this.sock = null;
            hubEvents.publish('whatsapp.updated', { status: 'DISCONNECTED' });
            return;
          }

          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output
            ?.statusCode;
          const errMsg = lastDisconnect?.error instanceof Error ? lastDisconnect.error.message : '';
          logger.warn({ statusCode, errMsg }, 'Baileys socket closed');
          const loggedOut = statusCode === DisconnectReason.loggedOut;

          if (loggedOut) {
            this.status = 'DISCONNECTED';
            this.phone = undefined;
            this.latestQrDataUrl = null;
            this.detail = 'Sesi logout dari HP. Klik Hubungkan / Scan QR untuk tautkan ulang.';
            this.sock = null;
            fs.rmSync(authDir, { recursive: true, force: true });
            hubEvents.publish('whatsapp.updated', { status: 'DISCONNECTED' });
          } else {
            this.status = 'CONNECTING';
            this.detail = statusCode
              ? `Koneksi terputus (kode ${statusCode}), menyambung ulang...`
              : 'Koneksi terputus sementara, menyambung ulang...';
            hubEvents.publish('whatsapp.updated', { status: 'CONNECTING' });
            if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => {
              void this.connect(dataDir);
            }, 4000);
          }
        }
      });
    } catch (error) {
      this.connecting = false;
      this.status = 'ERROR';
      this.detail = error instanceof Error ? error.message : String(error);
      logger.error({ err: error }, 'Baileys local connection failed');
      hubEvents.publish('whatsapp.updated', { status: 'ERROR' });
    }
  }

  async disconnect(dataDir: string, wipeAuth = false): Promise<void> {
    this.manualDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      if (wipeAuth && this.sock) {
        await this.sock.logout().catch(() => {});
      } else {
        this.sock?.end(undefined);
      }
    } catch {
      // Ignore socket close error during manual disconnect
    }
    this.sock = null;
    this.connecting = false;
    this.status = 'DISCONNECTED';
    this.phone = undefined;
    this.latestQrDataUrl = null;
    this.detail = wipeAuth
      ? 'Sesi dihapus. Klik Scan QR untuk menautkan nomor baru.'
      : 'Sesi diputus sementara.';
    if (wipeAuth) {
      fs.rmSync(path.join(dataDir, 'baileys-auth'), { recursive: true, force: true });
    }
    hubEvents.publish('whatsapp.updated', { status: 'DISCONNECTED' });
  }

  async resolveChannel(rawRef: string): Promise<WhatsAppChannelInfo> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('Hubungkan WhatsApp (Scan QR) terlebih dahulu sebelum mengecek link saluran.');
    }

    const parsed = parseChannelRef(rawRef);
    const meta = (await withTimeout(
      this.sock.newsletterMetadata(parsed.kind, parsed.value),
      15_000,
      'Permintaan cek saluran WhatsApp timeout. Pastikan koneksi internet & sesi WA stabil.'
    )) as unknown as RawMexNewsletter | null;
    const mapped = meta ? mapRawNewsletter(meta) : null;
    if (!mapped) {
      throw new Error(`Saluran WhatsApp tidak ditemukan untuk "${rawRef}".`);
    }

    return {
      ...mapped,
      role: mapped.role || 'ADMIN/OWNER',
    };
  }

  async listOwnedChannels(): Promise<WhatsAppChannelInfo[]> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('WhatsApp lokal belum terhubung. Hubungkan lewat Scan QR terlebih dahulu.');
    }

    const result = await withTimeout(
      this.sock.query({
        tag: 'iq',
        attrs: {
          id: this.sock.generateMessageTag(),
          type: 'get',
          to: S_WHATSAPP_NET,
          xmlns: 'w:mex',
        },
        content: [
          {
            tag: 'query',
            attrs: { query_id: MEX_QUERY_SUBSCRIBED_NEWSLETTERS },
            content: Buffer.from(JSON.stringify({ variables: {} }), 'utf-8'),
          },
        ],
      }),
      15_000,
      'Pemindaian daftar Saluran WA timeout. Coba klik Pindai Saluran WA lagi.'
    );

    const resultNode = getBinaryNodeChild(result, 'result');
    if (!resultNode?.content) {
      return [];
    }

    const rawText = Buffer.isBuffer(resultNode.content)
      ? resultNode.content.toString('utf-8')
      : String(resultNode.content);
    const parsed = JSON.parse(rawText) as {
      data?: { xwa2_newsletter_subscribed?: RawMexNewsletter[] };
      errors?: Array<{ message?: string }>;
    };

    if (parsed.errors && parsed.errors.length > 0 && !parsed.data?.xwa2_newsletter_subscribed) {
      throw new Error(parsed.errors.map((e) => e.message || 'GraphQL error').join(', '));
    }

    const items = parsed.data?.xwa2_newsletter_subscribed ?? [];
    const managed: WhatsAppChannelInfo[] = [];

    for (const item of items) {
      const mapped = mapRawNewsletter(item);
      if (!mapped) continue;
      if (
        mapped.role === 'OWNER' ||
        mapped.role === 'ADMIN' ||
        mapped.role === 'SUPER_ADMIN' ||
        mapped.role === 'CREATOR'
      ) {
        managed.push(mapped);
      }
    }

    return managed;
  }

  async publish(channelRef: string, payload: PublishPayload): Promise<{ externalMessageId: string }> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('WhatsApp lokal belum terhubung. Klik "Hubungkan / Scan QR" di Dashboard.');
    }

    let jid = channelRef.trim();
    if (!jid.endsWith('@newsletter') && !jid.endsWith('@g.us') && !jid.endsWith('@s.whatsapp.net')) {
      const resolved = await this.resolveChannel(jid);
      jid = resolved.id;
    }

    const videos = payload.media.filter((m) => m.type === 'video' || m.type === 'gif');
    const images = payload.media.filter((m) => m.type === 'image');

    try {
      if (videos.length > 0) {
        const res = await this.sock.sendMessage(jid, {
          video: { url: videos[0].url },
          caption: payload.text,
          mimetype: videos[0].mimeType || 'video/mp4',
        });
        return { externalMessageId: res?.key?.id || `baileys-${Date.now()}` };
      }

      if (images.length > 0) {
        const primary = images[0];
        const res = await this.sock.sendMessage(jid, {
          image: primary.buffer ? primary.buffer : { url: primary.url },
          caption: payload.text,
          mimetype: primary.mimeType || 'image/jpeg',
        });
        return { externalMessageId: res?.key?.id || `baileys-${Date.now()}` };
      }
    } catch (mediaErr) {
      logger.warn({ err: mediaErr, jid }, 'Baileys media upload failed, falling back to text post');
      const fallbackText = payload.sourceUrl
        ? `${payload.text}\n\n${payload.sourceUrl}`.trim()
        : payload.text;
      const res = await this.sock.sendMessage(jid, { text: fallbackText });
      return { externalMessageId: res?.key?.id || `baileys-fallback-${Date.now()}` };
    }

    const res = await this.sock.sendMessage(jid, { text: payload.text });
    return { externalMessageId: res?.key?.id || `baileys-${Date.now()}` };
  }
}

export const localBaileys = new LocalBaileysManager();
