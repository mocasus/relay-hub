import crypto from 'node:crypto';
import type {
  XChatStatus,
  XDmBridgeConfig,
  XDmConversation,
  XDmInboxResponse,
  XDmMessage,
  XDmParticipant,
} from '../../shared/types.js';
import type { RelayRepository } from '../db/repositories.js';
import {
  buildRettiwtApiKey,
  createRettiwtClient,
} from '../adapters/sources/x-rettiwt.js';
import { resolveXAccountProfile } from './x-health.js';
import {
  clearXRateLimitCooldown,
  createXSessionFetch,
  getXRateLimitCooldownMs,
  isXSafetyFuseActive,
  readXSessionMeta,
  withXSessionHealing,
} from './x-session.js';
import {
  checkSelfXChatEnabled,
  ensureXChatSession,
  fetchXChatConversationPage,
  fetchXChatInboxConversations,
  fetchXChatPublicKeys,
  getSavedXChatPin,
  getXChatStatus,
  lockXChatSession,
  sendXChatMessage,
  unlockXChatSession,
} from './x-chat.js';
import { hubEvents } from './events.js';
import { logger } from '../logger.js';

const X_WEB_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

const X_DM_COMMON_QUERY = new URLSearchParams({
  nsfw_filtering_enabled: 'false',
  filter_low_quality: 'false',
  include_quality: 'all',
  include_profile_interstitial_type: '1',
  include_blocking: '1',
  include_blocked_by: '1',
  include_followed_by: '1',
  include_want_retweets: '1',
  include_mute_edge: '1',
  include_can_dm: '1',
  include_can_media_tag: '1',
  include_ext_is_blue_verified: '1',
  include_ext_verified_type: '1',
  include_ext_profile_image_shape: '1',
  skip_status: '1',
  dm_secret_conversations_enabled: 'false',
  krs_registration_enabled: 'true',
  cards_platform: 'Web-12',
  include_cards: '1',
  include_ext_alt_text: 'true',
  include_ext_limited_action_results: 'true',
  include_quote_count: 'true',
  include_reply_count: '1',
  tweet_mode: 'extended',
  include_ext_views: 'true',
  dm_users: 'true',
  include_groups: 'true',
  include_inbox_timelines: 'true',
  include_ext_media_color: 'true',
  supports_reactions: 'true',
  include_conversation_info: 'true',
}).toString();

const X_WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface RawXUser {
  id_str?: string;
  id?: string | number;
  screen_name?: string;
  name?: string;
  profile_image_url_https?: string;
  verified?: boolean;
  ext_is_blue_verified?: boolean;
}

interface RawXMessageEntry {
  message?: {
    id?: string;
    time?: string;
    conversation_id?: string;
    message_data?: {
      id?: string;
      time?: string;
      sender_id?: string;
      text?: string;
      entities?: {
        urls?: Array<{ url?: string; expanded_url?: string; display_url?: string }>;
      };
      attachment?: {
        photo?: { media_url_https?: string };
        video?: { media_url_https?: string };
        animated_gif?: { media_url_https?: string };
        tweet?: { id?: string; expanded_url?: string };
      };
    };
  };
}

interface RawXConversation {
  conversation_id?: string;
  type?: string;
  name?: string;
  avatar_image_https?: string;
  sort_timestamp?: string;
  last_read_event_id?: string;
  max_entry_id?: string;
  trusted?: boolean;
  participants?: Array<{ user_id?: string }>;
}

function upgradeAvatar(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  return url.replace(/_normal(\.[a-zA-Z0-9]+)$/, '_bigger$1');
}

function msStringToIso(raw?: string | number | null): string {
  const n = Number(raw ?? 0);
  if (Number.isFinite(n) && n > 1_000_000_000_000) {
    return new Date(n).toISOString();
  }
  if (Number.isFinite(n) && n > 1_000_000_000) {
    return new Date(n * 1000).toISOString();
  }
  return new Date().toISOString();
}

