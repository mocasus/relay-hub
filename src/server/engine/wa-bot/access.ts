import type { WaBotConfig, WaBotGroupEntry } from '../../../shared/types.js';
import { normalizePhoneInput } from '../phone-lookup.js';

export type WaBotRole = 'owner' | 'user' | 'group_member';
export type WaBotChatType = 'self' | 'dm' | 'group';

export interface AccessEvaluationInput {
  config: WaBotConfig;
  chatJid: string;
  senderPhone: string | null;
  fromMe: boolean;
  ownPhone: string | null;
  ownLid: string | null;
  commandName: string | null;
  commandArgs: string;
}

export interface AccessEvaluationResult {
  allowed: boolean;
  role: WaBotRole | null;
  chatType: WaBotChatType;
  senderPhone: string;
  groupEntry?: WaBotGroupEntry;
  reason?: string;
}

export function normalizeBotPhone(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parsed = normalizePhoneInput(trimmed);
  if (parsed.valid && parsed.normalizedPhone) return parsed.normalizedPhone;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('08') && digits.length >= 9) return `62${digits.slice(1)}`;
  return digits;
}

export function detectChatType(
  chatJid: string,
  ownPhone: string | null,
  ownLid: string | null
): WaBotChatType {
  if (chatJid.endsWith('@g.us')) return 'group';
  const left = chatJid.split('@')[0]?.split(':')[0] ?? '';
  const leftDigits = left.replace(/\D/g, '');
  if (ownPhone && leftDigits && leftDigits === ownPhone.replace(/\D/g, '')) return 'self';
  if (ownLid && left && left === ownLid.split('@')[0]?.split(':')[0]) return 'self';
  return 'dm';
}

export function evaluateWaBotAccess(input: AccessEvaluationInput): AccessEvaluationResult {
  const { config, chatJid, fromMe, ownPhone, ownLid, commandName, commandArgs } = input;
  const chatType = detectChatType(chatJid, ownPhone, ownLid);
  const normalizedOwn = normalizeBotPhone(ownPhone);
  const effectiveSender = normalizeBotPhone(
    fromMe && (chatType === 'self' || chatType === 'group') ? normalizedOwn : input.senderPhone
  );

  // Never process bot's own outgoing messages in 1:1 DMs with OTHER contacts
  // (prevents Auto-Download or commands from firing when texting friends)
  if (fromMe && chatType === 'dm') {
    return { allowed: false, role: null, chatType, senderPhone: effectiveSender, reason: 'fromMe_other_dm' };
  }

  // Ignore status broadcasts and newsletter channels
  if (chatJid === 'status@broadcast' || chatJid.endsWith('@newsletter')) {
    return { allowed: false, role: null, chatType, senderPhone: effectiveSender, reason: 'unsupported_chat' };
  }

  const ownerSet = new Set(config.ownerPhones.map((p) => normalizeBotPhone(p)).filter(Boolean));
  const userSet = new Set(config.allowedUsers.map((u) => normalizeBotPhone(u.phone)).filter(Boolean));

  let role: WaBotRole | null = null;
  if (effectiveSender && ownerSet.has(effectiveSender)) {
    role = 'owner';
  } else if (fromMe && config.allowSelfAccount && (chatType === 'self' || chatType === 'group')) {
    role = 'owner';
  } else if (effectiveSender && userSet.has(effectiveSender)) {
    role = 'user';
  }

  // If bot is paused/disabled, ONLY Owners running `.bot on` can wake it up
  if (!config.enabled) {
    const isWakeCmd =
      role === 'owner' &&
      commandName === 'bot' &&
      /^(on|enable|aktif|start)$/i.test(commandArgs.trim());
    if (!isWakeCmd) {
      return { allowed: false, role, chatType, senderPhone: effectiveSender, reason: 'bot_disabled' };
    }
  }

  if (chatType === 'group') {
    const groupEntry = config.allowedGroups.find((g) => g.jid === chatJid);
    if (!groupEntry) {
      // Special bootstrap: an Owner can run `.group allow` inside any group to allowlist it
      const isBootstrapAllow =
        role === 'owner' &&
        commandName === 'group' &&
        /^(allow|add|izin|enable)$/i.test(commandArgs.trim());
      if (isBootstrapAllow) {
        return { allowed: true, role: 'owner', chatType, senderPhone: effectiveSender };
      }
      return { allowed: false, role, chatType, senderPhone: effectiveSender, reason: 'group_not_allowlisted' };
    }

    if (role === 'owner' || role === 'user') {
      return { allowed: true, role, chatType, senderPhone: effectiveSender, groupEntry };
    }
    if (groupEntry.allowAllMembers) {
      return {
        allowed: true,
        role: 'group_member',
        chatType,
        senderPhone: effectiveSender || 'member',
        groupEntry,
      };
    }
    // Allow unregistered members in allowlisted groups to self-register using `.join`
    if (commandName && /^(join|daftar|register)$/i.test(commandName)) {
      return {
        allowed: true,
        role: 'group_member',
        chatType,
        senderPhone: effectiveSender || 'member',
        groupEntry,
        reason: 'group_join_request',
      };
    }
    return { allowed: false, role: null, chatType, senderPhone: effectiveSender, groupEntry, reason: 'needs_join' };
  }

  // DM or Saved Messages (self)
  if (role === 'owner' || role === 'user') {
    return { allowed: true, role, chatType, senderPhone: effectiveSender };
  }

  return { allowed: false, role: null, chatType, senderPhone: effectiveSender, reason: 'unauthorized' };
}

