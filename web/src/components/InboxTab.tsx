import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  CheckCheck,
  Inbox,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  User,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  WaInboxChatSummary,
  WaInboxMessageRecord,
  WhatsAppSessionStatus,
  XDmConversation,
  XDmMessage,
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';

interface InboxTabProps {
  inboxVersion: number;
  onUnreadChange: (count: number) => void;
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

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function InboxTab({ inboxVersion, onUnreadChange, onNotify }: InboxTabProps) {
  const [channel, setChannel] = useState<'x' | 'wa'>('x');

  // --- X (Twitter) DM state ---
  const [xFilter, setXFilter] = useState<'trusted' | 'requests' | 'all'>('all');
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
  const xBottomRef = useRef<HTMLDivElement | null>(null);

  // --- WhatsApp Inbox state ---
  const [waFilter, setWaFilter] = useState<'all' | 'dm' | 'group'>('dm');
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

  // Load X DM Inbox
  const loadXInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingXConvs(true);
      setXError(null);
      try {
        const res = await api.getXDmInbox();
        setXConfigured(res.configured);
        setXSelfHandle(res.selfHandle);
        setXConvs(res.conversations);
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
        setXConvs((prev) =>
          prev.map((c) => (c.conversationId === conversationId ? { ...c, unread: false } : c))
        );
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : 'Gagal memuat isi DM X.', true);
        }
      } finally {
        if (!silent) setLoadingXMsgs(false);
      }
    },
    [onNotify]
  );

  // Load WA Inbox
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
  }, [inboxVersion, channel, loadXInbox, loadXConversation, selectedXId, loadWaChats, loadWaMessages, selectedWaJid]);

  useEffect(() => {
    if (channel !== 'x' || !selectedXId) return;
    void loadXConversation(selectedXId, false);
  }, [channel, selectedXId, loadXConversation]);

  useEffect(() => {
    if (channel !== 'wa' || !selectedWaJid) return;
    void loadWaMessages(selectedWaJid, false);
  }, [channel, selectedWaJid, loadWaMessages]);

  useEffect(() => {
    if (channel === 'x') {
      xBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [channel, xMessages.length, selectedXId]);

  useEffect(() => {
    if (channel === 'wa') {
      waBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [channel, waMessages.length, selectedWaJid]);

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
      setXMessages((prev) => [...prev, res.message]);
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
      onNotify(`DM X terkirim ke @${handle}!`);
      await loadXInbox(true);
      setSelectedXId(res.conversationId);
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
      setWaMessages((prev) => [...prev, res.message]);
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
      onNotify('DM WhatsApp terkirim!');
      await loadWaChats(true);
      setSelectedWaJid(res.message.chatJid);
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
      onNotify('Riwayat inbox WA dibersihkan.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membersihkan inbox WA.', true);
    }
  };

  const waConnected = waStatus?.status === 'CONNECTED';

  return (
    <div className="space-y-4">
      {/* Header + Channel Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--fg-primary)]">
            {channel === 'x' ? 'Inbox & Balas DM X (Twitter)' : 'Inbox & Balas DM WhatsApp'}
          </h2>
          <p className="text-xs text-[var(--fg-secondary)]">
            {channel === 'x' ? (
              <>
                Baca &amp; balas DM akun X langsung dari Web Dashboard atau lewat bot WA dengan{' '}
                <code className="font-mono text-[var(--accent)]">.dm</code>,{' '}
                <code className="font-mono text-[var(--accent)]">.dm 1</code>, dan{' '}
                <code className="font-mono text-[var(--accent)]">.balas 1/@user pesan</code>.
              </>
            ) : (
              <>
                Pantau chat WhatsApp masuk &amp; balas cepat dari web atau perintah{' '}
                <code className="font-mono text-[var(--accent)]">.wadm</code> /{' '}
                <code className="font-mono text-[var(--accent)]">.wabalas</code>.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setChannel('x')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                channel === 'x'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              DM X
            </button>
            <button
              type="button"
              onClick={() => setChannel('wa')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                channel === 'wa'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Inbox WA
            </button>
          </div>

          {channel === 'x' ? (
            <>
              {xSelfHandle && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--signal-live)]/30 bg-[var(--signal-live)]/10 px-2.5 py-1 text-[11px] font-medium text-[var(--signal-live)]">
                  @{xSelfHandle}
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowNewXDm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                DM X Baru
              </button>
              <button
                type="button"
                onClick={() => void loadXInbox(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--fg-secondary)] transition hover:text-[var(--fg-primary)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingXConvs ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </>
          ) : (
            <>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                  waConnected
                    ? 'border-[var(--signal-live)]/30 bg-[var(--signal-live)]/10 text-[var(--signal-live)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                }`}
              >
                {waConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {waConnected ? `WA +${waStatus?.phone ?? ''}` : waStatus?.status || 'Offline'}
              </span>
              <button
                type="button"
                onClick={() => setShowNewWaDm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                DM WA Baru
              </button>
              <button
                type="button"
                onClick={() => void loadWaChats(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--fg-secondary)] transition hover:text-[var(--fg-primary)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingWaChats ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              {waChats.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearWaInbox()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--fg-secondary)] transition hover:border-red-500/40 hover:text-red-400"
                  title="Hapus riwayat inbox WA lokal"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* ================= X (TWITTER) DM VIEW ================= */}
      {channel === 'x' && (
        <>
          {showNewXDm && (
            <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--bg-surface)] p-3.5">
              <div className="mb-2 text-xs font-semibold text-[var(--fg-primary)]">
                Kirim DM X Langsung ke @username
              </div>
              <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
                <input
                  type="text"
                  value={newXHandle}
                  onChange={(e) => setNewXHandle(e.target.value)}
                  placeholder="@username"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="text"
                  value={newXText}
                  onChange={(e) => setNewXText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSendNewXDm();
                    }
                  }}
                  placeholder="Tulis pesan DM X..."
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  disabled={sendingNewX || !newXHandle.trim() || !newXText.trim()}
                  onClick={() => void handleSendNewXDm()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingNewX ? 'Mengirim...' : 'Kirim'}
                </button>
              </div>
            </div>
          )}

          {(!xConfigured || xError) && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <div className="font-semibold text-amber-100">
                  {!xConfigured ? 'Cookie X belum dipasang' : 'Gagal memuat DM X'}
                </div>
                <p className="mt-0.5 text-amber-200/85">
                  {xError || 'Pasang auth_token & ct0 akun X kamu di tab Settings → Koneksi X agar inbox DM X aktif.'}
                </p>
              </div>
            </div>
          )}

          <div className="grid min-h-[540px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:grid-cols-[330px_1fr]">
            {/* Left pane: X conversations */}
            <div className="flex flex-col border-b border-[var(--border-subtle)] lg:border-b-0 lg:border-r">
              <div className="space-y-2 border-b border-[var(--border-subtle)] p-3">
                <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-canvas)] p-1">
                  {(
                    [
                      { id: 'all', label: 'Semua' },
                      { id: 'trusted', label: 'Utama' },
                      { id: 'requests', label: 'Permintaan' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setXFilter(opt.id)}
                      className={`flex-1 rounded-md py-1 text-[11px] font-medium transition ${
                        xFilter === opt.id
                          ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-xs'
                          : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
                  <input
                    type="text"
                    value={xSearch}
                    onChange={(e) => setXSearch(e.target.value)}
                    placeholder="Cari nama, @handle, atau pesan..."
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-3 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="max-h-[460px] flex-1 divide-y divide-[var(--border-subtle)]/60 overflow-y-auto">
                {loadingXConvs && filteredXConvs.length === 0 ? (
                  <div className="py-14 text-center text-xs text-[var(--fg-secondary)]">
                    Memuat inbox DM X...
                  </div>
                ) : filteredXConvs.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
                    <Inbox className="mb-2 h-8 w-8 text-[var(--fg-secondary)]/50" />
                    <div className="text-xs font-medium text-[var(--fg-primary)]">
                      Tidak ada percakapan DM X
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--fg-secondary)]">
                      Pastikan cookie X aktif, lalu klik Refresh atau kirim DM baru.
                    </p>
                  </div>
                ) : (
                  filteredXConvs.map((conv) => {
                    const active = conv.conversationId === selectedXId;
                    const verifiedPeer = conv.participants.some((p) => p.verified && p.screenName === conv.handle);
                    return (
                      <button
                        key={conv.conversationId}
                        type="button"
                        onClick={() => setSelectedXId(conv.conversationId)}
                        className={`flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition ${
                          active ? 'bg-[var(--accent)]/12' : 'hover:bg-[var(--bg-elevated)]/70'
                        }`}
                      >
                        {conv.avatarUrl ? (
                          <img
                            src={conv.avatarUrl}
                            alt={conv.title}
                            loading="lazy"
                            className="mt-0.5 h-9 w-9 shrink-0 rounded-full object-cover"
                          />
                        ) : (
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/15 text-xs font-semibold text-[var(--accent)]">
                            {conv.type === 'GROUP_DM' ? (
                              <Users className="h-4 w-4" />
                            ) : (
                              getInitials(conv.title)
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1 truncate text-xs font-semibold text-[var(--fg-primary)]">
                              <span className="truncate">{conv.title}</span>
                              {verifiedPeer && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                            </span>
                            <span className="shrink-0 text-[10px] text-[var(--fg-secondary)]">
                              {formatRelativeTime(conv.lastAt)}
                            </span>
                          </div>
                          {conv.handle && (
                            <div className="truncate font-mono text-[10px] text-[var(--fg-secondary)]">
                              @{conv.handle}
                            </div>
                          )}
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p className="truncate text-[11px] text-[var(--fg-secondary)]">
                              {conv.lastDirection === 'out' ? 'Anda: ' : ''}
                              {conv.lastMessage}
                            </p>
                            {conv.unread && (
                              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent)]" />
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right pane: X DM thread + reply composer */}
            <div className="flex flex-col bg-[var(--bg-canvas)]/40">
              {!activeXConv ? (
                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]">
                    <Mail className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-medium text-[var(--fg-primary)]">
                    Pilih percakapan DM X untuk membaca &amp; membalas
                  </div>
                  <p className="mt-1 max-w-xs text-xs text-[var(--fg-secondary)]">
                    Atau gunakan tombol <strong>DM X Baru</strong> untuk kirim pesan langsung ke @username.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {activeXConv.avatarUrl ? (
                        <img
                          src={activeXConv.avatarUrl}
                          alt={activeXConv.title}
                          className="h-9 w-9 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/15 text-xs font-semibold text-[var(--accent)]">
                          {getInitials(activeXConv.title)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                          {activeXConv.title}
                        </div>
                        <div className="truncate font-mono text-[11px] text-[var(--fg-secondary)]">
                          {activeXConv.handle ? `@${activeXConv.handle}` : `${activeXConv.participants.length} peserta`}
                        </div>
                      </div>
                    </div>
                    <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--fg-secondary)]">
                      {activeXConv.trusted ? 'Utama' : 'Permintaan'}
                    </span>
                  </div>

                  <div className="max-h-[410px] flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
                    {loadingXMsgs && xMessages.length === 0 ? (
                      <div className="py-12 text-center text-xs text-[var(--fg-secondary)]">
                        Memuat percakapan DM X...
                      </div>
                    ) : xMessages.length === 0 ? (
                      <div className="py-12 text-center text-xs text-[var(--fg-secondary)]">
                        Belum ada pesan di percakapan ini.
                      </div>
                    ) : (
                      xMessages.map((m) => (
                        <div key={m.id} className={`flex ${m.isMine ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs ${
                              m.isMine
                                ? 'rounded-br-sm bg-[var(--accent)] text-[var(--accent-fg)]'
                                : 'rounded-bl-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                            }`}
                          >
                            {!m.isMine && activeXConv.type === 'GROUP_DM' && (
                              <div className="mb-0.5 text-[10px] font-semibold text-[var(--accent)]">
                                {m.senderName} (@{m.senderHandle})
                              </div>
                            )}
                            {m.mediaType && (
                              <div
                                className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                  m.isMine
                                    ? 'bg-black/15 text-[var(--accent-fg)]'
                                    : 'bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                                }`}
                              >
                                {X_MEDIA_BADGE[m.mediaType]}
                              </div>
                            )}
                            <div className="whitespace-pre-wrap break-words">{m.text}</div>
                            <div
                              className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                                m.isMine ? 'opacity-80' : 'text-[var(--fg-secondary)]'
                              }`}
                            >
                              <span>{formatTime(m.createdAt)}</span>
                              {m.isMine && <CheckCheck className="h-3 w-3" />}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                    <div ref={xBottomRef} />
                  </div>

                  <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div className="flex items-end gap-2">
                      <textarea
                        rows={1}
                        value={xReplyText}
                        onChange={(e) => setXReplyText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendXReply();
                          }
                        }}
                        placeholder={`Balas ${activeXConv.handle ? `@${activeXConv.handle}` : activeXConv.title} di X... (Enter kirim)`}
                        className="max-h-28 min-h-[38px] flex-1 resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        disabled={sendingX || !xReplyText.trim() || !xConfigured}
                        onClick={() => void handleSendXReply()}
                        className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-45"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {sendingX ? 'Mengirim...' : 'Kirim'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* ================= WHATSAPP INBOX VIEW ================= */}
      {channel === 'wa' && (
        <>
          {showNewWaDm && (
            <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--bg-surface)] p-3.5">
              <div className="mb-2 text-xs font-semibold text-[var(--fg-primary)]">
                Kirim DM WhatsApp ke Nomor Tujuan
              </div>
              <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
                <input
                  type="text"
                  value={newWaPhone}
                  onChange={(e) => setNewWaPhone(e.target.value)}
                  placeholder="08123456789"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="text"
                  value={newWaMsg}
                  onChange={(e) => setNewWaMsg(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSendNewWaDm();
                    }
                  }}
                  placeholder="Tulis pesan..."
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  disabled={sendingNewWa || !newWaPhone.trim() || !newWaMsg.trim()}
                  onClick={() => void handleSendNewWaDm()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingNewWa ? 'Mengirim...' : 'Kirim'}
                </button>
              </div>
            </div>
          )}

          <div className="grid min-h-[540px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:grid-cols-[320px_1fr]">
            <div className="flex flex-col border-b border-[var(--border-subtle)] lg:border-b-0 lg:border-r">
              <div className="space-y-2 border-b border-[var(--border-subtle)] p-3">
                <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-canvas)] p-1">
                  {(
                    [
                      { id: 'dm', label: 'DM' },
                      { id: 'group', label: 'Grup' },
                      { id: 'all', label: 'Semua' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setWaFilter(opt.id)}
                      className={`flex-1 rounded-md py-1 text-[11px] font-medium transition ${
                        waFilter === opt.id
                          ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-xs'
                          : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
                  <input
                    type="text"
                    value={waSearch}
                    onChange={(e) => setWaSearch(e.target.value)}
                    placeholder="Cari nama, nomor, atau pesan..."
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-3 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="max-h-[460px] flex-1 divide-y divide-[var(--border-subtle)]/60 overflow-y-auto">
                {filteredWaChats.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
                    <Inbox className="mb-2 h-8 w-8 text-[var(--fg-secondary)]/50" />
                    <div className="text-xs font-medium text-[var(--fg-primary)]">
                      Belum ada percakapan WA
                    </div>
                  </div>
                ) : (
                  filteredWaChats.map((chat) => {
                    const active = chat.chatJid === selectedWaJid;
                    return (
                      <button
                        key={chat.chatJid}
                        type="button"
                        onClick={() => setSelectedWaJid(chat.chatJid)}
                        className={`flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition ${
                          active ? 'bg-[var(--accent)]/12' : 'hover:bg-[var(--bg-elevated)]/70'
                        }`}
                      >
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/15 text-xs font-semibold text-[var(--accent)]">
                          {chat.chatType === 'group' ? <Users className="h-4 w-4" /> : getInitials(chat.senderName)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                              {chat.senderName}
                            </span>
                            <span className="shrink-0 text-[10px] text-[var(--fg-secondary)]">
                              {formatRelativeTime(chat.lastAt)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p className="truncate text-[11px] text-[var(--fg-secondary)]">
                              {chat.lastDirection === 'out' ? 'Anda: ' : ''}
                              {chat.lastMessage || '(media)'}
                            </p>
                            {chat.unreadCount > 0 && (
                              <span className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-fg)]">
                                {chat.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex flex-col bg-[var(--bg-canvas)]/40">
              {!activeWaChat ? (
                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                  <User className="mb-2 h-8 w-8 text-[var(--fg-secondary)]/50" />
                  <div className="text-sm font-medium text-[var(--fg-primary)]">
                    Pilih chat WhatsApp untuk membalas
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                        {activeWaChat.senderName}
                      </div>
                      <div className="truncate font-mono text-[11px] text-[var(--fg-secondary)]">
                        {activeWaChat.senderPhone ? `+${activeWaChat.senderPhone}` : activeWaChat.chatJid}
                      </div>
                    </div>
                  </div>
                  <div className="max-h-[410px] flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
                    {loadingWaMsgs && waMessages.length === 0 ? (
                      <div className="py-12 text-center text-xs text-[var(--fg-secondary)]">Memuat pesan...</div>
                    ) : (
                      waMessages.map((m) => {
                        const isOut = m.direction === 'out';
                        return (
                          <div key={m.id} className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}>
                            <div
                              className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs ${
                                isOut
                                  ? 'rounded-br-sm bg-[var(--accent)] text-[var(--accent-fg)]'
                                  : 'rounded-bl-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                              }`}
                            >
                              {m.mediaType && (
                                <div className="mb-1 inline-block rounded bg-black/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase">
                                  {WA_MEDIA_BADGE[m.mediaType]}
                                </div>
                              )}
                              <div className="whitespace-pre-wrap break-words">{m.body}</div>
                              <div className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${isOut ? 'opacity-80' : 'text-[var(--fg-secondary)]'}`}>
                                <span>{formatTime(m.createdAt)}</span>
                                {isOut && <CheckCheck className="h-3 w-3" />}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={waBottomRef} />
                  </div>
                  <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div className="flex items-end gap-2">
                      <textarea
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
                        className="max-h-28 min-h-[38px] flex-1 resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        disabled={sendingWa || !waReplyText.trim() || !waConnected}
                        onClick={() => void handleSendWaReply()}
                        className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-45"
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
        </>
      )}
    </div>
  );
}