function decodeHtmlText(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function expandMessageText(
  rawText: string | undefined,
  urls?: Array<{ url?: string; expanded_url?: string }>
): string {
  let out = decodeHtmlText(rawText ?? '');
  if (Array.isArray(urls)) {
    for (const u of urls) {
      if (u.url && u.expanded_url) {
        out = out.split(u.url).join(u.expanded_url);
      }
    }
  }
  return out.trim();
}

function extractAttachmentInfo(attachment?: NonNullable<NonNullable<RawXMessageEntry['message']>['message_data']>['attachment']): {
  mediaType: XDmMessage['mediaType'];
  mediaUrl: string | null;
} {
  if (!attachment) return { mediaType: null, mediaUrl: null };
  if (attachment.photo) {
    return { mediaType: 'photo', mediaUrl: attachment.photo.media_url_https ?? null };
  }
  if (attachment.video) {
    return { mediaType: 'video', mediaUrl: attachment.video.media_url_https ?? null };
  }
  if (attachment.animated_gif) {
    return { mediaType: 'gif', mediaUrl: attachment.animated_gif.media_url_https ?? null };
  }
  if (attachment.tweet) {
    return { mediaType: 'tweet', mediaUrl: attachment.tweet.expanded_url ?? null };
  }
  return { mediaType: null, mediaUrl: null };
}

function mapRawUsers(rawUsers: Record<string, RawXUser> | undefined): Map<string, XDmParticipant> {
  const map = new Map<string, XDmParticipant>();
  if (!rawUsers || typeof rawUsers !== 'object') return map;
  for (const [key, u] of Object.entries(rawUsers)) {
    const id = String(u?.id_str ?? u?.id ?? key);
    if (!id) continue;
    map.set(id, {
      id,
      screenName: String(u?.screen_name ?? id),
      name: String(u?.name ?? u?.screen_name ?? id),
      avatarUrl: upgradeAvatar(u?.profile_image_url_https),
      verified: Boolean(u?.verified || u?.ext_is_blue_verified),
    });
  }
  return map;
}

function parseEntryToMessage(
  entry: RawXMessageEntry,
  usersMap: Map<string, XDmParticipant>,
  selfUserId: string | null
): XDmMessage | null {
  const msg = entry?.message;
  const md = msg?.message_data;
  if (!msg || !md) return null;
  const id = String(md.id ?? msg.id ?? '');
  const conversationId = String(msg.conversation_id ?? '');
  if (!id || !conversationId) return null;
  const senderId = String(md.sender_id ?? '');
  const sender = usersMap.get(senderId);
  const { mediaType, mediaUrl } = extractAttachmentInfo(md.attachment);
  const expanded = expandMessageText(md.text, md.entities?.urls);
  const text =
    expanded ||
    (mediaType === 'photo'
      ? '[Foto]'
      : mediaType === 'video'
        ? '[Video]'
        : mediaType === 'gif'
          ? '[GIF]'
          : mediaType === 'tweet'
            ? `[Tweet] ${mediaUrl ?? ''}`.trim()
            : '(pesan kosong)');
  return {
    id,
    conversationId,
    senderId,
    senderName: sender?.name || senderId || 'Pengguna X',
    senderHandle: sender?.screenName || senderId,
    isMine: Boolean(selfUserId && senderId === selfUserId),
    text,
    mediaType,
    mediaUrl,
    createdAt: msStringToIso(md.time ?? msg.time),
  };
}

function isBiggerNumericId(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  try {
    return BigInt(a) > BigInt(b);
  } catch {
    return a > b;
  }
}

export function buildCanonicalOneToOneConversationId(userIdA: string, userIdB: string): string {
  const a = userIdA.trim();
  const b = userIdB.trim();
  try {
    return BigInt(a) <= BigInt(b) ? `${a}-${b}` : `${b}-${a}`;
  } catch {
    return a <= b ? `${a}-${b}` : `${b}-${a}`;
  }
}

export function parseXInboxInitialState(
  raw: Record<string, unknown>,
  selfUserIdHint?: string | null
): {
  selfUserId: string | null;
  selfHandle: string | null;
  selfName: string | null;
  conversations: XDmConversation[];
  unreadCount: number;
} {
  const root = (raw?.inbox_initial_state ?? raw) as {
    users?: Record<string, RawXUser>;
    conversations?: Record<string, RawXConversation>;
    entries?: RawXMessageEntry[];
    inbox_timelines?: {
      trusted?: { status?: string };
      untrusted?: { status?: string };
    };
  };

  const usersMap = mapRawUsers(root?.users);
  const rawConvs = root?.conversations ?? {};

  // Infer selfUserId if not passed: the user_id that appears in EVERY ONE_TO_ONE conversation
  let selfUserId = selfUserIdHint?.trim() || null;
  if (!selfUserId) {
    const counts = new Map<string, number>();
    const oneToOneConvs = Object.values(rawConvs).filter(
      (c) => (c?.type ?? 'ONE_TO_ONE') === 'ONE_TO_ONE' && Array.isArray(c?.participants)
    );
    for (const c of oneToOneConvs) {
      for (const p of c.participants ?? []) {
        const uid = String(p?.user_id ?? '');
        if (!uid) continue;
        counts.set(uid, (counts.get(uid) ?? 0) + 1);
      }
    }
    if (oneToOneConvs.length >= 2) {
      let bestId: string | null = null;
      let bestCount = 0;
      for (const [uid, cnt] of counts.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestId = uid;
        }
      }
      if (bestId && bestCount === oneToOneConvs.length) {
        selfUserId = bestId;
      }
    }
  }

  // Index latest message per conversation from entries
  const latestByConv = new Map<string, XDmMessage>();
  for (const entry of root?.entries ?? []) {
    const parsed = parseEntryToMessage(entry, usersMap, selfUserId);
    if (!parsed) continue;
    const prev = latestByConv.get(parsed.conversationId);
    if (!prev || isBiggerNumericId(parsed.id, prev.id)) {
      latestByConv.set(parsed.conversationId, parsed);
    }
  }

  const conversations: XDmConversation[] = [];
  for (const [convKey, c] of Object.entries(rawConvs)) {
    const conversationId = String(c?.conversation_id ?? convKey);
    if (!conversationId) continue;
    const participantIds = (c?.participants ?? [])
      .map((p) => String(p?.user_id ?? ''))
      .filter(Boolean);
    const participants: XDmParticipant[] = participantIds.map((uid) => {
      const found = usersMap.get(uid);
      return (
        found ?? {
          id: uid,
          screenName: uid,
          name: uid,
          avatarUrl: null,
          verified: false,
        }
      );
    });

    const type: 'ONE_TO_ONE' | 'GROUP_DM' =
      c?.type === 'GROUP_DM' || participants.length > 2 ? 'GROUP_DM' : 'ONE_TO_ONE';
    const others = selfUserId ? participants.filter((p) => p.id !== selfUserId) : participants;
    const peer = others[0] ?? participants[0];
    const title =
      type === 'GROUP_DM'
        ? c?.name?.trim() || others.map((p) => p.name).slice(0, 3).join(', ') || 'Grup DM X'
        : peer?.name || peer?.screenName || conversationId;
    const handle = type === 'ONE_TO_ONE' && peer ? peer.screenName : null;
    const avatarUrl = upgradeAvatar(c?.avatar_image_https) ?? peer?.avatarUrl ?? null;

    const latest = latestByConv.get(conversationId);
    const lastDirection: 'in' | 'out' = latest?.isMine ? 'out' : 'in';
    const unread =
      lastDirection === 'in' &&
      Boolean(c?.max_entry_id) &&
      (!c?.last_read_event_id || isBiggerNumericId(c.max_entry_id, c.last_read_event_id));

    conversations.push({
      conversationId,
      type,
      title,
      handle,
      avatarUrl,
      participants,
      lastMessage: latest?.text ?? '(belum ada pesan teks)',
      lastMessageId: latest?.id ?? c?.max_entry_id ?? null,
      lastSenderId: latest?.senderId ?? null,
      lastDirection,
      lastAt: latest?.createdAt ?? msStringToIso(c?.sort_timestamp),
      unread,
      trusted: c?.trusted !== false,
    });
  }

  conversations.sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime());
  const selfUser = selfUserId ? usersMap.get(selfUserId) : null;
  const unreadCount = conversations.filter((c) => c.unread).length;

  return {
    selfUserId,
    selfHandle: selfUser?.screenName ?? null,
    selfName: selfUser?.name ?? null,
    conversations,
    unreadCount,
  };
}

export function parseXConversationTimeline(
  raw: Record<string, unknown>,
  conversationId: string,
  selfUserId?: string | null
): {
  messages: XDmMessage[];
  participants: XDmParticipant[];
  lastMessageId: string | null;
} {
  const timeline = (raw?.conversation_timeline ?? raw) as {
    users?: Record<string, RawXUser>;
    conversations?: Record<string, RawXConversation>;
    entries?: RawXMessageEntry[];
  };
  const usersMap = mapRawUsers(timeline?.users);
  const messages: XDmMessage[] = [];
  for (const entry of timeline?.entries ?? []) {
    const parsed = parseEntryToMessage(entry, usersMap, selfUserId ?? null);
    if (parsed && (!conversationId || parsed.conversationId === conversationId)) {
      messages.push(parsed);
    }
  }
  messages.sort((a, b) => {
    try {
      return BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0;
    } catch {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }
  });
  const conv = timeline?.conversations?.[conversationId];
  const participants = (conv?.participants ?? [])
    .map((p) => usersMap.get(String(p?.user_id ?? '')))
    .filter((u): u is XDmParticipant => Boolean(u));

  return {
    messages,
    participants,
    lastMessageId: messages.length > 0 ? messages[messages.length - 1].id : null,
  };
}

function buildXHeaders(authToken: string, ct0: string, twid?: string): Record<string, string> {
  const twidDigits = twid?.match(/\d{4,25}/)?.[0];
  const cookieHeader = twidDigits
    ? `auth_token=${authToken}; ct0=${ct0}; twid=u%3D${twidDigits}`
    : `auth_token=${authToken}; ct0=${ct0}`;
  return {
    authorization: `Bearer ${X_WEB_BEARER}`,
    cookie: cookieHeader,
    'x-csrf-token': ct0,
    'x-client-uuid': crypto.randomUUID(),
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-active-user': 'yes',
    'x-twitter-client-language': 'id',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-origin',
    referer: 'https://x.com/messages',
    origin: 'https://x.com',
    'user-agent': X_WEB_UA,
  };
}

function getXAuthCreds(repo: RelayRepository, workspaceId = 'default'): {
  authToken: string;
  ct0: string;
  twid: string;
  proxyUrl?: string;
} {
  const settings = repo.getSettings(workspaceId);
  const authToken = settings.xAuthToken.trim();
  const ct0 = settings.xCt0.trim();
  const twid = (settings.xTwid ?? '').trim();
  if (!authToken || !ct0) {
    throw new Error('Cookie X (auth_token & ct0) belum diatur. Pasang dulu di Settings → Koneksi X.');
  }
  return {
    authToken,
    ct0,
    twid,
    proxyUrl: settings.xProxyUrl?.trim() || undefined,
  };
}

const SELF_PROFILE_CACHE_TTL_MS = 10 * 60_000;
const INBOX_CACHE_TTL_MS = 45_000;
const FORCE_REFRESH_MIN_GAP_MS = 12_000;
const CONV_CACHE_TTL_MS = 20_000;

interface CachedSelfProfile {
  key: string;
  expiresAt: number;
  profile: { id: string | null; handle: string | null; name: string | null };
}

interface CachedInboxEntry {
  authKey: string;
  fetchedAtMs: number;
  cursor: string | null;
  response: XDmInboxResponse;
}

interface CachedConversationEntry {
  fetchedAtMs: number;
  data: {
    conversationId: string;
    selfUserId: string | null;
    messages: XDmMessage[];
    participants: XDmParticipant[];
    lastMessageId: string | null;
    xchatEncrypted: boolean;
    xchatUnlocked: boolean;
  };
}

