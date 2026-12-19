import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  decryptPollVote,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  generateMessageIDV2,
  generateWAMessageFromContent,
  getBinaryNodeChild,
  proto,
  S_WHATSAPP_NET,
  useMultiFileAuthState,
  type AnyMessageContent,
  type BinaryNode,
  type WAMessage,
  type WAMessageKey,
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
  phone?: string;
  groups?: string[];
  updatedAt: number;
}

export interface BaileysInteractiveButton {
  name: 'quick_reply' | 'single_select' | 'cta_url' | 'cta_copy';
  buttonParamsJson: string;
}

export interface BaileysInteractiveMessageInput {
  title?: string;
  subtitle?: string;
  body: string;
  footer?: string;
  buttons: BaileysInteractiveButton[];
}

export interface BaileysInboundEvent {
  accountId: string;
  kind: 'message' | 'poll_vote';
  message: WAMessage;
  pollVote?: {
    pollCreationMessageId: string;
    selectedOptions: string[];
    voterJid: string;
    chatJid: string;
    fromMe: boolean;
  };
}

export type BaileysBotListener = (event: BaileysInboundEvent) => void | Promise<void>;

export class BaileysSessionManager {
  private sock: WASocket | null = null;
  private status: WhatsAppSessionStatus['status'] = 'DISCONNECTED';
  private detail = 'Siap dihubungkan (mode lokal tanpa Docker). Klik Scan QR untuk mulai.';
  private phone: string | undefined;
  private ownLid: string | undefined;
  private latestQrDataUrl: string | null = null;
  private latestQrText: string | null = null;
  private connecting = false;
  private manualDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private contactCache = new Map<string, CachedWaContact>();
  private lidToPhone = new Map<string, string>();
  private sentBotMessageIds = new Set<string>();
  private pollMessageStore = new Map<string, { message: WAMessage; options: string[]; expiresAt: number }>();
  private botListeners = new Set<BaileysBotListener>();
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
            if (k.startsWith('lid:') && typeof v.phone === 'string' && v.phone.length >= 8) {
              this.lidToPhone.set(k, v.phone);
            }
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
    if (digits && lidFromId) this.lidToPhone.set(lidFromId, digits);
    if (digits && lidFromProp) this.lidToPhone.set(lidFromProp, digits);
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
        ...(key.startsWith('lid:') && digits ? { phone: digits } : prev?.phone ? { phone: prev.phone } : {}),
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

      sock.ev.on('messages.upsert', ({ messages, type }) => {
        if (!Array.isArray(messages)) return;
        for (const msg of messages) {
          const keyObj = msg.key as unknown as Record<string, string | boolean | undefined>;
          const senderJid =
            (typeof keyObj?.participant === 'string' && keyObj.participant) ||
            (!keyObj?.fromMe && typeof keyObj?.remoteJid === 'string' ? keyObj.remoteJid : undefined);
          const altJid =
            (typeof keyObj?.participantAlt === 'string' && keyObj.participantAlt) ||
            (!keyObj?.fromMe && typeof keyObj?.remoteJidAlt === 'string' ? keyObj.remoteJidAlt : undefined);
          const primary = altJid && !altJid.endsWith('@lid') ? altJid : senderJid;
          const lid = senderJid?.endsWith('@lid') ? senderJid : altJid?.endsWith('@lid') ? altJid : undefined;
          if (msg.pushName) {
            this.upsertCachedContact(primary ?? lid, { lid, notify: msg.pushName });
          } else if (primary && lid) {
            const pDigits = extractDigitsFromJid(primary);
            const lidKey = extractLidKey(lid);
            if (pDigits && lidKey) this.lidToPhone.set(lidKey, pDigits);
          }

          // Dispatch live messages only (ignore history sync append & bot's own outgoing replies)
          if (type !== 'notify' || this.botListeners.size === 0) continue;
          const msgId = msg.key?.id;
          if (msgId && this.sentBotMessageIds.has(msgId)) continue;

          // Ignore stale messages older than 180s
          const tsSec = Number(msg.messageTimestamp ?? 0);
          if (tsSec > 0 && Math.abs(Date.now() / 1000 - tsSec) > 180) continue;

          // Check if this upsert is a Poll vote update
          const pollUpdate = msg.message?.pollUpdateMessage;
          if (pollUpdate?.pollCreationMessageKey?.id) {
            this.handlePollVoteMessage(msg);
            continue;
          }

          for (const listener of this.botListeners) {
            void Promise.resolve(
              listener({ accountId: this.accountId, kind: 'message', message: msg })
            ).catch((err) => {
              logger.warn({ err, accountId: this.accountId }, 'WA bot message listener error');
            });
          }
        }
      });

