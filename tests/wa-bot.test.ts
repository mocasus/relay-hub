import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index.js';
import {
  evaluateWaBotAccess,
  extractSupportedMediaUrl,
  normalizeBotPhone,
  parseBotInvocation,
} from '../src/server/engine/wa-bot/access.js';
import {
  enhancePhotoHd,
  generateQrPngBuffer,
  injectWhatsAppStickerExif,
  renderBratSticker,
  renderQuoteChatSticker,
  renderStickerMeme,
} from '../src/server/engine/wa-bot/media-tools.js';
import {
  evaluateSafeMath,
  formatDurationId,
  parseDuckDuckGoHtmlResults,
  parseReminderDuration,
  parseTranslateInput,
} from '../src/server/engine/wa-bot/utilities.js';
import { formatCategoryGuide } from '../src/server/engine/wa-bot/formatter.js';
import {
  buildCanonicalOneToOneConversationId,
  DEFAULT_X_DM_BRIDGE_CONFIG,
  detectNewInboundXDms,
  isWithinQuietHours,
  parseXConversationTimeline,
  parseXInboxInitialState,
} from '../src/server/engine/x-dm.js';
import {
  toLegacyConversationId,
  toXChatConversationId,
} from '../src/server/engine/x-chat.js';
import { extractInteractiveButtonId } from '../src/server/engine/wa-bot/index.js';
import type { WaBotConfig, XDmBridgeConfig, XDmConversation } from '../src/shared/types.js';

const BASE_CONFIG: WaBotConfig = {
  enabled: true,
  accountId: 'primary',
  prefix: '.',
  ownerPhones: ['6285701530561', '6281389841713'],
  allowSelfAccount: true,
  allowedUsers: [{ phone: '6281234567890', label: 'Teman' }],
  allowedGroups: [
    { jid: '12036300001@g.us', name: 'Grup Tim', allowAllMembers: false },
    { jid: '12036300002@g.us', name: 'Grup Publik', allowAllMembers: true },
  ],
  postDestinationIds: [],
  autoDownloadLinks: true,
  interactiveButtons: true,
  modules: {
    relayControl: true,
    downloader: true,
    stickers: true,
    phoneLookup: true,
    groupTools: true,
  },
  stickerPackName: 'RelayHub',
  stickerAuthor: 'mocasus',
  sendReactions: true,
};