let selfProfileCache: CachedSelfProfile | null = null;
const inboxCache = new Map<string, CachedInboxEntry>();
const inFlightInbox = new Map<string, Promise<XDmInboxResponse>>();
const conversationCache = new Map<string, CachedConversationEntry>();

export function invalidateXDmCaches(conversationId?: string): void {
  if (conversationId) {
    conversationCache.delete(conversationId.trim());
    return;
  }
  inboxCache.clear();
  conversationCache.clear();
}

export function resetXDmRateLimitCooldown(repo: RelayRepository): { ok: true } {
  clearXRateLimitCooldown(repo, 'Cooldown rate-limit X direset dari DM Inbox.');
  invalidateXDmCaches();
  hubEvents.publish('x_dm.updated', { cooldownReset: true });
  return { ok: true };
}

function buildRateLimitInfo(repo: RelayRepository): NonNullable<XDmInboxResponse['rateLimit']> {
  const cooldownMs = getXRateLimitCooldownMs(repo);
  const meta = readXSessionMeta(repo);
  return {
    limited: cooldownMs > 0,
    remaining: meta.rateLimitRemaining,
    resetAt: cooldownMs > 0 ? meta.rateLimitResetAt : null,
    cooldownSec: Math.ceil(cooldownMs / 1000),
  };
}

async function resolveSelfXProfile(
  repo: RelayRepository,
  creds: { authToken: string; ct0: string; twid: string; proxyUrl?: string }
): Promise<{ id: string | null; handle: string | null; name: string | null }> {
  const twidDigits = creds.twid.match(/\d{4,25}/)?.[0] ?? null;
  const cacheKey = `${creds.authToken.slice(0, 12)}:${twidDigits ?? ''}`;
  if (selfProfileCache && selfProfileCache.key === cacheKey && selfProfileCache.expiresAt > Date.now()) {
    return selfProfileCache.profile;
  }
  try {
    const profile = await resolveXAccountProfile({
      authToken: creds.authToken,
      ct0: creds.ct0,
      twid: creds.twid,
      proxyUrl: creds.proxyUrl,
      repo,
    });
    if (profile?.id || profile?.userName) {
      const resolved = {
        id: profile.id || twidDigits,
        handle: profile.userName || null,
        name: profile.fullName || profile.userName || null,
      };
      selfProfileCache = { key: cacheKey, expiresAt: Date.now() + SELF_PROFILE_CACHE_TTL_MS, profile: resolved };
      return resolved;
    }
  } catch {
    // fallback to twid only
  }
  return { id: twidDigits, handle: null, name: null };
}

function mergeLegacyAndXChatConversations(
  legacyConvs: XDmConversation[],
  xchatConvs: XDmConversation[]
): XDmConversation[] {
  const byId = new Map<string, XDmConversation>();
  for (const c of legacyConvs) {
    byId.set(c.conversationId, { ...c });
  }
  for (const xc of xchatConvs) {
    const prev = byId.get(xc.conversationId);
    if (!prev) {
      byId.set(xc.conversationId, { ...xc, isXChat: true });
      continue;
    }
    const prevMs = new Date(prev.lastAt).getTime();
    const xcMs = new Date(xc.lastAt).getTime();
    const xcHasRealMsg = Boolean(xc.lastMessageId) && Number.isFinite(xcMs) && xcMs > 1_000_000_000_000;
    const xcIsNewer = xcHasRealMsg && (!Number.isFinite(prevMs) || xcMs >= prevMs);
    byId.set(xc.conversationId, {
      ...prev,
      title: xc.title && xc.title !== xc.conversationId ? xc.title : prev.title,
      handle: xc.handle ?? prev.handle,
      avatarUrl: xc.avatarUrl ?? prev.avatarUrl,
      participants: xc.participants.length > 0 ? xc.participants : prev.participants,
      trusted: prev.trusted || xc.trusted,
      isXChat: true,
      ...(xcIsNewer
        ? {
            lastMessage: xc.lastMessage,
            lastMessageId: xc.lastMessageId,
            lastSenderId: xc.lastSenderId,
            lastDirection: xc.lastDirection,
            lastAt: xc.lastAt,
            unread: prev.unread || (xc.lastDirection === 'in' && xcMs > prevMs),
          }
        : {}),
    });
  }
  return [...byId.values()].sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime());
}

function dedupeAndMergeMessages(legacyMsgs: XDmMessage[], xchatMsgs: XDmMessage[]): XDmMessage[] {
  const combined: XDmMessage[] = [];
  const seenIds = new Set<string>();

  // Prefer XChat decrypted messages first (they carry full E2EE history + exact ms timestamps)
  for (const m of xchatMsgs) {
    if (seenIds.has(m.id)) continue;
    seenIds.add(m.id);
    combined.push(m);
  }

  for (const lm of legacyMsgs) {
    if (seenIds.has(lm.id)) continue;
    const lmMs = new Date(lm.createdAt).getTime();
    const lmNorm = lm.text.trim();
    const isDupOfXChat = combined.some((xm) => {
      if (xm.senderId !== lm.senderId) return false;
      const xmMs = new Date(xm.createdAt).getTime();
      if (Math.abs(xmMs - lmMs) > 12_000) return false;
      return xm.text.trim() === lmNorm;
    });
    if (isDupOfXChat) continue;
    seenIds.add(lm.id);
    combined.push(lm);
  }

  combined.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return combined;
}

