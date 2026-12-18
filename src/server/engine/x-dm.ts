import crypto from 'node:crypto';
import type {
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
  createXSessionFetch,
  getXRateLimitCooldownMs,
  isXSafetyFuseActive,
  withXSessionHealing,
} from './x-session.js';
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

async function resolveSelfXProfile(
  repo: RelayRepository,
  creds: { authToken: string; ct0: string; twid: string; proxyUrl?: string }
): Promise<{ id: string | null; handle: string | null; name: string | null }> {
  const twidDigits = creds.twid.match(/\d{4,25}/)?.[0] ?? null;
  try {
    const profile = await resolveXAccountProfile({
      authToken: creds.authToken,
      ct0: creds.ct0,
      twid: creds.twid,
      proxyUrl: creds.proxyUrl,
      repo,
    });
    if (profile?.id || profile?.userName) {
      return {
        id: profile.id || twidDigits,
        handle: profile.userName || null,
        name: profile.fullName || profile.userName || null,
      };
    }
  } catch {
    // fallback to twid only
  }
  return { id: twidDigits, handle: null, name: null };
}

export async function fetchXDmInbox(
  repo: RelayRepository,
  workspaceId = 'default'
): Promise<XDmInboxResponse> {
  const settings = repo.getSettings(workspaceId);
  if (!settings.xAuthToken.trim() || !settings.xCt0.trim()) {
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

  return withXSessionHealing(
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
        throw new Error(`X DM API HTTP ${res.status}: ${bodyText.slice(0, 180) || res.statusText}`);
      }

      const json = (await res.json()) as Record<string, unknown>;
      const parsed = parseXInboxInitialState(json, selfProfile.id);

      return {
        configured: true,
        selfUserId: parsed.selfUserId ?? selfProfile.id,
        selfHandle: parsed.selfHandle ?? selfProfile.handle,
        selfName: parsed.selfName ?? selfProfile.name,
        conversations: parsed.conversations,
        unreadCount: parsed.unreadCount,
        fetchedAt: new Date().toISOString(),
      };
    },
    { context: 'x-dm:inbox' }
  );
}

export async function fetchXDmConversation(
  repo: RelayRepository,
  conversationId: string,
  workspaceId = 'default'
): Promise<{
  conversationId: string;
  selfUserId: string | null;
  messages: XDmMessage[];
  participants: XDmParticipant[];
  lastMessageId: string | null;
}> {
  const cleanId = conversationId.trim();
  if (!cleanId) {
    throw new Error('conversationId X DM wajib diisi.');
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

      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(`Gagal memuat chat DM X (HTTP ${res.status}): ${bodyText.slice(0, 160)}`);
      }

      const json = (await res.json()) as Record<string, unknown>;
      const parsed = parseXConversationTimeline(json, cleanId, selfProfile.id);
      return {
        conversationId: cleanId,
        selfUserId: selfProfile.id,
        messages: parsed.messages,
        participants: parsed.participants,
        lastMessageId: parsed.lastMessageId,
      };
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
          throw new Error(
            'Akun tujuan membatasi DM (X code 349: hanya menerima DM dari akun yang mereka follow / terverifikasi).'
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

/**
 * Lightweight background poller that watches X DM inbox for new messages
 * and emits real-time `x_dm.updated` SSE events so the Web Inbox updates automatically.
 */
export class XDmLivePoller {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastSignature = '';

  constructor(
    private readonly repo: RelayRepository,
    private readonly intervalMs = 15_000
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref?.();
    // Prime initial signature quietly after 4s
    const boot = setTimeout(() => {
      void this.tick();
    }, 4_000);
    boot.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    const settings = this.repo.getSettings();
    if (!settings.xAuthToken.trim() || !settings.xCt0.trim()) return;
    if (isXSafetyFuseActive(this.repo).active) return;
    if (getXRateLimitCooldownMs(this.repo) > 0) return;

    this.running = true;
    try {
      const inbox = await fetchXDmInbox(this.repo, 'default');
      if (!inbox.configured) return;
      const top = inbox.conversations.slice(0, 8);
      const signature = `${inbox.unreadCount}|${top
        .map((c) => `${c.conversationId}:${c.lastMessageId ?? c.lastAt}:${c.unread ? 1 : 0}`)
        .join(',')}`;
      if (this.lastSignature && signature !== this.lastSignature) {
        const newest = top[0];
        hubEvents.publish('x_dm.updated', {
          unreadCount: inbox.unreadCount,
          latestConversationId: newest?.conversationId ?? null,
          latestAt: newest?.lastAt ?? inbox.fetchedAt,
        });
      }
      this.lastSignature = signature;
    } catch {
      // silent background poll — never spam logs on transient network blips
    } finally {
      this.running = false;
    }
  }
}