describe('WhatsApp Command Bot Access, Parser & Sticker Engine', () => {
  it('enforces Owner, User, Group Allowlist, and fromMe DM safety accurately', () => {
    // 1. Default owner in DM
    const ownerDm = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '6285701530561@s.whatsapp.net',
      senderPhone: '085701530561',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'menu',
      commandArgs: '',
    });
    expect(ownerDm.allowed).toBe(true);
    expect(ownerDm.role).toBe('owner');

    // 2. Second default owner
    const owner2 = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '6281389841713@s.whatsapp.net',
      senderPhone: '0813-8984-1713',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'status',
      commandArgs: '',
    });
    expect(owner2.allowed).toBe(true);
    expect(owner2.role).toBe('owner');

    // 3. Stranger in DM -> silently denied
    const stranger = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '628999999999@s.whatsapp.net',
      senderPhone: '628999999999',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'menu',
      commandArgs: '',
    });
    expect(stranger.allowed).toBe(false);

    // 4. Registered User in DM
    const userDm = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '6281234567890@s.whatsapp.net',
      senderPhone: '081234567890',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'menu',
      commandArgs: '',
    });
    expect(userDm.allowed).toBe(true);
    expect(userDm.role).toBe('user');

    // 5. fromMe in 1:1 DM with ANOTHER contact -> ALWAYS denied (no Auto-DL spam to friends!)
    const outgoingFriendDm = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '628999999999@s.whatsapp.net',
      senderPhone: '6283191853153',
      fromMe: true,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'dl',
      commandArgs: 'https://vt.tiktok.com/abc',
    });
    expect(outgoingFriendDm.allowed).toBe(false);
    expect(outgoingFriendDm.reason).toBe('fromMe_other_dm');

    // 6. fromMe in Saved Messages (self-chat) -> allowed as Owner
    const selfChat = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '6283191853153@s.whatsapp.net',
      senderPhone: '6283191853153',
      fromMe: true,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'menu',
      commandArgs: '',
    });
    expect(selfChat.allowed).toBe(true);
    expect(selfChat.chatType).toBe('self');
    expect(selfChat.role).toBe('owner');

    // 7. Non-allowlisted group -> blocked for normal commands, allowed ONLY for Owner `.group allow`
    const blockedGroup = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '12036399999@g.us',
      senderPhone: '6285701530561',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'menu',
      commandArgs: '',
    });
    expect(blockedGroup.allowed).toBe(false);

    const bootstrapGroup = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '12036399999@g.us',
      senderPhone: '6285701530561',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'group',
      commandArgs: 'allow',
    });
    expect(bootstrapGroup.allowed).toBe(true);
    expect(bootstrapGroup.role).toBe('owner');

    // 8. Allowlisted group with allowAllMembers=false vs true + `.join` onboarding
    const restrictedMember = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '12036300001@g.us',
      senderPhone: '628777777777',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'menu',
      commandArgs: '',
    });
    expect(restrictedMember.allowed).toBe(false);
    expect(restrictedMember.reason).toBe('needs_join');

    const groupJoinReq = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '12036300001@g.us',
      senderPhone: '628777777777',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'join',
      commandArgs: '',
    });
    expect(groupJoinReq.allowed).toBe(true);
    expect(groupJoinReq.reason).toBe('group_join_request');

    const openGroupMember = evaluateWaBotAccess({
      config: BASE_CONFIG,
      chatJid: '12036300002@g.us',
      senderPhone: '628777777777',
      fromMe: false,
      ownPhone: '6283191853153',
      ownLid: null,
      commandName: 'menu',
      commandArgs: '',
    });
    expect(openGroupMember.allowed).toBe(true);
    expect(openGroupMember.role).toBe('group_member');
  });

  it('parses dot-prefix commands and auto-detects TikTok, X, IG, and YouTube URLs', () => {
    const cmd = parseBotInvocation('.menu stiker', '.', true);
    expect(cmd.kind).toBe('command');
    expect(cmd.command).toBe('menu');
    expect(cmd.args).toBe('stiker');

    const autoTt = parseBotInvocation('nih video lucu https://vt.tiktok.com/ZSYabc123/ cek!', '.', true);
    expect(autoTt.kind).toBe('auto_url');
    expect(autoTt.platform).toBe('tiktok');
    expect(autoTt.url).toBe('https://vt.tiktok.com/ZSYabc123/');

    const autoX = extractSupportedMediaUrl('https://x.com/vercel/status/1899999999999999999');
    expect(autoX?.platform).toBe('x');

    const disabledAuto = parseBotInvocation('https://youtu.be/dQw4w9WgXcQ', '.', false);
    expect(disabledAuto.kind).toBe('none');

    expect(normalizeBotPhone('0857-0153-0561')).toBe('6285701530561');
    expect(normalizeBotPhone('0813 8984 1713')).toBe('6281389841713');

    // Interactive nativeFlowMessage button & single_select list click extraction
    const btnClick = extractInteractiveButtonId({
      interactiveResponseMessage: {
        nativeFlowResponseMessage: {
          paramsJson: JSON.stringify({ id: '.status' }),
        },
      },
    });
    expect(btnClick).toBe('.status');
  });

  it('renders brat text sticker WebP and embeds valid WhatsApp EXIF pack metadata', async () => {
    const webp = await renderBratSticker('santai dulu ngab', 'RelayHubPack', 'mocasus');
    expect(webp.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(webp.subarray(8, 12).toString('ascii')).toBe('WEBP');
    expect(webp.includes(Buffer.from('EXIF'))).toBe(true);
    expect(webp.includes(Buffer.from('RelayHubPack'))).toBe(true);
    expect(webp.includes(Buffer.from('mocasus'))).toBe(true);

    // Re-injecting EXIF replaces old EXIF cleanly without duplicating chunks
    const reinjected = injectWhatsAppStickerExif(webp, 'NewPack', 'Owner');
    expect(reinjected.includes(Buffer.from('NewPack'))).toBe(true);
    expect(reinjected.includes(Buffer.from('RelayHubPack'))).toBe(false);
  }, 15_000);

  it('renders Quote Chat (.qc), Sticker Meme (.smeme), Auto-HD (.hd), and QR PNG (.qr)', async () => {
    const qc = await renderQuoteChatSticker({
      senderName: 'Andika',
      text: 'Mantap banget bot RelayHub sekarang!',
      packName: 'RelayHub',
      author: 'mocasus',
    });
    expect(qc.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(qc.subarray(8, 12).toString('ascii')).toBe('WEBP');
    expect(qc.includes(Buffer.from('EXIF'))).toBe(true);

    const qrPng = await generateQrPngBuffer('https://github.com/mocasus/relay-hub');
    expect(qrPng.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);

    const meme = await renderStickerMeme(qrPng, 'KETIKA BOT', 'LANGSUNG JALAN', 'MemePack', 'mocasus');
    expect(meme.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(meme.includes(Buffer.from('MemePack'))).toBe(true);

    const hd = await enhancePhotoHd(qrPng);
    expect(hd.buffer.length).toBeGreaterThan(1000);
    expect(hd.after.width).toBeGreaterThan(hd.before.width);
  }, 15_000);

  it('evaluates safe math (.calc), reminder durations (.ingat), translate parsing (.tr), and util guide', () => {
    expect(evaluateSafeMath('(250000 * 1.11) / 3').value).toBe(92500);
    expect(evaluateSafeMath('15% of 400000').value).toBe(60000);
    expect(evaluateSafeMath('sqrt(144) + 2^3').value).toBe(20);
    expect(() => evaluateSafeMath('process.exit(1)')).toThrow();
    expect(() => evaluateSafeMath('10 / 0')).toThrow();

    expect(parseReminderDuration('15m')).toBe(15 * 60_000);
    expect(parseReminderDuration('1h30m')).toBe(90 * 60_000);
    expect(parseReminderDuration('2j')).toBe(2 * 3_600_000);
    expect(parseReminderDuration('5s')).toBeNull(); // below 10s min
    expect(formatDurationId(90 * 60_000)).toBe('1 jam 30 menit');

    expect(parseTranslateInput('en Halo dunia')).toEqual({ targetLang: 'en', text: 'Halo dunia' });
    expect(parseTranslateInput('', 'Good morning')).toEqual({ targetLang: 'id', text: 'Good morning' });

    const utilGuide = formatCategoryGuide('util', '.', true);
    expect(utilGuide).toContain('.cari');
    expect(utilGuide).toContain('.tr');
    expect(utilGuide).toContain('.gempa');
    expect(utilGuide).toContain('.ingat');

    // .cari DuckDuckGo HTML parser & redirect unwrapping
    const fakeDdgHtml = `
      <div class="result results_links">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fgithub.com%2Fmocasus%2Frelay-hub">RelayHub GitHub</a>
        <a class="result__snippet">Automasi <b>WhatsApp</b> &amp; X</a>
      </div>
    `;
    const hits = parseDuckDuckGoHtmlResults(fakeDdgHtml, 5);
    expect(hits).toHaveLength(1);
    expect(hits[0].title).toBe('RelayHub GitHub');
    expect(hits[0].url).toBe('https://github.com/mocasus/relay-hub');
    expect(hits[0].snippet).toBe('Automasi WhatsApp & X');

    // Extended IG / YT / X URL patterns
    expect(extractSupportedMediaUrl('https://x.com/i/status/189000111222333')?.platform).toBe('x');
    expect(extractSupportedMediaUrl('https://www.instagram.com/share/reel/BAc123xyz/')?.platform).toBe('instagram');
    expect(extractSupportedMediaUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ')?.platform).toBe('youtube');
    expect(extractSupportedMediaUrl('https://youtube.com/live/abcDEF12345')?.platform).toBe('youtube');

    // X DM inbox & conversation parser
    expect(buildCanonicalOneToOneConversationId('999', '100')).toBe('100-999');
    const parsedInbox = parseXInboxInitialState(
      {
        inbox_initial_state: {
          users: {
            '100': { id_str: '100', screen_name: 'my_acct', name: 'My Account' },
            '200': { id_str: '200', screen_name: 'alice_x', name: 'Alice', verified: true },
          },
          conversations: {
            '100-200': {
              conversation_id: '100-200',
              type: 'ONE_TO_ONE',
              trusted: true,
              last_read_event_id: '10',
              max_entry_id: '20',
              participants: [{ user_id: '100' }, { user_id: '200' }],
            },
          },
          entries: [
            {
              message: {
                id: '20',
                conversation_id: '100-200',
                message_data: {
                  id: '20',
                  time: '1766000000000',
                  sender_id: '200',
                  text: 'Halo kak &amp; salam!',
                },
              },
            },
          ],
        },
      },
      '100'
    );
    expect(parsedInbox.selfHandle).toBe('my_acct');
    expect(parsedInbox.unreadCount).toBe(1);
    expect(parsedInbox.conversations[0].handle).toBe('alice_x');
    expect(parsedInbox.conversations[0].lastMessage).toBe('Halo kak & salam!');

    const parsedThread = parseXConversationTimeline(
      {
        conversation_timeline: {
          users: {
            '100': { id_str: '100', screen_name: 'my_acct', name: 'My Account' },
            '200': { id_str: '200', screen_name: 'alice_x', name: 'Alice' },
          },
          entries: [
            {
              message: {
                id: '21',
                conversation_id: '100-200',
                message_data: { id: '21', time: '1766000005000', sender_id: '100', text: 'Siap kak!' },
              },
            },
            {
              message: {
                id: '20',
                conversation_id: '100-200',
                message_data: { id: '20', time: '1766000000000', sender_id: '200', text: 'Halo kak!' },
              },
            },
          ],
        },
      },
      '100-200',
      '100'
    );
    expect(parsedThread.messages).toHaveLength(2);
    expect(parsedThread.messages[0].id).toBe('20');
    expect(parsedThread.messages[1].isMine).toBe(true);
  });
});

describe('WhatsApp Command Bot HTTP API & SQLite Config', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const { app, db } = createApp({ dbPath: ':memory:', startLoops: false, serveGui: false });
    const server = app.listen(0);
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    };
  });

  afterAll(async () => {
    await closeServer();
  });

  it('seeds default owner IDs (085701530561 & 081389841713) and updates config & logs cleanly', async () => {
    const initRes = await fetch(`${baseUrl}/api/wa-bot/config`);
    expect(initRes.status).toBe(200);
    const initData = (await initRes.json()) as {
      config: WaBotConfig;
      capabilities: { sharp: boolean; ffmpeg: boolean; ytDlp: boolean };
    };
    expect(initData.config.prefix).toBe('.');
    expect(initData.config.ownerPhones).toEqual(['6285701530561', '6281389841713']);
    expect(initData.config.autoDownloadLinks).toBe(true);
    expect(initData.config.interactiveButtons).toBe(true);

    // Update config: normalize Indonesian 08... numbers, add allowed user & group
    const putRes = await fetch(`${baseUrl}/api/wa-bot/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerPhones: ['0857-0153-0561', '081389841713'],
        allowedUsers: [{ phone: '0812-3456-7890', label: 'Admin Bantu' }],
        allowedGroups: [{ jid: '12036311111@g.us', name: 'Grup Konten', allowAllMembers: true }],
        stickerPackName: 'MocasPack',
      }),
    });
    expect(putRes.status).toBe(200);
    const saved = (await putRes.json()) as { ok: boolean; config: WaBotConfig };
    expect(saved.ok).toBe(true);
    expect(saved.config.ownerPhones).toEqual(['6285701530561', '6281389841713']);
    expect(saved.config.allowedUsers).toEqual([{ phone: '6281234567890', label: 'Admin Bantu' }]);
    expect(saved.config.allowedGroups).toEqual([
      { jid: '12036311111@g.us', name: 'Grup Konten', allowAllMembers: true },
    ]);
    expect(saved.config.stickerPackName).toBe('MocasPack');

    // Logs endpoints work cleanly
    const logsRes = await fetch(`${baseUrl}/api/wa-bot/logs`);
    expect(logsRes.status).toBe(200);
    const logsBody = (await logsRes.json()) as { logs: unknown[] };
    expect(Array.isArray(logsBody.logs)).toBe(true);

    const clearRes = await fetch(`${baseUrl}/api/wa-bot/logs`, { method: 'DELETE' });
    expect(clearRes.status).toBe(200);

    // WA Inbox HTTP endpoints
    const inboxChatsRes = await fetch(`${baseUrl}/api/wa-inbox/chats?type=dm`);
    expect(inboxChatsRes.status).toBe(200);
    const inboxData = (await inboxChatsRes.json()) as { chats: unknown[]; unreadTotal: number };
    expect(Array.isArray(inboxData.chats)).toBe(true);
    expect(inboxData.unreadTotal).toBe(0);

    const clearInboxRes = await fetch(`${baseUrl}/api/wa-inbox/chats`, { method: 'DELETE' });
    expect(clearInboxRes.status).toBe(200);

    // X DM inbox endpoint returns configured:false cleanly when no X cookie is set
    const xDmRes = await fetch(`${baseUrl}/api/x-dm/inbox`);
    expect(xDmRes.status).toBe(200);
    const xDmData = (await xDmRes.json()) as { configured: boolean; conversations: unknown[] };
    expect(xDmData.configured).toBe(false);
    expect(xDmData.conversations).toEqual([]);

    // XChat status endpoint returns locked state cleanly
    const xchatRes = await fetch(`${baseUrl}/api/x-dm/xchat/status`);
    expect(xchatRes.status).toBe(200);
    const xchatData = (await xchatRes.json()) as { unlocked: boolean; pinSaved: boolean };
    expect(xchatData.unlocked).toBe(false);
    expect(xchatData.pinSaved).toBe(false);

    // X DM -> WA Bridge config GET & PUT round-trip
    const bridgeGet = await fetch(`${baseUrl}/api/x-dm/bridge`);
    expect(bridgeGet.status).toBe(200);
    const bridgeInit = (await bridgeGet.json()) as {
      config: XDmBridgeConfig;
      stats: { activeReplyBindings: number; effectiveRecipients: string[] };
    };
    expect(bridgeInit.config.enabled).toBe(true);
    expect(bridgeInit.stats.effectiveRecipients).toEqual(['6285701530561', '6281389841713']);

    const bridgePut = await fetch(`${baseUrl}/api/x-dm/bridge`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        includeRequests: false,
        mutedHandles: ['@SpamBot', 'Tioiox7'],
        quietHoursEnabled: true,
        quietStartHour: 23,
        quietEndHour: 7,
      }),
    });
    expect(bridgePut.status).toBe(200);
    const bridgeSaved = (await bridgePut.json()) as { ok: boolean; config: XDmBridgeConfig };
    expect(bridgeSaved.ok).toBe(true);
    expect(bridgeSaved.config.includeRequests).toBe(false);
    expect(bridgeSaved.config.mutedHandles).toEqual(['spambot', 'tioiox7']);
    expect(bridgeSaved.config.quietHoursEnabled).toBe(true);
    expect(bridgeSaved.config.quietStartHour).toBe(23);
    expect(bridgeSaved.config.quietEndHour).toBe(7);

    // X DM reset-cooldown endpoint responds cleanly
    const resetRes = await fetch(`${baseUrl}/api/x-dm/reset-cooldown`, { method: 'POST' });
    expect(resetRes.status).toBe(200);
    const resetData = (await resetRes.json()) as { ok: boolean };
    expect(resetData.ok).toBe(true);
  });
});

describe('XChat ID normalization & X DM Bridge diff/quiet-hours logic', () => {
  it('converts between legacy dash and XChat colon conversation IDs', () => {
    expect(toXChatConversationId('1862804339175399424-2116006736276692992')).toBe(
      '1862804339175399424:2116006736276692992'
    );
    expect(toLegacyConversationId('1862804339175399424:2116006736276692992')).toBe(
      '1862804339175399424-2116006736276692992'
    );
    expect(toXChatConversationId('gGroup12345')).toBe('gGroup12345');
  });

  it('detects only genuinely new inbound X DMs and skips outbound or already-seen messages', () => {
    const baseConv = (partial: Partial<XDmConversation>): XDmConversation => ({
      conversationId: '100-200',
      type: 'ONE_TO_ONE',
      title: 'Alice',
      handle: 'alice',
      avatarUrl: null,
      participants: [],
      lastMessage: 'Halo',
      lastMessageId: '1000',
      lastSenderId: '200',
      lastDirection: 'in',
      lastAt: '2026-12-18T12:00:00.000Z',
      unread: true,
      trusted: true,
      ...partial,
    });

    const convs: XDmConversation[] = [
      baseConv({ conversationId: '100-200', lastMessageId: '1005', lastDirection: 'in' }), // newer -> DETECT
      baseConv({ conversationId: '100-300', lastMessageId: '2000', lastDirection: 'in' }), // same -> SKIP
      baseConv({ conversationId: '100-400', lastMessageId: '3005', lastDirection: 'out' }), // outbound -> SKIP
      baseConv({ conversationId: '100-500', lastMessageId: '4001', lastDirection: 'in' }), // brand new -> DETECT
    ];

    const seenMap = {
      '100-200': '1000',
      '100-300': '2000',
      '100-400': '3000',
    };

    const fresh = detectNewInboundXDms(convs, seenMap);
    expect(fresh.map((c) => c.conversationId)).toEqual(['100-200', '100-500']);
  });

  it('evaluates overnight and daytime quiet hours accurately', () => {
    const overnight: XDmBridgeConfig = {
      ...DEFAULT_X_DM_BRIDGE_CONFIG,
      quietHoursEnabled: true,
      quietStartHour: 23,
      quietEndHour: 7,
    };
    expect(isWithinQuietHours(overnight, new Date(2026, 11, 18, 23, 30))).toBe(true);
    expect(isWithinQuietHours(overnight, new Date(2026, 11, 18, 3, 0))).toBe(true);
    expect(isWithinQuietHours(overnight, new Date(2026, 11, 18, 7, 0))).toBe(false);
    expect(isWithinQuietHours(overnight, new Date(2026, 11, 18, 15, 0))).toBe(false);

    const daytime: XDmBridgeConfig = {
      ...DEFAULT_X_DM_BRIDGE_CONFIG,
      quietHoursEnabled: true,
      quietStartHour: 12,
      quietEndHour: 14,
    };
    expect(isWithinQuietHours(daytime, new Date(2026, 11, 18, 12, 15))).toBe(true);
    expect(isWithinQuietHours(daytime, new Date(2026, 11, 18, 14, 0))).toBe(false);
    expect(isWithinQuietHours({ ...daytime, quietHoursEnabled: false }, new Date(2026, 11, 18, 12, 15))).toBe(false);
  });
});
