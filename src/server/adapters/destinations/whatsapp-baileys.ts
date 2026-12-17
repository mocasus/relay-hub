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
import type {
  WhatsAppBusinessProfileInfo,
  WhatsAppChannelInfo,
  WhatsAppGroupInfo,
  WhatsAppNumberLookup,
  WhatsAppSessionStatus,
} from '../../../shared/types.js';
import type { PublishPayload } from './types.js';
import { hubEvents } from '../../engine/events.js';
import { logger } from '../../logger.js';

const MEX_QUERY_SUBSCRIBED_NEWSLETTERS = '6388546374527196';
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  if (
    trimmed.endsWith('@newsletter') ||
    trimmed.endsWith('@g.us') ||
    trimmed.endsWith('@s.whatsapp.net')
  ) {
    return { kind: 'jid', value: trimmed };
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const parsed = new URL(trimmed);
    const code = parsed.pathname.split('/').filter(Boolean).at(-1) ?? trimmed;
    return { kind: 'invite', value: code };
  }
  return { kind: 'invite', value: trimmed };
}

function resolveAuthDir(dataDir: string, accountId: string): string {
  const safeId = accountId.replace(/[^a-zA-Z0-9_-]/g, '') || 'primary';
  return safeId === 'primary'
    ? path.join(dataDir, 'baileys-auth')
    : path.join(dataDir, `baileys-auth-${safeId}`);
}

function resolveContactCachePath(dataDir: string, accountId: string): string {
  const safeId = accountId.replace(/[^a-zA-Z0-9_-]/g, '') || 'primary';
  return path.join(dataDir, `wa-contacts-${safeId}.json`);
}