export interface ParsedBotInvocation {
  kind: 'command' | 'auto_url' | 'none';
  command?: string;
  args?: string;
  rawText: string;
  url?: string;
  platform?: 'tiktok' | 'x' | 'instagram' | 'youtube';
}

const SUPPORTED_URL_PATTERNS: Array<{
  platform: 'tiktok' | 'x' | 'instagram' | 'youtube';
  regex: RegExp;
}> = [
  {
    platform: 'tiktok',
    regex: /https?:\/\/(?:(?:www|m|vm|vt)\.)?tiktok\.com\/[^\s<>"]+/i,
  },
  {
    platform: 'x',
    regex: /https?:\/\/(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/(?:i\/web\/|[A-Za-z0-9_]+\/)?status\/\d+[^\s<>"]*/i,
  },
  {
    platform: 'instagram',
    regex: /https?:\/\/(?:(?:www|m)\.)?(?:instagram\.com|instagr\.am)\/(?:(?:p|reel|reels|tv)\/[A-Za-z0-9_-]+|share\/(?:reel|p)\/[A-Za-z0-9_-]+)[^\s<>"]*/i,
  },
  {
    platform: 'youtube',
    regex: /https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?[^\s<>"]+|shorts\/[A-Za-z0-9_-]+|live\/[A-Za-z0-9_-]+)|youtu\.be\/[A-Za-z0-9_-]+)[^\s<>"]*/i,
  },
];

export function extractSupportedMediaUrl(
  text: string
): { url: string; platform: 'tiktok' | 'x' | 'instagram' | 'youtube' } | null {
  for (const entry of SUPPORTED_URL_PATTERNS) {
    const match = text.match(entry.regex);
    if (match?.[0]) {
      return {
        url: match[0].replace(/[),.;!?]+$/, ''),
        platform: entry.platform,
      };
    }
  }
  return null;
}

export function parseBotInvocation(
  rawText: string,
  prefix: string,
  autoDownloadLinks: boolean
): ParsedBotInvocation {
  const trimmed = rawText.trim();
  if (!trimmed) return { kind: 'none', rawText: '' };

  if (prefix && trimmed.startsWith(prefix)) {
    const withoutPrefix = trimmed.slice(prefix.length).trim();
    if (!withoutPrefix) return { kind: 'none', rawText: trimmed };
    const match = withoutPrefix.match(/^([A-Za-z0-9_-]+)(?:\s+([\s\S]*))?$/);
    if (match) {
      return {
        kind: 'command',
        command: match[1].toLowerCase(),
        args: (match[2] ?? '').trim(),
        rawText: trimmed,
      };
    }
  }

  if (autoDownloadLinks) {
    const found = extractSupportedMediaUrl(trimmed);
    if (found) {
      return {
        kind: 'auto_url',
        rawText: trimmed,
        url: found.url,
        platform: found.platform,
      };
    }
  }

  return { kind: 'none', rawText: trimmed };
}