      sock.ev.on('messages.update', (updates) => {
        if (!Array.isArray(updates) || this.botListeners.size === 0) return;
        for (const item of updates) {
          const pollUpdates = item.update?.pollUpdates;
          if (!Array.isArray(pollUpdates) || pollUpdates.length === 0) continue;
          const pollId = item.key?.id;
          if (!pollId) continue;
          const stored = this.pollMessageStore.get(pollId);
          if (!stored) continue;
          for (const pu of pollUpdates) {
            const voterKey = pu.pollUpdateMessageKey;
            if (!voterKey || !pu.vote) continue;
            const chatJid = item.key?.remoteJid || voterKey.remoteJid || '';
            const voterJid = voterKey.participant || (voterKey.fromMe ? `${this.phone ?? ''}@s.whatsapp.net` : chatJid);
            try {
              const selectedOptions = this.matchPollSelectedOptions(
                stored.options,
                pu.vote.selectedOptions ?? []
              );
              if (selectedOptions.length === 0) continue;
              for (const listener of this.botListeners) {
                void Promise.resolve(
                  listener({
                    accountId: this.accountId,
                    kind: 'poll_vote',
                    message: stored.message,
                    pollVote: {
                      pollCreationMessageId: pollId,
                      selectedOptions,
                      voterJid,
                      chatJid,
                      fromMe: Boolean(voterKey.fromMe),
                    },
                  })
                ).catch((err) => {
                  logger.warn({ err, accountId: this.accountId }, 'WA bot poll update listener error');
                });
              }
            } catch {
              // ignore un-decryptable external poll votes
            }
          }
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
          const userAny = sock.user as unknown as { lid?: string } | undefined;
          this.ownLid = userAny?.lid ? userAny.lid.split(':')[0] : undefined;
          if (this.phone && this.ownLid) {
            const ownLidKey = extractLidKey(this.ownLid, true);
            if (ownLidKey) this.lidToPhone.set(ownLidKey, this.phone.replace(/\D/g, ''));
          }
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

  private trackSentBotMessage(id: string | null | undefined): void {
    if (!id) return;
    this.sentBotMessageIds.add(id);
    if (this.sentBotMessageIds.size > 500) {
      const oldest = this.sentBotMessageIds.values().next().value;
      if (oldest) this.sentBotMessageIds.delete(oldest);
    }
  }

  private matchPollSelectedOptions(options: string[], selectedHashes: Uint8Array[]): string[] {
    if (!selectedHashes || selectedHashes.length === 0) return [];
    const hashSet = new Set(selectedHashes.map((h) => Buffer.from(h).toString('hex')));
    const matched: string[] = [];
    for (const opt of options) {
      const digest = crypto.createHash('sha256').update(opt, 'utf8').digest('hex');
      if (hashSet.has(digest)) matched.push(opt);
    }
    return matched;
  }

  private handlePollVoteMessage(msg: WAMessage): void {
    const pollUpdate = msg.message?.pollUpdateMessage;
    const pollId = pollUpdate?.pollCreationMessageKey?.id;
    if (!pollId || !pollUpdate?.vote) return;
    const stored = this.pollMessageStore.get(pollId);
    if (!stored) return;
    const pollEncKey = stored.message.message?.messageContextInfo?.messageSecret;
    if (!pollEncKey) return;

    const chatJid = msg.key?.remoteJid || pollUpdate.pollCreationMessageKey?.remoteJid || '';
    const keyObj = msg.key as unknown as Record<string, string | boolean | undefined>;
    const voterJid =
      (typeof keyObj?.participant === 'string' && keyObj.participant) ||
      (msg.key?.fromMe && this.phone ? `${this.phone}@s.whatsapp.net` : chatJid);
    const creatorJid =
      stored.message.key?.participant ||
      (stored.message.key?.fromMe && this.phone ? `${this.phone}@s.whatsapp.net` : chatJid);

    try {
      const decrypted = decryptPollVote(pollUpdate.vote, {
        pollCreatorJid: creatorJid,
        pollMsgId: pollId,
        pollEncKey,
        voterJid,
      });
      const selectedOptions = this.matchPollSelectedOptions(stored.options, decrypted.selectedOptions ?? []);
      if (selectedOptions.length === 0) return;
      for (const listener of this.botListeners) {
        void Promise.resolve(
          listener({
            accountId: this.accountId,
            kind: 'poll_vote',
            message: msg,
            pollVote: {
              pollCreationMessageId: pollId,
              selectedOptions,
              voterJid,
              chatJid,
              fromMe: Boolean(msg.key?.fromMe),
            },
          })
        ).catch((err) => {
          logger.warn({ err, accountId: this.accountId }, 'WA bot poll vote listener error');
        });
      }
    } catch {
      // ignore un-decryptable poll votes
    }
  }

  addBotListener(listener: BaileysBotListener): () => void {
    this.botListeners.add(listener);
    return () => {
      this.botListeners.delete(listener);
    };
  }

  getOwnIdentifiers(): { phone: string | null; jid: string | null; lid: string | null } {
    const digits = this.phone ? this.phone.replace(/\D/g, '') : null;
    return {
      phone: digits || null,
      jid: digits ? `${digits}@s.whatsapp.net` : null,
      lid: this.ownLid ?? null,
    };
  }

  resolveLidToPhone(jidOrLid: string | null | undefined, dataDir?: string): string | null {
    if (!jidOrLid) return null;
    if (dataDir) this.loadContactCache(dataDir);
    const directDigits = extractDigitsFromJid(jidOrLid);
    if (directDigits) return directDigits;
    const lidKey = extractLidKey(jidOrLid, true);
    if (!lidKey) return null;
    return this.lidToPhone.get(lidKey) ?? this.contactCache.get(lidKey)?.phone ?? null;
  }

  resolvePhoneToPreferredJid(phoneOrJid: string, dataDir?: string): string {
    const trimmed = phoneOrJid.trim();
    if (!trimmed) return trimmed;
    if (trimmed.endsWith('@g.us') || trimmed.endsWith('@lid') || trimmed.endsWith('@newsletter')) {
      return trimmed;
    }
    if (dataDir) this.loadContactCache(dataDir);
    const digits = trimmed.replace(/@.*$/, '').replace(/\D/g, '');
    if (!digits) return trimmed;
    for (const [lidKey, mappedPhone] of this.lidToPhone.entries()) {
      if (mappedPhone === digits && lidKey) {
        return `${lidKey}@lid`;
      }
    }
    return `${digits}@s.whatsapp.net`;
  }

  async sendBotMessage(
    jid: string,
    content: AnyMessageContent,
    quoted?: WAMessage
  ): Promise<WAMessage | undefined> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('WhatsApp Baileys belum terhubung.');
    }
    let res: WAMessage | undefined;
    try {
      res = await this.sock.sendMessage(jid, content, quoted ? { quoted } : undefined);
    } catch (err) {
      // Baileys v7 LID migration fallback: if @s.whatsapp.net throws bad-request in assertSessions, retry via resolved @lid
      const msgStr = err instanceof Error ? err.message : String(err);
      if (jid.endsWith('@s.whatsapp.net') && /bad-request/i.test(msgStr)) {
        const altJid = this.resolvePhoneToPreferredJid(jid);
        if (altJid && altJid !== jid) {
          res = await this.sock.sendMessage(altJid, content, quoted ? { quoted } : undefined);
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }
    this.trackSentBotMessage(res?.key?.id);

    // Cache outgoing poll creation message so incoming votes can be decrypted natively
    const contentAny = content as unknown as { poll?: { values?: string[] } };
    if (res?.key?.id && contentAny?.poll && Array.isArray(contentAny.poll.values)) {
      const now = Date.now();
      for (const [k, v] of this.pollMessageStore.entries()) {
        if (v.expiresAt <= now) this.pollMessageStore.delete(k);
      }
      if (this.pollMessageStore.size >= 120) {
        const oldest = this.pollMessageStore.keys().next().value;
        if (oldest) this.pollMessageStore.delete(oldest);
      }
      this.pollMessageStore.set(res.key.id, {
        message: res,
        options: contentAny.poll.values.map(String),
        expiresAt: now + 60 * 60 * 1000,
      });
    }
    return res;
  }

  /**
   * Sends a real WhatsApp Interactive Button / List Message (nativeFlowMessage)
   * matching the 2026 WhatsApp protocol: direct interactiveMessage (no viewOnceMessage),
   * messageContextInfo with messageSecret + deviceListMetadata (for private chats),
   * generateMessageIDV2(userJid), and full <biz>/<interactive>/<quality_control> nodes.
   */
  async sendInteractiveButtons(
    jid: string,
    input: BaileysInteractiveMessageInput,
    quoted?: WAMessage
  ): Promise<WAMessage | undefined> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('WhatsApp Baileys belum terhubung.');
    }
    const isGroup = jid.endsWith('@g.us');
    const userJid = this.sock.user?.id || `${this.phone ?? ''}@s.whatsapp.net`;
    const unixSec = Math.floor(Date.now() / 1000);
    const bodyText = input.title ? `*${input.title}*\n\n${input.body}` : input.body;

    const messageContent: proto.IMessage = {
      messageContextInfo: {
        messageSecret: crypto.randomBytes(32),
        ...(!isGroup
          ? {
              deviceListMetadata: {
                recipientKeyHash: crypto.randomBytes(10),
                recipientTimestamp: unixSec,
              },
              deviceListMetadataVersion: 2,
            }
          : {}),
      },
      interactiveMessage: proto.Message.InteractiveMessage.fromObject({
        body: proto.Message.InteractiveMessage.Body.fromObject({
          text: bodyText,
        }),
        ...(input.footer
          ? {
              footer: proto.Message.InteractiveMessage.Footer.fromObject({
                text: input.footer,
              }),
            }
          : {}),
        nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.fromObject({
          buttons: input.buttons.map((b) => ({
            name: b.name,
            buttonParamsJson: b.buttonParamsJson,
          })),
          messageParamsJson: '{}',
        }),
      }),
    };

    const waMsg = generateWAMessageFromContent(jid, messageContent, {
      userJid,
      messageId: generateMessageIDV2(userJid),
      timestamp: new Date(),
      ...(quoted ? { quoted } : {}),
    });

    const messageId = waMsg.key?.id;
    if (!messageId || !waMsg.message) {
      throw new Error('Gagal membangun payload Interactive Message.');
    }

    const additionalNodes: BinaryNode[] = [
      {
        tag: 'biz',
        attrs: {
          actual_actors: '2',
          host_storage: '2',
          privacy_mode_ts: String(unixSec),
        },
        content: [
          {
            tag: 'interactive',
            attrs: { type: 'native_flow', v: '1' },
            content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
          },
          {
            tag: 'quality_control',
            attrs: {
              decision_id: crypto.randomBytes(20).toString('hex'),
              source_type: 'third_party',
            },
            content: [{ tag: 'decision_source', attrs: { value: 'df' } }],
          },
        ],
      },
    ];

    this.trackSentBotMessage(messageId);
    await this.sock.relayMessage(jid, waMsg.message, {
      messageId,
      additionalNodes,
    });
    logger.info(
      {
        accountId: this.accountId,
        jid,
        messageId,
        isGroup,
        buttons: input.buttons.map((b) => b.name),
      },
      'Sent WhatsApp interactive buttons'
    );
    return waMsg;
  }

  async sendReaction(jid: string, key: WAMessageKey, emoji: string): Promise<void> {
    if (!this.sock || this.status !== 'CONNECTED') return;
    try {
      const res = await this.sock.sendMessage(jid, { react: { text: emoji, key } });
      this.trackSentBotMessage(res?.key?.id);
    } catch {
      // reactions are best-effort
    }
  }

  async downloadMediaBuffer(msg: WAMessage, maxBytes = 25 * 1024 * 1024): Promise<Buffer> {
    if (!this.sock) {
      throw new Error('WhatsApp Baileys belum terhubung.');
    }
    const buf = (await downloadMediaMessage(
      msg,
      'buffer',
      {},
      {
        logger: pino({ level: 'silent' }),
        reuploadRequest: this.sock.updateMediaMessage,
      }
    )) as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      throw new Error('Media kosong atau gagal diunduh dari WhatsApp.');
    }
    if (buf.length > maxBytes) {
      throw new Error(`Ukuran media melebihi batas ${(maxBytes / (1024 * 1024)).toFixed(0)} MB.`);
    }
    return buf;
  }

