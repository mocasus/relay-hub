import type { ChatWithJuicebox, PublicKeyInput, SigningKeyEntry } from '@xdevplatform/chat-xdk';
import type { XChatStatus, XDmConversation, XDmMessage, XDmParticipant } from '../../shared/types.js';
import type { RelayRepository } from '../db/repositories.js';
import { createXSessionFetch } from './x-session.js';
import { logger } from '../logger.js';

const X_WEB_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
const X_WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const XCHAT_GET_PUBLIC_KEYS_ID = 'RQAjOoIX9dIsHoVjuVV0Iw';
const XCHAT_GET_INITIAL_PAGE_ID = 'm1gzpOV8JFOTaFH0Xq7lMQ';
const XCHAT_GET_CONVERSATION_PAGE_ID = 'IVlXls9JTnbgQ1gxsGAfJA';
const XCHAT_SEND_MESSAGE_CREATE_ID = 'TWRPP7gnKwV_R8-tE-Dd3Q';
const XCHAT_ADD_CONVERSATION_KEYS_ID = '4V1KC8ue2tHHvRuIzeczdg';

const XCHAT_PIN_SETTING_KEY = 'xChatPin';
const INITIAL_SEQ_ID = '9223372036854775807';
const PUBLIC_KEY_CACHE_TTL_MS = 5 * 60_000;

export interface XChatAuthCreds {
  authToken: string;
  ct0: string;
  twid: string;
}

export interface XChatUserKeyRecord {
  version: string;
  publicKey: string;
  signingPublicKey: string;
  identityPublicKeySignature: string;
  registrationMethod?: string;
  keyStoreTokenMapJson?: string;
  realmTokens?: Array<{ realm: string; token: string }>;
}

export interface XChatUserInfo {
  userId: string;
  canDm: boolean | null;
  canDmOnXChat: boolean | null;
  hasXChatKeys: boolean;
  keys: XChatUserKeyRecord[];
}

interface RawGetPublicKeysResponse {
  data?: {
    user_results_by_rest_ids?: Array<{
      rest_id?: string;
      result?: {
        dm_permissions?: { can_dm?: boolean };
        chat_permissions?: { can_dm_on_xchat?: boolean };
        get_public_keys?: {
          is_managed_pin_user?: boolean;
          public_keys_with_token_map?: Array<{
            public_key_with_metadata?: {
              version?: string;
              public_key?: {
                public_key?: string;
                signing_public_key?: string;
                identity_public_key_signature?: string;
                registration_method?: string;
              };
            };
            token_map?: {
              key_store_token_map_json?: string;
              token_map?: Array<{
                key?: string;
                value?: { token?: string };
              }>;
            };
          }>;
        };
      };
    }>;
  };
}

interface CachedSession {
  userId: string;
  signingKeyVersion: string;
  chat: ChatWithJuicebox;
}

const publicKeyCache = new Map<string, { expiresAt: number; info: XChatUserInfo }>();
let activeSession: CachedSession | null = null;
let lastUnlockError: string | null = null;
let selfHasKeysCache: { userId: string; hasKeys: boolean; checkedAt: number } | null = null;
let inFlightAutoUnlock: Promise<CachedSession | null> | null = null;

function buildXChatHeaders(creds: XChatAuthCreds): Record<string, string> {
  const twidDigits = creds.twid.match(/\d{4,25}/)?.[0];
  const cookieHeader = twidDigits
    ? `auth_token=${creds.authToken}; ct0=${creds.ct0}; twid=u%3D${twidDigits}`
    : `auth_token=${creds.authToken}; ct0=${creds.ct0}`;
  return {
    authorization: `Bearer ${X_WEB_BEARER}`,
    cookie: cookieHeader,
    'x-csrf-token': creds.ct0,
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-active-user': 'yes',
    'x-twitter-client-language': 'id',
    referer: 'https://x.com/messages',
    origin: 'https://x.com',
    'user-agent': X_WEB_UA,
  };
}

function upgradeAvatar(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  return url.replace(/_normal(\.[a-zA-Z0-9]+)$/, '_bigger$1');
}

export function toXChatConversationId(conversationId: string): string {
  const clean = conversationId.trim();
  return /^\d+-\d+$/.test(clean) ? clean.replace('-', ':') : clean;
}

export function toLegacyConversationId(conversationId: string): string {
  const clean = conversationId.trim();
  return /^\d+:\d+$/.test(clean) ? clean.replace(':', '-') : clean;
}

function compareVersionDesc(a: string, b: string): number {
  try {
    const diff = BigInt(b || '0') - BigInt(a || '0');
    return diff > 0n ? 1 : diff < 0n ? -1 : 0;
  } catch {
    return (b || '').localeCompare(a || '');
  }
}

