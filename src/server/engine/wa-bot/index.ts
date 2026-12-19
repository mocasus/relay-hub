import type { WAMessage, proto } from '@whiskeysockets/baileys';
import type { PhoneTagCategory, RelayMode, WaBotConfig } from '../../../shared/types.js';
import type { RelayRepository } from '../../db/repositories.js';
import type { SourcePoller } from '../poller.js';
import type { BroadcastScheduler } from '../broadcast-scheduler.js';
import {
  localBaileys,
  type BaileysInboundEvent,
  type BaileysInteractiveButton,
} from '../../adapters/destinations/whatsapp-baileys.js';
import {
  assessPhoneRisk,
  buildAutoTags,
  buildOsintLinks,
  fetchExternalLookupIntel,
  normalizePhoneInput,
  resolveDisplayName,
  summarizePhoneTags,
} from '../phone-lookup.js';
import {
  applyWatermarkToImageBuffer,
  applyWatermarkToVideoBuffer,
  getWatermarkCapabilities,
} from '../watermark.js';
import { hubEvents } from '../events.js';
import { logger } from '../../logger.js';
import {
  downloadXDmMediaBuffer,
  fetchXDmConversation,
  fetchXDmInbox,
  getXDmBridgeConfig,
  getXDmXChatStatus,
  isWithinQuietHours,
  lockXDmXChat,
  markXDmConversationRead,
  saveXDmBridgeConfig,
  sendXDmReply,
  unlockXDmXChat,
  type XDmNewInboundEvent,
} from '../x-dm.js';
import {
  detectChatType,
  evaluateWaBotAccess,
  extractSupportedMediaUrl,
  normalizeBotPhone,
  parseBotInvocation,
  type WaBotRole,
} from './access.js';
import {
  formatCategoryGuide,
  formatCompactMenuBody,
  formatDeliveriesList,
  formatMainMenu,
  formatPhoneLookupCard,
  formatStatusCard,
  modeLabel,
} from './formatter.js';
import {
  audioToVoiceNoteOgg,
  compressImageBuffer,
  compressVideoBuffer,
  enhancePhotoHd,
  extractMp3FromBuffer,
  generateQrPngBuffer,
  getActiveMediaJobCount,
  imageToStickerWebp,
  injectWhatsAppStickerExif,
  renderBratSticker,
  renderQuoteChatSticker,
  renderStickerMeme,
  stickerToPngBuffer,
  videoToAnimatedStickerWebp,
  withMediaJobSlot,
} from './media-tools.js';
import {
  convertCurrency,
  evaluateSafeMath,
  fetchBmkgLatestQuake,
  fetchWeather,
  fetchWikipediaSummary,
  formatDurationId,
  parseReminderDuration,
  parseTranslateInput,
  searchWeb,
  shortenUrl,
  translateText,
} from './utilities.js';
import { downloadSocialAudioMp3, downloadSocialMedia, hasYtDlp } from './downloader.js';

interface BotReminderEntry {
  id: string;
  accountId: string;
  chatJid: string;
  senderPhone: string;
  text: string;
  dueAt: number;
  createdAt: number;
}

interface BotNoteEntry {
  id: string;
  senderPhone: string;
  text: string;
  createdAt: number;
}

export interface XDmBridgeReplyBinding {
  waMessageId: string;
  conversationId: string;
  title: string;
  handle: string | null;
  lastMessageId: string | null;
  expiresAt: number;
}

const X_DM_REPLY_BINDINGS_KEY = 'xDmBridgeReplyBindings';
const X_DM_REPLY_BINDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface ReplyContextEntry {
  kind: 'delivery-preview';
  deliveryId: string;
  expiresAt: number;
}

interface PollBindingEntry {
  kind: 'menu' | 'mode' | 'preview';
  deliveryId?: string;
  options: Array<{ label: string; action: string }>;
  expiresAt: number;
}

function unwrapMessageContent(
  message: proto.IMessage | null | undefined
): proto.IMessage | null {
  if (!message) return null;
  if (message.ephemeralMessage?.message) return unwrapMessageContent(message.ephemeralMessage.message);
  if (message.viewOnceMessage?.message) return unwrapMessageContent(message.viewOnceMessage.message);
  if (message.viewOnceMessageV2?.message) return unwrapMessageContent(message.viewOnceMessageV2.message);
  if (message.viewOnceMessageV2Extension?.message) {
    return unwrapMessageContent(message.viewOnceMessageV2Extension.message);
  }
  if (message.documentWithCaptionMessage?.message) {
    return unwrapMessageContent(message.documentWithCaptionMessage.message);
  }
  return message;
}

export function extractInteractiveButtonId(m: proto.IMessage | null): string {
  if (!m) return '';
  const nativeParams = m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
  if (typeof nativeParams === 'string' && nativeParams.trim()) {
    try {
      const parsed = JSON.parse(nativeParams) as { id?: unknown };
      if (typeof parsed?.id === 'string' && parsed.id.trim()) {
        return parsed.id.trim();
      }
    } catch {
      // ignore malformed paramsJson
    }
  }
  if (m.buttonsResponseMessage?.selectedButtonId) {
    return m.buttonsResponseMessage.selectedButtonId.trim();
  }
  if (m.templateButtonReplyMessage?.selectedId) {
    return m.templateButtonReplyMessage.selectedId.trim();
  }
  if (m.listResponseMessage?.singleSelectReply?.selectedRowId) {
    return m.listResponseMessage.singleSelectReply.selectedRowId.trim();
  }
  return '';
}

function extractMessageText(msg: WAMessage): string {
  const m = unwrapMessageContent(msg.message);
  if (!m) return '';
  const buttonId = extractInteractiveButtonId(m);
  if (buttonId) return buttonId;
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ''
  ).trim();
}

function extractQuotedContext(msg: WAMessage): {
  stanzaId: string | null;
  quotedMessage: proto.IMessage | null;
  quotedParticipant: string | null;
} {
  const m = unwrapMessageContent(msg.message);
  const ctx =
    m?.extendedTextMessage?.contextInfo ||
    m?.imageMessage?.contextInfo ||
    m?.videoMessage?.contextInfo ||
    m?.stickerMessage?.contextInfo;
  return {
    stanzaId: ctx?.stanzaId ?? null,
    quotedMessage: ctx?.quotedMessage ? unwrapMessageContent(ctx.quotedMessage) : null,
    quotedParticipant: ctx?.participant ?? null,
  };
}

function buildQuotedWAMessage(msg: WAMessage, quotedMessage: proto.IMessage, stanzaId: string): WAMessage {
  return {
    key: {
      remoteJid: msg.key.remoteJid,
      id: stanzaId,
      fromMe: false,
    },
    message: quotedMessage,
  } as WAMessage;
}

export class WhatsAppCommandBot {
  private detachListener: (() => void) | null = null;
  private attachedAccountId: string | null = null;
  private reminderTimer: ReturnType<typeof setInterval> | null = null;
  private checkingReminders = false;
  private readonly replyContext = new Map<string, ReplyContextEntry>();
  private readonly pollBindings = new Map<string, PollBindingEntry>();
  private readonly joinPromptCooldown = new Map<string, number>();
  private readonly xDmInboxCache = new Map<
    string,
    {
      expiresAt: number;
      items: Array<{ conversationId: string; title: string; handle: string | null }>;
    }
  >();
  private readonly startedAt = Date.now();

  constructor(
    private readonly deps: {
      repo: RelayRepository;
      poller: SourcePoller;
      scheduler: BroadcastScheduler;
      dataDir: string;
    }
  ) {}

  start(): void {
    const config = this.deps.repo.getWaBotConfig();
    this.attachToAccount(config.accountId || 'primary');
    if (!this.reminderTimer) {
      this.reminderTimer = setInterval(() => {
        void this.flushDueReminders();
      }, 10_000);
      this.reminderTimer.unref?.();
    }
  }

  rebind(): void {
    const config = this.deps.repo.getWaBotConfig();
    this.attachToAccount(config.accountId || 'primary');
  }

  stop(): void {
    if (this.detachListener) {
      this.detachListener();
      this.detachListener = null;
      this.attachedAccountId = null;
    }
    if (this.reminderTimer) {
      clearInterval(this.reminderTimer);
      this.reminderTimer = null;
    }
  }