export async function fetchXDmInbox(
  repo: RelayRepository,
  workspaceId = 'default',
  opts?: { forceRefresh?: boolean }
): Promise<XDmInboxResponse> {
  const settings = repo.getSettings(workspaceId);
  const authToken = settings.xAuthToken.trim();
  const ct0 = settings.xCt0.trim();
  if (!authToken || !ct0) {
    return {
      configured: false,
      selfUserId: null,
      selfHandle: null,
      selfName: null,
      conversations: [],
      unreadCount: 0,
      fetchedAt: new Date().toISOString(),
      error: 'Cookie X (auth_token & ct0) belum diatur di Settings → Koneksi X.',
    };
  }

  const authKey = `${workspaceId}:${authToken.slice(0, 12)}`;
  const nowMs = Date.now();
  const cached = inboxCache.get(authKey);
  const rlInfo = buildRateLimitInfo(repo);

  // 1. Graceful stale-while-cooldown: never blow up the Inbox UI during X rate-limit cooldown
  if (rlInfo.limited) {
    const mins = Math.max(1, Math.ceil(rlInfo.cooldownSec / 60));
    if (cached) {
      return {
        ...cached.response,
        stale: true,
        rateLimit: rlInfo,
        xchat: getXChatStatus(repo, cached.response.selfUserId),
      };
    }
    return {
      configured: true,
      selfUserId: null,
      selfHandle: null,
      selfName: null,
      conversations: [],
      unreadCount: 0,
      fetchedAt: new Date().toISOString(),
      stale: true,
      rateLimit: rlInfo,
      xchat: getXChatStatus(repo, null),
      error: `Rate-limit X sedang cooldown (~${mins} menit lagi). Klik "Reset Cooldown" jika sudah melewati batas waktu.`,
    };
  }

  // 2. Serve warm cache to stay well under X's strict 15 req / 15 min inbox_initial_state limit
  if (cached) {
    const ageMs = nowMs - cached.fetchedAtMs;
    if (!opts?.forceRefresh && ageMs < INBOX_CACHE_TTL_MS) {
      return {
        ...cached.response,
        stale: false,
        rateLimit: rlInfo,
        xchat: getXChatStatus(repo, cached.response.selfUserId),
      };
    }
    if (opts?.forceRefresh && ageMs < FORCE_REFRESH_MIN_GAP_MS) {
      return {
        ...cached.response,
        stale: false,
        rateLimit: rlInfo,
        xchat: getXChatStatus(repo, cached.response.selfUserId),
      };
    }
  }

  // 3. Single-flight deduplication so concurrent UI + poller calls share 1 X request
  const existingFlight = inFlightInbox.get(authKey);
  if (existingFlight) {
    return existingFlight;
  }

  const flight = (async (): Promise<XDmInboxResponse> => {
    try {
      return await withXSessionHealing(
        repo,
        async () => {
          const creds = getXAuthCreds(repo, workspaceId);
          const selfProfile = await resolveSelfXProfile(repo, creds);
          const doFetch = createXSessionFetch(repo, 'x-dm:inbox', fetch);

          const res = await doFetch(
            `https://x.com/i/api/1.1/dm/inbox_initial_state.json?${X_DM_COMMON_QUERY}`,
            {
              headers: buildXHeaders(creds.authToken, creds.ct0, creds.twid),
              signal: AbortSignal.timeout(15_000),
            }
          );

          if (!res.ok) {
            const bodyText = await res.text().catch(() => '');
            const err = Object.assign(
              new Error(`X DM API HTTP ${res.status}: ${bodyText.slice(0, 180) || res.statusText}`),
              { status: res.status, headers: res.headers }
            );
            throw err;
          }

          const json = (await res.json()) as Record<string, unknown>;
          const rawCursor = (json?.inbox_initial_state as { cursor?: string } | undefined)?.cursor ?? null;
          const parsed = parseXInboxInitialState(json, selfProfile.id);
          const effectiveSelfId = parsed.selfUserId ?? selfProfile.id;

          let mergedConvs = parsed.conversations;
          if (effectiveSelfId) {
            await checkSelfXChatEnabled(repo, creds, effectiveSelfId);
            try {
              const xchatConvs = await fetchXChatInboxConversations(repo, creds, effectiveSelfId);
              if (xchatConvs.length > 0) {
                mergedConvs = mergeLegacyAndXChatConversations(parsed.conversations, xchatConvs);
              }
            } catch (err) {
              logger.debug({ err }, 'XChat inbox merge skipped');
            }
          }

          const response: XDmInboxResponse = {
            configured: true,
            selfUserId: effectiveSelfId,
            selfHandle: parsed.selfHandle ?? selfProfile.handle,
            selfName: parsed.selfName ?? selfProfile.name,
            conversations: mergedConvs,
            unreadCount: mergedConvs.filter((c) => c.unread).length,
            fetchedAt: new Date().toISOString(),
            stale: false,
            rateLimit: buildRateLimitInfo(repo),
            xchat: getXChatStatus(repo, effectiveSelfId),
          };
          inboxCache.set(authKey, {
            authKey,
            fetchedAtMs: Date.now(),
            cursor: typeof rawCursor === 'string' && rawCursor.trim() ? rawCursor.trim() : cached?.cursor ?? null,
            response,
          });
          return response;
        },
        { context: 'x-dm:inbox' }
      );
    } catch (err) {
      const rlAfter = buildRateLimitInfo(repo);
      if (cached && rlAfter.limited) {
        return {
          ...cached.response,
          stale: true,
          rateLimit: rlAfter,
          xchat: getXChatStatus(repo, cached.response.selfUserId),
        };
      }
      throw err;
    } finally {
      inFlightInbox.delete(authKey);
    }
  })();

  inFlightInbox.set(authKey, flight);
  return flight;
}

export async function getXDmXChatStatus(
  repo: RelayRepository,
  workspaceId = 'default'
): Promise<XChatStatus> {
  const settings = repo.getSettings(workspaceId);
  if (!settings.xAuthToken.trim() || !settings.xCt0.trim()) {
    return getXChatStatus(repo, null);
  }
  const creds = getXAuthCreds(repo, workspaceId);
  const selfProfile = await resolveSelfXProfile(repo, creds);
  if (selfProfile.id) {
    await checkSelfXChatEnabled(repo, creds, selfProfile.id);
  }
  return getXChatStatus(repo, selfProfile.id);
}

export async function unlockXDmXChat(
  repo: RelayRepository,
  pin: string,
  workspaceId = 'default',
  persistPin = true
): Promise<XChatStatus> {
  return withXSessionHealing(
    repo,
    async () => {
      const creds = getXAuthCreds(repo, workspaceId);
      const selfProfile = await resolveSelfXProfile(repo, creds);
      if (!selfProfile.id) {
        throw new Error('Tidak dapat mendeteksi User ID akun X kamu. Verifikasi cookie X dulu di Settings → Koneksi X.');
      }
      const status = await unlockXChatSession(repo, creds, selfProfile.id, pin, persistPin);
      invalidateXDmCaches();
      hubEvents.publish('x_dm.updated', { xchatUnlocked: true });
      return status;
    },
    { context: 'x-chat:unlock' }
  );
}

export function lockXDmXChat(repo: RelayRepository, clearSavedPin = false): XChatStatus {
  const status = lockXChatSession(repo, clearSavedPin);
  hubEvents.publish('x_dm.updated', { xchatUnlocked: false });
  return status;
}

export async function fetchXDmConversation(
  repo: RelayRepository,
  conversationId: string,
  workspaceId = 'default',
  opts?: { forceRefresh?: boolean }
): Promise<{
  conversationId: string;
  selfUserId: string | null;
  messages: XDmMessage[];
  participants: XDmParticipant[];
  lastMessageId: string | null;
  xchatEncrypted: boolean;
  xchatUnlocked: boolean;
}> {
  const cleanId = conversationId.trim();
  if (!cleanId) {
    throw new Error('conversationId X DM wajib diisi.');
  }

  const cachedConv = conversationCache.get(cleanId);
  const nowMs = Date.now();
  if (cachedConv) {
    if (getXRateLimitCooldownMs(repo) > 0) {
      return cachedConv.data;
    }
    if (!opts?.forceRefresh && nowMs - cachedConv.fetchedAtMs < CONV_CACHE_TTL_MS) {
      return cachedConv.data;
    }
  }

  return withXSessionHealing(
    repo,
    async () => {
      const creds = getXAuthCreds(repo, workspaceId);
      const selfProfile = await resolveSelfXProfile(repo, creds);
      const doFetch = createXSessionFetch(repo, 'x-dm:conversation', fetch);

      const url = `https://x.com/i/api/1.1/dm/conversation/${encodeURIComponent(
        cleanId
      )}.json?${X_DM_COMMON_QUERY}&context=FETCH_DM_CONVERSATION`;
      const res = await doFetch(url, {
        headers: buildXHeaders(creds.authToken, creds.ct0, creds.twid),
        signal: AbortSignal.timeout(15_000),
      });

      let legacyMessages: XDmMessage[] = [];
      let participants: XDmParticipant[] = [];
      let legacyLastId: string | null = null;
      let legacyErr: Error | null = null;

      if (res.ok) {
        const json = (await res.json()) as Record<string, unknown>;
        const parsed = parseXConversationTimeline(json, cleanId, selfProfile.id);
        legacyMessages = parsed.messages;
        participants = parsed.participants;
        legacyLastId = parsed.lastMessageId;
      } else {
        const bodyText = await res.text().catch(() => '');
        legacyErr = Object.assign(
          new Error(`Gagal memuat chat DM X (HTTP ${res.status}): ${bodyText.slice(0, 160)}`),
          { status: res.status, headers: res.headers }
        );
      }

      // Seed participants from cached inbox if legacy timeline was empty or unavailable (XChat-only thread)
      if (participants.length === 0) {
        for (const entry of inboxCache.values()) {
          const foundConv = entry.response.conversations.find((c) => c.conversationId === cleanId);
          if (foundConv && foundConv.participants.length > 0) {
            participants = foundConv.participants;
            break;
          }
        }
      }

      // Fetch & decrypt full XChat E2EE conversation history (works even when legacy timeline 404s!)
      let xchatMessages: XDmMessage[] = [];
      let xchatEncrypted = false;
      let xchatUnlocked = false;
      if (selfProfile.id) {
        try {
          const participantsMap = new Map(participants.map((p) => [p.id, p]));
          const xchatPage = await fetchXChatConversationPage(
            repo,
            creds,
            selfProfile.id,
            cleanId,
            participantsMap
          );
          xchatEncrypted = xchatPage.hasEncryptedEvents;
          xchatUnlocked = xchatPage.decrypted;
          xchatMessages = xchatPage.messages;
        } catch (err) {
          logger.debug({ err, cleanId }, 'XChat page fetch skipped');
        }
      }

      if (legacyErr && !xchatEncrypted && xchatMessages.length === 0) {
        throw legacyErr;
      }

      const mergedMessages = dedupeAndMergeMessages(legacyMessages, xchatMessages);

      const result = {
        conversationId: cleanId,
        selfUserId: selfProfile.id,
        messages: mergedMessages,
        participants,
        lastMessageId: mergedMessages.length > 0 ? mergedMessages[mergedMessages.length - 1].id : legacyLastId,
        xchatEncrypted,
        xchatUnlocked,
      };
      conversationCache.set(cleanId, { fetchedAtMs: Date.now(), data: result });
      return result;
    },
    { context: 'x-dm:conversation' }
  );
}