export async function fetchXChatPublicKeys(
  repo: RelayRepository,
  creds: XChatAuthCreds,
  userIds: string[],
  includeJuiceboxTokens = false
): Promise<Map<string, XChatUserInfo>> {
  const uniqueIds = [...new Set(userIds.map((id) => id.trim()).filter(Boolean))];
  const out = new Map<string, XChatUserInfo>();
  const now = Date.now();
  const missingIds: string[] = [];

  for (const uid of uniqueIds) {
    if (!includeJuiceboxTokens) {
      const cached = publicKeyCache.get(uid);
      if (cached && cached.expiresAt > now) {
        out.set(uid, cached.info);
        continue;
      }
    }
    missingIds.push(uid);
  }

  if (missingIds.length === 0) return out;

  const doFetch = createXSessionFetch(repo, 'x-chat:public-keys', fetch);
  // Batch in chunks of 40 so GraphQL URL stays concise
  for (let i = 0; i < missingIds.length; i += 40) {
    const chunk = missingIds.slice(i, i + 40);
    const vars = encodeURIComponent(
      JSON.stringify({
        ids: chunk,
        include_juicebox_tokens: includeJuiceboxTokens,
      })
    );
    const res = await doFetch(
      `https://api.x.com/graphql/${XCHAT_GET_PUBLIC_KEYS_ID}/GetPublicKeys?variables=${vars}`,
      {
        headers: buildXChatHeaders(creds),
        signal: AbortSignal.timeout(12_000),
      }
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`XChat GetPublicKeys HTTP ${res.status}: ${body.slice(0, 140)}`);
    }

    const json = (await res.json()) as RawGetPublicKeysResponse;
    for (const item of json.data?.user_results_by_rest_ids ?? []) {
      const uid = String(item?.rest_id ?? '').trim();
      if (!uid) continue;
      const result = item.result;
      const keys: XChatUserKeyRecord[] = [];
      for (const rec of result?.get_public_keys?.public_keys_with_token_map ?? []) {
        const meta = rec.public_key_with_metadata;
        const pk = meta?.public_key;
        if (!meta?.version || !pk?.public_key || !pk?.signing_public_key || !pk?.identity_public_key_signature) {
          continue;
        }
        const realmTokens = (rec.token_map?.token_map ?? [])
          .filter((entry): entry is { key: string; value: { token: string } } =>
            Boolean(entry?.key && entry?.value?.token)
          )
          .map((entry) => ({
            realm: entry.key.toLowerCase(),
            token: entry.value.token,
          }));

        keys.push({
          version: String(meta.version),
          publicKey: pk.public_key,
          signingPublicKey: pk.signing_public_key,
          identityPublicKeySignature: pk.identity_public_key_signature,
          registrationMethod: pk.registration_method,
          keyStoreTokenMapJson: rec.token_map?.key_store_token_map_json,
          realmTokens: realmTokens.length > 0 ? realmTokens : undefined,
        });
      }
      keys.sort((a, b) => compareVersionDesc(a.version, b.version));

      const info: XChatUserInfo = {
        userId: uid,
        canDm: typeof result?.dm_permissions?.can_dm === 'boolean' ? result.dm_permissions.can_dm : null,
        canDmOnXChat:
          typeof result?.chat_permissions?.can_dm_on_xchat === 'boolean'
            ? result.chat_permissions.can_dm_on_xchat
            : null,
        hasXChatKeys: keys.length > 0,
        keys,
      };
      out.set(uid, info);
      if (!includeJuiceboxTokens) {
        publicKeyCache.set(uid, { expiresAt: now + PUBLIC_KEY_CACHE_TTL_MS, info });
      }
    }
  }

  return out;
}

function toSigningKeys(infos: Iterable<XChatUserInfo>): SigningKeyEntry[] {
  const entries: SigningKeyEntry[] = [];
  for (const info of infos) {
    for (const key of info.keys) {
      entries.push({
        userId: info.userId,
        publicKeyVersion: key.version,
        publicKey: key.signingPublicKey,
        identityPublicKey: key.publicKey,
        identityPublicKeySignature: key.identityPublicKeySignature,
      });
    }
  }
  return entries;
}

export function getSavedXChatPin(repo: RelayRepository): string {
  return (repo.getSettingRaw(XCHAT_PIN_SETTING_KEY) ?? '').trim();
}