  private loadReminders(): BotReminderEntry[] {
    try {
      const raw = this.deps.repo.getSettingRaw('waBotReminders');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as BotReminderEntry[]) : [];
    } catch {
      return [];
    }
  }

  private saveReminders(items: BotReminderEntry[]): void {
    this.deps.repo.setSettingRaw('waBotReminders', JSON.stringify(items.slice(0, 100)));
  }

  private loadNotes(): BotNoteEntry[] {
    try {
      const raw = this.deps.repo.getSettingRaw('waBotNotes');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as BotNoteEntry[]) : [];
    } catch {
      return [];
    }
  }

  private saveNotes(items: BotNoteEntry[]): void {
    this.deps.repo.setSettingRaw('waBotNotes', JSON.stringify(items.slice(0, 200)));
  }

  loadXDmReplyBindings(): XDmBridgeReplyBinding[] {
    try {
      const raw = this.deps.repo.getSettingRaw(X_DM_REPLY_BINDINGS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const now = Date.now();
      return (parsed as XDmBridgeReplyBinding[]).filter(
        (b) => b && typeof b.waMessageId === 'string' && typeof b.conversationId === 'string' && b.expiresAt > now
      );
    } catch {
      return [];
    }
  }

  saveXDmReplyBinding(binding: Omit<XDmBridgeReplyBinding, 'expiresAt'>): void {
    const existing = this.loadXDmReplyBindings().filter((b) => b.waMessageId !== binding.waMessageId);
    const next: XDmBridgeReplyBinding[] = [
      { ...binding, expiresAt: Date.now() + X_DM_REPLY_BINDING_TTL_MS },
      ...existing,
    ].slice(0, 250);
    this.deps.repo.setSettingRaw(X_DM_REPLY_BINDINGS_KEY, JSON.stringify(next));
  }

  findXDmReplyBinding(waMessageId: string | null | undefined): XDmBridgeReplyBinding | null {
    if (!waMessageId) return null;
    return this.loadXDmReplyBindings().find((b) => b.waMessageId === waMessageId) ?? null;
  }

  getEffectiveXDmBridgeRecipients(): string[] {
    const bridge = getXDmBridgeConfig(this.deps.repo);
    const waConfig = this.deps.repo.getWaBotConfig();
    const rawList = bridge.recipientPhones.length > 0 ? bridge.recipientPhones : waConfig.ownerPhones;
    return [...new Set(rawList.map((p) => normalizeBotPhone(p)).filter((p) => p.length >= 8))];
  }

  async handleNewXDmNotification(event: XDmNewInboundEvent): Promise<{ delivered: number; skippedReason?: string }> {
    const bridge = getXDmBridgeConfig(this.deps.repo);
    if (!bridge.enabled) return { delivered: 0, skippedReason: 'disabled' };
    if (event.isRequest && !bridge.includeRequests) return { delivered: 0, skippedReason: 'requests_filtered' };
    if (event.conversation.type === 'GROUP_DM' && !bridge.includeGroups) {
      return { delivered: 0, skippedReason: 'groups_filtered' };
    }
    const handleLower = (event.conversation.handle || event.message.senderHandle || '').trim().replace(/^@+/, '').toLowerCase();
    if (handleLower && bridge.mutedHandles.includes(handleLower)) {
      return { delivered: 0, skippedReason: 'muted' };
    }
    if (isWithinQuietHours(bridge, new Date())) {
      return { delivered: 0, skippedReason: 'quiet_hours' };
    }

    const waConfig = this.deps.repo.getWaBotConfig();
    const accountId = waConfig.accountId || 'primary';
    if (localBaileys.getStatus(accountId).status !== 'CONNECTED') {
      return { delivered: 0, skippedReason: 'wa_disconnected' };
    }

    const recipients = this.getEffectiveXDmBridgeRecipients();
    if (recipients.length === 0) {
      return { delivered: 0, skippedReason: 'no_recipients' };
    }

    const p = waConfig.prefix || '.';
    const isGroup = event.conversation.type === 'GROUP_DM';
    const badge = event.isRequest
      ? '📩 *PERMINTAAN DM X BARU*'
      : isGroup
        ? '👥 *GRUP DM X BARU*'
        : '✉️ *DM X BARU*';
    const peer = event.conversation.participants.find((pt) => pt.screenName.toLowerCase() === handleLower);
    const verifiedBadge = peer?.verified ? ' ✓' : '';
    const senderLine = event.conversation.handle
      ? `*${event.conversation.title}* (\`@${event.conversation.handle}\`)${verifiedBadge}`
      : `*${event.conversation.title}*`;
    const timeLabel = new Date(event.message.createdAt).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const bodyPreview = event.message.text.trim().slice(0, 1400);
    const cardLines = [
      `${badge} · \`${timeLabel}\``,
      `Dari: ${senderLine}`,
      '',
      bodyPreview,
      '',
      `↩️ _Reply pesan ini langsung untuk balas ke ${event.conversation.handle ? `@${event.conversation.handle}` : event.conversation.title} di X (tanpa command)!_`,
    ];
    const cardText = cardLines.join('\n');

    // Optional media photo download with X session cookie
    let mediaPhotoBuffer: Buffer | null = null;
    if (bridge.forwardMedia && event.message.mediaType === 'photo' && event.message.mediaUrl) {
      const downloaded = await downloadXDmMediaBuffer(this.deps.repo, event.message.mediaUrl, 'default');
      if (downloaded && downloaded.contentType.startsWith('image/')) {
        mediaPhotoBuffer = downloaded.buffer;
      }
    }

    const quickButtons: BaileysInteractiveButton[] = [
      {
        name: 'quick_reply',
        buttonParamsJson: JSON.stringify({
          display_text: '📖 Baca Thread',
          id: `${p}dm ${event.conversation.conversationId}`,
        }),
      },
      {
        name: 'quick_reply',
        buttonParamsJson: JSON.stringify({
          display_text: '✅ Tandai Baca',
          id: `${p}xbridge read ${event.conversation.conversationId}`,
        }),
      },
      ...(handleLower
        ? [
            {
              name: 'quick_reply' as const,
              buttonParamsJson: JSON.stringify({
                display_text: `🔕 Mute @${handleLower.slice(0, 14)}`,
                id: `${p}xbridge mute ${handleLower}`,
              }),
            },
          ]
        : []),
    ];

    let delivered = 0;
    for (const phone of recipients) {
      const targetJid = localBaileys.resolvePhoneToPreferredJid(phone, accountId, this.deps.dataDir);
      try {
        let sent: WAMessage | undefined;
        if (mediaPhotoBuffer) {
          sent = await localBaileys.sendBotMessage(
            targetJid,
            { image: mediaPhotoBuffer, caption: cardText },
            undefined,
            accountId
          );
        } else if (bridge.interactiveButtons && waConfig.interactiveButtons) {
          try {
            sent = await localBaileys.sendInteractiveButtons(
              targetJid,
              {
                title: event.isRequest ? '📩 Permintaan DM X' : '✉️ DM X Masuk',
                body: [
                  `Dari: ${senderLine} · \`${timeLabel}\``,
                  '',
                  bodyPreview,
                ].join('\n'),
                footer: `↩️ Reply pesan ini langsung untuk balas di X · RelayHub Bridge`,
                buttons: quickButtons,
              },
              undefined,
              accountId
            );
          } catch {
            // Fallback to crisp plain text card so Bridge alert is never lost
            sent = await localBaileys.sendBotMessage(targetJid, { text: cardText }, undefined, accountId);
          }
        } else {
          sent = await localBaileys.sendBotMessage(targetJid, { text: cardText }, undefined, accountId);
        }

        const sentId = sent?.key?.id;
        if (sentId) {
          this.saveXDmReplyBinding({
            waMessageId: sentId,
            conversationId: event.conversation.conversationId,
            title: event.conversation.title,
            handle: event.conversation.handle,
            lastMessageId: event.message.id,
          });
        }
        delivered++;
      } catch (err) {
        logger.warn({ err, phone, conversationId: event.conversation.conversationId }, 'Failed sending X DM bridge alert');
      }
    }

    return { delivered };
  }

  async sendXDmBridgeTestNotification(targetChatJid?: string): Promise<{ delivered: number; recipients: string[] }> {
    const waConfig = this.deps.repo.getWaBotConfig();
    const accountId = waConfig.accountId || 'primary';
    if (localBaileys.getStatus(accountId).status !== 'CONNECTED') {
      throw new Error('WhatsApp belum terhubung. Hubungkan sesi WhatsApp dulu di Settings.');
    }

    const recipients = targetChatJid
      ? [targetChatJid]
      : this.getEffectiveXDmBridgeRecipients().map((p) =>
          localBaileys.resolvePhoneToPreferredJid(p, accountId, this.deps.dataDir)
        );
    if (recipients.length === 0) {
      throw new Error('Belum ada nomor Owner penerima notifikasi Bridge.');
    }

    const p = waConfig.prefix || '.';
    const xchat = await getXDmXChatStatus(this.deps.repo, 'default').catch(() => null);
    const bridge = getXDmBridgeConfig(this.deps.repo);

    let delivered = 0;
    for (const jid of recipients) {
      await localBaileys.sendInteractiveButtons(
        jid,
        {
          title: '⚡ Tes Bridge DM X → WA',
          body: [
            `Bridge Real-Time DM X *${bridge.enabled ? 'AKTIF ✅' : 'NONAKTIF 🔴'}*`,
            `• XChat E2EE : ${xchat?.unlocked ? 'Terbuka 🔓' : xchat?.selfHasXChatKeys ? 'Terkunci 🔐 (butuh PIN)' : 'Standar'}`,
            `• Permintaan DM : ${bridge.includeRequests ? 'Ya' : 'Tidak'} · Media: ${bridge.forwardMedia ? 'Ya' : 'Tidak'}`,
            `• Jam Tenang : ${bridge.quietHoursEnabled ? `${String(bridge.quietStartHour).padStart(2, '0')}:00–${String(bridge.quietEndHour).padStart(2, '0')}:00` : 'Off'}`,
            '',
            `Saat DM X baru masuk, cukup *Reply (Quote)* kartu notifikasinya dengan teks biasa — balasan otomatis terkirim ke X tanpa command!`,
          ].join('\n'),
          footer: 'RelayHub X DM Bridge · Advance Edition',
          buttons: [
            {
              name: 'quick_reply',
              buttonParamsJson: JSON.stringify({ display_text: '✉️ Buka Inbox DM X', id: `${p}dm` }),
            },
            {
              name: 'quick_reply',
              buttonParamsJson: JSON.stringify({ display_text: '⚙️ Status Bridge', id: `${p}xbridge` }),
            },
          ],
        },
        undefined,
        accountId
      );
      delivered++;
    }
    return { delivered, recipients };
  }

  private async flushDueReminders(): Promise<void> {
    if (this.checkingReminders) return;
    this.checkingReminders = true;
    try {
      const all = this.loadReminders();
      if (all.length === 0) return;
      const now = Date.now();
      const due = all.filter((r) => r.dueAt <= now);
      if (due.length === 0) return;
      const remaining = all.filter((r) => r.dueAt > now);
      this.saveReminders(remaining);
      for (const item of due) {
        try {
          if (localBaileys.getStatus(item.accountId).status !== 'CONNECTED') continue;
          await localBaileys.sendBotMessage(
            item.chatJid,
            {
              text: `⏰ *PENGINGAT RELAYHUB*\n\n${item.text}`,
            },
            undefined,
            item.accountId
          );
        } catch (err) {
          logger.warn({ err, reminderId: item.id }, 'Failed to deliver WA bot reminder');
        }
      }
    } finally {
      this.checkingReminders = false;
    }
  }

  private attachToAccount(accountId: string): void {
    if (this.attachedAccountId === accountId && this.detachListener) return;
    this.stop();
    this.attachedAccountId = accountId;
    this.detachListener = localBaileys.addBotListener(
      (event) => this.handleInboundEvent(event),
      accountId
    );
  }

  private resolveWorkspaceId(accountId: string): string {
    const accounts = this.deps.repo.listWaAccounts();
    const match = accounts.find((a) => a.id === accountId);
    return match?.workspaceId || 'default';
  }

  private resolveSenderPhone(msg: WAMessage, accountId: string): string | null {
    const keyObj = msg.key as unknown as Record<string, string | boolean | undefined>;
    const altJid =
      (typeof keyObj?.participantAlt === 'string' && keyObj.participantAlt) ||
      (typeof keyObj?.remoteJidAlt === 'string' && keyObj.remoteJidAlt) ||
      null;
    const rawJid =
      (typeof keyObj?.participant === 'string' && keyObj.participant) ||
      (typeof keyObj?.remoteJid === 'string' && keyObj.remoteJid) ||
      null;

    if (altJid && !altJid.endsWith('@lid')) {
      const p = localBaileys.resolveLidToPhone(altJid, accountId, this.deps.dataDir);
      if (p) return p;
    }
    if (rawJid) {
      const p = localBaileys.resolveLidToPhone(rawJid, accountId, this.deps.dataDir);
      if (p) return p;
      // Fallback for LID-only group participants so they can `.join` and use the bot seamlessly
      if (rawJid.endsWith('@lid')) {
        const lidDigits = rawJid.split('@')[0]?.split(':')[0]?.replace(/\D/g, '');
        if (lidDigits && lidDigits.length >= 8) return lidDigits;
      }
    }
    return null;
  }

  private pruneStores(): void {
    const now = Date.now();
    for (const [k, v] of this.replyContext.entries()) {
      if (v.expiresAt <= now) this.replyContext.delete(k);
    }
    for (const [k, v] of this.pollBindings.entries()) {
      if (v.expiresAt <= now) this.pollBindings.delete(k);
    }
  }

  private registerReplyContext(botMessageId: string | null | undefined, deliveryId: string): void {
    if (!botMessageId) return;
    this.pruneStores();
    if (this.replyContext.size >= 200) {
      const oldest = this.replyContext.keys().next().value;
      if (oldest) this.replyContext.delete(oldest);
    }
    this.replyContext.set(botMessageId, {
      kind: 'delivery-preview',
      deliveryId,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
  }

  private async sendInteractiveCardWithFallback(params: {
    accountId: string;
    chatJid: string;
    quoted?: WAMessage;
    title: string;
    body: string;
    footer?: string;
    buttons: BaileysInteractiveButton[];
    fallbackText: string;
  }): Promise<WAMessage | undefined> {
    try {
      return await localBaileys.sendInteractiveButtons(
        params.chatJid,
        {
          title: params.title,
          body: params.body,
          footer: params.footer ?? 'RelayHub Bot · v2.3',
          buttons: params.buttons,
        },
        params.quoted,
        params.accountId
      );
    } catch (err) {
      logger.warn({ err, chatJid: params.chatJid }, 'Interactive button send failed, falling back to text');
      return localBaileys.sendBotMessage(
        params.chatJid,
        { text: params.fallbackText },
        params.quoted,
        params.accountId
      );
    }
  }

  private async sendInteractivePoll(
    accountId: string,
    chatJid: string,
    name: string,
    options: Array<{ label: string; action: string }>,
    kind: PollBindingEntry['kind'],
    deliveryId?: string
  ): Promise<void> {
    const res = await localBaileys.sendBotMessage(
      chatJid,
      {
        poll: {
          name,
          values: options.map((o) => o.label),
          selectableCount: 1,
        },
      },
      undefined,
      accountId
    );
    if (res?.key?.id) {
      this.pruneStores();
      if (this.pollBindings.size >= 120) {
        const oldest = this.pollBindings.keys().next().value;
        if (oldest) this.pollBindings.delete(oldest);
      }
      this.pollBindings.set(res.key.id, {
        kind,
        deliveryId,
        options,
        expiresAt: Date.now() + 60 * 60 * 1000,
      });
    }
  }

  private async handleInboundEvent(event: BaileysInboundEvent): Promise<void> {
    if (event.kind === 'poll_vote' && event.pollVote) {
      await this.handlePollVote(event);
      return;
    }
    await this.handleMessage(event.accountId, event.message);
  }

  private async handlePollVote(event: BaileysInboundEvent): Promise<void> {
    const pv = event.pollVote;
    if (!pv) return;
    const binding = this.pollBindings.get(pv.pollCreationMessageId);
    if (!binding) return;

    const chosenLabel = pv.selectedOptions[0];
    const matched = binding.options.find((o) => o.label === chosenLabel);
    if (!matched) return;

    const config = this.deps.repo.getWaBotConfig();
    const own = localBaileys.getOwnIdentifiers(event.accountId);
    const voterPhone = localBaileys.resolveLidToPhone(pv.voterJid, event.accountId, this.deps.dataDir);
    const parts = matched.action.trim().split(/\s+/);
    const cmdName = (parts[0] || '').toLowerCase();
    const cmdArgs = parts.slice(1).join(' ');

    const access = evaluateWaBotAccess({
      config,
      chatJid: pv.chatJid,
      senderPhone: voterPhone,
      fromMe: pv.fromMe,
      ownPhone: own.phone,
      ownLid: own.lid,
      commandName: cmdName,
      commandArgs: cmdArgs,
    });
    if (!access.allowed || !access.role) return;

    const fakeMsg = {
      key: { remoteJid: pv.chatJid, fromMe: pv.fromMe, id: `poll-${Date.now()}` },
      message: { conversation: `${config.prefix}${matched.action}` },
    } as WAMessage;

    await this.executeCommand({
      accountId: event.accountId,
      config,
      msg: fakeMsg,
      chatJid: pv.chatJid,
      role: access.role,
      chatType: access.chatType,
      chatName: access.groupEntry?.name || (access.chatType === 'self' ? 'Pesan Tersimpan' : access.senderPhone),
      senderPhone: access.senderPhone || own.phone || 'owner',
      command: cmdName,
      args: cmdArgs,
      fromPoll: true,
    });
  }

  private async handleMessage(accountId: string, msg: WAMessage): Promise<void> {
    const chatJid = msg.key?.remoteJid;
    if (!chatJid) return;

    const rawText = extractMessageText(msg);
    const own = localBaileys.getOwnIdentifiers(accountId);
    const senderPhone = this.resolveSenderPhone(msg, accountId);

    // Record every real DM/Group message into the live WhatsApp Inbox (so Owner can read & reply from Web or Bot!)
    if (chatJid !== 'status@broadcast' && !chatJid.endsWith('@newsletter')) {
      const unwrapped = unwrapMessageContent(msg.message);
      const mediaType: 'image' | 'video' | 'audio' | 'sticker' | 'document' | null = unwrapped?.imageMessage
        ? 'image'
        : unwrapped?.videoMessage
          ? 'video'
          : unwrapped?.audioMessage
            ? 'audio'
            : unwrapped?.stickerMessage
              ? 'sticker'
              : unwrapped?.documentMessage
                ? 'document'
                : null;
      if (rawText || mediaType) {
        const chatType = detectChatType(chatJid, own.phone, own.lid);
        if (chatType === 'dm' || chatType === 'group') {
          const cached = localBaileys.getCachedContact(senderPhone || chatJid, accountId, this.deps.dataDir);
          const displayName =
            (msg.key?.fromMe ? '' : msg.pushName?.trim()) ||
            cached?.name ||
            cached?.notify ||
            senderPhone ||
            chatJid.split('@')[0];
          try {
            this.deps.repo.recordWaInboxMessage({
              id: msg.key?.id ?? undefined,
              accountId,
              chatJid,
              chatType,
              senderPhone: senderPhone || null,
              senderName: displayName,
              direction: msg.key?.fromMe ? 'out' : 'in',
              body: rawText || (mediaType ? `[${mediaType}]` : ''),
              mediaType,
              isRead: Boolean(msg.key?.fromMe),
            });
            hubEvents.publish('wa_inbox.updated', {
              accountId,
              chatJid,
              chatType,
              direction: msg.key?.fromMe ? 'out' : 'in',
            });
          } catch {
            // inbox capture is best-effort and must never block bot commands
          }
        }
      }
    }

    const config = this.deps.repo.getWaBotConfig();

    // Feature #1 Advance: Zero-Command Direct Quote-Reply to an X DM Bridge Notification!
    // When Owner simply replies (quotes) any X DM Bridge card with plain text (no command prefix),
    // route the reply straight back to that exact X DM conversation!
    if (rawText && !rawText.startsWith(config.prefix)) {
      const quoted = extractQuotedContext(msg);
      const binding = this.findXDmReplyBinding(quoted.stanzaId);
      if (binding) {
        const ownerCheck = evaluateWaBotAccess({
          config,
          chatJid,
          senderPhone,
          fromMe: Boolean(msg.key?.fromMe),
          ownPhone: own.phone,
          ownLid: own.lid,
          commandName: 'balas',
          commandArgs: rawText,
        });
        if (ownerCheck.allowed && ownerCheck.role === 'owner') {
          const workspaceId = this.resolveWorkspaceId(accountId);
          if (config.sendReactions) {
            await localBaileys.sendReaction(chatJid, msg.key, '⏳', accountId);
          }
          try {
            const sent = await sendXDmReply(this.deps.repo, {
              conversationId: binding.conversationId,
              text: rawText,
              workspaceId,
            });
            const bridge = getXDmBridgeConfig(this.deps.repo);
            if (bridge.autoMarkReadOnReply && binding.lastMessageId) {
              void markXDmConversationRead(this.deps.repo, binding.conversationId, binding.lastMessageId, workspaceId);
            }
            if (config.sendReactions) {
              await localBaileys.sendReaction(chatJid, msg.key, '✅', accountId);
            }
            const label = binding.handle ? `*${binding.title}* (\`@${binding.handle}\`)` : `*${binding.title}*`;
            await localBaileys.sendBotMessage(
              chatJid,
              { text: `✅ *Terkirim ke DM X* ${label}:\n_${sent.message.text.slice(0, 400)}_` },
              msg,
              accountId
            );
          } catch (err) {
            if (config.sendReactions) {
              await localBaileys.sendReaction(chatJid, msg.key, '❌', accountId);
            }
            const errMsg = err instanceof Error ? err.message : String(err);
            await localBaileys.sendBotMessage(
              chatJid,
              { text: `❌ *Gagal membalas DM X:* ${errMsg}` },
              msg,
              accountId
            );
          }
          return;
        }
      }
    }

    const invocation = parseBotInvocation(rawText, config.prefix, config.autoDownloadLinks && config.modules.downloader);
    if (invocation.kind === 'none') return;

    const access = evaluateWaBotAccess({
      config,
      chatJid,
      senderPhone,
      fromMe: Boolean(msg.key?.fromMe),
      ownPhone: own.phone,
      ownLid: own.lid,
      commandName: invocation.command ?? (invocation.kind === 'auto_url' ? 'dl' : null),
      commandArgs: invocation.args ?? invocation.url ?? '',
    });

    if (!access.allowed || !access.role) {
      // Polite onboarding prompt for unregistered members inside allowlisted groups
      if (
        access.reason === 'needs_join' &&
        invocation.kind === 'command' &&
        invocation.command &&
        normalizeCommandAlias(invocation.command)
      ) {
        const cooldownKey = `${chatJid}:${senderPhone || msg.key?.participant || 'anon'}`;
        const now = Date.now();
        const prevPrompt = this.joinPromptCooldown.get(cooldownKey) ?? 0;
        if (now - prevPrompt >= 45_000) {
          this.joinPromptCooldown.set(cooldownKey, now);
          const who = msg.pushName?.trim() || 'kak';
          const p = config.prefix;
          await localBaileys
            .sendBotMessage(
              chatJid,
              {
                text: [
                  `👋 Hai *${who}*! Kamu belum terdaftar di *RelayHub Bot*.`,
                  '',
                  `Ketik *\`${p}join\`* dulu di grup ini untuk mendaftar agar bisa pakai semua fitur bot (Stiker, Downloader, Cek Nomor, Cari Web, dll).`,
                ].join('\n'),
              },
              msg,
              accountId
            )
            .catch(() => {});
        }
      }
      return;
    }

    const chatName =
      access.groupEntry?.name ||
      (access.chatType === 'self' ? 'Pesan Tersimpan' : msg.pushName || access.senderPhone || chatJid);

    if (invocation.kind === 'auto_url' && invocation.url) {
      await this.executeCommand({
        accountId,
        config,
        msg,
        chatJid,
        role: access.role,
        chatType: access.chatType,
        chatName,
        senderPhone: access.senderPhone || own.phone || 'unknown',
        command: 'dl',
        args: invocation.url,
        isAutoUrl: true,
      });
      return;
    }

    if (invocation.kind === 'command' && invocation.command) {
      await this.executeCommand({
        accountId,
        config,
        msg,
        chatJid,
        role: access.role,
        chatType: access.chatType,
        chatName,
        senderPhone: access.senderPhone || own.phone || 'unknown',
        command: invocation.command,
        args: invocation.args ?? '',
      });
    }
  }

  private async executeCommand(ctx: {
    accountId: string;
    config: WaBotConfig;
    msg: WAMessage;
    chatJid: string;
    role: WaBotRole;
    chatType: 'self' | 'dm' | 'group';
    chatName: string;
    senderPhone: string;
    command: string;
    args: string;
    fromPoll?: boolean;
    isAutoUrl?: boolean;
  }): Promise<void> {
    const { accountId, config, msg, chatJid, role, command, args } = ctx;
    const isOwner = role === 'owner';
    const workspaceId = this.resolveWorkspaceId(accountId);
    const t0 = Date.now();

    const react = async (emoji: string) => {
      if (!config.sendReactions || ctx.fromPoll) return;
      await localBaileys.sendReaction(chatJid, msg.key, emoji, accountId);
    };
    const reply = async (text: string) => {
      return localBaileys.sendBotMessage(
        chatJid,
        { text },
        ctx.fromPoll ? undefined : msg,
        accountId
      );
    };

    const cmdAlias = normalizeCommandAlias(command);
    if (!cmdAlias) return; // Unknown dot-word like ".com" or "...": silently ignore!

    // Owner-only guard (silent or polite lock for registered User role)
    const ownerOnlyCommands = new Set([
      'status',
      'health',
      'analytics',
      'mode',
      'draft',
      'queue',
      'preview',
      'approve',
      'skip',
      'retry',
      'edit',
      'sources',
      'sync',
      'post',
      'tag',
      'owner',
      'user',
      'group',
      'hidetag',
      'bot',
      'dm',
      'balas',
      'wadm',
      'wabalas',
      'xbridge',
      'xchat',
    ]);
    if (ownerOnlyCommands.has(cmdAlias) && !isOwner) {
      await reply('🔒 Perintah ini khusus untuk *Owner* RelayHub.');
      return;
    }

    await react('⏳');

    try {
      switch (cmdAlias) {
        case 'menu': {
          const cat = args.trim().toLowerCase();
          if (cat) {
            const guideText = formatCategoryGuide(cat, config.prefix, isOwner);
            if (config.interactiveButtons) {
              await this.sendInteractiveCardWithFallback({
                accountId,
                chatJid,
                quoted: ctx.fromPoll ? undefined : msg,
                title: 'RelayHub Panduan',
                body: guideText,
                buttons: [
                  {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                      display_text: '⬅️ Kembali ke Menu',
                      id: `${config.prefix}menu`,
                    }),
                  },
                  ...(isOwner
                    ? [
                        {
                          name: 'quick_reply' as const,
                          buttonParamsJson: JSON.stringify({
                            display_text: '📊 Status Engine',
                            id: `${config.prefix}status`,
                          }),
                        },
                      ]
                    : []),
                ],
                fallbackText: guideText,
              });
            } else {
              await reply(guideText);
            }
            break;
          }

          const overview = this.buildOverviewSnapshot(workspaceId, accountId);
          const fallbackMenu = formatMainMenu({
            config,
            role,
            senderPhone: ctx.senderPhone,
            overview,
          });

          if (!config.interactiveButtons) {
            await reply(fallbackMenu);
            break;
          }

          const p = config.prefix;
          const sections: Array<{
            title: string;
            rows: Array<{ header: string; title: string; description: string; id: string }>;
          }> = [];

          if (config.modules.downloader || config.modules.stickers || config.modules.phoneLookup) {
            const utilRows: Array<{ header: string; title: string; description: string; id: string }> = [];
            if (config.modules.downloader) {
              utilRows.push({
                header: '',
                title: '📥 Downloader & MP3',
                description: 'TikTok No-WM, X, IG, YouTube & Auto-DL',
                id: `${p}menu dl`,
              });
            }
            if (config.modules.stickers) {
              utilRows.push({
                header: '',
                title: '🎨 Stiker & Media Studio',
                description: `${p}s, ${p}brat, ${p}qc, ${p}smeme, ${p}hd, ${p}tovn, ${p}kompres, ${p}rvo`,
                id: `${p}menu stiker`,
              });
            }
            utilRows.push({
              header: '',
              title: '🧰 Utilitas, Cari & Pengingat',
              description: `${p}cari, ${p}tr, ${p}cuaca, ${p}gempa, ${p}kurs, ${p}wiki, ${p}calc, ${p}qr, ${p}ingat`,
              id: `${p}menu util`,
            });
            if (config.modules.phoneLookup) {
              utilRows.push({
                header: '',
                title: '🛡️ Cek Nomor & Intel',
                description: `${p}cek <nomor> — WA, operator, skor & tag`,
                id: `${p}menu cek`,
              });
            }
            sections.push({ title: 'Fitur Harian & Media', rows: utilRows });
          }

          if (isOwner && config.modules.relayControl) {
            sections.push({
              title: 'Kendali RelayHub (Owner)',
              rows: [
                {
                  header: '',
                  title: '📊 Status Engine',
                  description: 'Ringkasan mode, WA, X Cookie & antrean',
                  id: `${p}status`,
                },
                {
                  header: '',
                  title: '📝 Lihat Draft',
                  description: 'Daftar post menunggu kurasi / approve',
                  id: `${p}draft`,
                },
                {
                  header: '',
                  title: '⚠️ Antrean Gagal',
                  description: 'Cek pengiriman error & retry cepat',
                  id: `${p}queue failed`,
                },
                {
                  header: '',
                  title: '🔀 Ganti Mode Operasi',
                  description: 'Autopilot · Kurasi (Draft) · Standby',
                  id: `${p}mode`,
                },
                {
                  header: '',
                  title: '🔄 Sync Semua Source',
                  description: 'Tarik postingan terbaru sekarang',
                  id: `${p}sync all`,
                },
                {
                  header: '',
                  title: '🩺 Kesehatan & Analitik',
                  description: 'Cek FFmpeg, Sharp, yt-dlp & statistik',
                  id: `${p}health`,
                },
                {
                  header: '',
                  title: '✉️ Inbox & Balas DM X',
                  description: `${p}dm (inbox X), ${p}dm 1 (baca), ${p}balas 1/@user <pesan>`,
                  id: `${p}dm`,
                },
                {
                  header: '',
                  title: '👑 Admin & Allowlist Grup',
                  description: `${p}owner, ${p}user, ${p}group, ${p}hidetag`,
                  id: `${p}menu admin`,
                },
              ],
            });
          }

          const buttons: BaileysInteractiveButton[] = [
            {
              name: 'single_select',
              buttonParamsJson: JSON.stringify({
                title: '☰ Buka Daftar Menu',
                sections,
              }),
            },
            ...(isOwner
              ? [
                  {
                    name: 'quick_reply' as const,
                    buttonParamsJson: JSON.stringify({
                      display_text: '📊 Status',
                      id: `${p}status`,
                    }),
                  },
                  {
                    name: 'quick_reply' as const,
                    buttonParamsJson: JSON.stringify({
                      display_text: '📝 Draft',
                      id: `${p}draft`,
                    }),
                  },
                  {
                    name: 'quick_reply' as const,
                    buttonParamsJson: JSON.stringify({
                      display_text: '🔀 Mode',
                      id: `${p}mode`,
                    }),
                  },
                ]
              : [
                  {
                    name: 'quick_reply' as const,
                    buttonParamsJson: JSON.stringify({
                      display_text: '📥 Downloader',
                      id: `${p}menu dl`,
                    }),
                  },
                  {
                    name: 'quick_reply' as const,
                    buttonParamsJson: JSON.stringify({
                      display_text: '🎨 Stiker',
                      id: `${p}menu stiker`,
                    }),
                  },
                  {
                    name: 'quick_reply' as const,
                    buttonParamsJson: JSON.stringify({
                      display_text: '🛡️ Cek Nomor',
                      id: `${p}menu cek`,
                    }),
                  },
                ]),
          ];

          await this.sendInteractiveCardWithFallback({
            accountId,
            chatJid,
            quoted: ctx.fromPoll ? undefined : msg,
            title: 'RELAYHUB BOT · v2.3',
            body: formatCompactMenuBody({
              config,
              role,
              senderPhone: ctx.senderPhone,
              overview,
            }),
            footer: `Prefix: ${p} · Ketik ${p}help untuk bantuan`,
            buttons,
            fallbackText: fallbackMenu,
          });
          break;
        }

        case 'help': {
          const target = args.trim().replace(/^\./, '').toLowerCase();
          if (!target) {
            const overview = this.buildOverviewSnapshot(workspaceId, accountId);
            await reply(
              formatMainMenu({
                config,
                role,
                senderPhone: ctx.senderPhone,
                overview,
              })
            );
            break;
          }
          await reply(formatCategoryGuide(target, config.prefix, isOwner));
          break;
        }

        case 'join': {
          if (ctx.chatType !== 'group' && !isOwner && role !== 'user') {
            throw new Error(`Perintah \`${config.prefix}join\` hanya bisa digunakan di grup yang sudah diizinkan.`);
          }
          if (role === 'owner' || role === 'user') {
            await reply(
              `✅ Kamu sudah terdaftar sebagai *${role === 'owner' ? 'Owner' : 'User'}*!\nLangsung ketik \`${config.prefix}menu\` untuk mulai pakai bot.`
            );
            break;
          }
          const phoneToRegister = normalizeBotPhone(ctx.senderPhone);
          if (!phoneToRegister || phoneToRegister.length < 8) {
            throw new Error('Tidak dapat membaca ID WhatsApp kamu. Coba lagi atau minta Owner menambahkan nomor kamu.');
          }
          const label = msg.pushName?.trim() || `Anggota ${ctx.chatName}`.slice(0, 40);
          const already = config.allowedUsers.some(
            (u) => normalizeBotPhone(u.phone) === phoneToRegister
          );
          if (!already) {
            this.deps.repo.saveWaBotConfig({
              allowedUsers: [...config.allowedUsers, { phone: phoneToRegister, label }],
            });
          }
          await reply(
            [
              `🎉 *Selamat bergabung, ${label}!*`,
              `Akun kamu sekarang sudah terdaftar di *RelayHub Bot*.`,
              '',
              `Ketik *\`${config.prefix}menu\`* atau *\`${config.prefix}help\`* untuk mulai pakai Stiker, Downloader, Cek Nomor, Cari Web, & fitur lainnya!`,
            ].join('\n')
          );
          break;
        }

        case 'ping': {
          const uptimeMin = Math.floor((Date.now() - this.startedAt) / 60_000);
          const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
          const ms = Math.max(1, Date.now() - t0);
          await reply(
            [
              `⚡ *PONG!* (\`${ms} ms\`)`,
              `• Uptime Bot: *${uptimeMin} menit*`,
              `• Memori: \`${memMb} MB\` · Media Job: \`${getActiveMediaJobCount()}/2\``,
              `• Role kamu: *${isOwner ? 'Owner' : 'User'}*`,
            ].join('\n')
          );
          break;
        }

        case 'status': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const overview = this.buildOverviewSnapshot(workspaceId, accountId);
          const statusBody = formatStatusCard(overview, config.enabled, getActiveMediaJobCount());
          if (config.interactiveButtons) {
            await this.sendInteractiveCardWithFallback({
              accountId,
              chatJid,
              quoted: ctx.fromPoll ? undefined : msg,
              title: 'Status RelayHub',
              body: statusBody,
              buttons: [
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '📝 Lihat Draft',
                    id: `${config.prefix}draft`,
                  }),
                },
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '🔄 Sync Semua',
                    id: `${config.prefix}sync all`,
                  }),
                },
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '📋 Menu',
                    id: `${config.prefix}menu`,
                  }),
                },
              ],
              fallbackText: statusBody,
            });
          } else {
            await reply(statusBody);
          }
          break;
        }

        case 'health': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const [wmCaps, ytOk] = await Promise.all([getWatermarkCapabilities(), hasYtDlp(this.deps.dataDir)]);
          const wa = localBaileys.getStatus(accountId);
          const settings = this.deps.repo.getSettings(workspaceId);
          const hasX = Boolean(settings.xAuthToken && settings.xCt0);
          await reply(
            [
              `*🩺 KESEHATAN SISTEM RELAYHUB*`,
              '',
              `• WhatsApp (${accountId}): *${wa.status}*${wa.phone ? ` (+${wa.phone})` : ''}`,
              `• X Cookie: *${hasX ? 'Terpasang' : 'Guest Mode'}*`,
              `• Sharp (Stiker/WM Foto): *${wmCaps.sharp ? 'OK' : 'Tidak tersedia'}*`,
              `• FFmpeg (Video/MP3/Stiker Gerak): *${wmCaps.ffmpeg ? 'OK' : 'Tidak tersedia'}*`,
              `• yt-dlp (IG/YouTube DL): *${ytOk ? 'Terpasang' : 'Belum terpasang'}*`,
              `• Cache Kontak WA: *${localBaileys.getCachedContactCount(accountId, this.deps.dataDir).toLocaleString('id-ID')} entri*`,
            ].join('\n')
          );
          break;
        }

        case 'analytics': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const range = /^30/i.test(args) ? '30d' : /^7/i.test(args) ? '7d' : '24h';
          const stats = this.deps.repo.getAnalytics(workspaceId, range);
          await reply(
            [
              `*📈 ANALITIK RELAYHUB (${range === '24h' ? '24 Jam' : range === '7d' ? '7 Hari' : '30 Hari'})*`,
              '',
              `• Terkirim: *${stats.summary.totalDelivered}* · Gagal: *${stats.summary.totalFailed}*`,
              `• Tingkat Sukses: *${stats.summary.successRate}%*`,
              `• Draft: *${stats.summary.totalDrafts}* · Pending: *${stats.summary.totalPending}*`,
            ].join('\n')
          );
          break;
        }

        case 'mode': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const arg = args.trim().toLowerCase();
          if (!arg) {
            const current = this.deps.repo.getSettings(workspaceId).relayMode;
            const modeText = `Mode saat ini: *${modeLabel(current)}*\n\nPilih mode operasi RelayHub di bawah:`;
            if (config.interactiveButtons) {
              await this.sendInteractiveCardWithFallback({
                accountId,
                chatJid,
                quoted: ctx.fromPoll ? undefined : msg,
                title: 'Mode Operasi RelayHub',
                body: modeText,
                buttons: [
                  {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                      display_text: '⚡ Autopilot',
                      id: `${config.prefix}mode autopilot`,
                    }),
                  },
                  {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                      display_text: '📝 Kurasi (Draft)',
                      id: `${config.prefix}mode review`,
                    }),
                  },
                  {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                      display_text: '⏸️ Standby',
                      id: `${config.prefix}mode paused`,
                    }),
                  },
                ],
                fallbackText: `${modeText}\n• \`${config.prefix}mode auto\`\n• \`${config.prefix}mode kurasi\`\n• \`${config.prefix}mode jeda\``,
              });
            } else {
              await reply(
                `Mode saat ini: *${modeLabel(current)}*.\nGanti dengan: \`${config.prefix}mode auto\`, \`${config.prefix}mode kurasi\`, atau \`${config.prefix}mode jeda\`.`
              );
            }
            break;
          }
          const nextMode: RelayMode | null =
            arg === 'auto' || arg === 'autopilot'
              ? 'autopilot'
              : arg === 'kurasi' || arg === 'review' || arg === 'draft'
                ? 'review'
                : arg === 'jeda' || arg === 'pause' || arg === 'paused' || arg === 'standby'
                  ? 'paused'
                  : null;
          if (!nextMode) {
            throw new Error(`Mode tidak dikenal. Pilih: \`auto\`, \`kurasi\`, atau \`jeda\`.`);
          }
          this.deps.repo.updateSettings({ relayMode: nextMode }, workspaceId);
          hubEvents.publish('settings.updated', { workspaceId, relayMode: nextMode });
          await reply(`✅ Mode RelayHub berhasil diubah ke *${nextMode.toUpperCase()}*.`);
          break;
        }

        case 'draft':
        case 'queue': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const filterArg = cmdAlias === 'draft' ? 'DRAFT' : args.trim().toUpperCase();
          const status =
            filterArg === 'DRAFT' ||
            filterArg === 'PENDING' ||
            filterArg === 'FAILED' ||
            filterArg === 'DELIVERED' ||
            filterArg === 'SKIPPED'
              ? filterArg
              : undefined;
          const items = this.deps.repo.listDeliveries(8, status, workspaceId);
          const heading = status ? `📋 ANTREAN (${status})` : '📋 ANTREAN TERBARU';
          await reply(formatDeliveriesList(heading, items, config.prefix));
          break;
        }

        case 'preview': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const idPrefix = args.trim();
          const delivery = this.resolveDeliveryByPrefix(idPrefix, workspaceId);
          if (!delivery) throw new Error(`Delivery \`${idPrefix || '?'}\` tidak ditemukan.`);

          const text = delivery.renderedText || delivery.item?.text || '(tanpa teks)';
          const shortId = delivery.id.slice(0, 6);
          const caption = [
            `*🔎 Preview* \`${shortId}\` · *${delivery.status}*`,
            `${delivery.sourceName ?? 'Source'} → ${delivery.destinationName ?? 'Tujuan'}`,
            '',
            text.slice(0, 1400),
            '',
            `_Reply pesan ini dengan \`${config.prefix}approve\`, \`${config.prefix}skip\`, atau \`${config.prefix}edit <teks baru>\`._`,
          ].join('\n');

          let sentMsg: WAMessage | undefined;
          const firstMedia = delivery.item?.media?.[0];
          if (firstMedia?.url && firstMedia.type === 'image' && /^https?:\/\//i.test(firstMedia.url)) {
            try {
              sentMsg = await localBaileys.sendBotMessage(
                chatJid,
                { image: { url: firstMedia.url }, caption },
                ctx.fromPoll ? undefined : msg,
                accountId
              );
            } catch {
              sentMsg = await reply(caption);
            }
          } else if (config.interactiveButtons) {
            sentMsg = await this.sendInteractiveCardWithFallback({
              accountId,
              chatJid,
              quoted: ctx.fromPoll ? undefined : msg,
              title: `Preview ${shortId}`,
              body: caption,
              buttons: [
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '✅ Approve & Kirim',
                    id: `${config.prefix}approve ${delivery.id.slice(0, 8)}`,
                  }),
                },
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '⏭️ Skip',
                    id: `${config.prefix}skip ${delivery.id.slice(0, 8)}`,
                  }),
                },
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '🔄 Retry',
                    id: `${config.prefix}retry ${delivery.id.slice(0, 8)}`,
                  }),
                },
              ],
              fallbackText: caption,
            });
          } else {
            sentMsg = await reply(caption);
          }

          this.registerReplyContext(sentMsg?.key?.id, delivery.id);

          if (config.interactiveButtons && firstMedia?.url && firstMedia.type === 'image') {
            await this.sendInteractiveCardWithFallback({
              accountId,
              chatJid,
              title: `Aksi Cepat ${shortId}`,
              body: `Pilih aksi untuk item \`${shortId}\`:`,
              buttons: [
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '✅ Approve & Kirim',
                    id: `${config.prefix}approve ${delivery.id.slice(0, 8)}`,
                  }),
                },
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '⏭️ Skip',
                    id: `${config.prefix}skip ${delivery.id.slice(0, 8)}`,
                  }),
                },
                {
                  name: 'quick_reply',
                  buttonParamsJson: JSON.stringify({
                    display_text: '🔄 Retry',
                    id: `${config.prefix}retry ${delivery.id.slice(0, 8)}`,
                  }),
                },
              ],
              fallbackText: `Ketik \`${config.prefix}approve ${shortId}\` atau \`${config.prefix}skip ${shortId}\`.`,
            });
          }
          break;
        }

        case 'approve':
        case 'skip':
        case 'retry': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const arg = args.trim();
          if (arg.toLowerCase() === 'all' && (cmdAlias === 'approve' || cmdAlias === 'retry')) {
            const targetStatus = cmdAlias === 'approve' ? 'DRAFT' : 'FAILED';
            const list = this.deps.repo.listDeliveries(30, targetStatus, workspaceId);
            if (list.length === 0) {
              await reply(`✨ Tidak ada item ${targetStatus} untuk diproses.`);
              break;
            }
            let affected = 0;
            for (const item of list) {
              const updated =
                cmdAlias === 'approve'
                  ? this.deps.repo.approveDraftDelivery(item.id)
                  : this.deps.repo.retryDelivery(item.id);
              if (updated) affected += 1;
            }
            hubEvents.publish('delivery.updated', { workspaceId, batch: true });
            await reply(
              `✅ *${affected}* item ${targetStatus} berhasil di-${cmdAlias === 'approve' ? 'approve' : 'retry'}!`
            );
            break;
          }

          const targetId = arg || this.resolveRepliedDeliveryId(msg);
          if (!targetId) {
            throw new Error(`Sebutkan ID atau reply pesan preview. Contoh: \`${config.prefix}${cmdAlias} ab12cd\``);
          }
          const delivery = this.resolveDeliveryByPrefix(targetId, workspaceId);
          if (!delivery) throw new Error(`Delivery \`${targetId}\` tidak ditemukan.`);

          if (cmdAlias === 'approve') {
            this.deps.repo.approveDraftDelivery(delivery.id);
            hubEvents.publish('delivery.updated', { id: delivery.id, status: 'PENDING' });
            await reply(`✅ Draft \`${delivery.id.slice(0, 6)}\` disetujui & masuk antrean kirim!`);
          } else if (cmdAlias === 'skip') {
            this.deps.repo.skipDelivery(delivery.id, 'Dilewati via WA Bot');
            hubEvents.publish('delivery.updated', { id: delivery.id, status: 'SKIPPED' });
            await reply(`⏭️ Item \`${delivery.id.slice(0, 6)}\` di-skip.`);
          } else {
            this.deps.repo.retryDelivery(delivery.id);
            hubEvents.publish('delivery.updated', { id: delivery.id, status: 'PENDING' });
            await reply(`🔄 Item \`${delivery.id.slice(0, 6)}\` dijadwalkan kirim ulang.`);
          }
          break;
        }

        case 'edit': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const repliedId = this.resolveRepliedDeliveryId(msg);
          let deliveryId = '';
          let newText = '';
          if (repliedId && args.trim()) {
            deliveryId = repliedId;
            newText = args.trim();
          } else {
            const m = args.match(/^(\S+)\s+([\s\S]+)$/);
            if (!m) {
              throw new Error(`Format: \`${config.prefix}edit <id> <teks baru>\` (atau reply pesan preview).`);
            }
            deliveryId = m[1];
            newText = m[2].trim();
          }
          const delivery = this.resolveDeliveryByPrefix(deliveryId, workspaceId);
          if (!delivery) throw new Error(`Delivery \`${deliveryId}\` tidak ditemukan.`);
          this.deps.repo.updateDraftText(delivery.id, newText);
          await reply(`✏️ Teks draft \`${delivery.id.slice(0, 6)}\` diperbarui.\nKetik \`${config.prefix}approve ${delivery.id.slice(0, 6)}\` untuk kirim.`);
          break;
        }

        case 'sources': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const list = this.deps.repo.listSources(workspaceId);
          if (list.length === 0) {
            await reply('Belum ada source di workspace ini.');
            break;
          }
          const lines = [`*📡 DAFTAR SOURCES (${list.length})*`, ''];
          list.slice(0, 15).forEach((s, i) => {
            lines.push(`${i + 1}. ${s.enabled ? '🟢' : '⚪'} *${s.name}* (\`${s.type}\`)`);
          });
          lines.push('', `_Ketik \`${config.prefix}sync <nama>\` atau \`${config.prefix}sync all\` untuk tarik post baru._`);
          await reply(lines.join('\n'));
          break;
        }

        case 'sync': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const query = args.trim().toLowerCase();
          const allSources = this.deps.repo.listSources(workspaceId).filter((s) => s.enabled);
          if (allSources.length === 0) throw new Error('Tidak ada source aktif.');

          const targets =
            !query || query === 'all'
              ? allSources
              : allSources.filter(
                  (s) => s.name.toLowerCase().includes(query) || s.id.toLowerCase().startsWith(query)
                );
          if (targets.length === 0) throw new Error(`Source "${args.trim()}" tidak ditemukan.`);

          let fetchedTotal = 0;
          let newTotal = 0;
          for (const src of targets.slice(0, 6)) {
            const res = await this.deps.poller.pollSource(src.id);
            fetchedTotal += res.fetchedCount;
            newTotal += res.newItemsCount;
          }
          await reply(
            `✅ Sinkronisasi *${targets.slice(0, 6).length} source* selesai.\n• Terbaca: *${fetchedTotal}* post · Baru: *${newTotal}* post.`
          );
          break;
        }

        case 'post': {
          if (!config.modules.relayControl) throw new Error('Modul Kendali RelayHub sedang nonaktif.');
          const captionText = args.trim();
          const mediaSource = this.findAttachedOrQuotedMedia(msg);
          if (!captionText && !mediaSource) {
            throw new Error(`Format: \`${config.prefix}post <teks>\` atau kirim/reply foto/video dengan caption \`${config.prefix}post <caption opsional>\`.`);
          }

          const allDests = this.deps.repo.listDestinations(workspaceId).filter((d) => d.enabled);
          const targetDests =
            config.postDestinationIds.length > 0
              ? allDests.filter((d) => config.postDestinationIds.includes(d.id))
              : allDests.filter((d) => d.type === 'whatsapp-channel' || d.type === 'whatsapp-group');
          if (targetDests.length === 0) {
            throw new Error(
              'Belum ada saluran tujuan aktif untuk `.post`. Atur tujuan di Settings → Bot WhatsApp.'
            );
          }

          let mediaUrl: string | undefined;
          let mediaType: 'image' | 'video' | undefined;
          if (mediaSource) {
            const buf = await localBaileys.downloadMediaBuffer(mediaSource.targetMsg, 24 * 1024 * 1024, accountId);
            const ext = mediaSource.kind === 'video' ? 'mp4' : 'jpg';
            const mime = mediaSource.kind === 'video' ? 'video/mp4' : 'image/jpeg';
            mediaUrl = `data:${mime};base64,${buf.toString('base64')}`;
            mediaType = mediaSource.kind;
            void ext;
          }

          const created = this.deps.repo.createScheduledPost({
            workspaceId,
            title: `WA Quick Post (${new Date().toLocaleTimeString('id-ID')})`,
            text: captionText || ' ',
            mediaUrl,
            mediaType,
            destinationIds: targetDests.map((d) => d.id),
            repeatEveryHours: 0,
            nextRunAt: new Date().toISOString(),
          });
          const res = await this.deps.scheduler.runBroadcast(created.id);
          await reply(
            res.errors.length === 0
              ? `✅ Terkirim ke *${res.sentCount}* saluran tujuan (${targetDests.map((d) => d.name).join(', ')}).`
              : `⚠️ Terkirim ke *${res.sentCount}* saluran, gagal *${res.errors.length}*:\n${res.errors.slice(0, 3).join('\n')}`
          );
          break;
        }

        case 'dl': {
          if (!config.modules.downloader) throw new Error('Modul Downloader sedang nonaktif.');
          const quotedText = extractQuotedContext(msg).quotedMessage
            ? extractMessageText({ message: extractQuotedContext(msg).quotedMessage } as WAMessage)
            : '';
          const found = extractSupportedMediaUrl(args || quotedText);
          if (!found) {
            throw new Error(
              `Masukkan link TikTok, X/Twitter, Instagram, atau YouTube.\nContoh: \`${config.prefix}dl https://vt.tiktok.com/...\``
            );
          }

          const downloaded = await withMediaJobSlot(() =>
            downloadSocialMedia(found.url, found.platform, this.deps.dataDir)
          );
          if (downloaded.kind === 'video') {
            await localBaileys.sendBotMessage(
              chatJid,
              {
                video: downloaded.buffer,
                mimetype: 'video/mp4',
                caption: downloaded.caption,
              },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
          } else {
            for (let i = 0; i < downloaded.buffers.length; i += 1) {
              await localBaileys.sendBotMessage(
                chatJid,
                {
                  image: downloaded.buffers[i],
                  caption: i === 0 ? downloaded.caption : undefined,
                },
                i === 0 && !ctx.fromPoll ? msg : undefined,
                accountId
              );
            }
          }
          break;
        }

        case 'mp3': {
          if (!config.modules.downloader) throw new Error('Modul Downloader sedang nonaktif.');
          const mediaSource = this.findAttachedOrQuotedMedia(msg);
          if (mediaSource && mediaSource.kind === 'video') {
            const mp3 = await withMediaJobSlot(async () => {
              const videoBuf = await localBaileys.downloadMediaBuffer(
                mediaSource.targetMsg,
                24 * 1024 * 1024,
                accountId
              );
              return extractMp3FromBuffer(videoBuf);
            });
            await localBaileys.sendBotMessage(
              chatJid,
              { audio: mp3, mimetype: 'audio/mpeg', ptt: false },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
            break;
          }

          const found = extractSupportedMediaUrl(args);
          if (!found) {
            throw new Error(
              `Kirim link video atau *reply video* dengan \`${config.prefix}mp3\`.`
            );
          }
          const audio = await withMediaJobSlot(() =>
            downloadSocialAudioMp3(found.url, found.platform, this.deps.dataDir)
          );
          await localBaileys.sendBotMessage(
            chatJid,
            { audio: audio.buffer, mimetype: 'audio/mpeg', ptt: false },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'sticker': {
          if (!config.modules.stickers) throw new Error('Modul Stiker sedang nonaktif.');
          const mediaSource = this.findAttachedOrQuotedMedia(msg);
          if (!mediaSource) {
            throw new Error(
              `Kirim atau *reply* foto/video pendek (≤ 8 dtk) dengan \`${config.prefix}s\`.\nCustom pack: \`${config.prefix}s NamaPack | NamaAuthor\``
            );
          }
          const [customPack, customAuthor] = args.includes('|')
            ? args.split('|').map((s) => s.trim())
            : [args.trim(), ''];
          const packName = customPack || config.stickerPackName || 'RelayHub';
          const author = customAuthor || config.stickerAuthor || 'mocasus';

          const stickerBuf = await withMediaJobSlot(async () => {
            const rawBuf = await localBaileys.downloadMediaBuffer(
              mediaSource.targetMsg,
              mediaSource.kind === 'video' ? 12 * 1024 * 1024 : 10 * 1024 * 1024,
              accountId
            );
            return mediaSource.kind === 'video'
              ? videoToAnimatedStickerWebp(rawBuf, packName, author)
              : imageToStickerWebp(rawBuf, packName, author);
          });

          await localBaileys.sendBotMessage(
            chatJid,
            { sticker: stickerBuf },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'toimg': {
          if (!config.modules.stickers) throw new Error('Modul Stiker sedang nonaktif.');
          const quoted = extractQuotedContext(msg);
          if (!quoted.quotedMessage?.stickerMessage || !quoted.stanzaId) {
            throw new Error(`*Reply* sebuah stiker dengan \`${config.prefix}toimg\`.`);
          }
          const targetMsg = buildQuotedWAMessage(msg, quoted.quotedMessage, quoted.stanzaId);
          const png = await withMediaJobSlot(async () => {
            const raw = await localBaileys.downloadMediaBuffer(targetMsg, 5 * 1024 * 1024, accountId);
            return stickerToPngBuffer(raw);
          });
          await localBaileys.sendBotMessage(
            chatJid,
            { image: png, caption: '🖼️ Stiker berhasil diubah ke gambar PNG.' },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'brat': {
          if (!config.modules.stickers) throw new Error('Modul Stiker sedang nonaktif.');
          if (!args.trim()) {
            throw new Error(`Masukkan teks stiker. Contoh: \`${config.prefix}brat santai dulu ngab\``);
          }
          const stickerBuf = await withMediaJobSlot(() =>
            renderBratSticker(args.trim(), config.stickerPackName, config.stickerAuthor)
          );
          await localBaileys.sendBotMessage(
            chatJid,
            { sticker: stickerBuf },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'qc': {
          if (!config.modules.stickers) throw new Error('Modul Stiker sedang nonaktif.');
          const quoted = extractQuotedContext(msg);
          const quotedText =
            quoted.quotedMessage?.conversation ||
            quoted.quotedMessage?.extendedTextMessage?.text ||
            quoted.quotedMessage?.imageMessage?.caption ||
            quoted.quotedMessage?.videoMessage?.caption ||
            '';
          const textToRender = args.trim() || quotedText.trim();
          if (!textToRender) {
            throw new Error(`Ketik \`${config.prefix}qc <teks>\` atau *reply* pesan teks dengan \`${config.prefix}qc\`.`);
          }
          const senderLabel =
            quoted.quotedParticipant
              ? localBaileys.getCachedContact(quoted.quotedParticipant, accountId, this.deps.dataDir)?.name ||
                localBaileys.getCachedContact(quoted.quotedParticipant, accountId, this.deps.dataDir)?.notify ||
                quoted.quotedParticipant.split('@')[0]
              : msg.pushName || ctx.chatName || 'User';
          const stickerBuf = await withMediaJobSlot(() =>
            renderQuoteChatSticker({
              senderName: senderLabel,
              text: textToRender,
              packName: config.stickerPackName,
              author: config.stickerAuthor,
            })
          );
          await localBaileys.sendBotMessage(
            chatJid,
            { sticker: stickerBuf },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'smeme': {
          if (!config.modules.stickers) throw new Error('Modul Stiker sedang nonaktif.');
          const ownMsg = unwrapMessageContent(msg.message);
          const quoted = extractQuotedContext(msg);
          let targetMsg: WAMessage | null = null;
          if (ownMsg?.imageMessage) {
            targetMsg = msg;
          } else if (quoted.quotedMessage && quoted.stanzaId && (quoted.quotedMessage.imageMessage || quoted.quotedMessage.stickerMessage)) {
            targetMsg = buildQuotedWAMessage(msg, quoted.quotedMessage, quoted.stanzaId);
          }
          if (!targetMsg) {
            throw new Error(`Kirim atau *reply* foto/stiker dengan \`${config.prefix}smeme ATAS | BAWAH\`.`);
          }
          const [topRaw, bottomRaw] = args.includes('|') ? args.split('|') : ['', args];
          const stickerBuf = await withMediaJobSlot(async () => {
            const rawBuf = await localBaileys.downloadMediaBuffer(targetMsg!, 15 * 1024 * 1024, accountId);
            return renderStickerMeme(rawBuf, topRaw ?? '', bottomRaw ?? '', config.stickerPackName, config.stickerAuthor);
          });
          await localBaileys.sendBotMessage(
            chatJid,
            { sticker: stickerBuf },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'swm': {
          if (!config.modules.stickers) throw new Error('Modul Stiker sedang nonaktif.');
          const quoted = extractQuotedContext(msg);
          if (!quoted.quotedMessage?.stickerMessage || !quoted.stanzaId) {
            throw new Error(`*Reply* sebuah stiker dengan \`${config.prefix}swm NamaPack | NamaAuthor\`.`);
          }
          const [packRaw, authorRaw] = args.split('|').map((s) => s.trim());
          const packName = packRaw || config.stickerPackName;
          const authorName = authorRaw || config.stickerAuthor;
          const targetMsg = buildQuotedWAMessage(msg, quoted.quotedMessage, quoted.stanzaId);
          const stamped = await withMediaJobSlot(async () => {
            const rawBuf = await localBaileys.downloadMediaBuffer(targetMsg, 5 * 1024 * 1024, accountId);
            return injectWhatsAppStickerExif(rawBuf, packName, authorName);
          });
          await localBaileys.sendBotMessage(
            chatJid,
            { sticker: stamped },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'hd': {
          if (!config.modules.stickers) throw new Error('Modul Media sedang nonaktif.');
          const mediaSource = this.findAttachedOrQuotedMedia(msg);
          if (!mediaSource || mediaSource.kind !== 'image') {
            throw new Error(`Kirim atau *reply* foto dengan \`${config.prefix}hd\` untuk memperjelas gambar.`);
          }
          const enhanced = await withMediaJobSlot(async () => {
            const rawBuf = await localBaileys.downloadMediaBuffer(mediaSource.targetMsg, 15 * 1024 * 1024, accountId);
            return enhancePhotoHd(rawBuf);
          });
          await localBaileys.sendBotMessage(
            chatJid,
            {
              image: enhanced.buffer,
              caption: `✨ *Auto-HD Selesai*\nResolusi: \`${enhanced.before.width}×${enhanced.before.height}\` → \`${enhanced.after.width}×${enhanced.after.height}\``,
            },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'kompres': {
          if (!config.modules.stickers) throw new Error('Modul Media sedang nonaktif.');
          const mediaSource = this.findAttachedOrQuotedMedia(msg);
          if (!mediaSource) {
            throw new Error(`Kirim atau *reply* foto/video dengan \`${config.prefix}kompres\`.`);
          }
          const result = await withMediaJobSlot(async () => {
            const rawBuf = await localBaileys.downloadMediaBuffer(mediaSource.targetMsg, 25 * 1024 * 1024, accountId);
            return mediaSource.kind === 'video' ? compressVideoBuffer(rawBuf) : compressImageBuffer(rawBuf);
          });
          const beforeKb = Math.max(1, Math.round(result.beforeBytes / 1024));
          const afterKb = Math.max(1, Math.round(result.afterBytes / 1024));
          const savedPct = Math.max(0, Math.round(((result.beforeBytes - result.afterBytes) / Math.max(1, result.beforeBytes)) * 100));
          const cap = `🗜️ *Kompres Selesai*\nUkuran: \`${beforeKb} KB\` → \`${afterKb} KB\` (*-${savedPct}%*)`;
          if (mediaSource.kind === 'video') {
            await localBaileys.sendBotMessage(
              chatJid,
              { video: result.buffer, mimetype: 'video/mp4', caption: cap },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
          } else {
            await localBaileys.sendBotMessage(
              chatJid,
              { image: result.buffer, caption: cap },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
          }
          break;
        }

        case 'tovn': {
          if (!config.modules.stickers) throw new Error('Modul Media sedang nonaktif.');
          const ownMsg = unwrapMessageContent(msg.message);
          const quoted = extractQuotedContext(msg);
          let targetMsg: WAMessage | null = null;
          if (ownMsg?.audioMessage || ownMsg?.videoMessage) {
            targetMsg = msg;
          } else if (quoted.quotedMessage && quoted.stanzaId && (quoted.quotedMessage.audioMessage || quoted.quotedMessage.videoMessage)) {
            targetMsg = buildQuotedWAMessage(msg, quoted.quotedMessage, quoted.stanzaId);
          }
          if (!targetMsg) {
            throw new Error(`*Reply* pesan audio atau video dengan \`${config.prefix}tovn\` untuk dijadikan Voice Note.`);
          }
          const oggBuf = await withMediaJobSlot(async () => {
            const rawBuf = await localBaileys.downloadMediaBuffer(targetMsg!, 20 * 1024 * 1024, accountId);
            return audioToVoiceNoteOgg(rawBuf);
          });
          await localBaileys.sendBotMessage(
            chatJid,
            { audio: oggBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'rvo': {
          const quoted = extractQuotedContext(msg);
          if (!quoted.quotedMessage || !quoted.stanzaId) {
            throw new Error(`*Reply* pesan foto/video/audio sekali-lihat (view-once) dengan \`${config.prefix}rvo\`.`);
          }
          const qm = quoted.quotedMessage;
          const targetMsg = buildQuotedWAMessage(msg, qm, quoted.stanzaId);
          if (qm.imageMessage) {
            const buf = await localBaileys.downloadMediaBuffer(targetMsg, 20 * 1024 * 1024, accountId);
            await localBaileys.sendBotMessage(
              chatJid,
              { image: buf, caption: qm.imageMessage.caption || '👁️ Media view-once berhasil dibuka.' },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
          } else if (qm.videoMessage) {
            const buf = await localBaileys.downloadMediaBuffer(targetMsg, 25 * 1024 * 1024, accountId);
            await localBaileys.sendBotMessage(
              chatJid,
              { video: buf, mimetype: 'video/mp4', caption: qm.videoMessage.caption || '👁️ Video view-once berhasil dibuka.' },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
          } else if (qm.audioMessage) {
            const buf = await localBaileys.downloadMediaBuffer(targetMsg, 15 * 1024 * 1024, accountId);
            await localBaileys.sendBotMessage(
              chatJid,
              { audio: buf, mimetype: qm.audioMessage.mimetype || 'audio/ogg; codecs=opus', ptt: Boolean(qm.audioMessage.ptt) },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
          } else {
            throw new Error('Pesan yang di-reply tidak berisi foto, video, atau audio.');
          }
          break;
        }

        case 'tr': {
          const quoted = extractQuotedContext(msg);
          const quotedText =
            quoted.quotedMessage?.conversation ||
            quoted.quotedMessage?.extendedTextMessage?.text ||
            quoted.quotedMessage?.imageMessage?.caption ||
            quoted.quotedMessage?.videoMessage?.caption ||
            '';
          const parsed = parseTranslateInput(args, quotedText);
          const tr = await translateText(parsed.text, parsed.targetLang);
          await reply(
            [
              `*🌐 Terjemahan* (\`${tr.sourceLang.toUpperCase()} → ${tr.targetLang.toUpperCase()}\`)`,
              '',
              tr.translated,
            ].join('\n')
          );
          break;
        }

        case 'cuaca': {
          const report = await fetchWeather(args);
          const fcLines = report.forecast.map(
            (d) => `• \`${d.date}\` · ${d.condition} · ${d.minC}°–${d.maxC}°C`
          );
          await reply(
            [
              `*🌤️ Cuaca — ${report.city}${report.country ? `, ${report.country}` : ''}*`,
              '',
              `• Kondisi : *${report.condition}*`,
              `• Suhu : *${report.tempC}°C* (terasa ${report.feelsLikeC}°C)`,
              `• Kelembapan : *${report.humidity}%* · Angin : *${report.windKmh} km/j*`,
              ...(fcLines.length > 0 ? ['', `*Prakiraan 3 Hari*`, ...fcLines] : []),
            ].join('\n')
          );
          break;
        }

        case 'gempa': {
          const g = await fetchBmkgLatestQuake();
          const caption = [
            `*🌋 Info Gempa Terkini (BMKG)*`,
            '',
            `• Waktu : *${g.tanggal}* · \`${g.jam}\``,
            `• Magnitudo : *M ${g.magnitude}* · Kedalaman : *${g.kedalaman}*`,
            `• Lokasi : ${g.wilayah}`,
            `• Koordinat : \`${g.coordinates}\``,
            `• Potensi : *${g.potensi}*`,
            ...(g.dirasakan && g.dirasakan !== '-' ? [`• Dirasakan : ${g.dirasakan}`] : []),
          ].join('\n');
          if (g.shakemapUrl) {
            try {
              const res = await fetch(g.shakemapUrl, { signal: AbortSignal.timeout(8_000) });
              if (res.ok) {
                const imgBuf = Buffer.from(await res.arrayBuffer());
                await localBaileys.sendBotMessage(
                  chatJid,
                  { image: imgBuf, caption },
                  ctx.fromPoll ? undefined : msg,
                  accountId
                );
                break;
              }
            } catch {
              // fallback to text only
            }
          }
          await reply(caption);
          break;
        }

        case 'kurs': {
          const parts = args.trim().split(/\s+/).filter(Boolean);
          if (parts.length < 2) {
            throw new Error(`Format: \`${config.prefix}kurs <jumlah> <DARI> <KE>\`\nContoh: \`${config.prefix}kurs 100 USD IDR\` atau \`${config.prefix}kurs USD IDR\``);
          }
          let amount = 1;
          let from = '';
          let to = 'IDR';
          if (parts.length === 2) {
            if (/^\d/.test(parts[0])) {
              amount = Number(parts[0].replace(/,/g, '.'));
              from = parts[1];
              to = 'IDR';
            } else {
              amount = 1;
              from = parts[0];
              to = parts[1];
            }
          } else {
            amount = Number(parts[0].replace(/,/g, '.'));
            from = parts[1];
            to = parts[2];
          }
          const conv = await convertCurrency(amount, from, to);
          const fmt = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);
          await reply(
            [
              `*💱 Konversi Mata Uang*`,
              '',
              `*${fmt(conv.amount)} ${conv.from}* = *${fmt(conv.converted)} ${conv.to}*`,
              `_Kurs: 1 ${conv.from} = ${fmt(conv.rate)} ${conv.to}_`,
            ].join('\n')
          );
          break;
        }

        case 'wiki': {
          const w = await fetchWikipediaSummary(args);
          await reply(
            [
              `*📚 ${w.title}* (${w.lang.toUpperCase()})`,
              ...(w.description ? [`_${w.description}_`] : []),
              '',
              w.extract.slice(0, 1400),
              '',
              `🔗 ${w.url}`,
            ].join('\n')
          );
          break;
        }

        case 'cari': {
          const quoted = extractQuotedContext(msg);
          const fallbackText =
            quoted.quotedMessage?.conversation || quoted.quotedMessage?.extendedTextMessage?.text || '';
          const query = args.trim() || fallbackText.trim();
          const hits = await searchWeb(query, 5);
          const lines = [`*🔍 Hasil Pencarian:* _${query}_`, ''];
          hits.forEach((h, idx) => {
            lines.push(`*${idx + 1}. ${h.title}*`);
            if (h.snippet) lines.push(`_${h.snippet}_`);
            lines.push(`🔗 ${h.url}`);
            lines.push('');
          });
          await reply(lines.join('\n').trim());
          break;
        }

        case 'dm': {
          const argTrim = args.trim();
          const isNumericIdx = /^\d{1,2}$/.test(argTrim);
          const isDirectConvId = /^\d{5,25}[-:]\d{5,25}$/.test(argTrim) || /^g[A-Za-z0-9_-]{6,}$/.test(argTrim);
          if (isNumericIdx || isDirectConvId) {
            let chosen: { conversationId: string; title: string; handle: string | null } | undefined;
            let idxDisplay = '';
            if (isNumericIdx) {
              const idx = Number(argTrim) - 1;
              idxDisplay = String(idx + 1);
              const cached = this.xDmInboxCache.get(workspaceId);
              let list = cached && cached.expiresAt > Date.now() ? cached.items : null;
              if (!list) {
                const inbox = await fetchXDmInbox(this.deps.repo, workspaceId);
                if (!inbox.configured) {
                  throw new Error(inbox.error || 'Cookie X belum diatur di Settings → Koneksi X.');
                }
                list = inbox.conversations.slice(0, 12).map((c) => ({
                  conversationId: c.conversationId,
                  title: c.title,
                  handle: c.handle,
                }));
                this.xDmInboxCache.set(workspaceId, { expiresAt: Date.now() + 30 * 60_000, items: list });
              }
              chosen = list[idx];
              if (!chosen) {
                throw new Error(`DM X #${idx + 1} tidak ditemukan. Ketik \`${config.prefix}dm\` untuk daftar terbaru.`);
              }
            } else {
              const convId = argTrim.replace(':', '-');
              const cached = this.xDmInboxCache.get(workspaceId)?.items ?? [];
              const found = cached.find((c) => c.conversationId === convId);
              chosen = found ?? { conversationId: convId, title: convId, handle: null };
            }
            const thread = await fetchXDmConversation(this.deps.repo, chosen.conversationId, workspaceId);
            if (thread.lastMessageId) {
              void markXDmConversationRead(this.deps.repo, chosen.conversationId, thread.lastMessageId, workspaceId);
            }
            if (!chosen.handle && thread.participants.length > 0) {
              const peer = thread.participants.find((pt) => pt.id !== thread.selfUserId) ?? thread.participants[0];
              if (peer) {
                chosen = { conversationId: chosen.conversationId, title: peer.name, handle: peer.screenName };
              }
            }
            const recent = thread.messages.slice(-7);
            const xchatBadge = thread.xchatEncrypted
              ? thread.xchatUnlocked
                ? ' · 🔓 XChat'
                : ' · 🔐 XChat Terkunci'
              : '';
            const heading = `*✉️ DM X — ${chosen.title}${chosen.handle ? ` (@${chosen.handle})` : ''}*${xchatBadge}`;
            if (recent.length === 0) {
              const hint = thread.xchatEncrypted && !thread.xchatUnlocked
                ? `\n\n🔐 _Chat ini terenkripsi XChat. Buka dengan \`${config.prefix}xchat pin <PIN>\` di chat pribadi/Saved Messages._`
                : '';
              await reply(`${heading}\n\n_Belum ada pesan teks di percakapan ini._${hint}`);
              break;
            }
            const lines = [heading, ''];
            for (const m of recent) {
              const who = m.isMine ? 'Anda' : m.senderName;
              const t = new Date(m.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
              lines.push(`${m.isMine ? '↩️' : '💬'} *${who}* (\`${t}\`):`);
              lines.push(`   ${m.text.slice(0, 320)}`);
            }
            if (thread.xchatEncrypted && !thread.xchatUnlocked) {
              lines.push('');
              lines.push(`🔐 _Pesan XChat terbaru terenkripsi — ketik \`${config.prefix}xchat pin <PIN>\` di DM bot untuk membuka._`);
            }
            lines.push('');
            lines.push(
              `↩️ _Reply pesan ini langsung untuk membalas, atau ketik \`${config.prefix}balas ${idxDisplay || (chosen.handle ? `@${chosen.handle}` : '1')} <pesan>\`_`
            );
            const sentThread = await reply(lines.join('\n'));
            if (sentThread?.key?.id) {
              this.saveXDmReplyBinding({
                waMessageId: sentThread.key.id,
                conversationId: chosen.conversationId,
                title: chosen.title,
                handle: chosen.handle,
                lastMessageId: thread.lastMessageId,
              });
            }
            break;
          }

          const inbox = await fetchXDmInbox(this.deps.repo, workspaceId);
          if (!inbox.configured) {
            throw new Error(inbox.error || 'Cookie X belum diatur di Settings → Koneksi X.');
          }
          const top = inbox.conversations.slice(0, 10);
          this.xDmInboxCache.set(workspaceId, {
            expiresAt: Date.now() + 30 * 60_000,
            items: top.map((c) => ({
              conversationId: c.conversationId,
              title: c.title,
              handle: c.handle,
            })),
          });
          if (top.length === 0) {
            await reply(
              `✉️ *Inbox DM X${inbox.selfHandle ? ` (@${inbox.selfHandle})` : ''} masih kosong.*\nKirim DM baru: \`${config.prefix}balas @username Halo!\``
            );
            break;
          }
          const shown = top.slice(0, 8);
          const lines = [
            `*✉️ Inbox DM X${inbox.selfHandle ? ` (@${inbox.selfHandle})` : ''}* (${shown.length})`,
            '',
          ];
          shown.forEach((c, idx) => {
            const handleTag = c.handle ? ` (\`@${c.handle}\`)` : c.type === 'GROUP_DM' ? ' _(Grup)_' : '';
            const unread = c.unread ? ' · 🔴 *Baru*' : '';
            const dir = c.lastDirection === 'out' ? '↩️ ' : '';
            const preview = c.lastMessage.replace(/\s+/g, ' ').slice(0, 72);
            lines.push(`*${idx + 1}.* *${c.title}*${handleTag}${unread}`);
            lines.push(`   ${dir}_${preview}${c.lastMessage.length > 72 ? '…' : ''}_`);
          });
          lines.push('');
          lines.push(
            `_Baca chat: \`${config.prefix}dm 1\` · Balas: \`${config.prefix}balas 1 <pesan>\` atau \`${config.prefix}balas @username <pesan>\`_`
          );
          await reply(lines.join('\n'));
          break;
        }

        case 'balas': {
          const trimmed = args.trim();
          const firstSpace = trimmed.indexOf(' ');
          if (firstSpace < 1) {
            throw new Error(
              `Format balas DM X: \`${config.prefix}balas <no_dm | @username> <pesan>\`\nContoh: \`${config.prefix}balas 1 Halo kak, siap!\` atau \`${config.prefix}balas @elonmusk Halo!\``
            );
          }
          const targetToken = trimmed.slice(0, firstSpace).trim();
          const messageBody = trimmed.slice(firstSpace + 1).trim();
          if (!messageBody) {
            throw new Error('Pesan balasan DM X tidak boleh kosong.');
          }

          let conversationId: string | undefined;
          let recipientHandle: string | undefined;
          let targetDisplay = targetToken;

          if (/^\d{1,2}$/.test(targetToken)) {
            const idx = Number(targetToken) - 1;
            const cached = this.xDmInboxCache.get(workspaceId);
            let list = cached && cached.expiresAt > Date.now() ? cached.items : null;
            if (!list) {
              const inbox = await fetchXDmInbox(this.deps.repo, workspaceId);
              if (!inbox.configured) {
                throw new Error(inbox.error || 'Cookie X belum diatur di Settings → Koneksi X.');
              }
              list = inbox.conversations.slice(0, 12).map((c) => ({
                conversationId: c.conversationId,
                title: c.title,
                handle: c.handle,
              }));
              this.xDmInboxCache.set(workspaceId, { expiresAt: Date.now() + 30 * 60_000, items: list });
            }
            const chosen = list[idx];
            if (!chosen) {
              throw new Error(`DM X #${idx + 1} tidak ditemukan. Cek daftar dulu pakai \`${config.prefix}dm\`.`);
            }
            conversationId = chosen.conversationId;
            targetDisplay = chosen.handle ? `${chosen.title} (@${chosen.handle})` : chosen.title;
          } else {
            recipientHandle = targetToken.replace(/^@+/, '');
            targetDisplay = `@${recipientHandle}`;
          }

          const sent = await sendXDmReply(this.deps.repo, {
            conversationId,
            recipientHandle,
            text: messageBody,
            workspaceId,
          });
          await reply(`✅ *DM X terkirim* ke *${targetDisplay || sent.recipientLabel}*:\n_${messageBody}_`);
          break;
        }

        case 'wadm': {
          const chats = this.deps.repo.listWaInboxChats({ type: 'dm', limit: 8 });
          if (chats.length === 0) {
            await reply(
              `💬 *Inbox DM WA masih kosong.*\nKirim DM WA baru: \`${config.prefix}wabalas 08123456789 Halo!\``
            );
            break;
          }
          const lines = [`*💬 Inbox DM WhatsApp (${chats.length})*`, ''];
          chats.forEach((c, idx) => {
            const phoneLabel = c.senderPhone ? `+${c.senderPhone}` : c.chatJid.split('@')[0];
            const unread = c.unreadCount > 0 ? ` · 🔴 *${c.unreadCount} baru*` : '';
            const dir = c.lastDirection === 'out' ? '↩️ ' : '';
            const preview = c.lastMessage.replace(/\s+/g, ' ').slice(0, 72);
            lines.push(`*${idx + 1}.* *${c.senderName}* (\`${phoneLabel}\`)${unread}`);
            lines.push(`   ${dir}_${preview}${c.lastMessage.length > 72 ? '…' : ''}_`);
          });
          lines.push('');
          lines.push(`_Balas WA: \`${config.prefix}wabalas 1 <pesan>\` atau \`${config.prefix}wabalas 08xxx <pesan>\`_`);
          await reply(lines.join('\n'));
          break;
        }

        case 'wabalas': {
          const trimmed = args.trim();
          const firstSpace = trimmed.indexOf(' ');
          if (firstSpace < 1) {
            throw new Error(
              `Format: \`${config.prefix}wabalas <no_inbox | nomor_hp> <pesan>\`\nContoh: \`${config.prefix}wabalas 1 Halo!\``
            );
          }
          const targetToken = trimmed.slice(0, firstSpace).trim();
          const messageBody = trimmed.slice(firstSpace + 1).trim();
          if (!messageBody) throw new Error('Pesan balasan tidak boleh kosong.');

          let targetJid = '';
          let targetName = targetToken;
          let targetPhone: string | null = null;
          let targetAccountId = accountId;

          if (/^\d{1,2}$/.test(targetToken)) {
            const idx = Number(targetToken) - 1;
            const chats = this.deps.repo.listWaInboxChats({ type: 'dm', limit: 12 });
            const chosen = chats[idx];
            if (!chosen) throw new Error(`Inbox WA #${idx + 1} tidak ditemukan. Cek dengan \`${config.prefix}wadm\`.`);
            targetJid = chosen.chatJid;
            targetName = chosen.senderName;
            targetPhone = chosen.senderPhone;
            targetAccountId = chosen.accountId || accountId;
          } else {
            const normalized = normalizeBotPhone(targetToken);
            if (!normalized || normalized.length < 8) {
              throw new Error('Nomor tujuan tidak valid.');
            }
            targetJid = `${normalized}@s.whatsapp.net`;
            targetPhone = normalized;
            targetName = `+${normalized}`;
          }

          const sent = await localBaileys.sendBotMessage(targetJid, { text: messageBody }, undefined, targetAccountId);
          this.deps.repo.markWaInboxChatRead(targetJid);
          this.deps.repo.recordWaInboxMessage({
            id: sent?.key?.id ?? undefined,
            accountId: targetAccountId,
            chatJid: targetJid,
            chatType: targetJid.endsWith('@g.us') ? 'group' : 'dm',
            senderPhone: targetPhone,
            senderName: targetName,
            direction: 'out',
            body: messageBody,
            isRead: true,
          });
          hubEvents.publish('wa_inbox.updated', { accountId: targetAccountId, chatJid: targetJid, direction: 'out' });
          await reply(`✅ Balasan WA terkirim ke *${targetName}*:\n_${messageBody}_`);
          break;
        }

        case 'xbridge': {
          const rawSub = args.trim();
          const parts = rawSub ? rawSub.split(/\s+/) : [];
          const sub = (parts[0] || '').toLowerCase();
          const rest = parts.slice(1).join(' ').trim();
          const p = config.prefix;
          const current = getXDmBridgeConfig(this.deps.repo);

          if (!sub || sub === 'status') {
            const xchat = await getXDmXChatStatus(this.deps.repo, workspaceId).catch(() => null);
            const recipients = this.getEffectiveXDmBridgeRecipients();
            const bindingsCount = this.loadXDmReplyBindings().length;
            const body = [
              `• *Status* : ${current.enabled ? '🟢 Aktif (Real-time)' : '🔴 Nonaktif'}`,
              `• *XChat E2EE* : ${xchat?.unlocked ? '🔓 Terbuka' : xchat?.selfHasXChatKeys ? '🔐 Terkunci (butuh PIN)' : 'Standar'}`,
              `• *Penerima WA* : ${recipients.length > 0 ? recipients.map((r) => `\`+${r}\``).join(', ') : '(belum ada)'}`,
              `• *Permintaan DM* : ${current.includeRequests ? 'Ya' : 'Tidak'} · *Grup X* : ${current.includeGroups ? 'Ya' : 'Tidak'}`,
              `• *Teruskan Foto* : ${current.forwardMedia ? 'Ya' : 'Tidak'} · *Auto-Read* : ${current.autoMarkReadOnReply ? 'Ya' : 'Tidak'}`,
              `• *Jam Tenang (DND)* : ${current.quietHoursEnabled ? `🌙 ${String(current.quietStartHour).padStart(2, '0')}:00–${String(current.quietEndHour).padStart(2, '0')}:00` : 'Off'}`,
              `• *Di-mute* : ${current.mutedHandles.length > 0 ? current.mutedHandles.map((h) => `\`@${h}\``).join(', ') : 'Tidak ada'}`,
              `• *Thread Reply Aktif* : ${bindingsCount} notif siap direct-reply`,
              '',
              `_Perintah: \`${p}xbridge on|off\`, \`${p}xbridge mute @user\`, \`${p}xbridge dnd 23-07\`, \`${p}xbridge test\`, \`${p}xchat pin <PIN>\`_`,
            ].join('\n');

            if (config.interactiveButtons) {
              await localBaileys.sendInteractiveButtons(
                chatJid,
                {
                  title: '⚡ X DM → WhatsApp Bridge',
                  body,
                  footer: 'RelayHub Bridge · Reply langsung kartu notif untuk membalas DM X',
                  buttons: [
                    {
                      name: 'quick_reply',
                      buttonParamsJson: JSON.stringify({
                        display_text: current.enabled ? '🔴 Matikan Bridge' : '🟢 Aktifkan Bridge',
                        id: `${p}xbridge ${current.enabled ? 'off' : 'on'}`,
                      }),
                    },
                    {
                      name: 'quick_reply',
                      buttonParamsJson: JSON.stringify({
                        display_text: '🧪 Tes Notif',
                        id: `${p}xbridge test`,
                      }),
                    },
                    {
                      name: 'quick_reply',
                      buttonParamsJson: JSON.stringify({
                        display_text: current.includeRequests ? '📩 Hide Requests' : '📩 Show Requests',
                        id: `${p}xbridge requests ${current.includeRequests ? 'off' : 'on'}`,
                      }),
                    },
                  ],
                },
                ctx.fromPoll ? undefined : msg,
                accountId
              );
            } else {
              await reply(`*⚡ X DM → WhatsApp Bridge*\n\n${body}`);
            }
            break;
          }

          if (sub === 'on' || sub === 'aktif' || sub === 'enable') {
            saveXDmBridgeConfig(this.deps.repo, { enabled: true });
            await reply(`🟢 *X DM → WA Bridge AKTIF!*\nSetiap DM X masuk akan otomatis diteruskan ke WA Owner & bisa langsung dibalas dengan *Reply*.`);
            break;
          }
          if (sub === 'off' || sub === 'mati' || sub === 'disable') {
            saveXDmBridgeConfig(this.deps.repo, { enabled: false });
            await reply(`🔴 *X DM → WA Bridge DIMATIKAN.*`);
            break;
          }
          if (sub === 'requests' || sub === 'req' || sub === 'permintaan') {
            const val = /^(on|1|ya|true|aktif)$/i.test(rest)
              ? true
              : /^(off|0|tidak|false|mati)$/i.test(rest)
                ? false
                : !current.includeRequests;
            saveXDmBridgeConfig(this.deps.repo, { includeRequests: val });
            await reply(`📩 Notifikasi *Permintaan DM (Message Requests)* sekarang *${val ? 'AKTIF' : 'NONAKTIF'}*.`);
            break;
          }
          if (sub === 'groups' || sub === 'grup') {
            const val = /^(on|1|ya|true|aktif)$/i.test(rest)
              ? true
              : /^(off|0|tidak|false|mati)$/i.test(rest)
                ? false
                : !current.includeGroups;
            saveXDmBridgeConfig(this.deps.repo, { includeGroups: val });
            await reply(`👥 Notifikasi *Grup DM X* sekarang *${val ? 'AKTIF' : 'NONAKTIF'}*.`);
            break;
          }
          if (sub === 'media' || sub === 'foto') {
            const val = /^(on|1|ya|true|aktif)$/i.test(rest)
              ? true
              : /^(off|0|tidak|false|mati)$/i.test(rest)
                ? false
                : !current.forwardMedia;
            saveXDmBridgeConfig(this.deps.repo, { forwardMedia: val });
            await reply(`🖼️ Teruskan foto DM X ke WA sekarang *${val ? 'AKTIF' : 'NONAKTIF'}*.`);
            break;
          }
          if (sub === 'mute') {
            const handle = rest.replace(/^@+/, '').toLowerCase();
            if (!handle) throw new Error(`Contoh: \`${p}xbridge mute @username\``);
            const next = [...new Set([...current.mutedHandles, handle])];
            saveXDmBridgeConfig(this.deps.repo, { mutedHandles: next });
            await reply(`🔕 \`@${handle}\` berhasil di-mute dari notifikasi Bridge DM X.\nUnmute: \`${p}xbridge unmute @${handle}\``);
            break;
          }
          if (sub === 'unmute') {
            const handle = rest.replace(/^@+/, '').toLowerCase();
            if (!handle) throw new Error(`Contoh: \`${p}xbridge unmute @username\``);
            const next = current.mutedHandles.filter((h) => h !== handle);
            saveXDmBridgeConfig(this.deps.repo, { mutedHandles: next });
            await reply(`🔔 \`@${handle}\` sudah di-unmute dan notifikasi aktif kembali.`);
            break;
          }
          if (sub === 'muted') {
            if (current.mutedHandles.length === 0) {
              await reply(`🔔 Tidak ada akun X yang di-mute di Bridge.`);
            } else {
              await reply(
                `*🔕 Daftar Akun X Di-Mute (${current.mutedHandles.length})*\n` +
                  current.mutedHandles.map((h, i) => `${i + 1}. \`@${h}\``).join('\n')
              );
            }
            break;
          }
          if (sub === 'dnd' || sub === 'quiet' || sub === 'tidur') {
            if (!rest || /^(off|mati|disable|0)$/i.test(rest)) {
              saveXDmBridgeConfig(this.deps.repo, { quietHoursEnabled: false });
              await reply(`🌙 *Jam Tenang (DND)* Bridge dimatikan.`);
              break;
            }
            const m = rest.match(/^(\d{1,2})\s*[-–:]\s*(\d{1,2})$/);
            if (!m) {
              throw new Error(`Format DND: \`${p}xbridge dnd 23-07\` atau \`${p}xbridge dnd off\`.`);
            }
            const start = Math.max(0, Math.min(23, Number(m[1])));
            const end = Math.max(0, Math.min(23, Number(m[2])));
            saveXDmBridgeConfig(this.deps.repo, {
              quietHoursEnabled: true,
              quietStartHour: start,
              quietEndHour: end,
            });
            await reply(
              `🌙 *Jam Tenang (DND) aktif:* \`${String(start).padStart(2, '0')}:00 – ${String(end).padStart(2, '0')}:00\`\nNotifikasi Bridge akan dijeda di jam tersebut.`
            );
            break;
          }
          if (sub === 'read' && rest) {
            const convId = rest.replace(':', '-');
            const detail = await fetchXDmConversation(this.deps.repo, convId, workspaceId);
            if (detail.lastMessageId) {
              await markXDmConversationRead(this.deps.repo, convId, detail.lastMessageId, workspaceId);
            }
            await reply(`✅ Percakapan DM X ditandai sudah dibaca.`);
            break;
          }
          if (sub === 'test' || sub === 'tes') {
            await this.sendXDmBridgeTestNotification(chatJid);
            break;
          }
          throw new Error(
            `Sub-perintah tidak dikenal. Ketik \`${p}xbridge\` untuk status atau gunakan: \`on|off|requests|groups|media|mute @user|unmute @user|dnd 23-07|test\`.`
          );
        }

        case 'xchat': {
          const rawSub = args.trim();
          const parts = rawSub ? rawSub.split(/\s+/) : [];
          const sub = (parts[0] || '').toLowerCase();
          const rest = parts.slice(1).join(' ').trim();
          const p = config.prefix;

          if (!sub || sub === 'status') {
            const st = await getXDmXChatStatus(this.deps.repo, workspaceId);
            await reply(
              [
                `*🔐 Status XChat E2EE*`,
                `• Status Kunci : ${st.unlocked ? '🔓 *Terbuka (Siap Baca & Balas)*' : '🔒 *Terkunci*'}`,
                `• PIN Tersimpan : ${st.pinSaved ? 'Ya (auto-unlock aktif)' : 'Belum'}`,
                `• Akun Pakai XChat : ${st.selfHasXChatKeys ? 'Ya (E2EE aktif di X)' : 'Tidak / belum dicek'}`,
                ...(st.lastError ? [`• Catatan : ${st.lastError}`] : []),
                '',
                st.unlocked
                  ? `_Kunci lagi: \`${p}xchat lock\`_`
                  : `_Buka kunci (khusus di DM/Saved Messages, JANGAN di grup): \`${p}xchat pin <PIN_4_DIGIT>\`_`,
              ].join('\n')
            );
            break;
          }

          if (sub === 'pin' || sub === 'unlock') {
            if (ctx.chatType === 'group') {
              throw new Error(
                'Demi keamanan, JANGAN kirim PIN XChat di grup! Kirim `.xchat pin <PIN>` lewat DM bot / Pesan Tersimpan atau pakai tombol Unlock XChat di Web Dashboard.'
              );
            }
            const pinValue = rest;
            if (!pinValue) {
              throw new Error(`Format: \`${p}xchat pin <PIN_XCHAT_KAMU>\` (4 digit PIN DM terenkripsi dari aplikasi X).`);
            }
            const status = await unlockXDmXChat(this.deps.repo, pinValue, workspaceId, true);
            await reply(
              `🔓 *XChat E2EE BERHASIL DIBUKA!*\nUser ID: \`${status.userId ?? '-'}\`\nSekarang kamu bisa baca & balas semua DM X terenkripsi langsung dari WhatsApp & Web Dashboard!`
            );
            break;
          }

          if (sub === 'lock' || sub === 'kunci' || sub === 'clear') {
            lockXDmXChat(this.deps.repo, true);
            await reply(`🔒 *XChat E2EE dikunci* dan PIN tersimpan sudah dihapus.`);
            break;
          }

          throw new Error(`Gunakan \`${p}xchat\`, \`${p}xchat pin <PIN>\`, atau \`${p}xchat lock\`.`);
        }

        case 'calc': {
          const res = evaluateSafeMath(args);
          await reply(
            [
              `*🧮 Kalkulator*`,
              `\`${args.trim()}\``,
              `= *${res.formatted}*`,
            ].join('\n')
          );
          break;
        }

        case 'qr': {
          const quoted = extractQuotedContext(msg);
          const fallbackText =
            quoted.quotedMessage?.conversation || quoted.quotedMessage?.extendedTextMessage?.text || '';
          const payload = args.trim() || fallbackText.trim();
          const qrBuf = await withMediaJobSlot(() => generateQrPngBuffer(payload));
          await localBaileys.sendBotMessage(
            chatJid,
            {
              image: qrBuf,
              caption: `📱 *QR Code*\n\`${payload.slice(0, 120)}${payload.length > 120 ? '…' : ''}\``,
            },
            ctx.fromPoll ? undefined : msg,
            accountId
          );
          break;
        }

        case 'short': {
          const quoted = extractQuotedContext(msg);
          const fallbackText =
            quoted.quotedMessage?.conversation || quoted.quotedMessage?.extendedTextMessage?.text || '';
          const urlMatch = (args.trim() || fallbackText).match(/https?:\/\/\S+/i);
          const shortLink = await shortenUrl(urlMatch?.[0] ?? args);
          await reply(`🔗 *Link Pendek*\n${shortLink}`);
          break;
        }

        case 'ingat': {
          const trimmed = args.trim();
          const all = this.loadReminders();
          const mine = all.filter((r) => r.chatJid === chatJid && r.dueAt > Date.now());
          if (!trimmed || /^list$/i.test(trimmed)) {
            if (mine.length === 0) {
              await reply(
                `⏰ Belum ada pengingat aktif di chat ini.\nContoh: \`${config.prefix}ingat 15m matiin kompor\` atau \`${config.prefix}ingat 2j meeting tim\``
              );
              break;
            }
            const rows = mine.map(
              (r, idx) => `*${idx + 1}.* \`${formatDurationId(r.dueAt - Date.now())}\` lagi — ${r.text}`
            );
            await reply(
              [`*⏰ Daftar Pengingat (${mine.length})*`, '', ...rows, '', `_Hapus: \`${config.prefix}ingat del <nomor>\`_`].join('\n')
            );
            break;
          }
          const delMatch = trimmed.match(/^(?:del|hapus|rm|cancel)\s+(\d+)$/i);
          if (delMatch) {
            const idx = Number(delMatch[1]) - 1;
            const target = mine[idx];
            if (!target) throw new Error(`Pengingat #${idx + 1} tidak ditemukan.`);
            this.saveReminders(all.filter((r) => r.id !== target.id));
            await reply(`🗑️ Pengingat *"${target.text}"* dibatalkan.`);
            break;
          }
          const firstSpace = trimmed.indexOf(' ');
          const durationToken = firstSpace > 0 ? trimmed.slice(0, firstSpace) : trimmed;
          const messageText = firstSpace > 0 ? trimmed.slice(firstSpace + 1).trim() : '';
          const ms = parseReminderDuration(durationToken);
          if (!ms || !messageText) {
            throw new Error(
              `Format: \`${config.prefix}ingat <waktu> <pesan>\`\nContoh: \`${config.prefix}ingat 15m angkat jemuran\` atau \`${config.prefix}ingat 1h30m rapat\``
            );
          }
          const entry: BotReminderEntry = {
            id: `rem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            accountId,
            chatJid,
            senderPhone: ctx.senderPhone,
            text: messageText.slice(0, 300),
            dueAt: Date.now() + ms,
            createdAt: Date.now(),
          };
          this.saveReminders([...all.filter((r) => r.dueAt > Date.now()), entry]);
          const dueTime = new Date(entry.dueAt).toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
          });
          await reply(
            `⏰ *Pengingat disetel!*\n• Dalam : *${formatDurationId(ms)}* (sekitar \`${dueTime}\`)\n• Pesan : ${entry.text}`
          );
          break;
        }

        case 'note': {
          const trimmed = args.trim();
          const all = this.loadNotes();
          const mine = all.filter((n) => n.senderPhone === ctx.senderPhone);
          const quoted = extractQuotedContext(msg);
          const quotedText =
            quoted.quotedMessage?.conversation || quoted.quotedMessage?.extendedTextMessage?.text || '';

          if ((!trimmed && !quotedText) || /^list$/i.test(trimmed)) {
            if (mine.length === 0) {
              await reply(
                `🗒️ Belum ada catatan tersimpan.\nSimpan cepat: \`${config.prefix}note beli kopi\` atau *reply* pesan dengan \`${config.prefix}note\`.`
              );
              break;
            }
            const rows = mine.map((n, idx) => `*${idx + 1}.* ${n.text}`);
            await reply(
              [`*🗒️ Catatan Kamu (${mine.length})*`, '', ...rows, '', `_Hapus: \`${config.prefix}note del <nomor>\`_`].join('\n')
            );
            break;
          }
          const delMatch = trimmed.match(/^(?:del|hapus|rm)\s+(\d+)$/i);
          if (delMatch) {
            const idx = Number(delMatch[1]) - 1;
            const target = mine[idx];
            if (!target) throw new Error(`Catatan #${idx + 1} tidak ditemukan.`);
            this.saveNotes(all.filter((n) => n.id !== target.id));
            await reply(`🗑️ Catatan #${idx + 1} dihapus.`);
            break;
          }
          const bodyText = trimmed.replace(/^add\s+/i, '').trim() || quotedText.trim();
          if (!bodyText) throw new Error('Masukkan isi catatan.');
          const note: BotNoteEntry = {
            id: `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            senderPhone: ctx.senderPhone,
            text: bodyText.slice(0, 500),
            createdAt: Date.now(),
          };
          this.saveNotes([note, ...all]);
          await reply(`🗒️ *Catatan disimpan* (total ${mine.length + 1}):\n_${note.text}_`);
          break;
        }

        case 'wm': {
          if (!config.modules.stickers) throw new Error('Modul Media sedang nonaktif.');
          const mediaSource = this.findAttachedOrQuotedMedia(msg);
          if (!mediaSource) {
            throw new Error(`Kirim atau *reply* foto/video dengan \`${config.prefix}wm [teks opsional]\`.`);
          }
          const baseWm = this.deps.repo.getSettings(workspaceId).watermark;
          const effectiveWm = {
            ...baseWm,
            enabled: true,
            ...(args.trim() ? { mode: 'text' as const, text: args.trim() } : {}),
          };

          const stamped = await withMediaJobSlot(async () => {
            const rawBuf = await localBaileys.downloadMediaBuffer(
              mediaSource.targetMsg,
              20 * 1024 * 1024,
              accountId
            );
            if (mediaSource.kind === 'video') {
              return applyWatermarkToVideoBuffer(rawBuf, effectiveWm, this.deps.dataDir);
            }
            return applyWatermarkToImageBuffer(rawBuf, effectiveWm, this.deps.dataDir);
          });

          if (mediaSource.kind === 'video') {
            await localBaileys.sendBotMessage(
              chatJid,
              { video: stamped.buffer, mimetype: 'video/mp4', caption: '💧 Watermark terpasang.' },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
          } else {
            await localBaileys.sendBotMessage(
              chatJid,
              { image: stamped.buffer, caption: '💧 Watermark terpasang.' },
              ctx.fromPoll ? undefined : msg,
              accountId
            );
          }
          break;
        }

        case 'cek': {
          if (!config.modules.phoneLookup) throw new Error('Modul Cek Nomor sedang nonaktif.');
          const rawPhone = args.trim();
          if (!rawPhone) {
            throw new Error(`Masukkan nomor telepon. Contoh: \`${config.prefix}cek 08118165165\``);
          }
          const parsed = normalizePhoneInput(rawPhone);
          if (!parsed.valid) {
            throw new Error('Format nomor tidak valid (8–15 digit, contoh: `0812-3456-7890`).');
          }
          const [whatsapp, external] = await Promise.all([
            localBaileys.lookupNumber(parsed.normalizedPhone, accountId, this.deps.dataDir),
            fetchExternalLookupIntel(
              parsed.normalizedPhone,
              parsed.e164,
              this.deps.repo.getPhoneLookupConfig()
            ).catch(() => null),
          ]);
          const tags = this.deps.repo.listPhoneTags(parsed.normalizedPhone, workspaceId);
          const tagSummary = summarizePhoneTags(tags);
          const autoTags = buildAutoTags({
            normalizedPhone: parsed.normalizedPhone,
            whatsapp,
            external,
          });
          const displayName = resolveDisplayName({
            normalizedPhone: parsed.normalizedPhone,
            whatsapp,
            external,
            tags,
          });
          const risk = assessPhoneRisk({
            normalizedPhone: parsed.normalizedPhone,
            whatsapp,
            tags,
            carrier: parsed.carrier,
            external,
          });
          const result = {
            input: rawPhone,
            ...parsed,
            displayName,
            whatsapp,
            external,
            risk,
            autoTags,
            tags,
            tagSummary,
            osintLinks: buildOsintLinks(parsed),
            checkedAt: new Date().toISOString(),
          };

          this.deps.repo.recordPhoneLookupHistory({
            workspaceId,
            normalizedPhone: parsed.normalizedPhone,
            displayPhone: parsed.formatted,
            countryName: parsed.country.name,
            carrierName: parsed.carrier.name,
            waRegistered: whatsapp.registered,
            waBusinessName: displayName,
          });

          const cardText = formatPhoneLookupCard(result);
          if (whatsapp.profilePicUrl) {
            try {
              await localBaileys.sendBotMessage(
                chatJid,
                { image: { url: whatsapp.profilePicUrl }, caption: cardText },
                ctx.fromPoll ? undefined : msg,
                accountId
              );
              break;
            } catch {
              // fallback to text if WA avatar URL fails
            }
          }
          await reply(cardText);
          break;
        }

        case 'tag': {
          if (!config.modules.phoneLookup) throw new Error('Modul Cek Nomor sedang nonaktif.');
          const m = args.match(/^(\S+)\s+(.+)$/);
          if (!m) {
            throw new Error(`Format: \`${config.prefix}tag 08123456789 Kurir JNE [courier|business|vip|spam|scam]\``);
          }
          const parsed = normalizePhoneInput(m[1]);
          if (!parsed.valid) throw new Error('Nomor telepon tidak valid.');
          const tokens = m[2].trim().split(/\s+/);
          const maybeCat = tokens[tokens.length - 1]?.toLowerCase();
          const validCats: PhoneTagCategory[] = ['personal', 'business', 'courier', 'vip', 'spam', 'scam', 'other'];
          let category: PhoneTagCategory = 'other';
          let label = m[2].trim();
          if (tokens.length > 1 && validCats.includes(maybeCat as PhoneTagCategory)) {
            category = maybeCat as PhoneTagCategory;
            label = tokens.slice(0, -1).join(' ');
          }
          this.deps.repo.addPhoneTag({
            workspaceId,
            normalizedPhone: parsed.normalizedPhone,
            label,
            category,
            note: 'Ditambahkan via WA Bot',
          });
          await reply(`🏷️ Tag *#${label}* (\`${category}\`) tersimpan untuk \`${parsed.formatted}\`.`);
          break;
        }

        case 'owner': {
          const [sub, rawNum] = args.trim().split(/\s+/);
          const action = (sub || 'list').toLowerCase();
          if (action === 'list') {
            await reply(
              `*👑 DAFTAR OWNER BOT (${config.ownerPhones.length})*\n\n${config.ownerPhones
                .map((p, i) => `${i + 1}. \`+${p}\``)
                .join('\n')}`
            );
            break;
          }
          const norm = normalizeBotPhone(rawNum);
          if (!norm || norm.length < 8) {
            throw new Error(`Format: \`${config.prefix}owner add 0812xxx\` atau \`${config.prefix}owner del 0812xxx\``);
          }
          if (action === 'add') {
            const nextOwners = Array.from(new Set([...config.ownerPhones, norm]));
            this.deps.repo.saveWaBotConfig({ ownerPhones: nextOwners });
            await reply(`✅ \`+${norm}\` ditambahkan sebagai *Owner Bot*.`);
          } else if (action === 'del' || action === 'rm' || action === 'remove') {
            const nextOwners = config.ownerPhones.filter((p) => normalizeBotPhone(p) !== norm);
            if (nextOwners.length === 0) {
              throw new Error('Tidak bisa menghapus Owner terakhir.');
            }
            this.deps.repo.saveWaBotConfig({ ownerPhones: nextOwners });
            await reply(`🗑️ \`+${norm}\` dihapus dari daftar Owner.`);
          } else {
            throw new Error(`Sub-perintah: \`list\`, \`add <no>\`, atau \`del <no>\`.`);
          }
          break;
        }

        case 'user': {
          const parts = args.trim().split(/\s+/);
          const action = (parts[0] || 'list').toLowerCase();
          if (action === 'list') {
            if (config.allowedUsers.length === 0) {
              await reply(`Belum ada user tambahan.\nTambah lewat \`${config.prefix}user add 0812xxx Nama\` atau Settings Web.`);
              break;
            }
            await reply(
              `*👤 DAFTAR USER BOT (${config.allowedUsers.length})*\n\n${config.allowedUsers
                .map((u, i) => `${i + 1}. \`+${u.phone}\`${u.label ? ` — ${u.label}` : ''}`)
                .join('\n')}`
            );
            break;
          }
          const norm = normalizeBotPhone(parts[1]);
          if (!norm || norm.length < 8) {
            throw new Error(`Format: \`${config.prefix}user add 0812xxx [Nama]\` atau \`${config.prefix}user del 0812xxx\``);
          }
          if (action === 'add') {
            const label = parts.slice(2).join(' ').trim() || undefined;
            const filtered = config.allowedUsers.filter((u) => normalizeBotPhone(u.phone) !== norm);
            this.deps.repo.saveWaBotConfig({
              allowedUsers: [...filtered, { phone: norm, label }],
            });
            await reply(`✅ \`+${norm}\`${label ? ` (*${label}*)` : ''} ditambahkan sebagai *User Bot* (akses menu, downloader, stiker & cek nomor).`);
          } else if (action === 'del' || action === 'rm' || action === 'remove') {
            const nextUsers = config.allowedUsers.filter((u) => normalizeBotPhone(u.phone) !== norm);
            this.deps.repo.saveWaBotConfig({ allowedUsers: nextUsers });
            await reply(`🗑️ \`+${norm}\` dihapus dari daftar User Bot.`);
          } else {
            throw new Error(`Sub-perintah: \`list\`, \`add <no> [nama]\`, atau \`del <no>\`.`);
          }
          break;
        }

        case 'group': {
          const action = (args.trim().split(/\s+/)[0] || 'list').toLowerCase();
          if (action === 'list') {
            if (config.allowedGroups.length === 0) {
              await reply(
                `Belum ada grup di allowlist.\nKetik \`${config.prefix}group allow\` di dalam grup atau tambah lewat Settings Web.`
              );
              break;
            }
            await reply(
              `*👥 ALLOWLIST GRUP (${config.allowedGroups.length})*\n\n${config.allowedGroups
                .map((g, i) => `${i + 1}. *${g.name}* · ${g.allowAllMembers ? 'Semua Member (User)' : 'Khusus Owner/User'}`)
                .join('\n')}`
            );
            break;
          }
          if (ctx.chatType !== 'group') {
            throw new Error('Jalankan `.group allow` atau `.group deny` langsung di dalam grup WhatsApp.');
          }
          if (action === 'allow' || action === 'add' || action === 'izin' || action === 'enable') {
            const meta = await localBaileys.getGroupMetadata(chatJid, accountId).catch(() => ({
              subject: chatJid,
              participants: [] as string[],
            }));
            const others = config.allowedGroups.filter((g) => g.jid !== chatJid);
            const existing = config.allowedGroups.find((g) => g.jid === chatJid);
            this.deps.repo.saveWaBotConfig({
              allowedGroups: [
                ...others,
                {
                  jid: chatJid,
                  name: meta.subject || chatJid,
                  allowAllMembers: existing?.allowAllMembers ?? false,
                },
              ],
            });
            await reply(
              `✅ Grup *${meta.subject}* ditambahkan ke allowlist bot!\n_Atur izin "Semua Member" di Settings Web jika ingin member lain bisa memakai fitur User._`
            );
          } else if (action === 'deny' || action === 'del' || action === 'remove' || action === 'disable') {
            this.deps.repo.saveWaBotConfig({
              allowedGroups: config.allowedGroups.filter((g) => g.jid !== chatJid),
            });
            await reply('🚫 Grup ini dihapus dari allowlist bot.');
          } else {
            throw new Error(`Sub-perintah: \`allow\`, \`deny\`, atau \`list\`.`);
          }
          break;
        }

        case 'hidetag': {
          if (!config.modules.groupTools) throw new Error('Modul Grup Tools sedang nonaktif.');
          if (ctx.chatType !== 'group') throw new Error('Perintah `.hidetag` hanya bisa dipakai di dalam grup.');
          const text = args.trim() || '📢 Pengumuman!';
          const meta = await localBaileys.getGroupMetadata(chatJid, accountId);
          await localBaileys.sendBotMessage(
            chatJid,
            { text, mentions: meta.participants },
            undefined,
            accountId
          );
          break;
        }

        case 'bot': {
          const arg = args.trim().toLowerCase();
          if (arg === 'on' || arg === 'aktif' || arg === 'enable' || arg === 'start') {
            this.deps.repo.saveWaBotConfig({ enabled: true });
            await reply('✅ *RelayHub WA Bot AKTIF kembali.*');
          } else if (arg === 'off' || arg === 'nonaktif' || arg === 'disable' || arg === 'stop') {
            this.deps.repo.saveWaBotConfig({ enabled: false });
            await reply(`⏸️ *RelayHub WA Bot dijeda.*\nKetik \`${config.prefix}bot on\` kapan saja untuk menyalakan lagi.`);
          } else {
            await reply(`Status Bot WA: *${config.enabled ? 'AKTIF' : 'JEDA'}*.\nGunakan \`${config.prefix}bot on\` atau \`${config.prefix}bot off\`.`);
          }
          break;
        }
      }

      await react('✅');
      this.deps.repo.recordWaBotLog({
        workspaceId,
        senderPhone: ctx.senderPhone,
        senderRole: role,
        chatType: ctx.chatType,
        chatName: ctx.chatName,
        command: ctx.isAutoUrl ? `auto-dl ${args.slice(0, 80)}` : `${config.prefix}${command}${args ? ` ${args.slice(0, 80)}` : ''}`,
        status: 'ok',
        durationMs: Date.now() - t0,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await react('❌');
      // Avoid noisy errors when Auto-Download fails on a casual link mention
      if (!ctx.isAutoUrl) {
        await reply(`❌ ${errMsg}`).catch(() => {});
      }
      this.deps.repo.recordWaBotLog({
        workspaceId,
        senderPhone: ctx.senderPhone,
        senderRole: role,
        chatType: ctx.chatType,
        chatName: ctx.chatName,
        command: ctx.isAutoUrl ? `auto-dl ${args.slice(0, 80)}` : `${config.prefix}${command}${args ? ` ${args.slice(0, 80)}` : ''}`,
        status: 'error',
        durationMs: Date.now() - t0,
        error: errMsg,
      });
      logger.warn({ err, command: cmdAlias, chatJid }, 'WA bot command failed');
    }
  }

  private buildOverviewSnapshot(workspaceId: string, accountId: string) {
    const settings = this.deps.repo.getSettings(workspaceId);
    return {
      relayMode: settings.relayMode,
      whatsapp: localBaileys.getStatus(accountId),
      xAuth: {
        configured: Boolean(settings.xAuthToken && settings.xCt0),
        mode: (settings.xAuthToken && settings.xCt0 ? 'cookie' : 'guest') as 'cookie' | 'guest',
        health: undefined,
      },
      counts: this.deps.repo.getOverviewCounts(workspaceId),
      recentDeliveries: [],
    };
  }

  private resolveRepliedDeliveryId(msg: WAMessage): string | null {
    const quoted = extractQuotedContext(msg);
    if (!quoted.stanzaId) return null;
    const hit = this.replyContext.get(quoted.stanzaId);
    return hit?.deliveryId ?? null;
  }

  private resolveDeliveryByPrefix(prefix: string, workspaceId: string) {
    const clean = prefix.trim().toLowerCase();
    if (!clean) return null;
    const direct = this.deps.repo.getDelivery(prefix.trim());
    if (direct) return direct;
    const recent = this.deps.repo.listDeliveries(120, undefined, workspaceId);
    return recent.find((d) => d.id.toLowerCase().startsWith(clean)) ?? null;
  }

  private findAttachedOrQuotedMedia(msg: WAMessage): { kind: 'image' | 'video'; targetMsg: WAMessage } | null {
    const ownMsg = unwrapMessageContent(msg.message);
    if (ownMsg?.imageMessage) return { kind: 'image', targetMsg: msg };
    if (ownMsg?.videoMessage) return { kind: 'video', targetMsg: msg };

    const quoted = extractQuotedContext(msg);
    if (quoted.quotedMessage && quoted.stanzaId) {
      if (quoted.quotedMessage.imageMessage) {
        return {
          kind: 'image',
          targetMsg: buildQuotedWAMessage(msg, quoted.quotedMessage, quoted.stanzaId),
        };
      }
      if (quoted.quotedMessage.videoMessage) {
        return {
          kind: 'video',
          targetMsg: buildQuotedWAMessage(msg, quoted.quotedMessage, quoted.stanzaId),
        };
      }
    }
    return null;
  }
}

function normalizeCommandAlias(raw: string): string | null {
  switch (raw.toLowerCase()) {
    case 'menu':
    case 'start':
    case 'cmd':
      return 'menu';
    case 'help':
    case 'bantuan':
      return 'help';
    case 'ping':
    case 'runtime':
      return 'ping';
    case 'join':
    case 'daftar':
    case 'register':
      return 'join';
    case 'status':
    case 'stat':
      return 'status';
    case 'health':
    case 'diag':
      return 'health';
    case 'analytics':
    case 'stats':
      return 'analytics';
    case 'mode':
      return 'mode';
    case 'draft':
    case 'drafts':
      return 'draft';
    case 'queue':
    case 'antrean':
      return 'queue';
    case 'preview':
    case 'intip':
      return 'preview';
    case 'approve':
    case 'acc':
    case 'ok':
      return 'approve';
    case 'skip':
    case 'lewati':
      return 'skip';
    case 'retry':
    case 'ulang':
      return 'retry';
    case 'edit':
      return 'edit';
    case 'sources':
    case 'source':
      return 'sources';
    case 'sync':
      return 'sync';
    case 'post':
    case 'broadcast':
    case 'kirim':
      return 'post';
    case 'dl':
    case 'download':
    case 'tt':
    case 'ig':
    case 'yt':
      return 'dl';
    case 'mp3':
    case 'audio':
    case 'tomp3':
      return 'mp3';
    case 's':
    case 'stiker':
    case 'sticker':
      return 'sticker';
    case 'toimg':
    case 'toimage':
      return 'toimg';
    case 'brat':
      return 'brat';
    case 'qc':
    case 'quote':
    case 'quotely':
      return 'qc';
    case 'smeme':
    case 'meme':
      return 'smeme';
    case 'swm':
    case 'steal':
    case 'take':
      return 'swm';
    case 'hd':
    case 'remini':
    case 'upscale':
      return 'hd';
    case 'kompres':
    case 'compress':
    case 'kecilkan':
      return 'kompres';
    case 'tovn':
    case 'vn':
    case 'ptt':
      return 'tovn';
    case 'rvo':
    case 'readviewonce':
    case 'buka':
      return 'rvo';
    case 'tr':
    case 'translate':
    case 'terjemah':
      return 'tr';
    case 'cuaca':
    case 'weather':
      return 'cuaca';
    case 'gempa':
    case 'bmkg':
      return 'gempa';
    case 'kurs':
    case 'currency':
    case 'rate':
      return 'kurs';
    case 'wiki':
    case 'wikipedia':
      return 'wiki';
    case 'cari':
    case 'search':
    case 'google':
    case 'web':
    case 'ddg':
      return 'cari';
    case 'dm':
    case 'xdm':
    case 'dmx':
    case 'inbox':
      return 'dm';
    case 'balas':
    case 'reply':
    case 'xbalas':
    case 'balasx':
    case 'replyx':
    case 'senddm':
      return 'balas';
    case 'wadm':
      return 'wadm';
    case 'wabalas':
      return 'wabalas';
    case 'xbridge':
    case 'bridge':
    case 'dmbridge':
      return 'xbridge';
    case 'xchat':
    case 'xpin':
      return 'xchat';
    case 'calc':
    case 'hitung':
    case 'math':
      return 'calc';
    case 'qr':
    case 'qrcode':
      return 'qr';
    case 'short':
    case 'shortlink':
    case 'tinyurl':
      return 'short';
    case 'ingat':
    case 'remind':
    case 'reminder':
    case 'alarm':
      return 'ingat';
    case 'note':
    case 'notes':
    case 'catatan':
      return 'note';
    case 'wm':
    case 'watermark':
      return 'wm';
    case 'cek':
    case 'lookup':
    case 'getcontact':
      return 'cek';
    case 'tag':
      return 'tag';
    case 'owner':
      return 'owner';
    case 'user':
    case 'users':
      return 'user';
    case 'group':
    case 'grup':
      return 'group';
    case 'hidetag':
    case 'tagall':
      return 'hidetag';
    case 'bot':
      return 'bot';
    default:
      return null;
  }
}