async function resolveXUserByHandle(
  repo: RelayRepository,
  creds: { authToken: string; ct0: string; twid: string; proxyUrl?: string },
  rawHandle: string
): Promise<{ id: string; screenName: string; name: string }> {
  const clean = rawHandle.trim().replace(/^@+/, '');
  if (!/^[A-Za-z0-9_]{1,30}$/.test(clean)) {
    throw new Error(`Username X "${rawHandle}" tidak valid.`);
  }

  // Strategy 1: Rettiwt user.details (uses GraphQL UserByScreenName)
  try {
    const twidDigits = creds.twid.match(/\d{4,25}/)?.[0];
    const apiKey = buildRettiwtApiKey(creds.authToken, creds.ct0, twidDigits);
    const details = await createRettiwtClient(apiKey, { useFetchAdapter: true }).user.details(clean);
    if (details?.id) {
      return {
        id: String(details.id),
        screenName: details.userName || clean,
        name: details.fullName || details.userName || clean,
      };
    }
  } catch {
    // fallback to REST show.json
  }

  // Strategy 2: v1.1 users/show.json
  const doFetch = createXSessionFetch(repo, 'x-dm:resolve-user', fetch);
  const res = await doFetch(
    `https://x.com/i/api/1.1/users/show.json?screen_name=${encodeURIComponent(clean)}`,
    {
      headers: buildXHeaders(creds.authToken, creds.ct0, creds.twid),
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (res.ok) {
    const u = (await res.json()) as RawXUser;
    const uid = String(u?.id_str ?? u?.id ?? '');
    if (uid) {
      return {
        id: uid,
        screenName: u?.screen_name || clean,
        name: u?.name || u?.screen_name || clean,
      };
    }
  }
  throw new Error(`Akun X @${clean} tidak ditemukan.`);
}

export async function sendXDmReply(
  repo: RelayRepository,
  opts: {
    conversationId?: string;
    recipientHandle?: string;
    text: string;
    workspaceId?: string;
  }
): Promise<{
  conversationId: string;
  recipientLabel: string;
  message: XDmMessage;
}> {
  const workspaceId = opts.workspaceId ?? 'default';
  const text = opts.text.trim();
  if (!text) {
    throw new Error('Pesan DM X tidak boleh kosong.');
  }
  if (text.length > 10_000) {
    throw new Error('Pesan DM X terlalu panjang (maks 10.000 karakter).');
  }

  return withXSessionHealing(
    repo,
    async () => {
      const creds = getXAuthCreds(repo, workspaceId);
      const selfProfile = await resolveSelfXProfile(repo, creds);
      let conversationId = opts.conversationId?.trim() || '';
      let targetUserId: string | null = null;
      let recipientLabel = conversationId;

      if (!conversationId && opts.recipientHandle?.trim()) {
        const target = await resolveXUserByHandle(repo, creds, opts.recipientHandle);
        if (!selfProfile.id) {
          throw new Error('Tidak dapat menentukan User ID akun X kamu. Verifikasi cookie X di Settings terlebih dahulu.');
        }
        targetUserId = target.id;
        conversationId = buildCanonicalOneToOneConversationId(selfProfile.id, target.id);
        recipientLabel = `@${target.screenName}`;
      } else if (conversationId && selfProfile.id && conversationId.includes('-')) {
        const parts = conversationId.split('-').map((s) => s.trim()).filter(Boolean);
        if (parts.length === 2) {
          targetUserId = parts.find((p) => p !== selfProfile.id) ?? null;
        }
      }

      if (!conversationId) {
        throw new Error('Isi conversationId atau @username tujuan DM X.');
      }

      // Fast-path: If XChat session is unlocked (or saved PIN exists) and recipient is on XChat, send via E2EE XChat first!
      const isSelfConversation = Boolean(selfProfile.id && targetUserId && targetUserId === selfProfile.id);
      if (selfProfile.id && !isSelfConversation && (getXChatStatus(repo, selfProfile.id).unlocked || getSavedXChatPin(repo))) {
        try {
          const idsToCheck = targetUserId ? [selfProfile.id, targetUserId] : [selfProfile.id];
          const keyInfos = await fetchXChatPublicKeys(repo, creds, idsToCheck, false);
          const selfXChat = keyInfos.get(selfProfile.id);
          const targetXChat = targetUserId ? keyInfos.get(targetUserId) : null;
          const shouldUseXChat =
            Boolean(selfXChat?.hasXChatKeys) &&
            (!targetUserId || Boolean(targetXChat?.hasXChatKeys && targetXChat?.canDmOnXChat !== false));
          if (shouldUseXChat) {
            const session = await ensureXChatSession(repo, creds, selfProfile.id);
            if (session) {
              const xchatMsg = await sendXChatMessage(repo, creds, {
                selfUserId: selfProfile.id,
                selfName: selfProfile.name,
                selfHandle: selfProfile.handle,
                conversationId,
                targetUserId,
                text,
              });
              invalidateXDmCaches(conversationId);
              hubEvents.publish('x_dm.updated', {
                conversationId,
                direction: 'out',
                via: 'xchat',
              });
              return {
                conversationId,
                recipientLabel,
                message: xchatMsg,
              };
            }
          }
        } catch (xchatErr) {
          logger.warn({ err: xchatErr, conversationId }, 'XChat primary send failed, falling back to legacy check');
          // If XChat failed with an explicit server/policy message, bubble it if legacy also fails
          const xchatMsg = xchatErr instanceof Error ? xchatErr.message : String(xchatErr);
          if (/Batas harian|anti-spam|Penerima belum menerima/i.test(xchatMsg)) {
            throw xchatErr;
          }
        }
      }

      const doFetch = createXSessionFetch(repo, 'x-dm:send', fetch);
      const dmEndpoint = 'https://x.com/i/api/1.1/dm/new2.json';

      const postDm = async (bodyObj: Record<string, unknown>) =>
        doFetch(dmEndpoint, {
          method: 'POST',
          headers: {
            ...buildXHeaders(creds.authToken, creds.ct0, creds.twid),
            'content-type': 'application/json',
          },
          body: JSON.stringify(bodyObj),
          signal: AbortSignal.timeout(15_000),
        });

      const basePayload = {
        cards_platform: 'Web-12',
        dm_users: false,
        include_cards: 1,
        include_quote_count: true,
        request_id: crypto.randomUUID(),
        text,
      };

      let res = await postDm({
        ...basePayload,
        conversation_id: conversationId,
        recipient_ids: false,
      });

      let bodyText = res.ok ? '' : await res.text().catch(() => '');

      // Recovery 1: If conversation is an unaccepted Message Request (trusted: false), accept it first then retry
      if (!res.ok && (res.status === 403 || res.status === 400)) {
        try {
          const acceptRes = await doFetch(
            `https://x.com/i/api/1.1/dm/conversation/${encodeURIComponent(conversationId)}/accept.json`,
            {
              method: 'POST',
              headers: {
                ...buildXHeaders(creds.authToken, creds.ct0, creds.twid),
                'content-type': 'application/x-www-form-urlencoded',
              },
              body: '',
              signal: AbortSignal.timeout(8_000),
            }
          );
          if (acceptRes.ok || acceptRes.status === 204) {
            res = await postDm({
              ...basePayload,
              request_id: crypto.randomUUID(),
              conversation_id: conversationId,
              recipient_ids: false,
            });
            bodyText = res.ok ? '' : await res.text().catch(() => '');
          }
        } catch {
          // ignore accept errors and proceed to next recovery
        }
      }

      // Recovery 2: For brand-new 1:1 conversations (code 279 / 404 / 400), retry using explicit recipient_ids
      if (!res.ok && targetUserId && (res.status === 404 || res.status === 400 || /code["']?\s*[:=]\s*279/i.test(bodyText))) {
        const retryRes = await postDm({
          ...basePayload,
          request_id: crypto.randomUUID(),
          recipient_ids: targetUserId,
        });
        if (retryRes.ok) {
          res = retryRes;
          bodyText = '';
        } else {
          const retryBody = await retryRes.text().catch(() => '');
          if (retryBody) {
            res = retryRes;
            bodyText = retryBody;
          }
        }
      }

      if (!res.ok) {
        logger.warn(
          { status: res.status, conversationId, targetUserId, body: bodyText.slice(0, 400) },
          'X DM send failed'
        );
        let xCode: number | null = null;
        let xMsg = '';
        try {
          const parsedErr = JSON.parse(bodyText) as { errors?: Array<{ code?: number; message?: string }> };
          xCode = parsedErr.errors?.[0]?.code ?? null;
          xMsg = parsedErr.errors?.[0]?.message ?? '';
        } catch {
          // raw non-JSON body
        }

        if (xCode === 349 || /cannot send messages to this user/i.test(xMsg || bodyText)) {
          // Diagnose exact root cause: XChat E2EE migration vs genuine recipient privacy/block
          if (selfProfile.id && targetUserId && targetUserId !== selfProfile.id) {
            try {
              const keyInfos = await fetchXChatPublicKeys(repo, creds, [selfProfile.id, targetUserId], false);
              const selfInfo = keyInfos.get(selfProfile.id);
              const targetInfo = keyInfos.get(targetUserId);
              if (selfInfo?.hasXChatKeys && targetInfo?.hasXChatKeys && targetInfo?.canDmOnXChat !== false) {
                throw new Error(
                  'Obrolan ini sudah memakai XChat E2EE (enkripsi end-to-end), sehingga API DM lama diblokir X (code 349). Buka kunci dengan PIN XChat 4 digit lewat tombol "🔐 Unlock XChat" di Inbox atau ketik `.xchat pin <PIN>` di WA Bot untuk langsung bisa baca & balas!'
                );
              }
              if (targetInfo?.canDm === false && targetInfo?.canDmOnXChat === false) {
                throw new Error(
                  'Akun tujuan benar-benar menutup DM dari non-follower atau memblokir pesan masuk (can_dm: false · X code 349).'
                );
              }
            } catch (diagErr) {
              if (diagErr instanceof Error && /XChat E2EE|can_dm: false/i.test(diagErr.message)) {
                throw diagErr;
              }
            }
          }
          throw new Error(
            'Akun tujuan membatasi DM atau chat memakai XChat terenkripsi (X code 349). Jika akun kamu memakai XChat, buka kunci dengan PIN XChat (`.xchat pin <PIN>` atau tombol Unlock XChat di Inbox).'
          );
        }
        if (xCode === 226 || /automated/i.test(xMsg)) {
          throw new Error(
            `X menahan DM ini sementara (code 226: terdeteksi otomatis). Coba kirim pesan manual 1× di x.com lalu ulangi.`
          );
        }
        if (xCode === 467 || /verified/i.test(xMsg)) {
          throw new Error(
            `Akun tujuan hanya menerima DM dari akun X terverifikasi (Blue/Verified) — ${xMsg || 'code 467'}.`
          );
        }
        const detail = xMsg
          ? `${xCode ? `code ${xCode}: ` : ''}${xMsg}`
          : bodyText.slice(0, 180) || res.statusText;
        throw new Error(`Gagal mengirim DM X (HTTP ${res.status} · ${detail})`);
      }

      const json = (await res.json()) as {
        entries?: RawXMessageEntry[];
        users?: Record<string, RawXUser>;
      };
      const usersMap = mapRawUsers(json.users);
      const createdEntry = json.entries?.find((e) => e?.message?.message_data);
      const parsedMsg = createdEntry ? parseEntryToMessage(createdEntry, usersMap, selfProfile.id) : null;

      const message: XDmMessage = parsedMsg ?? {
        id: `local-${Date.now()}`,
        conversationId,
        senderId: selfProfile.id ?? 'me',
        senderName: selfProfile.name ?? 'Anda',
        senderHandle: selfProfile.handle ?? 'me',
        isMine: true,
        text,
        mediaType: null,
        mediaUrl: null,
        createdAt: new Date().toISOString(),
      };

      invalidateXDmCaches(conversationId);
      hubEvents.publish('x_dm.updated', {
        conversationId,
        direction: 'out',
      });

      return {
        conversationId,
        recipientLabel,
        message,
      };
    },
    { context: 'x-dm:send' }
  );
}

export async function markXDmConversationRead(
  repo: RelayRepository,
  conversationId: string,
  lastReadEventId: string,
  workspaceId = 'default'
): Promise<void> {
  try {
    const creds = getXAuthCreds(repo, workspaceId);
    const doFetch = createXSessionFetch(repo, 'x-dm:mark-read', fetch);
    const body = new URLSearchParams({
      conversationId,
      last_read_event_id: lastReadEventId,
    }).toString();
    await doFetch(
      `https://x.com/i/api/1.1/dm/conversation/${encodeURIComponent(conversationId)}/mark_read.json`,
      {
        method: 'POST',
        headers: {
          ...buildXHeaders(creds.authToken, creds.ct0, creds.twid),
          'content-type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(8_000),
      }
    );
  } catch {
    // best-effort read receipt
  }
}

export async function downloadXDmMediaBuffer(
  repo: RelayRepository,
  mediaUrl: string,
  workspaceId = 'default'
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) return null;
  try {
    const creds = getXAuthCreds(repo, workspaceId);
    const doFetch = createXSessionFetch(repo, 'x-dm:media', fetch);
    const res = await doFetch(mediaUrl, {
      headers: buildXHeaders(creds.authToken, creds.ct0, creds.twid),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const arr = await res.arrayBuffer();
    if (!arr.byteLength || arr.byteLength > 12 * 1024 * 1024) return null;
    return { buffer: Buffer.from(arr), contentType };
  } catch {
    return null;
  }
}

// ── Feature #1 Advance: Real-Time X DM -> WhatsApp Owner Bridge ────────────

const X_DM_BRIDGE_CONFIG_KEY = 'xDmBridgeConfig';
const X_DM_BRIDGE_SEEN_KEY = 'xDmBridgeSeenState';

export const DEFAULT_X_DM_BRIDGE_CONFIG: XDmBridgeConfig = {
  enabled: true,
  recipientPhones: [],
  includeRequests: true,
  includeGroups: true,
  forwardMedia: true,
  interactiveButtons: true,
  autoMarkReadOnReply: true,
  mutedHandles: [],
  quietHoursEnabled: false,
  quietStartHour: 23,
  quietEndHour: 7,
};

function sanitizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function sanitizeXDmBridgeConfig(
  raw: Partial<XDmBridgeConfig> | null | undefined
): XDmBridgeConfig {
  const src = raw ?? {};
  const clampHour = (n: unknown, fallback: number): number => {
    const v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.max(0, Math.min(23, Math.floor(v)));
  };
  const recipientPhones = Array.isArray(src.recipientPhones)
    ? [...new Set(src.recipientPhones.map((p) => String(p).replace(/\D/g, '')).filter((p) => p.length >= 8))]
    : [];
  const mutedHandles = Array.isArray(src.mutedHandles)
    ? [...new Set(src.mutedHandles.map((h) => sanitizeHandle(String(h))).filter(Boolean))]
    : [];
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_X_DM_BRIDGE_CONFIG.enabled,
    recipientPhones,
    includeRequests:
      typeof src.includeRequests === 'boolean' ? src.includeRequests : DEFAULT_X_DM_BRIDGE_CONFIG.includeRequests,
    includeGroups:
      typeof src.includeGroups === 'boolean' ? src.includeGroups : DEFAULT_X_DM_BRIDGE_CONFIG.includeGroups,
    forwardMedia:
      typeof src.forwardMedia === 'boolean' ? src.forwardMedia : DEFAULT_X_DM_BRIDGE_CONFIG.forwardMedia,
    interactiveButtons:
      typeof src.interactiveButtons === 'boolean'
        ? src.interactiveButtons
        : DEFAULT_X_DM_BRIDGE_CONFIG.interactiveButtons,
    autoMarkReadOnReply:
      typeof src.autoMarkReadOnReply === 'boolean'
        ? src.autoMarkReadOnReply
        : DEFAULT_X_DM_BRIDGE_CONFIG.autoMarkReadOnReply,
    mutedHandles,
    quietHoursEnabled:
      typeof src.quietHoursEnabled === 'boolean'
        ? src.quietHoursEnabled
        : DEFAULT_X_DM_BRIDGE_CONFIG.quietHoursEnabled,
    quietStartHour: clampHour(src.quietStartHour, DEFAULT_X_DM_BRIDGE_CONFIG.quietStartHour),
    quietEndHour: clampHour(src.quietEndHour, DEFAULT_X_DM_BRIDGE_CONFIG.quietEndHour),
  };
}

export function getXDmBridgeConfig(repo: RelayRepository): XDmBridgeConfig {
  try {
    const raw = repo.getSettingRaw(X_DM_BRIDGE_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_X_DM_BRIDGE_CONFIG };
    return sanitizeXDmBridgeConfig(JSON.parse(raw) as Partial<XDmBridgeConfig>);
  } catch {
    return { ...DEFAULT_X_DM_BRIDGE_CONFIG };
  }
}

export function saveXDmBridgeConfig(
  repo: RelayRepository,
  patch: Partial<XDmBridgeConfig>
): XDmBridgeConfig {
  const merged = sanitizeXDmBridgeConfig({
    ...getXDmBridgeConfig(repo),
    ...patch,
  });
  repo.setSettingRaw(X_DM_BRIDGE_CONFIG_KEY, JSON.stringify(merged));
  hubEvents.publish('x_dm.updated', { bridgeUpdated: true, enabled: merged.enabled });
  return merged;
}

export function isWithinQuietHours(config: XDmBridgeConfig, now: Date = new Date()): boolean {
  if (!config.quietHoursEnabled) return false;
  const hour = now.getHours();
  const start = config.quietStartHour;
  const end = config.quietEndHour;
  if (start === end) return false;
  if (start < end) {
    return hour >= start && hour < end;
  }
  // Overnight window (e.g., 23:00 -> 07:00)
  return hour >= start || hour < end;
}

export interface XDmNewInboundEvent {
  conversation: XDmConversation;
  message: XDmMessage;
  isRequest: boolean;
}

export function detectNewInboundXDms(
  conversations: XDmConversation[],
  seenMap: Record<string, string>
): XDmConversation[] {
  const fresh: XDmConversation[] = [];
  for (const conv of conversations) {
    if (conv.lastDirection !== 'in') continue;
    const latestId = conv.lastMessageId || conv.lastAt;
    if (!latestId) continue;
    const prevId = seenMap[conv.conversationId];
    if (!prevId) {
      // Brand new conversation that appeared after initial seed
      fresh.push(conv);
      continue;
    }
    if (latestId !== prevId && isBiggerNumericId(latestId, prevId)) {
      fresh.push(conv);
    }
  }
  return fresh;
}

function loadBridgeSeenMap(repo: RelayRepository): { seeded: boolean; map: Record<string, string> } {
  try {
    const raw = repo.getSettingRaw(X_DM_BRIDGE_SEEN_KEY);
    if (!raw) return { seeded: false, map: {} };
    const parsed = JSON.parse(raw) as Record<string, string>;
    if (!parsed || typeof parsed !== 'object') return { seeded: false, map: {} };
    return { seeded: true, map: parsed };
  } catch {
    return { seeded: false, map: {} };
  }
}

function saveBridgeSeenMap(repo: RelayRepository, map: Record<string, string>): void {
  // Keep latest 150 conversations so settings JSON stays compact
  const entries = Object.entries(map).slice(-150);
  repo.setSettingRaw(X_DM_BRIDGE_SEEN_KEY, JSON.stringify(Object.fromEntries(entries)));
}

export function getXDmBridgeTrackedCount(repo: RelayRepository): number {
  return Object.keys(loadBridgeSeenMap(repo).map).length;
}

/**
 * Lightweight delta poll using X's high-quota `dm/user_updates.json?cursor=...` endpoint
 * (450 req / 15 min vs only 15 req / 15 min on `inbox_initial_state.json`).
 * Merges any newly arrived messages directly into the cached inbox snapshot!
 */
async function pollXDmUserUpdatesDelta(
  repo: RelayRepository,
  workspaceId = 'default'
): Promise<{ inbox: XDmInboxResponse; hadUpdates: boolean } | null> {
  const settings = repo.getSettings(workspaceId);
  const authToken = settings.xAuthToken.trim();
  const ct0 = settings.xCt0.trim();
  if (!authToken || !ct0) return null;

  const authKey = `${workspaceId}:${authToken.slice(0, 12)}`;
  const cached = inboxCache.get(authKey);
  if (!cached || !cached.cursor) return null;

  const creds = getXAuthCreds(repo, workspaceId);
  const doFetch = createXSessionFetch(repo, 'x-dm:user-updates', fetch);
  const res = await doFetch(
    `https://x.com/i/api/1.1/dm/user_updates.json?cursor=${encodeURIComponent(
      cached.cursor
    )}&active_chats=true&${X_DM_COMMON_QUERY}`,
    {
      headers: buildXHeaders(creds.authToken, creds.ct0, creds.twid),
      signal: AbortSignal.timeout(12_000),
    }
  );
  if (!res.ok) return null;

  const json = (await res.json()) as {
    user_events?: {
      cursor?: string;
      users?: Record<string, RawXUser>;
      conversations?: Record<string, RawXConversation>;
      entries?: RawXMessageEntry[];
    };
  };
  const ue = json.user_events;
  if (!ue) return null;

  const nextCursor = typeof ue.cursor === 'string' && ue.cursor.trim() ? ue.cursor.trim() : cached.cursor;
  const newEntries = Array.isArray(ue.entries) ? ue.entries : [];
  if (newEntries.length === 0) {
    cached.cursor = nextCursor;
    cached.fetchedAtMs = Date.now();
    cached.response = {
      ...cached.response,
      fetchedAt: new Date().toISOString(),
      stale: false,
      rateLimit: buildRateLimitInfo(repo),
    };
    return { inbox: cached.response, hadUpdates: false };
  }

  // Merge newly received messages into the cached conversation list
  const selfUserId = cached.response.selfUserId;
  const usersMap = mapRawUsers(ue.users);
  const convById = new Map(cached.response.conversations.map((c) => [c.conversationId, { ...c }]));
  let hadUpdates = false;

  for (const entry of newEntries) {
    const parsedMsg = parseEntryToMessage(entry, usersMap, selfUserId);
    if (!parsedMsg) continue;
    hadUpdates = true;
    invalidateXDmCaches(parsedMsg.conversationId);
    const existing = convById.get(parsedMsg.conversationId);
    const rawConv = ue.conversations?.[parsedMsg.conversationId];
    if (existing) {
      if (!existing.lastMessageId || isBiggerNumericId(parsedMsg.id, existing.lastMessageId)) {
        existing.lastMessage = parsedMsg.text;
        existing.lastMessageId = parsedMsg.id;
        existing.lastSenderId = parsedMsg.senderId;
        existing.lastDirection = parsedMsg.isMine ? 'out' : 'in';
        existing.lastAt = parsedMsg.createdAt;
        existing.unread = !parsedMsg.isMine;
        if (typeof rawConv?.trusted === 'boolean') existing.trusted = rawConv.trusted;
      }
      convById.set(parsedMsg.conversationId, existing);
    } else {
      const peer = usersMap.get(parsedMsg.senderId);
      convById.set(parsedMsg.conversationId, {
        conversationId: parsedMsg.conversationId,
        type: rawConv?.type === 'GROUP_DM' ? 'GROUP_DM' : 'ONE_TO_ONE',
        title: rawConv?.name?.trim() || peer?.name || parsedMsg.senderName,
        handle: peer?.screenName || parsedMsg.senderHandle || null,
        avatarUrl: upgradeAvatar(rawConv?.avatar_image_https) ?? peer?.avatarUrl ?? null,
        participants: peer ? [peer] : [],
        lastMessage: parsedMsg.text,
        lastMessageId: parsedMsg.id,
        lastSenderId: parsedMsg.senderId,
        lastDirection: parsedMsg.isMine ? 'out' : 'in',
        lastAt: parsedMsg.createdAt,
        unread: !parsedMsg.isMine,
        trusted: rawConv?.trusted !== false,
      });
    }
  }

  const mergedConvs = [...convById.values()].sort(
    (a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime()
  );
  const nextResponse: XDmInboxResponse = {
    ...cached.response,
    conversations: mergedConvs,
    unreadCount: mergedConvs.filter((c) => c.unread).length,
    fetchedAt: new Date().toISOString(),
    stale: false,
    rateLimit: buildRateLimitInfo(repo),
    xchat: getXChatStatus(repo, selfUserId),
  };
  cached.cursor = nextCursor;
  cached.fetchedAtMs = Date.now();
  cached.response = nextResponse;
  return { inbox: nextResponse, hadUpdates };
}

/**
 * Rate-limit-safe background poller:
 * 1. Seeds initial snapshot once via `inbox_initial_state.json`
 * 2. Polls every 30s via X's high-quota `dm/user_updates.json?cursor=...` (450 req / 15m!)
 * 3. Emits real-time `x_dm.updated` SSE events & triggers the WhatsApp Owner Bridge
 */
export class XDmLivePoller {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastSignature = '';
  private lastFullSnapshotAt = 0;
  private onNewInboundDm: ((event: XDmNewInboundEvent) => Promise<void> | void) | null = null;

  constructor(
    private readonly repo: RelayRepository,
    private readonly intervalMs = 30_000,
    onNewInboundDm?: (event: XDmNewInboundEvent) => Promise<void> | void
  ) {
    this.onNewInboundDm = onNewInboundDm ?? null;
  }

  setOnNewInboundDm(handler: (event: XDmNewInboundEvent) => Promise<void> | void): void {
    this.onNewInboundDm = handler;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref?.();
    // Prime initial signature quietly after 6s
    const boot = setTimeout(() => {
      void this.tick();
    }, 6_000);
    boot.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.running) return;
    const settings = this.repo.getSettings();
    if (!settings.xAuthToken.trim() || !settings.xCt0.trim()) return;
    if (isXSafetyFuseActive(this.repo).active) return;
    if (getXRateLimitCooldownMs(this.repo) > 0) return;

    this.running = true;
    try {
      // Prefer high-quota delta endpoint `user_updates.json` whenever a cursor is available
      const delta = await pollXDmUserUpdatesDelta(this.repo, 'default');
      let inbox: XDmInboxResponse | null = delta?.inbox ?? null;
      if (!inbox) {
        // Fallback to full snapshot at most once every 90s to protect the 15 req/15m budget
        if (Date.now() - this.lastFullSnapshotAt < 90_000) return;
        this.lastFullSnapshotAt = Date.now();
        inbox = await fetchXDmInbox(this.repo, 'default', { forceRefresh: true });
      } else if (inbox.selfUserId) {
        // Merge fresh XChat E2EE updates so XChat-only messages also arrive in real time!
        try {
          const creds = getXAuthCreds(this.repo, 'default');
          const xchatConvs = await fetchXChatInboxConversations(this.repo, creds, inbox.selfUserId);
          if (xchatConvs.length > 0) {
            const merged = mergeLegacyAndXChatConversations(inbox.conversations, xchatConvs);
            inbox = {
              ...inbox,
              conversations: merged,
              unreadCount: merged.filter((c) => c.unread).length,
              fetchedAt: new Date().toISOString(),
              xchat: getXChatStatus(this.repo, inbox.selfUserId),
            };
            const authKey = `default:${creds.authToken.slice(0, 12)}`;
            const cachedEntry = inboxCache.get(authKey);
            if (cachedEntry) {
              cachedEntry.response = inbox;
              cachedEntry.fetchedAtMs = Date.now();
            }
          }
        } catch {
          // keep legacy delta snapshot
        }
      }
      if (!inbox.configured || inbox.stale) return;

      const top = inbox.conversations.slice(0, 12);
      const signature = `${inbox.unreadCount}|${top
        .map((c) => `${c.conversationId}:${c.lastMessageId ?? c.lastAt}:${c.unread ? 1 : 0}`)
        .join(',')}`;
      if (this.lastSignature && (signature !== this.lastSignature || delta?.hadUpdates)) {
        const newest = top[0];
        hubEvents.publish('x_dm.updated', {
          unreadCount: inbox.unreadCount,
          latestConversationId: newest?.conversationId ?? null,
          latestAt: newest?.lastAt ?? inbox.fetchedAt,
        });
      }
      this.lastSignature = signature;

      // Persistent seen-cursor tracking for Real-Time X DM -> WhatsApp Owner Bridge
      const seenState = loadBridgeSeenMap(this.repo);
      const nextMap: Record<string, string> = { ...seenState.map };

      if (!seenState.seeded) {
        // First ever run: record all current conversations silently so we NEVER spam old DMs!
        for (const conv of inbox.conversations) {
          const marker = conv.lastMessageId || conv.lastAt;
          if (marker) nextMap[conv.conversationId] = marker;
        }
        saveBridgeSeenMap(this.repo, nextMap);
        return;
      }

      const newlyArrived = detectNewInboundXDms(inbox.conversations, seenState.map);
      let seenDirty = false;
      for (const conv of inbox.conversations) {
        const marker = conv.lastMessageId || conv.lastAt;
        if (marker && nextMap[conv.conversationId] !== marker) {
          nextMap[conv.conversationId] = marker;
          seenDirty = true;
        }
      }
      if (seenDirty) {
        saveBridgeSeenMap(this.repo, nextMap);
      }

      if (newlyArrived.length > 0 && this.onNewInboundDm) {
        for (const conv of newlyArrived.slice(0, 4)) {
          try {
            let message: XDmMessage = {
              id: conv.lastMessageId || `dm-${Date.now()}`,
              conversationId: conv.conversationId,
              senderId: conv.lastSenderId || conv.participants[0]?.id || '',
              senderName: conv.title,
              senderHandle: conv.handle || conv.title,
              isMine: false,
              text: conv.lastMessage,
              mediaType: null,
              mediaUrl: null,
              createdAt: conv.lastAt,
            };
            try {
              const detail = await fetchXDmConversation(this.repo, conv.conversationId, 'default', { forceRefresh: true });
              const lastIn = [...detail.messages].reverse().find((m) => !m.isMine);
              if (lastIn) {
                message = lastIn;
              }
            } catch {
              // fallback to inbox preview message
            }
            await this.onNewInboundDm({
              conversation: conv,
              message,
              isRequest: !conv.trusted,
            });
          } catch (err) {
            logger.warn({ err, conversationId: conv.conversationId }, 'X DM bridge dispatch failed');
          }
        }
      }
    } catch {
      // silent background poll — never spam logs on transient network blips
    } finally {
      this.running = false;
    }
  }
}