export function getXChatStatus(repo: RelayRepository, selfUserId?: string | null): XChatStatus {
  const pinSaved = getSavedXChatPin(repo).length > 0;
  const uid = activeSession?.userId ?? selfUserId ?? selfHasKeysCache?.userId ?? null;
  const unlocked = Boolean(
    activeSession && activeSession.chat.isUnlocked() && (!selfUserId || activeSession.userId === selfUserId)
  );
  const selfHasXChatKeys =
    unlocked || Boolean(selfHasKeysCache && (!uid || selfHasKeysCache.userId === uid) && selfHasKeysCache.hasKeys);
  return {
    unlocked,
    pinSaved,
    selfHasXChatKeys,
    userId: uid,
    lastError: lastUnlockError,
  };
}

export function lockXChatSession(repo: RelayRepository, clearSavedPin = false): XChatStatus {
  if (activeSession) {
    try {
      activeSession.chat.free();
    } catch {
      // ignore wasm cleanup errors
    }
    activeSession = null;
  }
  lastUnlockError = null;
  if (clearSavedPin) {
    repo.setSettingRaw(XCHAT_PIN_SETTING_KEY, '');
  }
  return getXChatStatus(repo);
}

export async function unlockXChatSession(
  repo: RelayRepository,
  creds: XChatAuthCreds,
  selfUserId: string,
  pin: string,
  persistPin = true
): Promise<XChatStatus> {
  const cleanPin = pin.trim();
  if (!cleanPin) {
    throw new Error('PIN XChat wajib diisi (biasanya 4 digit PIN DM terenkripsi dari aplikasi X).');
  }

  const infos = await fetchXChatPublicKeys(repo, creds, [selfUserId], true);
  const selfInfo = infos.get(selfUserId);
  selfHasKeysCache = {
    userId: selfUserId,
    hasKeys: Boolean(selfInfo?.hasXChatKeys),
    checkedAt: Date.now(),
  };

  const backupRecord = selfInfo?.keys.find(
    (k) => Boolean(k.keyStoreTokenMapJson) && Boolean(k.realmTokens && k.realmTokens.length > 0)
  );
  if (!backupRecord || !backupRecord.keyStoreTokenMapJson || !backupRecord.realmTokens) {
    const msg = 'Akun X ini belum memiliki backup PIN XChat yang terdaftar.';
    lastUnlockError = msg;
    throw new Error(msg);
  }

  const realmTokenMap = new Map(backupRecord.realmTokens.map((r) => [r.realm.toLowerCase(), r.token]));
  const { createChat } = await import('@xdevplatform/chat-xdk');
  const chat = await createChat({
    juiceboxConfig: backupRecord.keyStoreTokenMapJson,
    getAuthToken: async (realmId: string) => {
      const token = realmTokenMap.get(realmId.toLowerCase());
      if (!token) {
        throw new Error(`Token otorisasi XChat untuk realm ${realmId} tidak ditemukan.`);
      }
      return token;
    },
  });

  chat.setCacheKeys(true);
  chat.setRejectUnverified(false);
  chat.setSigningKeys(toSigningKeys(infos.values()));

  try {
    await chat.unlock(cleanPin);
    // In @xdevplatform/chat-xdk v0.8+, setIdentity must be applied AFTER unlock() so signingKeyVersion stays bound!
    chat.setIdentity({ userId: selfUserId, signingKeyVersion: backupRecord.version });
  } catch (err) {
    try {
      chat.free();
    } catch {
      // ignore
    }
    const leftRaw = (err as { guessesRemaining?: unknown } | null | undefined)?.guessesRemaining;
    const left = typeof leftRaw === 'number' && Number.isFinite(leftRaw) ? leftRaw : null;
    const detail =
      left !== null
        ? `PIN XChat salah (sisa percobaan: ${left}).`
        : err instanceof Error
          ? err.message
          : String(err);
    lastUnlockError = detail;
    throw new Error(`Gagal membuka kunci XChat: ${detail}`);
  }

  if (activeSession) {
    try {
      activeSession.chat.free();
    } catch {
      // ignore
    }
  }
  activeSession = {
    userId: selfUserId,
    signingKeyVersion: backupRecord.version,
    chat,
  };
  lastUnlockError = null;
  if (persistPin) {
    repo.setSettingRaw(XCHAT_PIN_SETTING_KEY, cleanPin);
  }

  logger.info({ selfUserId, signingKeyVersion: backupRecord.version }, 'XChat E2EE session unlocked');
  return getXChatStatus(repo, selfUserId);
}

