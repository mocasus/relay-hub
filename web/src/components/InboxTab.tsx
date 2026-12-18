import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useShouldReduceMotion } from '@animate-ui/react/utils/motion';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Inbox,
  Lock,
  LockOpen,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sparkles,
  Trash2,
  User,
  Users,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type {
  WaInboxChatSummary,
  WaInboxMessageRecord,
  WhatsAppSessionStatus,
  XChatStatus,
  XDmBridgeConfig,
  XDmBridgeStatusResponse,
  XDmConversation,
  XDmMessage,
  XDmRateLimitInfo,
} from '../../../src/shared/types';
import { api, formatRelativeTime } from '../api';
import { playSfx } from '../utils/sfx';

interface InboxTabProps {
  inboxVersion: number;
  onUnreadChange: (count: number) => void;
  onOpenSettings?: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const WA_MEDIA_BADGE: Record<NonNullable<WaInboxMessageRecord['mediaType']>, string> = {
  image: 'Foto',
  video: 'Video',
  audio: 'Audio',
  sticker: 'Stiker',
  document: 'Dokumen',
};

const X_MEDIA_BADGE: Record<NonNullable<XDmMessage['mediaType']>, string> = {
  photo: 'Foto',
  video: 'Video',
  gif: 'GIF',
  tweet: 'Tweet',
};

const QUICK_REPLIES = [
  'Siap kak, terima kasih!',
  'Sebentar ya, lagi aku cek dulu.',
  'Oke, sudah diproses ya.',
  'Boleh kirim detailnya kak?',
];

const AVATAR_TONES = [
  'bg-emerald-500/12 text-emerald-400 border-emerald-500/20',
  'bg-sky-500/12 text-sky-400 border-sky-500/20',
  'bg-violet-500/12 text-violet-400 border-violet-500/20',
  'bg-amber-500/12 text-amber-400 border-amber-500/20',
  'bg-rose-500/12 text-rose-400 border-rose-500/20',
  'bg-teal-500/12 text-teal-400 border-teal-500/20',
];

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function parseIsoDate(iso: string): Date {
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function formatClock(iso: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(parseIsoDate(iso));
}

function formatDayDivider(iso: string): string {
  const date = parseIsoDate(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  if (diffDays === 0) return 'Hari ini';
  if (diffDays === 1) return 'Kemarin';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  }).format(date);
}

function sameCalendarDay(aIso: string, bIso: string): boolean {
  const a = parseIsoDate(aIso);
  const b = parseIsoDate(bIso);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatCooldownClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function TactileSwitch({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
    >
      <span className="truncate">{label}</span>
      <span
        style={
          checked
            ? {
                backgroundColor: 'var(--signal-live)',
                borderColor: 'var(--signal-live)',
              }
            : undefined
        }
        className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full border transition-colors duration-150 ${
          checked ? '' : 'border-[var(--border-strong)] bg-[var(--bg-canvas)]'
        }`}
      >
        <span
          className={`inline-block h-3 w-3 rounded-full bg-white shadow-xs transition-transform duration-150 ${
            checked ? 'translate-x-[15px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  );
}

function ConversationSkeletonList() {
  return (
    <div className="space-y-1 p-2">
      {Array.from({ length: 7 }).map((_, idx) => (
        <div key={idx} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
          <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-[var(--bg-elevated)]" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="h-3 w-28 animate-pulse rounded bg-[var(--bg-elevated)]" />
              <div className="h-2.5 w-10 animate-pulse rounded bg-[var(--bg-elevated)]" />
            </div>
            <div className="h-2.5 w-4/5 animate-pulse rounded bg-[var(--bg-elevated)]/80" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ThreadSkeleton() {
  return (
    <div className="space-y-4 px-5 py-6">
      {[false, true, false, false, true].map((mine, i) => (
        <div key={i} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
          <div
            className={`h-11 animate-pulse rounded-2xl ${
              mine
                ? 'w-48 bg-[var(--signal-live-bg)]'
                : 'w-64 border border-[var(--border-hairline)] bg-[var(--bg-surface)]'
            }`}
          />
        </div>
      ))}
    </div>
  );
}

export function InboxTab({ inboxVersion, onUnreadChange, onOpenSettings, onNotify }: InboxTabProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const [channel, setChannel] = useState<'x' | 'wa'>('x');
  const [mobilePane, setMobilePane] = useState<'list' | 'thread'>('list');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showQuickReplies, setShowQuickReplies] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // --- X (Twitter) DM state ---
  const [xFilter, setXFilter] = useState<'all' | 'trusted' | 'requests'>('all');
  const [xSearch, setXSearch] = useState('');
  const [xConfigured, setXConfigured] = useState(true);
  const [xSelfHandle, setXSelfHandle] = useState<string | null>(null);
  const [xError, setXError] = useState<string | null>(null);
  const [xStale, setXStale] = useState(false);
  const [xRateLimit, setXRateLimit] = useState<XDmRateLimitInfo | null>(null);
  const [cooldownCountdown, setCooldownCountdown] = useState(0);
  const [resettingCooldown, setResettingCooldown] = useState(false);
  const [xConvs, setXConvs] = useState<XDmConversation[]>([]);
  const [selectedXId, setSelectedXId] = useState<string | null>(null);
  const [xMessages, setXMessages] = useState<XDmMessage[]>([]);
  const [loadingXConvs, setLoadingXConvs] = useState(true);
  const [loadingXMsgs, setLoadingXMsgs] = useState(false);
  const [xReplyText, setXReplyText] = useState('');
  const [sendingX, setSendingX] = useState(false);
  const [showNewXDm, setShowNewXDm] = useState(false);
  const [newXHandle, setNewXHandle] = useState('');
  const [newXText, setNewXText] = useState('');
  const [sendingNewX, setSendingNewX] = useState(false);

  // --- XChat E2EE state ---
  const [xchatStatus, setXchatStatus] = useState<XChatStatus | null>(null);
  const [showXChatPanel, setShowXChatPanel] = useState(false);
  const [xchatPinInput, setXchatPinInput] = useState('');
  const [unlockingXChat, setUnlockingXChat] = useState(false);
  const [threadXChatEncrypted, setThreadXChatEncrypted] = useState(false);
  const [threadXChatUnlocked, setThreadXChatUnlocked] = useState(false);

  // --- Feature #1 Advance: X DM -> WA Bridge state ---
  const [bridgeData, setBridgeData] = useState<XDmBridgeStatusResponse | null>(null);
  const [showBridgePanel, setShowBridgePanel] = useState(false);
  const [savingBridge, setSavingBridge] = useState(false);
  const [testingBridge, setTestingBridge] = useState(false);
  const [muteHandleInput, setMuteHandleInput] = useState('');

  // --- WhatsApp Inbox state ---
  const [waFilter, setWaFilter] = useState<'dm' | 'group' | 'all'>('dm');
  const [waSearch, setWaSearch] = useState('');
  const [waChats, setWaChats] = useState<WaInboxChatSummary[]>([]);
  const [waStatus, setWaStatus] = useState<WhatsAppSessionStatus | null>(null);
  const [selectedWaJid, setSelectedWaJid] = useState<string | null>(null);
  const [waMessages, setWaMessages] = useState<WaInboxMessageRecord[]>([]);
  const [loadingWaChats, setLoadingWaChats] = useState(false);
  const [loadingWaMsgs, setLoadingWaMsgs] = useState(false);
  const [waReplyText, setWaReplyText] = useState('');
  const [sendingWa, setSendingWa] = useState(false);
  const [showNewWaDm, setShowNewWaDm] = useState(false);
  const [newWaPhone, setNewWaPhone] = useState('');
  const [newWaMsg, setNewWaMsg] = useState('');
  const [sendingNewWa, setSendingNewWa] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const xFeedRef = useRef<HTMLDivElement | null>(null);
  const waFeedRef = useRef<HTMLDivElement | null>(null);
  const xBottomRef = useRef<HTMLDivElement | null>(null);
  const waBottomRef = useRef<HTMLDivElement | null>(null);
  const xTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const waTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadXInbox = useCallback(
    async (silent = false, force = false) => {
      if (!silent) setLoadingXConvs(true);
      setXError(null);
      try {
        const res = await api.getXDmInbox(force);
        setXConfigured(res.configured);
        setXSelfHandle(res.selfHandle);
        setXConvs(res.conversations);
        setXStale(Boolean(res.stale));
        setXRateLimit(res.rateLimit ?? null);
        if (res.rateLimit?.limited && res.rateLimit.cooldownSec > 0) {
          setCooldownCountdown(res.rateLimit.cooldownSec);
        } else {
          setCooldownCountdown(0);
        }
        if (res.xchat) setXchatStatus(res.xchat);
        if (res.error) setXError(res.error);
        onUnreadChange(res.unreadCount);
        setSelectedXId((prev) => {
          if (prev && res.conversations.some((c) => c.conversationId === prev)) return prev;
          return res.conversations[0]?.conversationId ?? null;
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memuat inbox DM X.';
        setXError(msg);
        if (!silent) onNotify(msg, true);
      } finally {
        if (!silent) setLoadingXConvs(false);
      }
    },
    [onUnreadChange, onNotify]
  );

  const loadXConversation = useCallback(
    async (conversationId: string, silent = false, force = false) => {
      if (!silent) setLoadingXMsgs(true);
      try {
        const res = await api.getXDmConversation(conversationId, force);
        setXMessages(res.messages);
        setThreadXChatEncrypted(Boolean(res.xchatEncrypted));
        setThreadXChatUnlocked(Boolean(res.xchatUnlocked));
        setXConvs((prev) => {
          const next = prev.map((c) =>
            c.conversationId === conversationId ? { ...c, unread: false } : c
          );
          onUnreadChange(next.filter((c) => c.unread).length);
          return next;
        });
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : 'Gagal memuat isi DM X.', true);
        }
      } finally {
        if (!silent) setLoadingXMsgs(false);
      }
    },
    [onNotify, onUnreadChange]
  );

  const loadWaChats = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingWaChats(true);
      try {
        const res = await api.listWaInboxChats(waFilter, 60);
        setWaChats(res.chats);
        setWaStatus(res.whatsapp);
        setSelectedWaJid((prev) => {
          if (prev && res.chats.some((c) => c.chatJid === prev)) return prev;
          return res.chats[0]?.chatJid ?? null;
        });
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : 'Gagal memuat inbox WhatsApp.', true);
        }
      } finally {
        if (!silent) setLoadingWaChats(false);
      }
    },
    [waFilter, onNotify]
  );

  const loadWaMessages = useCallback(
    async (chatJid: string, silent = false) => {
      if (!silent) setLoadingWaMsgs(true);
      try {
        const res = await api.listWaInboxMessages(chatJid, 100);
        setWaMessages(res.messages);
        setWaChats((prev) =>
          prev.map((c) => (c.chatJid === chatJid ? { ...c, unreadCount: 0 } : c))
        );
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : 'Gagal memuat isi chat WA.', true);
        }
      } finally {
        if (!silent) setLoadingWaMsgs(false);
      }
    },
    [onNotify]
  );

  const loadBridgeStatus = useCallback(async () => {
    try {
      const data = await api.getXDmBridge();
      setBridgeData(data);
    } catch {
      // silent
    }
  }, []);

  // Tick rate-limit cooldown countdown smoothly every second (zero network calls!)
  useEffect(() => {
    if (cooldownCountdown <= 0) return;
    const t = window.setInterval(() => {
      setCooldownCountdown((prev) => {
        if (prev <= 1) {
          void loadXInbox(true, false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldownCountdown, loadXInbox]);

  useEffect(() => {
    void loadBridgeStatus();
  }, [loadBridgeStatus, inboxVersion]);

  useEffect(() => {
    if (channel === 'x') {
      void loadXInbox(false, false);
    } else {
      void loadWaChats(false);
    }
  }, [channel, loadXInbox, loadWaChats]);

  // Real-time SSE sync pushed from backend delta poller (zero wasted X API polling!)
  useEffect(() => {
    if (inboxVersion === 0) return;
    if (channel === 'x') {
      void loadXInbox(true, false);
      if (selectedXId) void loadXConversation(selectedXId, true, false);
    } else {
      void loadWaChats(true);
      if (selectedWaJid) void loadWaMessages(selectedWaJid, true);
    }
  }, [
    inboxVersion,
    channel,
    loadXInbox,
    loadXConversation,
    selectedXId,
    loadWaChats,
    loadWaMessages,
    selectedWaJid,
  ]);

  useEffect(() => {
    if (channel !== 'x' || !selectedXId) return;
    setShowScrollBottom(false);
    void loadXConversation(selectedXId, false, false);
  }, [channel, selectedXId, loadXConversation]);

  useEffect(() => {
    if (channel !== 'wa' || !selectedWaJid) return;
    setShowScrollBottom(false);
    void loadWaMessages(selectedWaJid, false);
  }, [channel, selectedWaJid, loadWaMessages]);

  // Lightweight local-only polling ONLY for WhatsApp SQLite inbox (zero X rate-limit cost)
  useEffect(() => {
    if (channel !== 'wa') return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void loadWaChats(true);
      if (selectedWaJid) void loadWaMessages(selectedWaJid, true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [channel, loadWaChats, loadWaMessages, selectedWaJid]);

  useEffect(() => {
    if (channel === 'x') {
      xBottomRef.current?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'end' });
    }
  }, [channel, xMessages.length, selectedXId, prefersReducedMotion]);

  useEffect(() => {
    if (channel === 'wa') {
      waBottomRef.current?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'end' });
    }
  }, [channel, waMessages.length, selectedWaJid, prefersReducedMotion]);

  useEffect(() => {
    const el = xTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(132, Math.max(40, el.scrollHeight))}px`;
  }, [xReplyText]);

  useEffect(() => {
    const el = waTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(132, Math.max(40, el.scrollHeight))}px`;
  }, [waReplyText]);

  const xCounts = useMemo(() => {
    const trusted = xConvs.filter((c) => c.trusted).length;
    const requests = xConvs.length - trusted;
    const unread = xConvs.filter((c) => c.unread).length;
    return { all: xConvs.length, trusted, requests, unread };
  }, [xConvs]);

  const mutedHandleSet = useMemo(
    () => new Set((bridgeData?.config.mutedHandles ?? []).map((h) => h.toLowerCase())),
    [bridgeData]
  );

  const filteredXConvs = useMemo(() => {
    const q = xSearch.trim().toLowerCase();
    return xConvs.filter((c) => {
      if (xFilter === 'trusted' && !c.trusted) return false;
      if (xFilter === 'requests' && c.trusted) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.handle ?? '').toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
      );
    });
  }, [xConvs, xFilter, xSearch]);

  const activeXConv = useMemo(
    () => xConvs.find((c) => c.conversationId === selectedXId) ?? null,
    [xConvs, selectedXId]
  );

  const filteredWaChats = useMemo(() => {
    const q = waSearch.trim().toLowerCase();
    return waChats.filter((c) => {
      if (!q) return true;
      return (
        c.senderName.toLowerCase().includes(q) ||
        (c.senderPhone ?? '').includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
      );
    });
  }, [waChats, waSearch]);

  const activeWaChat = useMemo(
    () => waChats.find((c) => c.chatJid === selectedWaJid) ?? null,
    [waChats, selectedWaJid]
  );

  // Keyboard shortcuts: `/` focuses search, `Alt+Up/Down` switches thread, `Escape` closes drawers
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Escape') {
        setShowNewXDm(false);
        setShowNewWaDm(false);
        setShowXChatPanel(false);
        setShowBridgePanel(false);
        setShowQuickReplies(false);
        return;
      }

      if (e.key === '/' && !inEditable) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        if (channel === 'x' && filteredXConvs.length > 0) {
          const idx = filteredXConvs.findIndex((c) => c.conversationId === selectedXId);
          const nextIdx = (idx + delta + filteredXConvs.length) % filteredXConvs.length;
          setSelectedXId(filteredXConvs[nextIdx].conversationId);
        } else if (channel === 'wa' && filteredWaChats.length > 0) {
          const idx = filteredWaChats.findIndex((c) => c.chatJid === selectedWaJid);
          const nextIdx = (idx + delta + filteredWaChats.length) % filteredWaChats.length;
          setSelectedWaJid(filteredWaChats[nextIdx].chatJid);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [channel, filteredXConvs, selectedXId, filteredWaChats, selectedWaJid]);

  const handleFeedScroll = (el: HTMLDivElement | null) => {
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 180);
  };

  const handleCopyText = async (text: string, token = 'header') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(token);
      playSfx('pop');
      window.setTimeout(() => setCopiedId((prev) => (prev === token ? null : prev)), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleResetCooldown = async () => {
    if (resettingCooldown) return;
    setResettingCooldown(true);
    try {
      await api.resetXDmCooldown();
      setCooldownCountdown(0);
      setXRateLimit(null);
      setXStale(false);
      playSfx('pop');
      onNotify('Cooldown X direset — menyegarkan inbox…');
      await loadXInbox(false, true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mereset cooldown X.', true);
    } finally {
      setResettingCooldown(false);
    }
  };

  const handleSendXReply = async () => {
    if (!activeXConv || !xReplyText.trim() || sendingX) return;
    const text = xReplyText.trim();
    setSendingX(true);
    try {
      const res = await api.sendXDmReply({
        conversationId: activeXConv.conversationId,
        text,
      });
      setXReplyText('');
      setShowQuickReplies(false);
      setXMessages((prev) => [...prev, res.message]);
      setXConvs((prev) =>
        prev.map((c) =>
          c.conversationId === activeXConv.conversationId
            ? {
                ...c,
                lastMessage: text,
                lastMessageId: res.message.id,
                lastDirection: 'out',
                lastAt: res.message.createdAt,
                unread: false,
              }
            : c
        )
      );
      playSfx('success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim DM X.';
      onNotify(msg, true);
      if (/XChat E2EE|PIN XChat/i.test(msg)) {
        setShowXChatPanel(true);
        setShowBridgePanel(false);
      }
    } finally {
      setSendingX(false);
    }
  };

  const handleSendNewXDm = async () => {
    const handle = newXHandle.trim().replace(/^@+/, '');
    const text = newXText.trim();
    if (!handle || !text || sendingNewX) return;
    setSendingNewX(true);
    try {
      const res = await api.sendXDmReply({ recipientHandle: handle, text });
      setNewXHandle('');
      setNewXText('');
      setShowNewXDm(false);
      playSfx('success');
      onNotify(`DM X terkirim ke @${handle}!`);
      await loadXInbox(true, true);
      setSelectedXId(res.conversationId);
      setMobilePane('thread');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim DM X baru.';
      onNotify(msg, true);
      if (/XChat E2EE|PIN XChat/i.test(msg)) {
        setShowXChatPanel(true);
      }
    } finally {
      setSendingNewX(false);
    }
  };

  const handleSendWaReply = async () => {
    if (!activeWaChat || !waReplyText.trim() || sendingWa) return;
    const text = waReplyText.trim();
    setSendingWa(true);
    try {
      const res = await api.replyWaInbox({
        chatJid: activeWaChat.chatJid,
        text,
        accountId: activeWaChat.accountId,
        senderName: activeWaChat.senderName,
      });
      setWaReplyText('');
      setWaMessages((prev) => [...prev, res.message]);
      playSfx('success');
      void loadWaChats(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengirim balasan WA.', true);
    } finally {
      setSendingWa(false);
    }
  };

  const handleSendNewWaDm = async () => {
    const phone = newWaPhone.trim();
    const text = newWaMsg.trim();
    if (!phone || !text || sendingNewWa) return;
    setSendingNewWa(true);
    try {
      const res = await api.replyWaInbox({ chatJid: phone, text });
      setNewWaPhone('');
      setNewWaMsg('');
      setShowNewWaDm(false);
      playSfx('success');
      onNotify('DM WhatsApp terkirim!');
      await loadWaChats(true);
      setSelectedWaJid(res.message.chatJid);
      setMobilePane('thread');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengirim DM WA.', true);
    } finally {
      setSendingNewWa(false);
    }
  };

  const handleClearWaInbox = async () => {
    try {
      await api.clearWaInbox();
      setWaChats([]);
      setWaMessages([]);
      setSelectedWaJid(null);
      onNotify('Riwayat inbox WA lokal dibersihkan.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membersihkan inbox WA.', true);
    }
  };

  const handleUnlockXChat = async () => {
    const pin = xchatPinInput.trim();
    if (!pin || unlockingXChat) return;
    setUnlockingXChat(true);
    try {
      const res = await api.unlockXDmXChat(pin, true);
      setXchatStatus(res.status);
      setXchatPinInput('');
      setShowXChatPanel(false);
      playSfx('success');
      onNotify('XChat E2EE berhasil dibuka! Memuat ulang pesan terenkripsi…');
      if (selectedXId) {
        void loadXConversation(selectedXId, false, true);
      }
      void loadXInbox(true, false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuka kunci XChat.', true);
    } finally {
      setUnlockingXChat(false);
    }
  };

  const handleLockXChat = async () => {
    try {
      const res = await api.lockXDmXChat(true);
      setXchatStatus(res.status);
      setThreadXChatUnlocked(false);
      playSfx('pop');
      onNotify('XChat dikunci & PIN tersimpan dihapus.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengunci XChat.', true);
    }
  };

  const patchBridge = async (patch: Partial<XDmBridgeConfig>, toast?: string) => {
    setSavingBridge(true);
    try {
      const res = await api.updateXDmBridge(patch);
      setBridgeData({ config: res.config, stats: res.stats });
      playSfx('pop');
      if (toast) onNotify(toast);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Bridge.', true);
    } finally {
      setSavingBridge(false);
    }
  };

  const handleTestBridge = async () => {
    if (testingBridge) return;
    setTestingBridge(true);
    try {
      const res = await api.testXDmBridge();
      playSfx('success');
      onNotify(`Kartu tes Bridge terkirim ke ${res.delivered} nomor Owner WA!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengirim tes Bridge WA.', true);
    } finally {
      setTestingBridge(false);
    }
  };

  const handleToggleMuteHandle = (rawHandle: string) => {
    if (!bridgeData) return;
    const clean = rawHandle.trim().replace(/^@+/, '').toLowerCase();
    if (!clean) return;
    const isMuted = mutedHandleSet.has(clean);
    const next = isMuted
      ? bridgeData.config.mutedHandles.filter((h) => h !== clean)
      : [...new Set([...bridgeData.config.mutedHandles, clean])];
    void patchBridge(
      { mutedHandles: next },
      isMuted ? `@${clean} di-unmute dari Bridge WA.` : `@${clean} di-mute dari Bridge WA.`
    );
  };

  const handleAddMutedHandle = () => {
    const clean = muteHandleInput.trim().replace(/^@+/, '').toLowerCase();
    if (!clean || !bridgeData) return;
    setMuteHandleInput('');
    if (!mutedHandleSet.has(clean)) {
      const next = [...new Set([...bridgeData.config.mutedHandles, clean])];
      void patchBridge({ mutedHandles: next }, `@${clean} di-mute dari Bridge WA.`);
    }
  };

  const waConnected = waStatus?.status === 'CONNECTED';
  const isRateLimited = Boolean(xRateLimit?.limited || cooldownCountdown > 0);
  const springPill = { type: 'spring' as const, stiffness: 460, damping: 34 };
  const activeHandleLower = activeXConv?.handle?.toLowerCase() ?? '';
  const activeIsMuted = Boolean(activeHandleLower && mutedHandleSet.has(activeHandleLower));

  return (
    <div className="space-y-3">
      {/* ================= WORKSPACE-FIRST MASTHEAD ================= */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="text-[17px] font-semibold tracking-tight text-[var(--fg-primary)]">
            {channel === 'x' ? 'Inbox DM X' : 'Inbox WhatsApp'}
          </h2>

          {channel === 'x' && xSelfHandle && !isRateLimited && (
            <span
              style={{
                color: 'var(--signal-live)',
                backgroundColor: 'var(--signal-live-bg)',
                borderColor: 'var(--signal-live-border)',
              }}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums"
            >
              <span
                style={{ backgroundColor: 'var(--signal-live)' }}
                className="h-1.5 w-1.5 animate-pulse rounded-full"
              />
              @{xSelfHandle}
            </span>
          )}

          {channel === 'x' && isRateLimited && (
            <div
              style={{
                color: 'var(--signal-warn)',
                backgroundColor: 'var(--signal-warn-bg)',
                borderColor: 'var(--signal-warn-border)',
              }}
              className="inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
            >
              <Clock className="h-3 w-3 shrink-0" />
              <span className="font-mono tabular-nums">
                Cooldown X · {formatCooldownClock(cooldownCountdown)}
              </span>
              {xStale && <span className="opacity-75">· Cache</span>}
              <button
                type="button"
                disabled={resettingCooldown}
                onClick={() => void handleResetCooldown()}
                className="ml-0.5 inline-flex items-center gap-1 rounded-full border border-current/25 px-1.5 py-0.2 text-[10px] font-semibold transition-opacity hover:opacity-80 disabled:opacity-50"
                title="Reset cooldown rate-limit dan coba muat ulang"
              >
                <RotateCcw className={`h-2.5 w-2.5 ${resettingCooldown ? 'animate-spin' : ''}`} />
                Reset
              </button>
            </div>
          )}

          {channel === 'wa' && (
            <span
              style={
                waConnected
                  ? {
                      color: 'var(--signal-live)',
                      backgroundColor: 'var(--signal-live-bg)',
                      borderColor: 'var(--signal-live-border)',
                    }
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                waConnected
                  ? ''
                  : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
              }`}
            >
              {waConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {waConnected ? `+${waStatus?.phone ?? ''}` : waStatus?.status || 'Offline'}
            </span>
          )}
        </div>

        {/* Grouped Control Cluster */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Channel Segmented Track */}
          <div className="relative inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
            {(
              [
                { id: 'x', label: 'DM X', icon: Mail },
                { id: 'wa', label: 'Inbox WA', icon: MessageCircle },
              ] as const
            ).map((item) => {
              const active = channel === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (channel !== item.id) {
                      playSfx('water');
                      setChannel(item.id);
                      setMobilePane('list');
                    }
                  }}
                  className={`relative z-10 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                    active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="inbox-channel-pill"
                      transition={prefersReducedMotion ? { duration: 0 } : springPill}
                      className="absolute inset-0 -z-10 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xs"
                    />
                  )}
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                  {item.id === 'x' && xCounts.unread > 0 && (
                    <span
                      style={{
                        color: 'var(--signal-live)',
                        backgroundColor: 'var(--signal-live-bg)',
                      }}
                      className="rounded-full px-1.5 font-mono text-[10px] font-semibold tabular-nums"
                    >
                      {xCounts.unread}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {channel === 'x' && (
            <div className="inline-flex items-center gap-1.5 border-l border-[var(--border-hairline)] pl-2">
              <button
                type="button"
                onClick={() => {
                  playSfx('pop');
                  setShowXChatPanel((v) => !v);
                  setShowBridgePanel(false);
                  setShowNewXDm(false);
                }}
                style={
                  xchatStatus?.unlocked
                    ? {
                        color: 'var(--signal-live)',
                        backgroundColor: 'var(--signal-live-bg)',
                        borderColor: 'var(--signal-live-border)',
                      }
                    : xchatStatus?.selfHasXChatKeys
                      ? {
                          color: 'var(--signal-warn)',
                          backgroundColor: 'var(--signal-warn-bg)',
                          borderColor: 'var(--signal-warn-border)',
                        }
                      : undefined
                }
                className="btn-secondary !min-h-[32px] !px-2.5 !py-1 !text-xs"
                title="Enkripsi XChat E2EE (PIN 4 digit X)"
              >
                {xchatStatus?.unlocked ? <LockOpen className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{xchatStatus?.unlocked ? 'XChat' : 'Unlock XChat'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playSfx('pop');
                  setShowBridgePanel((v) => !v);
                  setShowXChatPanel(false);
                  setShowNewXDm(false);
                }}
                style={
                  bridgeData?.config.enabled
                    ? {
                        color: 'var(--signal-live)',
                        backgroundColor: 'var(--signal-live-bg)',
                        borderColor: 'var(--signal-live-border)',
                      }
                    : undefined
                }
                className="btn-secondary !min-h-[32px] !px-2.5 !py-1 !text-xs"
                title="Real-Time DM X → WhatsApp Bridge"
              >
                <Zap className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Bridge</span>
                <span className="font-mono text-[10px] opacity-80">
                  {bridgeData?.config.enabled ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 border-l border-[var(--border-hairline)] pl-2">
            <button
              type="button"
              onClick={() => {
                playSfx('pop');
                setShowXChatPanel(false);
                setShowBridgePanel(false);
                if (channel === 'x') setShowNewXDm((v) => !v);
                else setShowNewWaDm((v) => !v);
              }}
              className="btn-primary !min-h-[32px] !px-3 !py-1 !text-xs"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span>{channel === 'x' ? 'DM Baru' : 'Chat Baru'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playSfx('pop');
                if (channel === 'x') void loadXInbox(false, true);
                else void loadWaChats(false);
              }}
              className="btn-secondary !min-h-[32px] !px-2 !py-1 !text-xs"
              title="Segarkan percakapan"
              aria-label="Segarkan"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  (channel === 'x' ? loadingXConvs : loadingWaChats) ? 'animate-spin' : ''
                }`}
              />
            </button>

            {channel === 'wa' && waChats.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearWaInbox()}
                className="btn-secondary !min-h-[32px] !px-2 !py-1 !text-xs hover:!border-[var(--signal-err-border)] hover:!text-[var(--signal-err)]"
                title="Hapus riwayat inbox WA lokal"
                aria-label="Hapus riwayat"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ================= COLLAPSIBLE XCHAT PIN PANEL ================= */}
      <AnimatePresence initial={false}>
        {channel === 'x' && showXChatPanel && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
            style={{
              borderColor: xchatStatus?.unlocked ? 'var(--signal-live-border)' : 'var(--signal-warn-border)',
            }}
            className="rounded-xl border bg-[var(--bg-surface)] p-3.5"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {xchatStatus?.unlocked ? (
                  <LockOpen className="h-4 w-4 text-[var(--signal-live)]" />
                ) : (
                  <Lock className="h-4 w-4 text-[var(--signal-warn)]" />
                )}
                <span className="text-xs font-semibold text-[var(--fg-primary)]">
                  {xchatStatus?.unlocked
                    ? 'XChat E2EE Aktif — Baca & Balas DM Terenkripsi'
                    : 'Buka Kunci XChat E2EE (PIN 4 Digit X)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowXChatPanel(false)}
                className="rounded-md p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                aria-label="Tutup panel XChat"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {xchatStatus?.unlocked ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--fg-secondary)]">
                  Kunci E2EE akun{' '}
                  <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg-primary)]">
                    @{xSelfHandle || xchatStatus.userId}
                  </code>{' '}
                  aktif &amp; tersimpan aman di SQLite lokal untuk auto-unlock.
                </p>
                <button
                  type="button"
                  onClick={() => void handleLockXChat()}
                  className="btn-secondary !min-h-[30px] !px-3 !text-xs hover:!border-[var(--signal-err-border)] hover:!text-[var(--signal-err)]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Kunci &amp; Hapus PIN
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                  Akun X modern memakai <strong>XChat E2EE</strong> sehingga API DM lama ditolak (code 349). Masukkan{' '}
                  <strong>PIN 4 digit XChat</strong> kamu untuk membuka dekripsi &amp; balasan langsung (tersimpan lokal saja).
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    autoFocus
                    value={xchatPinInput}
                    onChange={(e) => setXchatPinInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleUnlockXChat();
                    }}
                    placeholder="PIN XChat (4 digit)…"
                    className="field-input w-56 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
                  />
                  <button
                    type="button"
                    disabled={unlockingXChat || !xchatPinInput.trim()}
                    onClick={() => void handleUnlockXChat()}
                    className="btn-primary !min-h-[34px] !px-3.5 !text-xs"
                  >
                    <LockOpen className="h-3.5 w-3.5" />
                    {unlockingXChat ? 'Membuka…' : 'Buka Kunci'}
                  </button>
                </div>
                {xchatStatus?.lastError && (
                  <p className="text-[11px] text-[var(--signal-err)]">{xchatStatus.lastError}</p>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================= COLLAPSIBLE BRIDGE WA DRAWER (HAIRLINE MATRIX) ================= */}
      <AnimatePresence initial={false}>
        {channel === 'x' && showBridgePanel && bridgeData && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
            style={{ borderColor: bridgeData.config.enabled ? 'var(--signal-live-border)' : 'var(--border-strong)' }}
            className="overflow-hidden rounded-xl border bg-[var(--bg-surface)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-[var(--signal-live)]" />
                <div>
                  <span className="text-xs font-semibold text-[var(--fg-primary)]">
                    Bridge Real-Time DM X → WhatsApp Owner
                  </span>
                  <span className="ml-2 hidden font-mono text-[10.5px] text-[var(--fg-secondary)] md:inline">
                    Reply kartu notif WA langsung → terkirim ke X tanpa command
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={testingBridge}
                  onClick={() => void handleTestBridge()}
                  className="btn-secondary !min-h-[28px] !px-2.5 !text-[11px]"
                >
                  <Bell className="h-3 w-3" />
                  {testingBridge ? 'Mengirim…' : 'Tes Notif'}
                </button>
                <button
                  type="button"
                  disabled={savingBridge}
                  onClick={() =>
                    void patchBridge(
                      { enabled: !bridgeData.config.enabled },
                      !bridgeData.config.enabled ? 'Bridge DM X → WA diaktifkan!' : 'Bridge DM X → WA dimatikan.'
                    )
                  }
                  className={
                    bridgeData.config.enabled
                      ? 'btn-primary !min-h-[28px] !px-3 !text-[11px]'
                      : 'btn-secondary !min-h-[28px] !px-3 !text-[11px]'
                  }
                >
                  {bridgeData.config.enabled ? 'Aktif' : 'Nonaktif'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowBridgePanel(false)}
                  className="rounded-md p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                  aria-label="Tutup drawer Bridge"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Shared-Hairline 3-Column Specification Grid */}
            <div className="grid gap-px bg-[var(--border-hairline)] md:grid-cols-3">
              {/* Col 1: Routing Toggles */}
              <div className="space-y-0.5 bg-[var(--bg-surface)] p-3">
                <p className="mb-1.5 px-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                  Filter &amp; Format
                </p>
                <TactileSwitch
                  label="Permintaan DM (Requests)"
                  checked={bridgeData.config.includeRequests}
                  disabled={savingBridge}
                  onChange={(v) => void patchBridge({ includeRequests: v })}
                />
                <TactileSwitch
                  label="Grup DM X"
                  checked={bridgeData.config.includeGroups}
                  disabled={savingBridge}
                  onChange={(v) => void patchBridge({ includeGroups: v })}
                />
                <TactileSwitch
                  label="Teruskan Foto ke WA"
                  checked={bridgeData.config.forwardMedia}
                  disabled={savingBridge}
                  onChange={(v) => void patchBridge({ forwardMedia: v })}
                />
                <TactileSwitch
                  label="Tombol Aksi Cepat"
                  checked={bridgeData.config.interactiveButtons}
                  disabled={savingBridge}
                  onChange={(v) => void patchBridge({ interactiveButtons: v })}
                />
                <TactileSwitch
                  label="Auto-Baca Saat Dibalas"
                  checked={bridgeData.config.autoMarkReadOnReply}
                  disabled={savingBridge}
                  onChange={(v) => void patchBridge({ autoMarkReadOnReply: v })}
                />
              </div>

              {/* Col 2: Quiet Hours & Telemetry */}
              <div className="flex flex-col justify-between gap-3 bg-[var(--bg-surface)] p-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                      <Moon className="h-3 w-3" /> Jam Tenang (DND)
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={bridgeData.config.quietHoursEnabled}
                      disabled={savingBridge}
                      onClick={() => void patchBridge({ quietHoursEnabled: !bridgeData.config.quietHoursEnabled })}
                      style={
                        bridgeData.config.quietHoursEnabled
                          ? { backgroundColor: 'var(--signal-live)', borderColor: 'var(--signal-live)' }
                          : undefined
                      }
                      className={`relative inline-flex h-[18px] w-[32px] items-center rounded-full border transition-colors ${
                        bridgeData.config.quietHoursEnabled
                          ? ''
                          : 'border-[var(--border-strong)] bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                          bridgeData.config.quietHoursEnabled ? 'translate-x-[15px]' : 'translate-x-[2px]'
                        }`}
                      />
                    </button>
                  </div>
                  <div className="flex items-center gap-2 px-1 text-xs">
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={bridgeData.config.quietStartHour}
                      disabled={!bridgeData.config.quietHoursEnabled || savingBridge}
                      onChange={(e) =>
                        void patchBridge({ quietStartHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)) })
                      }
                      className="field-input w-16 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-1 text-center font-mono text-xs tabular-nums text-[var(--fg-primary)] disabled:opacity-45"
                    />
                    <span className="text-[var(--fg-secondary)]">s/d</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={bridgeData.config.quietEndHour}
                      disabled={!bridgeData.config.quietHoursEnabled || savingBridge}
                      onChange={(e) =>
                        void patchBridge({ quietEndHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)) })
                      }
                      className="field-input w-16 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-1 text-center font-mono text-xs tabular-nums text-[var(--fg-primary)] disabled:opacity-45"
                    />
                    <span className="font-mono text-[11px] text-[var(--fg-secondary)]">WIB</span>
                  </div>
                </div>

                <div className="space-y-1 border-t border-[var(--border-hairline)] pt-2.5 text-[11px] text-[var(--fg-secondary)]">
                  <div className="flex items-baseline justify-between gap-2">
                    <span>Penerima Owner</span>
                    <span className="truncate font-mono text-[10.5px] text-[var(--fg-primary)]">
                      {bridgeData.stats.effectiveRecipients.length > 0
                        ? bridgeData.stats.effectiveRecipients.map((p) => `+${p}`).join(', ')
                        : 'Default'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 font-mono text-[10.5px] tabular-nums">
                    <span>Status Engine</span>
                    <span>
                      {bridgeData.stats.trackedConversations} dipantau · {bridgeData.stats.activeReplyBindings} siap reply
                    </span>
                  </div>
                  <div className="pt-1 text-[10px] opacity-80">
                    WA Shortcut: <code className="font-mono">.xbridge</code> · <code className="font-mono">.dm</code> ·{' '}
                    <code className="font-mono">.balas</code>
                  </div>
                </div>
              </div>

              {/* Col 3: Muted Handles */}
              <div className="flex flex-col gap-2 bg-[var(--bg-surface)] p-3">
                <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                  <BellOff className="h-3 w-3" /> Mute @handle ({bridgeData.config.mutedHandles.length})
                </p>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={muteHandleInput}
                    onChange={(e) => setMuteHandleInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddMutedHandle();
                    }}
                    placeholder="@username…"
                    className="field-input flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
                  />
                  <button
                    type="button"
                    disabled={!muteHandleInput.trim() || savingBridge}
                    onClick={handleAddMutedHandle}
                    className="btn-secondary !min-h-[28px] !px-2.5 !text-[11px]"
                  >
                    Mute
                  </button>
                </div>
                <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pt-0.5">
                  {bridgeData.config.mutedHandles.length === 0 ? (
                    <span className="text-[11px] text-[var(--fg-secondary)]/80">
                      Semua akun X aktif meneruskan notifikasi.
                    </span>
                  ) : (
                    bridgeData.config.mutedHandles.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => handleToggleMuteHandle(h)}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--fg-primary)] transition-colors hover:border-[var(--signal-err-border)] hover:text-[var(--signal-err)]"
                        title="Klik untuk unmute"
                      >
                        @{h}
                        <X className="h-2.5 w-2.5" />
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================= COLLAPSIBLE NEW DM COMPOSER ================= */}
      <AnimatePresence initial={false}>
        {((channel === 'x' && showNewXDm) || (channel === 'wa' && showNewWaDm)) && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
            style={{ borderColor: 'var(--signal-live-border)' }}
            className="rounded-xl border bg-[var(--bg-surface)] p-3.5"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--fg-primary)]">
                {channel === 'x' ? 'Mulai DM X ke @username' : 'Kirim DM WhatsApp ke Nomor Baru'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowNewXDm(false);
                  setShowNewWaDm(false);
                }}
                className="rounded-md p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                aria-label="Tutup"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
              <input
                type="text"
                autoFocus
                value={channel === 'x' ? newXHandle : newWaPhone}
                onChange={(e) =>
                  channel === 'x' ? setNewXHandle(e.target.value) : setNewWaPhone(e.target.value)
                }
                placeholder={channel === 'x' ? '@username' : '08123456789'}
                className="field-input rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
              />
              <input
                type="text"
                value={channel === 'x' ? newXText : newWaMsg}
                onChange={(e) =>
                  channel === 'x' ? setNewXText(e.target.value) : setNewWaMsg(e.target.value)
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (channel === 'x') void handleSendNewXDm();
                    else void handleSendNewWaDm();
                  }
                }}
                placeholder={channel === 'x' ? 'Tulis pesan DM X…' : 'Tulis pesan WhatsApp…'}
                className="field-input rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
              />
              <button
                type="button"
                disabled={
                  channel === 'x'
                    ? sendingNewX || !newXHandle.trim() || !newXText.trim()
                    : sendingNewWa || !newWaPhone.trim() || !newWaMsg.trim()
                }
                onClick={() => (channel === 'x' ? void handleSendNewXDm() : void handleSendNewWaDm())}
                className="btn-primary !min-h-[36px] !px-4 !text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                {(channel === 'x' ? sendingNewX : sendingNewWa) ? 'Mengirim…' : 'Kirim'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* X Cookie Missing / Hard Error Banner (hidden when cached conversations are available during cooldown) */}
      {channel === 'x' && (!xConfigured || (xError && xConvs.length === 0)) && (
        <div
          style={{
            color: 'var(--signal-warn)',
            backgroundColor: 'var(--signal-warn-bg)',
            borderColor: 'var(--signal-warn-border)',
          }}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-semibold">
                {!xConfigured ? 'Cookie X belum terpasang' : isRateLimited ? 'Rate-limit X sedang cooldown' : 'Tidak dapat memuat DM X'}
              </div>
              <p className="mt-0.5 opacity-90">
                {xError || 'Pasang auth_token & ct0 di Settings → Koneksi X untuk membaca & membalas DM X.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isRateLimited && (
              <button
                type="button"
                disabled={resettingCooldown}
                onClick={() => void handleResetCooldown()}
                className="btn-secondary !min-h-[30px] !px-3 !text-xs"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${resettingCooldown ? 'animate-spin' : ''}`} />
                Reset Cooldown
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-secondary !min-h-[30px] !px-3 !text-xs"
              >
                <Settings className="h-3.5 w-3.5" />
                Settings X
              </button>
            )}
          </div>
        </div>
      )}

      {/* ================= MASTER-DETAIL INBOX SHELL ================= */}
      <div className="grid h-[calc(100vh-195px)] min-h-[550px] max-h-[840px] overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] lg:grid-cols-[336px_1fr]">
        {/* LEFT PANE: CONVERSATIONS */}
        <div
          className={`flex min-h-0 flex-col border-[var(--border-hairline)] bg-[var(--bg-rail)]/55 lg:border-r ${
            mobilePane === 'thread' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Filter Segmented Track + Search with `/` keycap */}
          <div className="space-y-2 border-b border-[var(--border-hairline)] p-3">
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5">
              {channel === 'x'
                ? (
                    [
                      { id: 'all', label: 'Semua', count: xCounts.all },
                      { id: 'trusted', label: 'Utama', count: xCounts.trusted },
                      { id: 'requests', label: 'Minta', count: xCounts.requests },
                    ] as const
                  ).map((opt) => {
                    const active = xFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setXFilter(opt.id);
                          playSfx('pop');
                        }}
                        className={`relative z-10 flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'text-[var(--fg-primary)]'
                            : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="inbox-x-filter-pill"
                            transition={prefersReducedMotion ? { duration: 0 } : springPill}
                            className="absolute inset-0 -z-10 rounded-md bg-[var(--bg-elevated)] shadow-xs"
                          />
                        )}
                        <span>{opt.label}</span>
                        {opt.count > 0 && (
                          <span className="font-mono text-[10px] tabular-nums opacity-65">{opt.count}</span>
                        )}
                      </button>
                    );
                  })
                : (
                    [
                      { id: 'dm', label: 'DM' },
                      { id: 'group', label: 'Grup' },
                      { id: 'all', label: 'Semua' },
                    ] as const
                  ).map((opt) => {
                    const active = waFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setWaFilter(opt.id);
                          playSfx('pop');
                        }}
                        className={`relative z-10 rounded-md py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'text-[var(--fg-primary)]'
                            : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="inbox-wa-filter-pill"
                            transition={prefersReducedMotion ? { duration: 0 } : springPill}
                            className="absolute inset-0 -z-10 rounded-md bg-[var(--bg-elevated)] shadow-xs"
                          />
                        )}
                        {opt.label}
                      </button>
                    );
                  })}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={channel === 'x' ? xSearch : waSearch}
                onChange={(e) =>
                  channel === 'x' ? setXSearch(e.target.value) : setWaSearch(e.target.value)
                }
                placeholder={channel === 'x' ? 'Cari nama, @handle, pesan…' : 'Cari nama, nomor, pesan…'}
                className="field-input w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-8 text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
              />
              {(channel === 'x' ? xSearch : waSearch) ? (
                <button
                  type="button"
                  onClick={() => (channel === 'x' ? setXSearch('') : setWaSearch(''))}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--fg-secondary)]/70">
                  /
                </kbd>
              )}
            </div>
          </div>

          {/* Scrollable Conversation List */}
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {channel === 'x' ? (
              loadingXConvs && filteredXConvs.length === 0 ? (
                <ConversationSkeletonList />
              ) : filteredXConvs.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-6 py-12 text-center">
                  <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]">
                    <Inbox className="h-5 w-5" />
                  </div>
                  <div className="text-xs font-semibold text-[var(--fg-primary)]">
                    {xSearch ? 'Pencarian tidak ditemukan' : 'Belum ada percakapan DM X'}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--fg-secondary)]">
                    {xSearch
                      ? 'Coba kata kunci atau filter lain.'
                      : 'Tekan "DM Baru" di atas untuk memulai pesan ke @username X.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredXConvs.map((conv) => {
                    const active = conv.conversationId === selectedXId;
                    const verifiedPeer = conv.participants.some(
                      (p) => p.verified && p.screenName === conv.handle
                    );
                    const isMuted = Boolean(conv.handle && mutedHandleSet.has(conv.handle.toLowerCase()));
                    return (
                      <button
                        key={conv.conversationId}
                        type="button"
                        onClick={() => {
                          setSelectedXId(conv.conversationId);
                          setMobilePane('thread');
                          playSfx('pop');
                        }}
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--bg-active)',
                                borderColor: 'var(--border-strong)',
                              }
                            : undefined
                        }
                        className={`group relative flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2.5 text-left transition-colors duration-150 ${
                          active ? '' : 'border-transparent hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {active && (
                          <span
                            style={{ backgroundColor: 'var(--signal-live)' }}
                            className="absolute bottom-2.5 left-0 top-2.5 w-[3px] rounded-r-full"
                          />
                        )}
                        <div className="relative mt-0.5 shrink-0">
                          {conv.avatarUrl ? (
                            <img
                              src={conv.avatarUrl}
                              alt={conv.title}
                              loading="lazy"
                              className="h-10 w-10 rounded-full border border-[var(--border-hairline)] object-cover"
                            />
                          ) : (
                            <div
                              className={`flex h-10 w-10 items-center justify-center rounded-full border text-xs font-semibold ${getAvatarTone(
                                conv.title
                              )}`}
                            >
                              {conv.type === 'GROUP_DM' ? (
                                <Users className="h-4 w-4" />
                              ) : (
                                getInitials(conv.title)
                              )}
                            </div>
                          )}
                          {conv.unread && (
                            <span
                              style={{ backgroundColor: 'var(--signal-live)' }}
                              className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-surface)]"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="flex min-w-0 items-center gap-1 text-[13px] font-semibold text-[var(--fg-primary)]">
                              <span className="truncate">{conv.title}</span>
                              {verifiedPeer && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                              {isMuted && (
                                <BellOff className="h-3 w-3 shrink-0 text-[var(--fg-secondary)]/70" />
                              )}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                              {formatRelativeTime(conv.lastAt)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {conv.handle && (
                              <span className="truncate font-mono text-[10.5px] text-[var(--fg-secondary)]/85">
                                @{conv.handle}
                              </span>
                            )}
                            {!conv.trusted && xFilter === 'all' && (
                              <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 py-0 font-mono text-[9px] uppercase text-[var(--fg-secondary)]">
                                Minta
                              </span>
                            )}
                          </div>
                          <p
                            className={`mt-0.5 truncate text-[11.5px] ${
                              conv.unread
                                ? 'font-medium text-[var(--fg-primary)]'
                                : 'text-[var(--fg-secondary)]'
                            }`}
                          >
                            {conv.lastDirection === 'out' && (
                              <span className="mr-1 text-[var(--fg-secondary)]/80">Anda:</span>
                            )}
                            {conv.lastMessage}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )
            ) : loadingWaChats && filteredWaChats.length === 0 ? (
              <ConversationSkeletonList />
            ) : filteredWaChats.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 py-12 text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <div className="text-xs font-semibold text-[var(--fg-primary)]">
                  Belum ada percakapan WA
                </div>
                <p className="mt-1 text-[11px] text-[var(--fg-secondary)]">
                  Chat masuk WhatsApp akan otomatis muncul secara realtime di sini.
                </p>
              </div>
            ) : (
              <div className="space-y-0.5">
                {filteredWaChats.map((chat) => {
                  const active = chat.chatJid === selectedWaJid;
                  return (
                    <button
                      key={chat.chatJid}
                      type="button"
                      onClick={() => {
                        setSelectedWaJid(chat.chatJid);
                        setMobilePane('thread');
                        playSfx('pop');
                      }}
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--bg-active)',
                              borderColor: 'var(--border-strong)',
                            }
                          : undefined
                      }
                      className={`group relative flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2.5 text-left transition-colors duration-150 ${
                        active ? '' : 'border-transparent hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {active && (
                        <span
                          style={{ backgroundColor: 'var(--signal-live)' }}
                          className="absolute bottom-2.5 left-0 top-2.5 w-[3px] rounded-r-full"
                        />
                      )}
                      <div
                        className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${getAvatarTone(
                          chat.senderName
                        )}`}
                      >
                        {chat.chatType === 'group' ? (
                          <Users className="h-4 w-4" />
                        ) : (
                          getInitials(chat.senderName)
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold text-[var(--fg-primary)]">
                            {chat.senderName}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                            {formatRelativeTime(chat.lastAt)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p className="truncate text-[11.5px] text-[var(--fg-secondary)]">
                            {chat.lastDirection === 'out' && (
                              <span className="mr-1 opacity-75">Anda:</span>
                            )}
                            {chat.lastMessage || '(media)'}
                          </p>
                          {chat.unreadCount > 0 && (
                            <span
                              style={{
                                backgroundColor: 'var(--signal-live)',
                                color: '#09090B',
                              }}
                              className="inline-flex h-4 min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold tabular-nums"
                            >
                              {chat.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT PANE: MESSAGE THREAD + COMPOSER */}
        <div
          className={`relative flex min-h-0 flex-col bg-[var(--bg-canvas)]/55 ${
            mobilePane === 'list' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {channel === 'x' ? (
            !activeXConv ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]">
                  <Mail className="h-5 w-5" />
                </div>
                <div className="text-sm font-semibold text-[var(--fg-primary)]">
                  Pilih percakapan DM X
                </div>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--fg-secondary)]">
                  Klik salah satu chat di sisi kiri untuk membaca &amp; membalas langsung, atau tekan{' '}
                  <kbd className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 font-mono text-[10px]">
                    /
                  </kbd>{' '}
                  untuk mencari.
                </p>
              </div>
            ) : (
              <>
                {/* Active X Chat Header */}
                <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setMobilePane('list')}
                      className="rounded-lg border border-[var(--border-hairline)] p-1.5 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] lg:hidden"
                      aria-label="Kembali ke daftar"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    {activeXConv.avatarUrl ? (
                      <img
                        src={activeXConv.avatarUrl}
                        alt={activeXConv.title}
                        className="h-9 w-9 shrink-0 rounded-full border border-[var(--border-hairline)] object-cover"
                      />
                    ) : (
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${getAvatarTone(
                          activeXConv.title
                        )}`}
                      >
                        {getInitials(activeXConv.title)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                          {activeXConv.title}
                        </span>
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.2 font-mono text-[9.5px] uppercase text-[var(--fg-secondary)]">
                          {activeXConv.trusted ? 'Utama' : 'Minta'}
                        </span>
                        {threadXChatEncrypted && threadXChatUnlocked && (
                          <span
                            style={{
                              color: 'var(--signal-live)',
                              backgroundColor: 'var(--signal-live-bg)',
                              borderColor: 'var(--signal-live-border)',
                            }}
                            className="inline-flex items-center gap-1 rounded border px-1.5 py-0.2 font-mono text-[9.5px] font-medium"
                            title="Pesan terenkripsi end-to-end (XChat E2EE)"
                          >
                            <LockOpen className="h-2.5 w-2.5" />
                            E2EE
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[11px] text-[var(--fg-secondary)]">
                        {activeXConv.handle
                          ? `@${activeXConv.handle}`
                          : `${activeXConv.participants.length} peserta`}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {activeXConv.handle && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggleMuteHandle(activeXConv.handle!)}
                          style={
                            activeIsMuted
                              ? {
                                  color: 'var(--signal-warn)',
                                  borderColor: 'var(--signal-warn-border)',
                                  backgroundColor: 'var(--signal-warn-bg)',
                                }
                              : undefined
                          }
                          className="btn-secondary !min-h-[30px] !px-2 !py-1 !text-[11px]"
                          title={activeIsMuted ? 'Unmute notifikasi Bridge WA' : 'Mute notifikasi Bridge WA untuk akun ini'}
                        >
                          {activeIsMuted ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(`@${activeXConv.handle}`, 'header')}
                          className="btn-secondary !min-h-[30px] !px-2 !py-1 !text-[11px]"
                          title="Salin @handle"
                        >
                          {copiedId === 'header' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <a
                          href={`https://x.com/${activeXConv.handle}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-secondary !min-h-[30px] !px-2.5 !py-1 !text-[11px]"
                          title="Buka profil di X"
                        >
                          <span className="hidden sm:inline">Profil X</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void loadXConversation(activeXConv.conversationId, false, true)}
                      className="btn-secondary !min-h-[30px] !px-2 !py-1 !text-[11px]"
                      title="Muat ulang thread"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingXMsgs ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* X Message Feed */}
                <div
                  ref={xFeedRef}
                  onScroll={() => handleFeedScroll(xFeedRef.current)}
                  className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
                >
                  {loadingXMsgs && xMessages.length === 0 ? (
                    <ThreadSkeleton />
                  ) : xMessages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-[var(--fg-secondary)]">
                      <span>Belum ada pesan terbaca di percakapan ini.</span>
                      {threadXChatEncrypted && !threadXChatUnlocked && (
                        <button
                          type="button"
                          onClick={() => setShowXChatPanel(true)}
                          className="btn-secondary !min-h-[30px] !px-3 !text-xs"
                        >
                          <LockOpen className="h-3.5 w-3.5" />
                          Buka Kunci PIN XChat
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      {xMessages.map((m, idx) => {
                        const prev = idx > 0 ? xMessages[idx - 1] : null;
                        const next = idx < xMessages.length - 1 ? xMessages[idx + 1] : null;
                        const showDay = !prev || !sameCalendarDay(prev.createdAt, m.createdAt);
                        const groupedWithPrev =
                          Boolean(prev) &&
                          !showDay &&
                          prev!.senderId === m.senderId &&
                          parseIsoDate(m.createdAt).getTime() - parseIsoDate(prev!.createdAt).getTime() <
                            3 * 60_000;
                        const groupedWithNext =
                          Boolean(next) &&
                          sameCalendarDay(m.createdAt, next!.createdAt) &&
                          next!.senderId === m.senderId &&
                          parseIsoDate(next!.createdAt).getTime() - parseIsoDate(m.createdAt).getTime() <
                            3 * 60_000;

                        const radiusClass = m.isMine
                          ? `${groupedWithPrev ? 'rounded-tr-md' : 'rounded-tr-2xl'} ${
                              groupedWithNext ? 'rounded-br-md' : 'rounded-br-sm'
                            } rounded-l-2xl`
                          : `${groupedWithPrev ? 'rounded-tl-md' : 'rounded-tl-2xl'} ${
                              groupedWithNext ? 'rounded-bl-md' : 'rounded-bl-sm'
                            } rounded-r-2xl`;

                        return (
                          <div key={m.id}>
                            {showDay && (
                              <div className="my-4 flex items-center justify-center">
                                <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-secondary)]">
                                  {formatDayDivider(m.createdAt)}
                                </span>
                              </div>
                            )}
                            <div
                              className={`group flex items-end gap-1.5 ${
                                m.isMine ? 'justify-end' : 'justify-start'
                              } ${groupedWithPrev ? 'mt-0.5' : 'mt-2.5'}`}
                            >
                              {m.isMine && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyText(m.text, m.id)}
                                  className="mb-1 rounded-md p-1 text-[var(--fg-secondary)] opacity-0 transition-opacity hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)] group-hover:opacity-100"
                                  title="Salin pesan"
                                  aria-label="Salin pesan"
                                >
                                  {copiedId === m.id ? (
                                    <Check className="h-3 w-3 text-[var(--signal-live)]" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              )}

                              <div
                                style={
                                  m.isMine
                                    ? {
                                        backgroundColor: 'var(--signal-live-bg)',
                                        borderColor: 'var(--signal-live-border)',
                                      }
                                    : undefined
                                }
                                className={`max-w-[78%] border px-3.5 py-2 text-[13px] leading-relaxed ${radiusClass} ${
                                  m.isMine
                                    ? 'text-[var(--fg-primary)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                                }`}
                              >
                                {!m.isMine && activeXConv.type === 'GROUP_DM' && !groupedWithPrev && (
                                  <div
                                    style={{ color: 'var(--signal-live)' }}
                                    className="mb-1 text-[11px] font-semibold"
                                  >
                                    {m.senderName}{' '}
                                    <span className="font-mono font-normal opacity-75">
                                      @{m.senderHandle}
                                    </span>
                                  </div>
                                )}
                                {m.mediaType && (
                                  <div className="mb-1.5 space-y-1.5">
                                    <div className="flex items-center gap-2">
                                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[var(--fg-secondary)]">
                                        {X_MEDIA_BADGE[m.mediaType]}
                                      </span>
                                      {m.mediaUrl && (
                                        <a
                                          href={m.mediaUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          style={{ color: 'var(--signal-live)' }}
                                          className="inline-flex items-center gap-0.5 text-[11px] underline-offset-2 hover:underline"
                                        >
                                          Buka lampiran
                                          <ArrowUpRight className="h-3 w-3" />
                                        </a>
                                      )}
                                    </div>
                                    {m.mediaType === 'photo' && m.mediaUrl && (
                                      <a href={m.mediaUrl} target="_blank" rel="noreferrer" className="block">
                                        <img
                                          src={`/api/media-proxy?url=${encodeURIComponent(m.mediaUrl)}`}
                                          alt="Lampiran DM X"
                                          loading="lazy"
                                          onError={(e) => {
                                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                                          }}
                                          className="max-h-56 rounded-lg border border-[var(--border-hairline)] object-cover"
                                        />
                                      </a>
                                    )}
                                  </div>
                                )}
                                <div className="whitespace-pre-wrap break-words">{m.text}</div>
                                {!groupedWithNext && (
                                  <div className="mt-1 flex items-center justify-end gap-1 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                                    <span>{formatClock(m.createdAt)}</span>
                                    {m.isMine && (
                                      <CheckCheck
                                        style={{ color: 'var(--signal-live)' }}
                                        className="h-3 w-3"
                                      />
                                    )}
                                  </div>
                                )}
                              </div>

                              {!m.isMine && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyText(m.text, m.id)}
                                  className="mb-1 rounded-md p-1 text-[var(--fg-secondary)] opacity-0 transition-opacity hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)] group-hover:opacity-100"
                                  title="Salin pesan"
                                  aria-label="Salin pesan"
                                >
                                  {copiedId === m.id ? (
                                    <Check className="h-3 w-3 text-[var(--signal-live)]" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div ref={xBottomRef} />
                </div>

                {/* Scroll-to-bottom floating pill */}
                <AnimatePresence>
                  {showScrollBottom && (
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }}
                      transition={{ duration: 0.14 }}
                      onClick={() =>
                        xBottomRef.current?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' })
                      }
                      className="absolute bottom-[96px] right-5 z-10 inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--fg-primary)] shadow-md hover:bg-[var(--bg-elevated)]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                      Terbaru
                    </motion.button>
                  )}
                </AnimatePresence>

                {/* Inline XChat E2EE Locked Banner */}
                {threadXChatEncrypted && !threadXChatUnlocked && (
                  <div
                    style={{
                      backgroundColor: 'var(--signal-warn-bg)',
                      borderColor: 'var(--signal-warn-border)',
                    }}
                    className="flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 text-[var(--fg-primary)]">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--signal-warn)]" />
                      <span>
                        Obrolan ini memakai <strong>XChat E2EE</strong>. Buka dengan PIN 4 digit untuk membaca &amp; membalas.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playSfx('pop');
                        setShowXChatPanel(true);
                        setShowBridgePanel(false);
                      }}
                      className="btn-secondary !min-h-[28px] !px-2.5 !py-1 !text-[11px]"
                    >
                      <LockOpen className="h-3 w-3" />
                      Buka PIN
                    </button>
                  </div>
                )}

                {/* X Reply Composer */}
                <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
                  <AnimatePresence initial={false}>
                    {showQuickReplies && (
                      <motion.div
                        initial={prefersReducedMotion ? false : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                        transition={{ duration: 0.14 }}
                        className="mb-2 flex flex-wrap gap-1.5 overflow-hidden"
                      >
                        {QUICK_REPLIES.map((qr) => (
                          <button
                            key={qr}
                            type="button"
                            onClick={() => {
                              setXReplyText((prev) => (prev ? `${prev} ${qr}` : qr));
                              xTextareaRef.current?.focus();
                              playSfx('pop');
                            }}
                            className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                          >
                            {qr}
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="flex items-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowQuickReplies((v) => !v);
                        playSfx('pop');
                      }}
                      style={
                        showQuickReplies
                          ? {
                              color: 'var(--signal-live)',
                              borderColor: 'var(--signal-live-border)',
                              backgroundColor: 'var(--signal-live-bg)',
                            }
                          : undefined
                      }
                      className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
                      title="Balasan cepat"
                      aria-label="Balasan cepat"
                    >
                      <Sparkles className="h-4 w-4" />
                    </button>

                    <textarea
                      ref={xTextareaRef}
                      rows={1}
                      value={xReplyText}
                      onChange={(e) => setXReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendXReply();
                        }
                      }}
                      placeholder={`Balas ${
                        activeXConv.handle ? `@${activeXConv.handle}` : activeXConv.title
                      } di X…`}
                      className="field-input max-h-32 min-h-[40px] flex-1 resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[13px] leading-snug text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
                    />

                    <button
                      type="button"
                      disabled={sendingX || !xReplyText.trim() || !xConfigured}
                      onClick={() => void handleSendXReply()}
                      className="btn-primary !min-h-[40px] shrink-0 !rounded-xl !px-4 !text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {sendingX ? 'Mengirim…' : 'Kirim'}
                    </button>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-[var(--fg-secondary)]/75">
                    <span>Enter kirim · Shift+Enter baris baru · Alt+↑↓ pindah chat</span>
                    {xReplyText.length > 0 && (
                      <span className="font-mono tabular-nums">
                        {xReplyText.length.toLocaleString('id-ID')} karakter
                      </span>
                    )}
                  </div>
                </div>
              </>
            )
          ) : !activeWaChat ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]">
                <User className="h-5 w-5" />
              </div>
              <div className="text-sm font-semibold text-[var(--fg-primary)]">
                Pilih percakapan WhatsApp
              </div>
              <p className="mt-1 max-w-xs text-xs text-[var(--fg-secondary)]">
                Klik chat di kiri untuk membalas, atau tekan <strong>Chat Baru</strong>.
              </p>
            </div>
          ) : (
            <>
              {/* Active WA Chat Header */}
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMobilePane('list')}
                    className="rounded-lg border border-[var(--border-hairline)] p-1.5 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] lg:hidden"
                    aria-label="Kembali"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${getAvatarTone(
                      activeWaChat.senderName
                    )}`}
                  >
                    {activeWaChat.chatType === 'group' ? (
                      <Users className="h-4 w-4" />
                    ) : (
                      getInitials(activeWaChat.senderName)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                      {activeWaChat.senderName}
                    </div>
                    <div className="truncate font-mono text-[11px] text-[var(--fg-secondary)]">
                      {activeWaChat.senderPhone ? `+${activeWaChat.senderPhone}` : activeWaChat.chatJid}
                    </div>
                  </div>
                </div>
                {activeWaChat.senderPhone && (
                  <button
                    type="button"
                    onClick={() => void handleCopyText(`+${activeWaChat.senderPhone}`, 'wa-header')}
                    className="btn-secondary !min-h-[30px] !px-2 !py-1 !text-[11px]"
                    title="Salin nomor"
                  >
                    {copiedId === 'wa-header' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                )}
              </div>

              {/* WA Message Feed (with concentric 3-min grouping & hover copy) */}
              <div
                ref={waFeedRef}
                onScroll={() => handleFeedScroll(waFeedRef.current)}
                className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
              >
                {loadingWaMsgs && waMessages.length === 0 ? (
                  <ThreadSkeleton />
                ) : (
                  <div className="space-y-0.5">
                    {waMessages.map((m, idx) => {
                      const prev = idx > 0 ? waMessages[idx - 1] : null;
                      const next = idx < waMessages.length - 1 ? waMessages[idx + 1] : null;
                      const showDay = !prev || !sameCalendarDay(prev.createdAt, m.createdAt);
                      const isOut = m.direction === 'out';
                      const groupedWithPrev =
                        Boolean(prev) &&
                        !showDay &&
                        prev!.direction === m.direction &&
                        parseIsoDate(m.createdAt).getTime() - parseIsoDate(prev!.createdAt).getTime() <
                          3 * 60_000;
                      const groupedWithNext =
                        Boolean(next) &&
                        sameCalendarDay(m.createdAt, next!.createdAt) &&
                        next!.direction === m.direction &&
                        parseIsoDate(next!.createdAt).getTime() - parseIsoDate(m.createdAt).getTime() <
                          3 * 60_000;

                      const radiusClass = isOut
                        ? `${groupedWithPrev ? 'rounded-tr-md' : 'rounded-tr-2xl'} ${
                            groupedWithNext ? 'rounded-br-md' : 'rounded-br-sm'
                          } rounded-l-2xl`
                        : `${groupedWithPrev ? 'rounded-tl-md' : 'rounded-tl-2xl'} ${
                            groupedWithNext ? 'rounded-bl-md' : 'rounded-bl-sm'
                          } rounded-r-2xl`;

                      return (
                        <div key={m.id}>
                          {showDay && (
                            <div className="my-4 flex items-center justify-center">
                              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-secondary)]">
                                {formatDayDivider(m.createdAt)}
                              </span>
                            </div>
                          )}
                          <div
                            className={`group flex items-end gap-1.5 ${
                              isOut ? 'justify-end' : 'justify-start'
                            } ${groupedWithPrev ? 'mt-0.5' : 'mt-2.5'}`}
                          >
                            {isOut && (
                              <button
                                type="button"
                                onClick={() => void handleCopyText(m.body, m.id)}
                                className="mb-1 rounded-md p-1 text-[var(--fg-secondary)] opacity-0 transition-opacity hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)] group-hover:opacity-100"
                                title="Salin pesan"
                              >
                                {copiedId === m.id ? (
                                  <Check className="h-3 w-3 text-[var(--signal-live)]" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            )}
                            <div
                              style={
                                isOut
                                  ? {
                                      backgroundColor: 'var(--signal-live-bg)',
                                      borderColor: 'var(--signal-live-border)',
                                    }
                                  : undefined
                              }
                              className={`max-w-[78%] border px-3.5 py-2 text-[13px] leading-relaxed ${radiusClass} ${
                                isOut
                                  ? 'text-[var(--fg-primary)]'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                              }`}
                            >
                              {m.mediaType && (
                                <div className="mb-1 inline-block rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[var(--fg-secondary)]">
                                  {WA_MEDIA_BADGE[m.mediaType]}
                                </div>
                              )}
                              <div className="whitespace-pre-wrap break-words">{m.body}</div>
                              {!groupedWithNext && (
                                <div className="mt-1 flex items-center justify-end gap-1 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                                  <span>{formatClock(m.createdAt)}</span>
                                  {isOut && (
                                    <CheckCheck
                                      style={{ color: 'var(--signal-live)' }}
                                      className="h-3 w-3"
                                    />
                                  )}
                                </div>
                              )}
                            </div>
                            {!isOut && (
                              <button
                                type="button"
                                onClick={() => void handleCopyText(m.body, m.id)}
                                className="mb-1 rounded-md p-1 text-[var(--fg-secondary)] opacity-0 transition-opacity hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)] group-hover:opacity-100"
                                title="Salin pesan"
                              >
                                {copiedId === m.id ? (
                                  <Check className="h-3 w-3 text-[var(--signal-live)]" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div ref={waBottomRef} />
              </div>

              {/* WA Reply Composer */}
              <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
                <div className="flex items-end gap-2">
                  <textarea
                    ref={waTextareaRef}
                    rows={1}
                    value={waReplyText}
                    onChange={(e) => setWaReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendWaReply();
                      }
                    }}
                    placeholder={`Balas ${activeWaChat.senderName} di WhatsApp…`}
                    className="field-input max-h-32 min-h-[40px] flex-1 resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[13px] leading-snug text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
                  />
                  <button
                    type="button"
                    disabled={sendingWa || !waReplyText.trim() || !waConnected}
                    onClick={() => void handleSendWaReply()}
                    className="btn-primary !min-h-[40px] shrink-0 !rounded-xl !px-4 !text-xs"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sendingWa ? 'Mengirim…' : 'Kirim'}
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-[var(--fg-secondary)]/75">
                  <span>Enter kirim · Shift+Enter baris baru</span>
                  {waReplyText.length > 0 && (
                    <span className="font-mono tabular-nums">
                      {waReplyText.length.toLocaleString('id-ID')} karakter
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