function extractDigitsFromJid(jid: string | null | undefined): string | null {
  if (
    !jid ||
    jid.endsWith('@g.us') ||
    jid.endsWith('@newsletter') ||
    jid.endsWith('@broadcast') ||
    jid.endsWith('@lid')
  ) {
    return null;
  }
  const left = jid.split('@')[0]?.split(':')[0] ?? '';
  const digits = left.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

function extractLidKey(jid: string | null | undefined, allowBare = false): string | null {
  if (!jid) return null;
  const trimmed = jid.trim();
  if (trimmed.endsWith('@lid')) {
    const left = trimmed.split('@')[0]?.split(':')[0]?.replace(/\D/g, '') ?? '';
    return left ? `lid:${left}` : null;
  }
  if (allowBare && !trimmed.includes('@')) {
    const digits = trimmed.replace(/\D/g, '');
    return digits.length >= 6 ? `lid:${digits}` : null;
  }
  return null;
}

interface CachedWaContact {
  name?: string;
  notify?: string;
  verifiedName?: string;
  groups?: string[];
  updatedAt: number;
}

export class BaileysSessionManager {
  private sock: WASocket | null = null;
  private status: WhatsAppSessionStatus['status'] = 'DISCONNECTED';
  private detail = 'Siap dihubungkan (mode lokal tanpa Docker). Klik Scan QR untuk mulai.';
  private phone: string | undefined;
  private latestQrDataUrl: string | null = null;
  private latestQrText: string | null = null;
  private connecting = false;
  private manualDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private contactCache = new Map<string, CachedWaContact>();
  private contactCacheLoaded = false;
  private contactSaveTimer: NodeJS.Timeout | null = null;
  private lastDataDir: string | null = null;

  constructor(public readonly accountId: string = 'primary') {}

  private loadContactCache(dataDir: string): void {
    this.lastDataDir = dataDir;
    if (this.contactCacheLoaded) return;
    this.contactCacheLoaded = true;
    try {
      const cacheFile = resolveContactCachePath(dataDir, this.accountId);
      if (!fs.existsSync(cacheFile)) return;
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as Record<string, CachedWaContact>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v === 'object') {
            this.contactCache.set(k, v);
          }
        }
      }
    } catch {
      // ignore corrupted cache
    }
  }

  private scheduleSaveContactCache(): void {
    if (!this.lastDataDir) return;
    if (this.contactSaveTimer) return;
    const targetDir = this.lastDataDir;
    this.contactSaveTimer = setTimeout(() => {
      this.contactSaveTimer = null;
      try {
        const cacheFile = resolveContactCachePath(targetDir, this.accountId);
        const obj: Record<string, CachedWaContact> = {};
        // Prioritize real named contacts over group-only memberships; cap at 25,000 entries
        const scoreEntry = (v: CachedWaContact) =>
          (v.name ? 4 : 0) + (v.verifiedName ? 3 : 0) + (v.notify ? 2 : 0) + (v.groups?.length ? 1 : 0);
        const entries = Array.from(this.contactCache.entries())
          .sort((a, b) => scoreEntry(b[1]) - scoreEntry(a[1]) || (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0))
          .slice(0, 25_000);
        for (const [k, v] of entries) {
          obj[k] = v;
        }
        fs.writeFileSync(cacheFile, JSON.stringify(obj), 'utf8');
      } catch {
        // ignore save error
      }
    }, 2_000);
    this.contactSaveTimer.unref?.();
  }

  private upsertCachedContact(
    jid: string | null | undefined,
    patch: {
      name?: string | null;
      notify?: string | null;
      verifiedName?: string | null;
      lid?: string | null;
      groupName?: string | null;
    }
  ): void {
    const keys: string[] = [];
    const digits = extractDigitsFromJid(jid);
    if (digits) keys.push(digits);
    const lidFromId = extractLidKey(jid);
    if (lidFromId) keys.push(lidFromId);
    const lidFromProp = extractLidKey(patch.lid, true);
    if (lidFromProp && !keys.includes(lidFromProp)) keys.push(lidFromProp);
    if (keys.length === 0) return;

    const name = patch.name?.trim() || undefined;
    const rawNotify = patch.notify?.trim() || undefined;
    const notify = rawNotify && !rawNotify.startsWith('Anggota grup:') ? rawNotify : undefined;
    const verifiedName = patch.verifiedName?.trim() || undefined;
    const groupName = patch.groupName?.trim() || undefined;
    if (!name && !notify && !verifiedName && !groupName) return;

    let changed = false;
    for (const key of keys) {
      const prev = this.contactCache.get(key);
      const prevGroups = Array.isArray(prev?.groups) ? prev.groups : [];
      const nextGroups =
        groupName && !prevGroups.includes(groupName)
          ? [...prevGroups, groupName].slice(0, 6)
          : prevGroups;
      const next: CachedWaContact = {
        name: name ?? prev?.name,
        notify: notify ?? prev?.notify,
        verifiedName: verifiedName ?? prev?.verifiedName,
        ...(nextGroups.length > 0 ? { groups: nextGroups } : {}),
        updatedAt: Date.now(),
      };
      if (
        prev &&
        prev.name === next.name &&
        prev.notify === next.notify &&
        prev.verifiedName === next.verifiedName &&
        prevGroups.length === nextGroups.length
      ) {
        continue;
      }
      this.contactCache.set(key, next);
      changed = true;
    }
    if (changed) {
      this.scheduleSaveContactCache();
    }
  }

  getCachedContactCount(dataDir?: string): number {
    if (dataDir) this.loadContactCache(dataDir);
    return this.contactCache.size;
  }

  getCachedContact(digitsOrJid: string, dataDir?: string, lid?: string | null): CachedWaContact | undefined {
    if (dataDir) this.loadContactCache(dataDir);
    const digits = digitsOrJid.includes('@') ? extractDigitsFromJid(digitsOrJid) : digitsOrJid.replace(/\D/g, '');
    const byPhone = digits ? this.contactCache.get(digits) : undefined;
    const lidKey = extractLidKey(lid, true) ?? extractLidKey(digitsOrJid);
    const byLid = lidKey ? this.contactCache.get(lidKey) : undefined;
    if (!byPhone && !byLid) return undefined;
    if (byPhone && !byLid) return byPhone;
    if (!byPhone && byLid) return byLid;
    // Merge phone + LID records so both saved name, pushName, verifiedName, and shared groups combine!
    const mergedGroups = Array.from(new Set([...(byPhone!.groups ?? []), ...(byLid!.groups ?? [])])).slice(0, 6);
    return {
      name: byPhone!.name ?? byLid!.name,
      notify: byPhone!.notify ?? byLid!.notify,
      verifiedName: byPhone!.verifiedName ?? byLid!.verifiedName,
      ...(mergedGroups.length > 0 ? { groups: mergedGroups } : {}),
      updatedAt: Math.max(byPhone!.updatedAt, byLid!.updatedAt),
    };
  }

  private async syncGroupContacts(): Promise<void> {
    if (!this.sock || this.status !== 'CONNECTED') return;
    try {
      const groups = await withTimeout(
        this.sock.groupFetchAllParticipating(),
        12_000,
        'Group contact sync timeout'
      );
      if (!groups || typeof groups !== 'object') return;
      for (const meta of Object.values(groups)) {
        const subject = meta?.subject?.trim();
        const participants = Array.isArray(meta?.participants) ? meta.participants : [];
        for (const pt of participants) {
          const phoneJid = pt?.jid || (pt?.id && !pt.id.endsWith('@lid') ? pt.id : undefined);
          const lidJid = pt?.lid || (pt?.id?.endsWith('@lid') ? pt.id : undefined);
          if (!phoneJid && !lidJid) continue;
          this.upsertCachedContact(phoneJid ?? lidJid, {
            lid: lidJid,
            name: pt.name,
            notify: pt.notify,
            verifiedName: pt.verifiedName,
            groupName: subject ? subject.slice(0, 48) : undefined,
          });
        }
      }
    } catch {
      // non-critical background warm-up
    }
  }

  hasSavedAuth(dataDir: string): boolean {
    return fs.existsSync(path.join(resolveAuthDir(dataDir, this.accountId), 'creds.json'));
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

  getQrText(): string | null {
    return this.latestQrText;
  }

  async connect(dataDir: string): Promise<void> {
    if (this.connecting || this.status === 'CONNECTED') return;
    this.manualDisconnect = false;
    this.connecting = true;
    this.status = 'CONNECTING';
    this.detail = 'Membuat koneksi WhatsApp Web lokal...';
    hubEvents.publish('whatsapp.updated', { accountId: this.accountId, status: this.status });

    const authDir = resolveAuthDir(dataDir, this.accountId);
    fs.mkdirSync(authDir, { recursive: true });
    this.loadContactCache(dataDir);

    try {
      const { state, saveCreds } = await useMultiFileAuthState(authDir);
      let version: [number, number, number] = [2, 3000, 1027934701];
      try {
        const waWeb = await withTimeout(fetchLatestWaWebVersion({}), 6_000, 'WA Web version timeout');
        if (waWeb.isLatest && waWeb.version) {
          version = waWeb.version;
        } else {
          const fallback = await withTimeout(fetchLatestBaileysVersion(), 5_000, 'Baileys version timeout');
          version = fallback.version;
        }
      } catch {
        // Keep known working fallback protocol version
      }

      const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: DEVICE_BROWSER,
        printQRInTerminal: false,
        markOnlineOnConnect: false,
        syncFullHistory: false,
      });

      this.sock = sock;

      // Guard raw WebSocket error events so sudden Wi-Fi drops (e.g. code 1006) never crash Node
      try {
        (sock.ws as { on?: (evt: string, fn: (err: unknown) => void) => void } | undefined)?.on?.(
          'error',
          (wsErr) => {
            logger.warn({ err: wsErr, accountId: this.accountId }, 'Baileys WebSocket error');
          }
        );
      } catch {
        // ignore
      }

      sock.ev.on('creds.update', () => {
        void saveCreds();
      });

      // Capture real-time WhatsApp contact names, PushNames & verified business names for Phone Lookup
      sock.ev.on('messaging-history.set', ({ contacts }) => {
        if (!Array.isArray(contacts)) return;
        for (const c of contacts) {
          this.upsertCachedContact(c.jid ?? c.id, {
            lid: c.lid ?? (c.id?.endsWith('@lid') ? c.id : undefined),
            name: c.name,
            notify: c.notify,
            verifiedName: c.verifiedName,
          });
        }
      });

      sock.ev.on('contacts.upsert', (contacts) => {
        if (!Array.isArray(contacts)) return;
        for (const c of contacts) {
          this.upsertCachedContact(c.jid ?? c.id, {
            lid: c.lid ?? (c.id?.endsWith('@lid') ? c.id : undefined),
            name: c.name,
            notify: c.notify,
            verifiedName: c.verifiedName,
          });
        }
      });

      sock.ev.on('contacts.update', (updates) => {
        if (!Array.isArray(updates)) return;
        for (const c of updates) {
          this.upsertCachedContact(c.jid ?? c.id, {
            lid: c.lid ?? (c.id?.endsWith('@lid') ? c.id : undefined),
            name: c.name,
            notify: c.notify,
            verifiedName: c.verifiedName,
          });
        }
      });

      sock.ev.on('messages.upsert', ({ messages }) => {
        if (!Array.isArray(messages)) return;
        for (const msg of messages) {
          if (!msg.pushName) continue;
          const keyObj = msg.key as unknown as Record<string, string | boolean | undefined>;
          const senderJid =
            (typeof keyObj?.participant === 'string' && keyObj.participant) ||
            (!keyObj?.fromMe && typeof keyObj?.remoteJid === 'string' ? keyObj.remoteJid : undefined);
          const altJid =
            (typeof keyObj?.participantAlt === 'string' && keyObj.participantAlt) ||
            (!keyObj?.fromMe && typeof keyObj?.remoteJidAlt === 'string' ? keyObj.remoteJidAlt : undefined);
          const primary = altJid && !altJid.endsWith('@lid') ? altJid : senderJid;
          const lid = senderJid?.endsWith('@lid') ? senderJid : altJid?.endsWith('@lid') ? altJid : undefined;
          this.upsertCachedContact(primary ?? lid, { lid, notify: msg.pushName });
        }
      });

      sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.status = 'SCAN_QR';
          this.latestQrText = qr;
          this.detail = 'Scan QR menggunakan WhatsApp di HP kamu (Perangkat Tertaut).';
          void QRCode.toDataURL(qr, { margin: 2, width: 280 })
            .then((url) => {
              this.latestQrDataUrl = url;
              hubEvents.publish('whatsapp.updated', { accountId: this.accountId, status: 'SCAN_QR' });
            })
            .catch(() => {});
        }

        if (connection === 'open') {
          this.connecting = false;
          this.status = 'CONNECTED';
          this.latestQrDataUrl = null;
          this.latestQrText = null;
          this.phone = sock.user?.id?.split(':')[0] ?? sock.user?.id;
          this.detail = 'Terhubung langsung via Baileys lokal.';
          logger.info({ accountId: this.accountId, phone: this.phone }, 'Local Baileys WhatsApp connected');
          hubEvents.publish('whatsapp.updated', {
            accountId: this.accountId,
            status: 'CONNECTED',
            phone: this.phone,
          });
          // Quietly warm up group participant contacts in background for Phone Lookup
          setTimeout(() => {
            void this.syncGroupContacts();
          }, 3_000).unref?.();
        }

        if (connection === 'close') {
          this.connecting = false;
          this.sock = null;
          const errObj = lastDisconnect?.error as { output?: { statusCode?: number }; message?: string } | undefined;
          const statusCode = errObj?.output?.statusCode;
          const loggedOut = statusCode === DisconnectReason.loggedOut;

          if (this.manualDisconnect) {
            this.status = 'DISCONNECTED';
            this.latestQrDataUrl = null;
            this.latestQrText = null;
            this.detail = 'Sesi WhatsApp diputus.';
          } else if (loggedOut) {
            this.status = 'DISCONNECTED';
            this.latestQrDataUrl = null;
            this.latestQrText = null;
            this.phone = undefined;
            this.detail = 'Sesi WhatsApp logout dari HP. Klik Scan QR untuk menautkan ulang.';
            fs.rmSync(authDir, { recursive: true, force: true });
          } else {
            this.status = 'CONNECTING';
            this.detail = `Koneksi terputus (kode ${statusCode ?? 'unknown'}), menyambung ulang...`;
            if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => {
              void this.connect(dataDir);
            }, 3_500);
          }

          const reason = this.manualDisconnect
            ? 'manual'
            : loggedOut
              ? 'logged_out'
              : 'reconnecting';
          hubEvents.publish('whatsapp.updated', {
            accountId: this.accountId,
            status: this.status,
            reason,
          });
        }
      });
    } catch (error) {
      this.connecting = false;
      this.status = 'ERROR';
      this.detail = error instanceof Error ? error.message : String(error);
      hubEvents.publish('whatsapp.updated', { accountId: this.accountId, status: 'ERROR' });
    }
  }

  async disconnect(dataDir: string, wipeAuth = false): Promise<void> {
    this.manualDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const sock = this.sock;
    this.sock = null;
    this.connecting = false;
    this.latestQrDataUrl = null;
    this.latestQrText = null;
    this.status = 'DISCONNECTED';
    this.phone = undefined;
    this.detail = wipeAuth ? 'Sesi WhatsApp dihapus.' : 'Sesi WhatsApp diputus.';

    if (sock) {
      try {
        if (wipeAuth) {
          await sock.logout().catch(() => {});
        }
        sock.end(undefined);
      } catch {
        // Ignore shutdown errors
      }
    }

    if (wipeAuth) {
      fs.rmSync(resolveAuthDir(dataDir, this.accountId), { recursive: true, force: true });
    }

    hubEvents.publish('whatsapp.updated', { accountId: this.accountId, status: 'DISCONNECTED' });
  }

  async resolveChannel(rawRef: string): Promise<WhatsAppChannelInfo> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('WhatsApp lokal belum terhubung. Klik "Hubungkan / Scan QR" dulu.');
    }

    const parsed = parseChannelRef(rawRef);
    const meta = await withTimeout(
      this.sock.newsletterMetadata(parsed.kind, parsed.value),
      15_000,
      'Timeout saat memeriksa saluran WhatsApp (>15 detik). Coba lagi.'
    );
    if (!meta?.id) {
      throw new Error(`Saluran WhatsApp tidak ditemukan untuk: ${rawRef}`);
    }

    const metaAny = meta as unknown as {
      id: string;
      name?: string;
      subscribers?: number;
      viewer_metadata?: { role?: string };
    };

    return {
      id: metaAny.id,
      name: metaAny.name || metaAny.id,
      role: metaAny.viewer_metadata?.role?.toUpperCase(),
      subscribersCount: metaAny.subscribers,
    };
  }

  async listOwnedChannels(): Promise<WhatsAppChannelInfo[]> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('WhatsApp lokal belum terhubung. Scan QR terlebih dahulu.');
    }

    const resultNode = await withTimeout(
      this.sock.query({
        tag: 'iq',
        attrs: {
          id: this.sock.generateMessageTag(),
          type: 'get',
          xmlns: 'w:mex',
          to: S_WHATSAPP_NET,
        },
        content: [
          {
            tag: 'query',
            attrs: { query_id: MEX_QUERY_SUBSCRIBED_NEWSLETTERS },
            content: Buffer.from(JSON.stringify({ variables: {} }), 'utf8'),
          },
        ],
      }),
      15_000,
      'WhatsApp lambat merespons daftar saluran (>15 detik). Kamu bisa tempel link saluran manual di "Tambah Tujuan".'
    );

    const resChild = getBinaryNodeChild(resultNode, 'result');
    const rawContent = resChild?.content;
    if (!rawContent) return [];

    const text = Buffer.isBuffer(rawContent) ? rawContent.toString('utf8') : String(rawContent);
    const parsed = JSON.parse(text) as {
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

  async listJoinedGroups(): Promise<WhatsAppGroupInfo[]> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('WhatsApp lokal belum terhubung. Scan QR terlebih dahulu.');
    }

    const groupsMap = await withTimeout(
      this.sock.groupFetchAllParticipating(),
      15_000,
      'Timeout saat memuat daftar Grup WhatsApp (>15 detik). Coba lagi.'
    );

    return Object.values(groupsMap)
      .filter((g) => Boolean(g?.id))
      .map((g) => ({
        id: g.id,
        name: g.subject || g.id,
        participantsCount: Array.isArray(g.participants) ? g.participants.length : undefined,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }

  async publish(
    targetRef: string,
    payload: PublishPayload,
    opts?: { interMediaDelayMs?: number }
  ): Promise<{ externalMessageId: string }> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error(
        `Akun WhatsApp "${this.accountId}" belum terhubung. Klik "Hubungkan / Scan QR" di Dashboard.`
      );
    }

    let jid = targetRef.trim();
    if (!jid.endsWith('@newsletter') && !jid.endsWith('@g.us') && !jid.endsWith('@s.whatsapp.net')) {
      const resolved = await this.resolveChannel(jid);
      jid = resolved.id;
    }

    const mediaItems = payload.media.filter(
      (m) => m.type === 'video' || m.type === 'gif' || m.type === 'image'
    );
    const gapMs = opts?.interMediaDelayMs ?? 1200;

    if (mediaItems.length > 0) {
      const sendOneMedia = async (item: (typeof mediaItems)[number], caption: string) => {
        if (item.type === 'video' || item.type === 'gif') {
          return this.sock!.sendMessage(jid, {
            video: item.buffer ? item.buffer : { url: item.url },
            caption,
            mimetype: item.mimeType || 'video/mp4',
            gifPlayback: item.type === 'gif',
          });
        }
        return this.sock!.sendMessage(jid, {
          image: item.buffer ? item.buffer : { url: item.url },
          caption,
          mimetype: item.mimeType || 'image/jpeg',
        });
      };

      let firstMessageId = '';
      try {
        const firstRes = await sendOneMedia(mediaItems[0], payload.text);
        firstMessageId = firstRes?.key?.id || `baileys-${Date.now()}`;
      } catch (mediaErr) {
        logger.warn(
          { err: mediaErr, jid, accountId: this.accountId },
          'Baileys primary media upload failed, falling back to text post'
        );
        const fallbackText = payload.sourceUrl
          ? `${payload.text}\n\n${payload.sourceUrl}`.trim()
          : payload.text;
        const res = await this.sock.sendMessage(jid, { text: fallbackText });
        return { externalMessageId: res?.key?.id || `baileys-fallback-${Date.now()}` };
      }

      for (let i = 1; i < mediaItems.length; i += 1) {
        if (gapMs > 0) await sleep(gapMs);
        try {
          await sendOneMedia(mediaItems[i], '');
        } catch (extraErr) {
          logger.warn(
            { err: extraErr, jid, accountId: this.accountId, index: i },
            'Baileys additional media item failed, continuing remaining attachments'
          );
        }
      }

      return { externalMessageId: firstMessageId };
    }

    const res = await this.sock.sendMessage(jid, { text: payload.text });
    return { externalMessageId: res?.key?.id || `baileys-${Date.now()}` };
  }

  async lookupNumber(digits: string, dataDir?: string): Promise<WhatsAppNumberLookup> {
    const clean = digits.replace(/\D/g, '');
    const cached = this.getCachedContact(clean, dataDir);
    if (!this.sock || this.status !== 'CONNECTED') {
      return {
        checked: false,
        available: false,
        accountId: this.accountId,
        registered: null,
        jid: null,
        contactName: cached?.name ?? null,
        pushName: cached?.notify ?? null,
        verifiedName: cached?.verifiedName ?? null,
        sharedGroups: cached?.groups ?? [],
        profilePicUrl: null,
        about: null,
        aboutSetAt: null,
        isBusiness: Boolean(cached?.verifiedName),
        businessProfile: null,
        error: 'Sesi WhatsApp belum terhubung.',
      };
    }

    try {
      const checkRes = await withTimeout(
        this.sock.onWhatsApp(`${clean}${S_WHATSAPP_NET}`),
        7_000,
        'Timeout memeriksa nomor di WhatsApp'
      );
      const hit = Array.isArray(checkRes) ? checkRes[0] : undefined;
      if (!hit || !hit.exists || !hit.jid) {
        return {
          checked: true,
          available: true,
          accountId: this.accountId,
          registered: false,
          jid: null,
          contactName: cached?.name ?? null,
          pushName: cached?.notify ?? null,
          verifiedName: cached?.verifiedName ?? null,
          profilePicUrl: null,
          about: null,
          aboutSetAt: null,
          isBusiness: false,
          businessProfile: null,
        };
      }

      const jid = hit.jid;
      const hitLid = typeof (hit as { lid?: unknown }).lid === 'string' ? (hit as { lid?: string }).lid : null;
      const sock = this.sock;
      const hitCached = this.getCachedContact(jid, dataDir, hitLid) ?? cached;

      const [picRes, statusRes, bizRes] = await Promise.allSettled([
        withTimeout(
          sock.profilePictureUrl(jid, 'image').catch(() => sock.profilePictureUrl(jid, 'preview')),
          5_000,
          'PP timeout'
        ),
        withTimeout(sock.fetchStatus(jid), 5_000, 'Status timeout'),
        withTimeout(sock.getBusinessProfile(jid), 5_000, 'Business profile timeout'),
      ]);

      const profilePicUrl =
        picRes.status === 'fulfilled' && typeof picRes.value === 'string' ? picRes.value : null;

      let about: string | null = null;
      let aboutSetAt: string | null = null;
      if (statusRes.status === 'fulfilled' && statusRes.value) {
        const raw = statusRes.value as unknown;
        const first = Array.isArray(raw) ? (raw[0] as Record<string, unknown> | undefined) : (raw as Record<string, unknown>);
        const nested = (first?.status && typeof first.status === 'object'
          ? (first.status as Record<string, unknown>)
          : first) as Record<string, unknown> | undefined;
        if (typeof nested?.status === 'string' && nested.status.trim()) {
          about = nested.status.trim();
        }
        if (nested?.setAt) {
          const dt = new Date(String(nested.setAt));
          if (!Number.isNaN(dt.getTime()) && dt.getTime() > 86_400_000) {
            aboutSetAt = dt.toISOString();
          }
        }
      }

      let isBusiness = false;
      let businessProfile: WhatsAppBusinessProfileInfo | null = null;
      if (bizRes.status === 'fulfilled' && bizRes.value) {
        const rawBiz = bizRes.value as {
          description?: string;
          category?: string;
          email?: string;
          website?: string[];
          address?: string;
        };
        const hasAny = Boolean(
          rawBiz.description ||
            rawBiz.category ||
            rawBiz.email ||
            rawBiz.address ||
            (Array.isArray(rawBiz.website) && rawBiz.website.length > 0)
        );
        if (hasAny) {
          isBusiness = true;
          businessProfile = {
            description: rawBiz.description ?? null,
            category: rawBiz.category ?? null,
            email: rawBiz.email ?? null,
            website: Array.isArray(rawBiz.website) ? rawBiz.website.filter(Boolean) : [],
            address: rawBiz.address ?? null,
          };
        }
      }

      return {
        checked: true,
        available: true,
        accountId: this.accountId,
        registered: true,
        jid,
        contactName: hitCached?.name ?? null,
        pushName: hitCached?.notify ?? null,
        verifiedName: hitCached?.verifiedName ?? null,
        sharedGroups: hitCached?.groups ?? [],
        profilePicUrl,
        about,
        aboutSetAt,
        isBusiness: isBusiness || Boolean(hitCached?.verifiedName),
        businessProfile,
      };
    } catch (err) {
      return {
        checked: false,
        available: true,
        accountId: this.accountId,
        registered: null,
        jid: null,
        contactName: cached?.name ?? null,
        pushName: cached?.notify ?? null,
        verifiedName: cached?.verifiedName ?? null,
        sharedGroups: cached?.groups ?? [],
        profilePicUrl: null,
        about: null,
        aboutSetAt: null,
        isBusiness: Boolean(cached?.verifiedName),
        businessProfile: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

class LocalBaileysPool {
  private readonly sessions = new Map<string, BaileysSessionManager>();

  getSession(accountId = 'primary'): BaileysSessionManager {
    const key = accountId.trim() || 'primary';
    let session = this.sessions.get(key);
    if (!session) {
      session = new BaileysSessionManager(key);
      this.sessions.set(key, session);
    }
    return session;
  }

  hasSavedAuth(dataDir: string, accountId = 'primary'): boolean {
    return this.getSession(accountId).hasSavedAuth(dataDir);
  }

  getStatus(accountId = 'primary'): WhatsAppSessionStatus {
    return this.getSession(accountId).getStatus();
  }

  getQrDataUrl(accountId = 'primary'): string | null {
    return this.getSession(accountId).getQrDataUrl();
  }

  getQrText(accountId = 'primary'): string | null {
    return this.getSession(accountId).getQrText();
  }

  connect(dataDir: string, accountId = 'primary'): Promise<void> {
    return this.getSession(accountId).connect(dataDir);
  }

  disconnect(dataDir: string, wipeAuth = false, accountId = 'primary'): Promise<void> {
    return this.getSession(accountId).disconnect(dataDir, wipeAuth);
  }

  resolveChannel(rawRef: string, accountId = 'primary'): Promise<WhatsAppChannelInfo> {
    return this.getSession(accountId).resolveChannel(rawRef);
  }

  listOwnedChannels(accountId = 'primary'): Promise<WhatsAppChannelInfo[]> {
    return this.getSession(accountId).listOwnedChannels();
  }

  listJoinedGroups(accountId = 'primary'): Promise<WhatsAppGroupInfo[]> {
    return this.getSession(accountId).listJoinedGroups();
  }

  publish(channelRef: string, payload: PublishPayload, accountId = 'primary'): Promise<{ externalMessageId: string }> {
    return this.getSession(accountId).publish(channelRef, payload);
  }

  lookupNumber(digits: string, accountId = 'primary', dataDir?: string): Promise<WhatsAppNumberLookup> {
    return this.getSession(accountId).lookupNumber(digits, dataDir);
  }

  getCachedContactCount(accountId = 'primary', dataDir?: string): number {
    return this.getSession(accountId).getCachedContactCount(dataDir);
  }

  async disconnectAll(dataDir: string): Promise<void> {
    await Promise.all(Array.from(this.sessions.values()).map((s) => s.disconnect(dataDir, false)));
  }
}

export const localBaileys = new LocalBaileysPool();