export async function ensureXChatSession(
  repo: RelayRepository,
  creds: XChatAuthCreds,
  selfUserId: string
): Promise<CachedSession | null> {
  if (activeSession && activeSession.userId === selfUserId && activeSession.chat.isUnlocked()) {
    return activeSession;
  }
  const savedPin = getSavedXChatPin(repo);
  if (!savedPin) return null;
  if (inFlightAutoUnlock) return inFlightAutoUnlock;

  inFlightAutoUnlock = (async () => {
    try {
      await unlockXChatSession(repo, creds, selfUserId, savedPin, false);
      return activeSession;
    } catch (err) {
      logger.warn({ err, selfUserId }, 'Auto-unlock XChat with saved PIN failed');
      return null;
    } finally {
      inFlightAutoUnlock = null;
    }
  })();
  return inFlightAutoUnlock;
}

export async function checkSelfXChatEnabled(
  repo: RelayRepository,
  creds: XChatAuthCreds,
  selfUserId: string
): Promise<boolean> {
  if (
    selfHasKeysCache &&
    selfHasKeysCache.userId === selfUserId &&
    Date.now() - selfHasKeysCache.checkedAt < PUBLIC_KEY_CACHE_TTL_MS
  ) {
    return selfHasKeysCache.hasKeys;
  }
  try {
    const infos = await fetchXChatPublicKeys(repo, creds, [selfUserId], false);
    const hasKeys = Boolean(infos.get(selfUserId)?.hasXChatKeys);
    selfHasKeysCache = { userId: selfUserId, hasKeys, checkedAt: Date.now() };
    return hasKeys;
  } catch {
    return selfHasKeysCache?.hasKeys ?? false;
  }
}

function mapDecryptedEventToXDmMessage(
  ev: {
    type: string;
    id?: string;
    sequenceId?: string;
    senderId?: string;
    createdAtMsec?: number;
    content?: { contentType?: string; text?: string; newText?: string };
    attachments?: Array<{
      attachmentType?: string;
      mediaType?: string;
      postUrl?: string;
      legacyMediaUrlHttps?: string;
      legacyMediaPreviewUrl?: string;
      url?: string;
    }>;
  },
  legacyConvId: string,
  selfUserId: string,
  participantsMap?: Map<string, XDmParticipant>
): XDmMessage | null {
  if (ev.type !== 'message') return null;
  const contentType = ev.content?.contentType;
  if (contentType && contentType !== 'text' && contentType !== 'edit') return null;
  const msgId = String(ev.id ?? ev.sequenceId ?? '').trim();
  if (!msgId) return null;

  const senderId = String(ev.senderId ?? '').trim();
  const sender = participantsMap?.get(senderId);
  const firstAttachment = ev.attachments?.[0];
  let mediaType: XDmMessage['mediaType'] = null;
  let mediaUrl: string | null = null;
  if (firstAttachment) {
    const mt = String(firstAttachment.mediaType ?? '').toLowerCase();
    if (firstAttachment.attachmentType === 'post') {
      mediaType = 'tweet';
      mediaUrl = firstAttachment.postUrl ?? null;
    } else if (mt.includes('video')) {
      mediaType = 'video';
      mediaUrl =
        firstAttachment.legacyMediaUrlHttps ?? firstAttachment.legacyMediaPreviewUrl ?? firstAttachment.url ?? null;
    } else if (mt.includes('gif')) {
      mediaType = 'gif';
      mediaUrl =
        firstAttachment.legacyMediaUrlHttps ?? firstAttachment.legacyMediaPreviewUrl ?? firstAttachment.url ?? null;
    } else if (firstAttachment.legacyMediaUrlHttps || firstAttachment.url) {
      mediaType = 'photo';
      mediaUrl = firstAttachment.legacyMediaUrlHttps ?? firstAttachment.url ?? null;
    }
  }

  const rawText = (ev.content?.text ?? ev.content?.newText ?? '').trim();
  const text =
    rawText ||
    (mediaType === 'photo'
      ? '[Foto XChat]'
      : mediaType === 'video'
        ? '[Video XChat]'
        : mediaType === 'gif'
          ? '[GIF XChat]'
          : mediaType === 'tweet'
            ? `[Tweet] ${mediaUrl ?? ''}`.trim()
            : '');
  if (!text) return null;

  const createdMs = Number(ev.createdAtMsec ?? 0);
  return {
    id: msgId,
    conversationId: legacyConvId,
    senderId,
    senderName: sender?.name || (senderId === selfUserId ? 'Anda' : senderId),
    senderHandle: sender?.screenName || senderId,
    isMine: senderId === selfUserId,
    text,
    mediaType,
    mediaUrl,
    createdAt:
      Number.isFinite(createdMs) && createdMs > 1_000_000_000_000
        ? new Date(createdMs).toISOString()
        : new Date().toISOString(),
  };
}

