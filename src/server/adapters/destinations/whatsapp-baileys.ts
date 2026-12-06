import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';
import type { WhatsAppChannelInfo, WhatsAppSessionStatus } from '../../../shared/types.js';
import type { PublishPayload } from './types.js';
import { hubEvents } from '../../engine/events.js';
import { logger } from '../../logger.js';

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
        browser: Browsers.macOS('Chrome'),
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
    const meta = await this.sock.newsletterMetadata(parsed.kind, parsed.value);
    if (!meta?.id) {
      throw new Error(`Saluran WhatsApp tidak ditemukan untuk "${rawRef}".`);
    }

    return {
      id: meta.id,
      name: meta.name || meta.id,
      subscribersCount: meta.subscribers,
      role: 'ADMIN/OWNER',
    };
  }

  async listOwnedChannels(): Promise<WhatsAppChannelInfo[]> {
    return [];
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
        const res = await this.sock.sendMessage(jid, {
          image: { url: images[0].url },
          caption: payload.text,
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