  async getGroupMetadata(groupJid: string): Promise<{ subject: string; participants: string[] }> {
    if (!this.sock || this.status !== 'CONNECTED') {
      throw new Error('WhatsApp Baileys belum terhubung.');
    }
    const meta = await withTimeout(
      this.sock.groupMetadata(groupJid),
      10_000,
      'Gagal membaca metadata grup WhatsApp.'
    );
    const participants = (meta.participants ?? [])
      .map((p) => p.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    return {
      subject: meta.subject || groupJid,
      participants,
    };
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

  getCachedContact(digitsOrJid: string, accountId = 'primary', dataDir?: string): CachedWaContact | undefined {
    return this.getSession(accountId).getCachedContact(digitsOrJid, dataDir);
  }

  addBotListener(listener: BaileysBotListener, accountId = 'primary'): () => void {
    return this.getSession(accountId).addBotListener(listener);
  }

  getOwnIdentifiers(accountId = 'primary'): { phone: string | null; jid: string | null; lid: string | null } {
    return this.getSession(accountId).getOwnIdentifiers();
  }

  resolveLidToPhone(jidOrLid: string | null | undefined, accountId = 'primary', dataDir?: string): string | null {
    return this.getSession(accountId).resolveLidToPhone(jidOrLid, dataDir);
  }

  resolvePhoneToPreferredJid(phoneOrJid: string, accountId = 'primary', dataDir?: string): string {
    return this.getSession(accountId).resolvePhoneToPreferredJid(phoneOrJid, dataDir);
  }

  sendBotMessage(
    jid: string,
    content: AnyMessageContent,
    quoted?: WAMessage,
    accountId = 'primary'
  ): Promise<WAMessage | undefined> {
    return this.getSession(accountId).sendBotMessage(jid, content, quoted);
  }

  sendInteractiveButtons(
    jid: string,
    input: BaileysInteractiveMessageInput,
    quoted?: WAMessage,
    accountId = 'primary'
  ): Promise<WAMessage | undefined> {
    return this.getSession(accountId).sendInteractiveButtons(jid, input, quoted);
  }

  sendReaction(jid: string, key: WAMessageKey, emoji: string, accountId = 'primary'): Promise<void> {
    return this.getSession(accountId).sendReaction(jid, key, emoji);
  }

  downloadMediaBuffer(msg: WAMessage, maxBytes?: number, accountId = 'primary'): Promise<Buffer> {
    return this.getSession(accountId).downloadMediaBuffer(msg, maxBytes);
  }

  getGroupMetadata(groupJid: string, accountId = 'primary'): Promise<{ subject: string; participants: string[] }> {
    return this.getSession(accountId).getGroupMetadata(groupJid);
  }

  async disconnectAll(dataDir: string): Promise<void> {
    await Promise.all(Array.from(this.sessions.values()).map((s) => s.disconnect(dataDir, false)));
  }
}

export const localBaileys = new LocalBaileysPool();