interface RawXChatInboxUserResult {
  rest_id?: string;
  result?: {
    is_blue_verified?: boolean;
    avatar?: { image_url?: string };
    core?: { name?: string; screen_name?: string };
    legacy?: { name?: string; screen_name?: string; profile_image_url_https?: string; verified?: boolean };
    chat_permissions?: { is_trusted?: boolean; can_dm_on_xchat?: boolean };
  };
}

interface RawXChatInitialPageResponse {
  data?: {
    get_initial_chat_page?: {
      items?: Array<{
        is_deleted_by_viewer?: boolean;
        conversation_detail?: {
          __typename?: string;
          conversation_id?: string;
          name?: string;
          avatar_image_https?: string;
          participants_results?: RawXChatInboxUserResult[];
        };
        latest_conversation_key_change_events?: string[];
        latest_message_events?: string[];
      }>;
    };
  };
}

/**
 * Fetches XChat's own E2EE inbox (`GetInitialXChatPageQuery`) and decrypts the latest
 * message preview for each conversation when the XChat PIN session is unlocked!
 */
export async function fetchXChatInboxConversations(
  repo: RelayRepository,
  creds: XChatAuthCreds,
  selfUserId: string
): Promise<XDmConversation[]> {
  const session = await ensureXChatSession(repo, creds, selfUserId);
  const doFetch = createXSessionFetch(repo, 'x-chat:inbox', fetch);
  const vars = encodeURIComponent(
    JSON.stringify({
      query_settings: {
        conversation_event_limit: 5,
        inbox_conversation_event_limit: 8,
        inbox_conversation_limit: 30,
        user_event_limit: 50,
      },
    })
  );
  const res = await doFetch(
    `https://api.x.com/graphql/${XCHAT_GET_INITIAL_PAGE_ID}/GetInitialXChatPageQuery?variables=${vars}`,
    {
      headers: buildXChatHeaders(creds),
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!res.ok) return [];

  const json = (await res.json()) as RawXChatInitialPageResponse;
  const items = json.data?.get_initial_chat_page?.items ?? [];
  if (items.length === 0) return [];

  // Collect all participant IDs across all XChat conversations so we fetch signing keys in 1 batch!
  const allUserIds = new Set<string>([selfUserId]);
  for (const item of items) {
    for (const p of item.conversation_detail?.participants_results ?? []) {
      const uid = String(p?.rest_id ?? '').trim();
      if (uid) allUserIds.add(uid);
    }
  }

  let signingKeys: SigningKeyEntry[] = [];
  if (session) {
    try {
      const keyInfos = await fetchXChatPublicKeys(repo, creds, [...allUserIds], false);
      signingKeys = toSigningKeys(keyInfos.values());
      if (signingKeys.length > 0) {
        session.chat.addSigningKeys(signingKeys);
      }
    } catch (err) {
      logger.debug({ err }, 'XChat inbox signing keys batch lookup failed');
    }
  }

  const out: XDmConversation[] = [];
  for (const item of items) {
    if (item.is_deleted_by_viewer) continue;
    const detail = item.conversation_detail;
    const rawConvId = String(detail?.conversation_id ?? '').trim();
    if (!rawConvId) continue;

    // Skip empty self-chat metadata thread (`me:me`)
    if (rawConvId === `${selfUserId}:${selfUserId}` || rawConvId === `${selfUserId}-${selfUserId}`) {
      continue;
    }

    const legacyConvId = toLegacyConversationId(rawConvId);
    const participants: XDmParticipant[] = [];
    let peerTrusted = true;
    for (const p of detail?.participants_results ?? []) {
      const uid = String(p?.rest_id ?? '').trim();
      if (!uid) continue;
      const u = p.result;
      const screenName = String(u?.core?.screen_name ?? u?.legacy?.screen_name ?? uid);
      const name = String(u?.core?.name ?? u?.legacy?.name ?? screenName);
      const avatar = upgradeAvatar(u?.avatar?.image_url ?? u?.legacy?.profile_image_url_https);
      const verified = Boolean(u?.is_blue_verified || u?.legacy?.verified);
      if (uid !== selfUserId && typeof u?.chat_permissions?.is_trusted === 'boolean') {
        peerTrusted = u.chat_permissions.is_trusted;
      }
      participants.push({ id: uid, screenName, name, avatarUrl: avatar, verified });
    }

    const participantsMap = new Map(participants.map((p) => [p.id, p]));
    const isGroup = detail?.__typename === 'XChatGroupConversationDetail' || rawConvId.startsWith('g');
    const others = participants.filter((p) => p.id !== selfUserId);
    const peer = others[0] ?? participants[0];

    const keyEvs = item.latest_conversation_key_change_events ?? [];
    const msgEvs = item.latest_message_events ?? [];
    let latestMsg: XDmMessage | null = null;
    if (session && (keyEvs.length > 0 || msgEvs.length > 0)) {
      try {
        const dec = session.chat.decryptEvents({
          events: [...keyEvs, ...msgEvs],
          signingKeys,
        });
        const decodedMsgs: XDmMessage[] = [];
        for (const wrapped of dec.events ?? []) {
          const mapped = mapDecryptedEventToXDmMessage(wrapped.event, legacyConvId, selfUserId, participantsMap);
          if (mapped) decodedMsgs.push(mapped);
        }
        decodedMsgs.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        latestMsg = decodedMsgs.length > 0 ? decodedMsgs[decodedMsgs.length - 1] : null;
      } catch {
        // leave latestMsg null
      }
    }

    const title = isGroup
      ? detail?.name?.trim() || others.map((p) => p.name).slice(0, 3).join(', ') || 'Grup XChat'
      : peer?.name || peer?.screenName || legacyConvId;

    out.push({
      conversationId: legacyConvId,
      type: isGroup ? 'GROUP_DM' : 'ONE_TO_ONE',
      title,
      handle: !isGroup && peer ? peer.screenName : null,
      avatarUrl: upgradeAvatar(detail?.avatar_image_https) ?? peer?.avatarUrl ?? null,
      participants,
      lastMessage:
        latestMsg?.text ??
        (msgEvs.length > 0 && !session ? '🔐 Pesan XChat terenkripsi (buka PIN XChat)' : '(belum ada pesan teks)'),
      lastMessageId: latestMsg?.id ?? null,
      lastSenderId: latestMsg?.senderId ?? null,
      lastDirection: latestMsg?.isMine ? 'out' : 'in',
      lastAt: latestMsg?.createdAt ?? new Date(0).toISOString(),
      unread: false,
      trusted: peerTrusted,
      isXChat: true,
    });
  }

  return out;
}

interface RawConversationPageResponse {
  data?: {
    get_conversation_page?: {
      encoded_message_events?: string[];
      missing_conversation_key_change_events?: string[];
    };
  };
}

export async function fetchXChatConversationPage(
  repo: RelayRepository,
  creds: XChatAuthCreds,
  selfUserId: string,
  conversationId: string,
  participantsMap?: Map<string, XDmParticipant>
): Promise<{
  messages: XDmMessage[];
  hasEncryptedEvents: boolean;
  decrypted: boolean;
  latestKeyVersion: string | null;
}> {
  const colonId = toXChatConversationId(conversationId);
  const legacyConvId = toLegacyConversationId(conversationId);
  const doFetch = createXSessionFetch(repo, 'x-chat:conversation', fetch);
  const vars = encodeURIComponent(
    JSON.stringify({
      conversation_id: colonId,
      min_conversation_key_version: INITIAL_SEQ_ID,
      min_local_sequence_id: INITIAL_SEQ_ID,
      query_settings: {
        conversation_event_limit: 120,
        inbox_conversation_event_limit: 5,
        inbox_conversation_limit: 20,
        user_event_limit: 200,
      },
    })
  );

  const res = await doFetch(
    `https://api.x.com/graphql/${XCHAT_GET_CONVERSATION_PAGE_ID}/GetConversationPageQuery?variables=${vars}`,
    {
      headers: buildXChatHeaders(creds),
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!res.ok) {
    return { messages: [], hasEncryptedEvents: false, decrypted: false, latestKeyVersion: null };
  }

  const json = (await res.json()) as RawConversationPageResponse;
  const page = json.data?.get_conversation_page;
  const encodedEvents = page?.encoded_message_events ?? [];
  const keyChangeEvents = page?.missing_conversation_key_change_events ?? [];
  const hasEncryptedEvents = encodedEvents.length > 0 || keyChangeEvents.length > 0;
  if (!hasEncryptedEvents) {
    return { messages: [], hasEncryptedEvents: false, decrypted: false, latestKeyVersion: null };
  }

  const session = await ensureXChatSession(repo, creds, selfUserId);
  if (!session) {
    return { messages: [], hasEncryptedEvents: true, decrypted: false, latestKeyVersion: null };
  }

  // Load signing keys for self + all participants so key-change signature verification succeeds 100%!
  const participantIds = new Set<string>([selfUserId]);
  if (colonId.includes(':')) {
    for (const p of colonId.split(':')) {
      if (p) participantIds.add(p);
    }
  }
  if (participantsMap) {
    for (const id of participantsMap.keys()) participantIds.add(id);
  }

  let signingKeys: SigningKeyEntry[] = [];
  try {
    const keyInfos = await fetchXChatPublicKeys(repo, creds, [...participantIds], false);
    signingKeys = toSigningKeys(keyInfos.values());
    if (signingKeys.length > 0) {
      session.chat.addSigningKeys(signingKeys);
    }
  } catch (err) {
    logger.debug({ err, colonId }, 'XChat signing keys fetch warning');
  }

  const batch = [...keyChangeEvents, ...encodedEvents];
  let decrypted = session.chat.decryptEvents({ events: batch, signingKeys });

  // Second pass: if any extra sender ID (e.g. group member / key rotator) was missing signing keys, fetch & retry once!
  const missingSenderIds = new Set<string>();
  for (const miss of Object.values(decrypted.missingSigningKeys ?? {})) {
    const uid = (miss as { userId?: string })?.userId;
    if (uid && !participantIds.has(uid)) missingSenderIds.add(uid);
  }
  for (const unv of Object.values(decrypted.unverifiedKeyChanges ?? {})) {
    const uid = (unv as { senderId?: string })?.senderId;
    if (uid && !participantIds.has(uid)) missingSenderIds.add(uid);
  }
  if (missingSenderIds.size > 0) {
    try {
      const extraInfos = await fetchXChatPublicKeys(repo, creds, [...missingSenderIds], false);
      const extraKeys = toSigningKeys(extraInfos.values());
      if (extraKeys.length > 0) {
        signingKeys = [...signingKeys, ...extraKeys];
        session.chat.addSigningKeys(extraKeys);
        decrypted = session.chat.decryptEvents({ events: batch, signingKeys });
      }
    } catch {
      // keep first pass result
    }
  }

  const messages: XDmMessage[] = [];
  const seenIds = new Set<string>();
  for (const item of decrypted.events ?? []) {
    const mapped = mapDecryptedEventToXDmMessage(item.event, legacyConvId, selfUserId, participantsMap);
    if (!mapped || seenIds.has(mapped.id)) continue;
    seenIds.add(mapped.id);
    messages.push(mapped);
  }

  messages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  return {
    messages,
    hasEncryptedEvents: true,
    decrypted: true,
    latestKeyVersion: decrypted.conversationKeys?.latestVersion ?? null,
  };
}

export async function sendXChatMessage(
  repo: RelayRepository,
  creds: XChatAuthCreds,
  opts: {
    selfUserId: string;
    selfName: string | null;
    selfHandle: string | null;
    conversationId: string;
    targetUserId?: string | null;
    text: string;
  }
): Promise<XDmMessage> {
  const session = await ensureXChatSession(repo, creds, opts.selfUserId);
  if (!session) {
    throw new Error(
      'XChat terenkripsi belum dibuka kuncinya. Masukkan PIN XChat (4 digit dari aplikasi X) via tombol "Unlock XChat" di Inbox atau ketik .xchat pin <PIN> di WA Bot.'
    );
  }

  const colonId = toXChatConversationId(opts.conversationId);

  // 1. Prime conversation key cache from XChat history (with verified signing keys!)
  const page = await fetchXChatConversationPage(repo, creds, opts.selfUserId, colonId);

  let convKey: Uint8Array | null = null;
  let convKeyVersion: string | null = page.latestKeyVersion;

  // 2. If no conversation key exists yet for this 1:1 thread, initialize & upload one
  if (!convKeyVersion && opts.targetUserId) {
    const keyInfos = await fetchXChatPublicKeys(repo, creds, [opts.selfUserId, opts.targetUserId], false);
    const pubKeys: PublicKeyInput[] = [];
    for (const info of keyInfos.values()) {
      for (const k of info.keys) {
        pubKeys.push({
          userId: info.userId,
          identityPublicKey: k.publicKey,
          publicKeyVersion: k.version,
        });
      }
    }
    if (pubKeys.length < 2) {
      throw new Error('Akun tujuan belum memiliki kunci publik XChat yang aktif.');
    }

    const prepared = session.chat.prepareConversationKeyChange({
      publicKeys: pubKeys,
      conversationId: colonId,
      senderId: opts.selfUserId,
      signingKeyVersion: session.signingKeyVersion,
    });
    const doFetch = createXSessionFetch(repo, 'x-chat:add-key', fetch);
    const keyRes = await doFetch(
      `https://api.x.com/graphql/${XCHAT_ADD_CONVERSATION_KEYS_ID}/AddEncryptedConversationKeysMutation`,
      {
        method: 'POST',
        headers: {
          ...buildXChatHeaders(creds),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          queryId: XCHAT_ADD_CONVERSATION_KEYS_ID,
          variables: {
            conversation_id: prepared.conversationId || colonId,
            conversation_key_version: prepared.conversationKeyVersion,
            conversation_participant_keys: prepared.conversationParticipantKeys.map((pk) => ({
              user_id: pk.userId,
              encrypted_conversation_key: pk.encryptedConversationKey,
              public_key_version: pk.publicKeyVersion,
            })),
            action_signatures: prepared.actionSignatures.map((sig) => ({
              message_id: sig.messageId,
              encoded_message_event_detail: sig.encodedMessageEventDetail,
              signature: sig.messageEventSignature?.signature,
              signature_version: sig.messageEventSignature?.signatureVersion,
              public_key_version: sig.messageEventSignature?.publicKeyVersion,
            })),
          },
        }),
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (!keyRes.ok) {
      const errBody = await keyRes.text().catch(() => '');
      throw new Error(`Gagal menyiapkan kunci XChat (HTTP ${keyRes.status}): ${errBody.slice(0, 160)}`);
    }
    convKey = prepared.conversationKey;
    convKeyVersion = prepared.conversationKeyVersion;
  }

  // 3. Encrypt & sign the message payload (v0.8.4 SendPayload) — pass senderId & signingKeyVersion explicitly!
  const encrypted = session.chat.encryptMessage({
    conversationId: colonId,
    text: opts.text,
    senderId: opts.selfUserId,
    signingKeyVersion: session.signingKeyVersion,
    ...(convKey && convKeyVersion
      ? { conversationKey: convKey, conversationKeyVersion: convKeyVersion }
      : {}),
  });

  // 4. Submit via XChat SendMessageCreateMutation
  const doFetch = createXSessionFetch(repo, 'x-chat:send', fetch);
  const sendRes = await doFetch(
    `https://api.x.com/graphql/${XCHAT_SEND_MESSAGE_CREATE_ID}/SendMessageCreateMutation`,
    {
      method: 'POST',
      headers: {
        ...buildXChatHeaders(creds),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        queryId: XCHAT_SEND_MESSAGE_CREATE_ID,
        variables: {
          conversation_id: colonId,
          message_id: encrypted.messageId,
          encoded_message_create_event: encrypted.encodedMessageCreateEvent,
          encoded_message_event_signature: encrypted.encodedMessageEventSignature,
        },
      }),
      signal: AbortSignal.timeout(15_000),
    }
  );

  const rawBody = await sendRes.text().catch(() => '');
  if (!sendRes.ok) {
    logger.warn({ status: sendRes.status, colonId, body: rawBody.slice(0, 300) }, 'XChat send failed');
    throw new Error(`Gagal mengirim pesan XChat (HTTP ${sendRes.status}): ${rawBody.slice(0, 160)}`);
  }

  try {
    const parsed = JSON.parse(rawBody) as {
      errors?: Array<{ message?: string; code?: number }>;
      data?: {
        xchat_send_create_message_event?: {
          encoded_message_event?: string;
        };
      };
    };
    if (parsed.errors && parsed.errors.length > 0) {
      const msg = parsed.errors.map((e) => e.message).filter(Boolean).join('; ');
      throw new Error(`XChat menolak pesan: ${msg || 'GraphQL error'}`);
    }
    const respEvent = parsed.data?.xchat_send_create_message_event?.encoded_message_event;
    if (respEvent) {
      const check = session.chat.decryptEvents({ events: [respEvent] });
      const failEv = (check.events ?? []).find((m) => m.event.type === 'failure');
      if (failEv?.event.failure) {
        const reasonMap: Record<string, string> = {
          recipientNotTrusted: 'Penerima belum menerima permintaan DM atau membatasi pesan.',
          flaggedAsSpam: 'Pesan ditahan sementara oleh filter anti-spam X.',
          rateLimitUpsell: 'Batas harian DM akun X tercapai (rate limit tier akun).',
          nonLatestKeyVersion: 'Versi kunci obrolan berubah — coba kirim ulang.',
          onlyEncryptedMessagesAllowed: 'Obrolan ini hanya mengizinkan pesan XChat terenkripsi.',
        };
        throw new Error(reasonMap[failEv.event.failure] || `XChat gagal mengirim (${failEv.event.failure}).`);
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      /XChat|Penerima|Pesan ditahan|Batas harian|Versi kunci|Obrolan ini/.test(err.message)
    ) {
      throw err;
    }
  }

  return {
    id: encrypted.messageId,
    conversationId: toLegacyConversationId(opts.conversationId),
    senderId: opts.selfUserId,
    senderName: opts.selfName ?? 'Anda',
    senderHandle: opts.selfHandle ?? 'me',
    isMine: true,
    text: opts.text,
    mediaType: null,
    mediaUrl: null,
    createdAt: new Date().toISOString(),
  };
}
