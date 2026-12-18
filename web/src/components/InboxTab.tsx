import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useShouldReduceMotion } from '@animate-ui/react/utils/motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Copy,
  Inbox,
  Lock,
  LockOpen,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  Moon,
  RefreshCw,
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
  'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  'bg-sky-500/15 text-sky-400 border-sky-500/25',
  'bg-violet-500/15 text-violet-400 border-violet-500/25',
  'bg-amber-500/15 text-amber-400 border-amber-500/25',
  'bg-rose-500/15 text-rose-400 border-rose-500/25',
  'bg-teal-500/15 text-teal-400 border-teal-500/25',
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

function ConversationSkeletonList() {
  return (
    <div className="space-y-1 p-2">
      {Array.from({ length: 6 }).map((_, idx) => (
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
            className={`h-12 animate-pulse rounded-2xl ${
              mine
                ? 'w-52 bg-[var(--signal-live-bg)]'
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
  const [copiedId, setCopiedId] = useState(false);
  const [showQuickReplies, setShowQuickReplies] = useState(false);

  // --- X (Twitter) DM state ---
  const [xFilter, setXFilter] = useState<'all' | 'trusted' | 'requests'>('all');
  const [xSearch, setXSearch] = useState('');
  const [xConfigured, setXConfigured] = useState(true);
  const [xSelfHandle, setXSelfHandle] = useState<string | null>(null);
  const [xError, setXError] = useState<string | null>(null);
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

  const xBottomRef = useRef<HTMLDivElement | null>(null);
  const xTextareaRef = useRef<HTMLTextAreaElement | null>(null);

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
  const waBottomRef = useRef<HTMLDivElement | null>(null);
  const waTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadXInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingXConvs(true);
      setXError(null);
      try {
        const res = await api.getXDmInbox();
        setXConfigured(res.configured);
        setXSelfHandle(res.selfHandle);
        setXConvs(res.conversations);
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
    async (conversationId: string, silent = false) => {
      if (!silent) setLoadingXMsgs(true);
      try {
        const res = await api.getXDmConversation(conversationId);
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

  useEffect(() => {
    if (channel === 'x') {
      void loadXInbox(false);
    } else {
      void loadWaChats(false);
    }
  }, [channel, loadXInbox, loadWaChats]);

  useEffect(() => {
    if (inboxVersion === 0) return;
    if (channel === 'x') {
      void loadXInbox(true);
      if (selectedXId) void loadXConversation(selectedXId, true);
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
    void loadXConversation(selectedXId, false);
  }, [channel, selectedXId, loadXConversation]);

  useEffect(() => {
    if (channel !== 'wa' || !selectedWaJid) return;
    void loadWaMessages(selectedWaJid, false);
  }, [channel, selectedWaJid, loadWaMessages]);

  // Active-tab live polling (every 10s when tab is visible) so new X DMs / replies appear smoothly in real time
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (channel === 'x') {
        void loadXInbox(true);
        if (selectedXId) void loadXConversation(selectedXId, true);
      } else {
        void loadWaChats(true);
        if (selectedWaJid) void loadWaMessages(selectedWaJid, true);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [channel, loadXInbox, loadXConversation, selectedXId, loadWaChats, loadWaMessages, selectedWaJid]);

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

  // Auto-size reply textareas smoothly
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
    if (!q) return waChats;
    return waChats.filter(
      (c) =>
        c.senderName.toLowerCase().includes(q) ||
        (c.senderPhone ?? '').toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
    );
  }, [waChats, waSearch]);

  const activeWaChat = useMemo(
    () => waChats.find((c) => c.chatJid === selectedWaJid) ?? null,
    [waChats, selectedWaJid]
  );

  const handleCopyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(true);
      playSfx('pop');
      setTimeout(() => setCopiedId(false), 1600);
    } catch {
      onNotify('Gagal menyalin ke clipboard.', true);
    }
  };

  const handleSendXReply = async () => {
    if (!activeXConv) return;
    const text = xReplyText.trim();
    if (!text || sendingX) return;
    setSendingX(true);
    try {
      const res = await api.sendXDmReply({
        conversationId: activeXConv.conversationId,
        text,
      });
      setXReplyText('');
      setShowQuickReplies(false);
      setXMessages((prev) => [...prev, res.message]);
      playSfx('success');
      void loadXInbox(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengirim balasan DM X.', true);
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
      await loadXInbox(true);
      setSelectedXId(res.conversationId);
      setMobilePane('thread');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengirim DM X baru.', true);
    } finally {
      setSendingNewX(false);
    }
  };

  const handleSendWaReply = async () => {
    if (!activeWaChat) return;
    const text = waReplyText.trim();
    if (!text || sendingWa) return;
    setSendingWa(true);
    try {
      const res = await api.replyWaInbox({
        chatJid: activeWaChat.chatJid,
        text,
        accountId: activeWaChat.accountId,
        senderName: activeWaChat.senderName,
      });
      setWaReplyText('');
      setShowQuickReplies(false);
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

  const loadBridgeStatus = useCallback(async () => {
    try {
      const data = await api.getXDmBridge();
      setBridgeData(data);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    void loadBridgeStatus();
  }, [loadBridgeStatus, inboxVersion]);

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
        void loadXConversation(selectedXId, false);
      }
      void loadXInbox(true);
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

  const handleAddMutedHandle = () => {
    const clean = muteHandleInput.trim().replace(/^@+/, '').toLowerCase();
    if (!clean || !bridgeData) return;
    const next = [...new Set([...bridgeData.config.mutedHandles, clean])];
    setMuteHandleInput('');
    void patchBridge({ mutedHandles: next }, `@${clean} di-mute dari Bridge WA.`);
  };

  const handleRemoveMutedHandle = (handle: string) => {
    if (!bridgeData) return;
    const next = bridgeData.config.mutedHandles.filter((h) => h !== handle);
    void patchBridge({ mutedHandles: next }, `@${handle} di-unmute.`);
  };

  const waConnected = waStatus?.status === 'CONNECTED';
  const springPill = { type: 'spring' as const, stiffness: 460, damping: 34 };

  return (
    <div className="space-y-3.5">
      {/* Compact Command Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold tracking-tight text-[var(--fg-primary)]">
              {channel === 'x' ? 'Inbox DM X' : 'Inbox WhatsApp'}
            </h2>
            {channel === 'x' && xSelfHandle && (
              <span
                style={{
                  color: 'var(--signal-live)',
                  backgroundColor: 'var(--signal-live-bg)',
                  borderColor: 'var(--signal-live-border)',
                }}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium"
              >
                <span
                  style={{ backgroundColor: 'var(--signal-live)' }}
                  className="h-1.5 w-1.5 animate-pulse rounded-full"
                />
                @{xSelfHandle} · Live
              </span>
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
          <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
            {channel === 'x' ? (
              <>
                Balas DM X langsung di sini atau dari WhatsApp Bot:{' '}
                <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg-primary)]">
                  .dm
                </code>{' '}
                <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg-primary)]">
                  .dm 1
                </code>{' '}
                <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg-primary)]">
                  .balas 1/@user pesan
                </code>
              </>
            ) : (
              <>
                Percakapan WhatsApp lokal &amp; balas cepat via{' '}
                <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg-primary)]">
                  .wadm
                </code>{' '}
                /{' '}
                <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg-primary)]">
                  .wabalas
                </code>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Liquid Segmented Channel Switcher */}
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
                  className={`relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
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
                      className="rounded-full px-1.5 py-0.2 font-mono text-[10px] font-semibold"
                    >
                      {xCounts.unread}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {channel === 'x' && (
            <>
              <button
                type="button"
                onClick={() => {
                  playSfx('pop');
                  setShowXChatPanel((v) => !v);
                  setShowBridgePanel(false);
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
                className="btn-secondary !min-h-[34px] !px-2.5 !py-1.5 !text-xs"
                title="Buka atau kunci enkripsi XChat E2EE dengan PIN 4 digit X"
              >
                {xchatStatus?.unlocked ? (
                  <LockOpen className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
                <span>{xchatStatus?.unlocked ? 'XChat Aktif' : 'Unlock XChat'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playSfx('pop');
                  setShowBridgePanel((v) => !v);
                  setShowXChatPanel(false);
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
                className="btn-secondary !min-h-[34px] !px-2.5 !py-1.5 !text-xs"
                title="Pengaturan Real-Time DM X → WhatsApp Bridge"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>Bridge WA {bridgeData?.config.enabled ? '· ON' : '· OFF'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              playSfx('pop');
              if (channel === 'x') setShowNewXDm((v) => !v);
              else setShowNewWaDm((v) => !v);
            }}
            className="btn-primary !min-h-[34px] !px-3 !py-1.5 !text-xs"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            {channel === 'x' ? 'DM Baru' : 'Chat WA Baru'}
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('pop');
              if (channel === 'x') void loadXInbox(false);
              else void loadWaChats(false);
            }}
            className="btn-secondary !min-h-[34px] !px-2.5 !py-1.5 !text-xs"
            title="Segarkan percakapan"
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
              className="btn-secondary !min-h-[34px] !px-2.5 !py-1.5 !text-xs hover:!border-[var(--signal-err-border)] hover:!text-[var(--signal-err)]"
              title="Hapus riwayat inbox WA lokal"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible XChat E2EE PIN Unlock Panel */}
      <AnimatePresence initial={false}>
        {channel === 'x' && showXChatPanel && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            style={{
              borderColor: xchatStatus?.unlocked ? 'var(--signal-live-border)' : 'var(--signal-warn-border)',
            }}
            className="rounded-xl border bg-[var(--bg-surface)] p-3.5 shadow-sm"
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
                    ? 'XChat E2EE Terbuka — Siap Baca & Balas DM Terenkripsi'
                    : 'Buka Kunci XChat E2EE (PIN 4 Digit X)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowXChatPanel(false)}
                className="rounded-md p-1 text-[var(--fg-tertiary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {xchatStatus?.unlocked ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--fg-secondary)]">
                  Kunci E2EE akun <code className="font-mono text-[var(--fg-primary)]">@{xSelfHandle || xchatStatus.userId}</code> aktif di memori lokal dan auto-unlock tersimpan aman di SQLite lokal.
                </p>
                <button
                  type="button"
                  onClick={() => void handleLockXChat()}
                  className="btn-secondary !min-h-[32px] !px-3 !text-xs hover:!border-[var(--signal-err-border)] hover:!text-[var(--signal-err)]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Kunci &amp; Hapus PIN
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-[var(--fg-secondary)]">
                  Akun X modern memakai <strong>XChat (E2EE)</strong> sehingga API DM lama ditolak X (code 349). Masukkan <strong>PIN XChat 4 digit</strong> yang kamu buat di aplikasi X agar RelayHub bisa mendekripsi &amp; membalas DM terenkripsi langsung (PIN hanya disimpan lokal di server kamu).
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    value={xchatPinInput}
                    onChange={(e) => setXchatPinInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleUnlockXChat();
                    }}
                    placeholder="Masukkan PIN XChat (misal 4 digit)…"
                    className="input-field !max-w-[240px] !py-1.5 font-mono !text-xs"
                  />
                  <button
                    type="button"
                    disabled={unlockingXChat || !xchatPinInput.trim()}
                    onClick={() => void handleUnlockXChat()}
                    className="btn-primary !min-h-[34px] !px-3.5 !text-xs"
                  >
                    <LockOpen className="h-3.5 w-3.5" />
                    {unlockingXChat ? 'Membuka…' : 'Buka Kunci XChat'}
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

      {/* Collapsible Feature #1 Advance: Real-Time X DM -> WhatsApp Bridge Drawer */}
      <AnimatePresence initial={false}>
        {channel === 'x' && showBridgePanel && bridgeData && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            style={{ borderColor: bridgeData.config.enabled ? 'var(--signal-live-border)' : 'var(--border-strong)' }}
            className="rounded-xl border bg-[var(--bg-surface)] p-4 shadow-sm"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-[var(--signal-live)]" />
                <div>
                  <span className="text-xs font-semibold text-[var(--fg-primary)]">
                    Bridge Real-Time DM X → WhatsApp Owner
                  </span>
                  <p className="text-[11px] text-[var(--fg-secondary)]">
                    DM X baru otomatis masuk ke WA Owner · cukup <strong>Reply (Quote)</strong> kartunya untuk balas tanpa command!
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testingBridge}
                  onClick={() => void handleTestBridge()}
                  className="btn-secondary !min-h-[30px] !px-2.5 !text-[11px]"
                >
                  <Bell className="h-3 w-3" />
                  {testingBridge ? 'Mengirim…' : 'Tes Notif WA'}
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
                      ? 'btn-primary !min-h-[30px] !px-3 !text-[11px]'
                      : 'btn-secondary !min-h-[30px] !px-3 !text-[11px]'
                  }
                >
                  {bridgeData.config.enabled ? 'Aktif (Matikan)' : 'Nonaktif (Aktifkan)'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowBridgePanel(false)}
                  className="rounded-md p-1 text-[var(--fg-tertiary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {/* Toggle Matrix */}
              <div className="space-y-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/40 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-tertiary)]">
                  Filter &amp; Format
                </p>
                {(
                  [
                    { key: 'includeRequests', label: 'Permintaan DM (Requests)' },
                    { key: 'includeGroups', label: 'Grup DM X' },
                    { key: 'forwardMedia', label: 'Teruskan Foto ke WA' },
                    { key: 'interactiveButtons', label: 'Tombol Aksi Cepat di WA' },
                    { key: 'autoMarkReadOnReply', label: 'Auto-Baca Saat Dibalas' },
                  ] as const
                ).map((item) => {
                  const checked = bridgeData.config[item.key];
                  return (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-center justify-between gap-2 text-xs text-[var(--fg-primary)]"
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={savingBridge}
                        onChange={(e) => void patchBridge({ [item.key]: e.target.checked })}
                        className="h-3.5 w-3.5 accent-[var(--signal-live)]"
                      />
                    </label>
                  );
                })}
              </div>

              {/* Quiet Hours & Recipients */}
              <div className="space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/40 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-tertiary)]">
                    <Moon className="h-3 w-3" /> Jam Tenang (DND)
                  </span>
                  <input
                    type="checkbox"
                    checked={bridgeData.config.quietHoursEnabled}
                    disabled={savingBridge}
                    onChange={(e) => void patchBridge({ quietHoursEnabled: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[var(--signal-live)]"
                  />
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={bridgeData.config.quietStartHour}
                    disabled={!bridgeData.config.quietHoursEnabled || savingBridge}
                    onChange={(e) =>
                      void patchBridge({ quietStartHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)) })
                    }
                    className="input-field !w-16 !py-1 text-center font-mono !text-xs"
                  />
                  <span className="text-[var(--fg-tertiary)]">s/d</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={bridgeData.config.quietEndHour}
                    disabled={!bridgeData.config.quietHoursEnabled || savingBridge}
                    onChange={(e) =>
                      void patchBridge({ quietEndHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)) })
                    }
                    className="input-field !w-16 !py-1 text-center font-mono !text-xs"
                  />
                  <span className="text-[11px] text-[var(--fg-tertiary)]">WIB</span>
                </div>
                <div className="border-t border-[var(--border-hairline)] pt-2 text-[11px] text-[var(--fg-secondary)]">
                  <div>
                    Penerima WA:{' '}
                    <span className="font-mono text-[var(--fg-primary)]">
                      {bridgeData.stats.effectiveRecipients.length > 0
                        ? bridgeData.stats.effectiveRecipients.map((p) => `+${p}`).join(', ')
                        : 'Owner default'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-[var(--fg-tertiary)]">
                    {bridgeData.stats.trackedConversations} chat dipantau · {bridgeData.stats.activeReplyBindings} kartu siap direct-reply
                  </div>
                </div>
              </div>

              {/* Muted Handles */}
              <div className="space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/40 p-2.5">
                <p className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-tertiary)]">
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
                    className="input-field !py-1 !text-xs"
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
                <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
                  {bridgeData.config.mutedHandles.length === 0 ? (
                    <span className="text-[11px] text-[var(--fg-tertiary)]">Belum ada akun yang di-mute.</span>
                  ) : (
                    bridgeData.config.mutedHandles.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => handleRemoveMutedHandle(h)}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-primary)] hover:border-[var(--signal-err-border)] hover:text-[var(--signal-err)]"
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

      {/* Collapsible New DM Composer Bar */}
      <AnimatePresence initial={false}>
        {((channel === 'x' && showNewXDm) || (channel === 'wa' && showNewWaDm)) && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            style={{ borderColor: 'var(--signal-live-border)' }}
            className="rounded-xl border bg-[var(--bg-surface)] p-3.5 shadow-sm"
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
                className="rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                aria-label="Tutup"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-[210px_1fr_auto]">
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
                  if (e.key === 'Escape') {
                    setShowNewXDm(false);
                    setShowNewWaDm(false);
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (channel === 'x') void handleSendNewXDm();
                    else void handleSendNewWaDm();
                  }
                }}
                placeholder={channel === 'x' ? 'Tulis pesan DM X...' : 'Tulis pesan WhatsApp...'}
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
                {(channel === 'x' ? sendingNewX : sendingNewWa) ? 'Mengirim...' : 'Kirim'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* X Cookie Warning / Error Banner */}
      {channel === 'x' && (!xConfigured || xError) && (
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
                {!xConfigured ? 'Cookie X belum terpasang' : 'Tidak dapat memuat DM X'}
              </div>
              <p className="mt-0.5 opacity-90">
                {xError || 'Pasang auth_token & ct0 di Settings → Koneksi X untuk membaca & membalas DM X.'}
              </p>
            </div>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-secondary !min-h-[32px] !px-3 !text-xs"
            >
              <Settings className="h-3.5 w-3.5" />
              Buka Settings X
            </button>
          )}
        </div>
      )}

      {/* ================= MASTER-DETAIL INBOX SHELL ================= */}
      <div className="grid h-[calc(100vh-225px)] min-h-[540px] max-h-[820px] overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-sm lg:grid-cols-[340px_1fr]">
        {/* LEFT PANE: CONVERSATIONS */}
        <div
          className={`flex min-h-0 flex-col border-[var(--border-hairline)] bg-[var(--bg-rail)]/65 lg:border-r ${
            mobilePane === 'thread' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Filter Pills + Search */}
          <div className="space-y-2.5 border-b border-[var(--border-hairline)] p-3">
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
                          <span className="font-mono text-[10px] opacity-65">{opt.count}</span>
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
                type="text"
                value={channel === 'x' ? xSearch : waSearch}
                onChange={(e) =>
                  channel === 'x' ? setXSearch(e.target.value) : setWaSearch(e.target.value)
                }
                placeholder={
                  channel === 'x' ? 'Cari nama, @handle, pesan...' : 'Cari nama, nomor, pesan...'
                }
                className="field-input w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-7 text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
              />
              {(channel === 'x' ? xSearch : waSearch) && (
                <button
                  type="button"
                  onClick={() => (channel === 'x' ? setXSearch('') : setWaSearch(''))}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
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
                      ? 'Coba kata kunci lain atau bersihkan filter pencarian.'
                      : 'Tekan Refresh untuk menyinkronkan DM X atau mulai DM baru ke @username.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredXConvs.map((conv) => {
                    const active = conv.conversationId === selectedXId;
                    const verifiedPeer = conv.participants.some(
                      (p) => p.verified && p.screenName === conv.handle
                    );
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
                          active
                            ? ''
                            : 'border-transparent hover:bg-[var(--bg-hover)]'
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
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1 text-[13px] font-semibold text-[var(--fg-primary)]">
                              <span className="truncate">{conv.title}</span>
                              {verifiedPeer && (
                                <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                              )}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[var(--fg-secondary)]">
                              {formatRelativeTime(conv.lastAt)}
                            </span>
                          </div>
                          {conv.handle && (
                            <div className="truncate font-mono text-[10.5px] text-[var(--fg-secondary)]/85">
                              @{conv.handle}
                            </div>
                          )}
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
                          <span className="shrink-0 font-mono text-[10px] text-[var(--fg-secondary)]">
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
                              className="inline-flex h-4 min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold"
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
          className={`flex min-h-0 flex-col bg-[var(--bg-canvas)]/55 ${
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
                  Klik salah satu chat di sisi kiri untuk membaca riwayat pesan &amp; membalas langsung ke X, atau tekan <strong>DM Baru</strong>.
                </p>
              </div>
            ) : (
              <>
                {/* Active X Chat Header */}
                <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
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
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[var(--fg-secondary)]">
                          {activeXConv.trusted ? 'Utama' : 'Minta'}
                        </span>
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
                          onClick={() => void handleCopyText(`@${activeXConv.handle}`)}
                          className="btn-secondary !min-h-[30px] !px-2 !py-1 !text-[11px]"
                          title="Salin @handle"
                        >
                          {copiedId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <a
                          href={`https://x.com/${activeXConv.handle}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-secondary !min-h-[30px] !px-2.5 !py-1 !text-[11px]"
                          title="Buka profil di X"
                        >
                          Profil X
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void loadXConversation(activeXConv.conversationId, false)}
                      className="btn-secondary !min-h-[30px] !px-2 !py-1 !text-[11px]"
                      title="Muat ulang thread"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingXMsgs ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* X Message Feed */}
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                  {loadingXMsgs && xMessages.length === 0 ? (
                    <ThreadSkeleton />
                  ) : xMessages.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs text-[var(--fg-secondary)]">
                      Belum ada pesan di percakapan ini.
                    </div>
                  ) : (
                    <div className="space-y-1">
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
                              className={`flex ${m.isMine ? 'justify-end' : 'justify-start'} ${
                                groupedWithPrev ? 'mt-0.5' : 'mt-2.5'
                              }`}
                            >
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
                                  <div className="mb-1.5 flex items-center gap-2">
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
                                )}
                                <div className="whitespace-pre-wrap break-words">{m.text}</div>
                                {!groupedWithNext && (
                                  <div className="mt-1 flex items-center justify-end gap-1 font-mono text-[10px] text-[var(--fg-secondary)]">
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
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div ref={xBottomRef} />
                </div>

                {/* Inline XChat E2EE Status Banner */}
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
                        Obrolan ini memakai <strong>XChat E2EE</strong>. Masukkan PIN XChat 4 digit untuk membaca &amp; membalas pesan terenkripsi.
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
                      Buka PIN XChat
                    </button>
                  </div>
                )}

                {/* X Reply Composer */}
                <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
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
                      } di X...`}
                      className="field-input max-h-32 min-h-[40px] flex-1 resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[13px] leading-snug text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
                    />

                    <button
                      type="button"
                      disabled={sendingX || !xReplyText.trim() || !xConfigured}
                      onClick={() => void handleSendXReply()}
                      className="btn-primary !min-h-[40px] shrink-0 !rounded-xl !px-4 !text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {sendingX ? 'Mengirim...' : 'Kirim'}
                    </button>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-[var(--fg-secondary)]/80">
                    <span>Enter untuk kirim · Shift+Enter baris baru</span>
                    {xReplyText.length > 0 && (
                      <span className="font-mono">{xReplyText.length.toLocaleString('id-ID')} karakter</span>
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
                Klik chat di kiri untuk membalas, atau tekan <strong>Chat WA Baru</strong>.
              </p>
            </div>
          ) : (
            <>
              {/* Active WA Chat Header */}
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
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
                    onClick={() => void handleCopyText(`+${activeWaChat.senderPhone}`)}
                    className="btn-secondary !min-h-[30px] !px-2 !py-1 !text-[11px]"
                    title="Salin nomor"
                  >
                    {copiedId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                )}
              </div>

              {/* WA Message Feed */}
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                {loadingWaMsgs && waMessages.length === 0 ? (
                  <ThreadSkeleton />
                ) : (
                  <div className="space-y-1">
                    {waMessages.map((m, idx) => {
                      const prev = idx > 0 ? waMessages[idx - 1] : null;
                      const showDay = !prev || !sameCalendarDay(prev.createdAt, m.createdAt);
                      const isOut = m.direction === 'out';
                      return (
                        <div key={m.id}>
                          {showDay && (
                            <div className="my-4 flex items-center justify-center">
                              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-secondary)]">
                                {formatDayDivider(m.createdAt)}
                              </span>
                            </div>
                          )}
                          <div className={`mt-2 flex ${isOut ? 'justify-end' : 'justify-start'}`}>
                            <div
                              style={
                                isOut
                                  ? {
                                      backgroundColor: 'var(--signal-live-bg)',
                                      borderColor: 'var(--signal-live-border)',
                                    }
                                  : undefined
                              }
                              className={`max-w-[78%] rounded-2xl border px-3.5 py-2 text-[13px] leading-relaxed ${
                                isOut
                                  ? 'rounded-br-sm text-[var(--fg-primary)]'
                                  : 'rounded-bl-sm border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                              }`}
                            >
                              {m.mediaType && (
                                <div className="mb-1 inline-block rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[var(--fg-secondary)]">
                                  {WA_MEDIA_BADGE[m.mediaType]}
                                </div>
                              )}
                              <div className="whitespace-pre-wrap break-words">{m.body}</div>
                              <div className="mt-1 flex items-center justify-end gap-1 font-mono text-[10px] text-[var(--fg-secondary)]">
                                <span>{formatClock(m.createdAt)}</span>
                                {isOut && (
                                  <CheckCheck
                                    style={{ color: 'var(--signal-live)' }}
                                    className="h-3 w-3"
                                  />
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div ref={waBottomRef} />
              </div>

              {/* WA Reply Composer */}
              <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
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
                    placeholder={`Balas ${activeWaChat.senderName}...`}
                    className="field-input max-h-32 min-h-[40px] flex-1 resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[13px] leading-snug text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60"
                  />
                  <button
                    type="button"
                    disabled={sendingWa || !waReplyText.trim() || !waConnected}
                    onClick={() => void handleSendWaReply()}
                    className="btn-primary !min-h-[40px] shrink-0 !rounded-xl !px-4 !text-xs"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sendingWa ? 'Mengirim...' : 'Kirim'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
