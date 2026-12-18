import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  Inbox,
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
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';

interface InboxTabProps {
  inboxVersion: number;
  onUnreadChange: (count: number) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MEDIA_BADGE: Record<NonNullable<WaInboxMessageRecord['mediaType']>, string> = {
  image: 'Foto',
  video: 'Video',
  audio: 'Audio',
  sticker: 'Stiker',
  document: 'Dokumen',
};

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function InboxTab({ inboxVersion, onUnreadChange, onNotify }: InboxTabProps) {
  const [filterType, setFilterType] = useState<'all' | 'dm' | 'group'>('dm');
  const [searchQuery, setSearchQuery] = useState('');
  const [chats, setChats] = useState<WaInboxChatSummary[]>([]);
  const [waStatus, setWaStatus] = useState<WhatsAppSessionStatus | null>(null);
  const [selectedJid, setSelectedJid] = useState<string | null>(null);
  const [messages, setMessages] = useState<WaInboxMessageRecord[]>([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const [showNewDm, setShowNewDm] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newMessage, setNewMessage] = useState('');
  const [sendingNew, setSendingNew] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadChats = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingChats(true);
      try {
        const res = await api.listWaInboxChats(filterType, 60);
        setChats(res.chats);
        setWaStatus(res.whatsapp);
        onUnreadChange(res.unreadTotal);
        setSelectedJid((prev) => {
          if (prev && res.chats.some((c) => c.chatJid === prev)) return prev;
          return res.chats[0]?.chatJid ?? null;
        });
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : 'Gagal memuat inbox WhatsApp.', true);
        }
      } finally {
        if (!silent) setLoadingChats(false);
      }
    },
    [filterType, onUnreadChange, onNotify]
  );

  const loadMessages = useCallback(
    async (chatJid: string, silent = false) => {
      if (!silent) setLoadingMsgs(true);
      try {
        const res = await api.listWaInboxMessages(chatJid, 100);
        setMessages(res.messages);
        onUnreadChange(res.unreadTotal);
        setChats((prev) =>
          prev.map((c) => (c.chatJid === chatJid ? { ...c, unreadCount: 0 } : c))
        );
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : 'Gagal memuat isi percakapan.', true);
        }
      } finally {
        if (!silent) setLoadingMsgs(false);
      }
    },
    [onUnreadChange, onNotify]
  );

  useEffect(() => {
    void loadChats(false);
  }, [loadChats]);

  useEffect(() => {
    if (inboxVersion === 0) return;
    void loadChats(true);
    if (selectedJid) {
      void loadMessages(selectedJid, true);
    }
  }, [inboxVersion, loadChats, loadMessages, selectedJid]);

  useEffect(() => {
    if (!selectedJid) {
      setMessages([]);
      return;
    }
    void loadMessages(selectedJid, false);
  }, [selectedJid, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, selectedJid]);

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (c) =>
        c.senderName.toLowerCase().includes(q) ||
        (c.senderPhone ?? '').toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
    );
  }, [chats, searchQuery]);

  const activeChat = useMemo(
    () => chats.find((c) => c.chatJid === selectedJid) ?? null,
    [chats, selectedJid]
  );

  const handleSendReply = async () => {
    if (!activeChat) return;
    const text = replyText.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await api.replyWaInbox({
        chatJid: activeChat.chatJid,
        text,
        accountId: activeChat.accountId,
        senderName: activeChat.senderName,
      });
      setReplyText('');
      setMessages((prev) => [...prev, res.message]);
      onUnreadChange(res.unreadTotal);
      void loadChats(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengirim balasan WhatsApp.', true);
    } finally {
      setSending(false);
    }
  };

  const handleSendNewDm = async () => {
    const phone = newPhone.trim();
    const text = newMessage.trim();
    if (!phone || !text || sendingNew) return;
    setSendingNew(true);
    try {
      const res = await api.replyWaInbox({ chatJid: phone, text });
      setNewPhone('');
      setNewMessage('');
      setShowNewDm(false);
      onUnreadChange(res.unreadTotal);
      onNotify('DM berhasil dikirim!');
      await loadChats(true);
      setSelectedJid(res.message.chatJid);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengirim DM baru.', true);
    } finally {
      setSendingNew(false);
    }
  };

  const handleClearInbox = async () => {
    try {
      await api.clearWaInbox();
      setChats([]);
      setMessages([]);
      setSelectedJid(null);
      onUnreadChange(0);
      onNotify('Riwayat inbox lokal dibersihkan.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membersihkan inbox.', true);
    }
  };

  const isConnected = waStatus?.status === 'CONNECTED';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--fg-primary)]">
            Inbox &amp; Balas DM WhatsApp
          </h2>
          <p className="text-xs text-[var(--fg-secondary)]">
            Baca pesan masuk secara realtime dan balas langsung dari Web Dashboard atau via perintah bot{' '}
            <code className="font-mono text-[var(--accent)]">.dm</code> /{' '}
            <code className="font-mono text-[var(--accent)]">.balas</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              isConnected
                ? 'border-[var(--signal-live)]/30 bg-[var(--signal-live)]/10 text-[var(--signal-live)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
            }`}
          >
            {isConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {isConnected
              ? `WA Terhubung${waStatus?.phone ? ` (+${waStatus.phone})` : ''}`
              : waStatus?.status || 'Memeriksa WA...'}
          </span>

          <button
            type="button"
            onClick={() => setShowNewDm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            DM Baru
          </button>

          <button
            type="button"
            onClick={() => void loadChats(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--fg-secondary)] transition hover:text-[var(--fg-primary)]"
            title="Muat ulang inbox"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingChats ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {chats.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearInbox()}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--fg-secondary)] transition hover:border-red-500/40 hover:text-red-400"
              title="Hapus riwayat inbox lokal"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {showNewDm && (
        <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--bg-surface)] p-3.5">
          <div className="mb-2 text-xs font-semibold text-[var(--fg-primary)]">
            Kirim DM Langsung ke Nomor WhatsApp
          </div>
          <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
            <input
              type="text"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="08123456789"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            />
            <input
              type="text"
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSendNewDm();
                }
              }}
              placeholder="Tulis pesan..."
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              disabled={sendingNew || !newPhone.trim() || !newMessage.trim()}
              onClick={() => void handleSendNewDm()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {sendingNew ? 'Mengirim...' : 'Kirim'}
            </button>
          </div>
        </div>
      )}

      <div className="grid min-h-[540px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:grid-cols-[320px_1fr]">
        {/* Left pane: conversations */}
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
                  onClick={() => setFilterType(opt.id)}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium transition ${
                    filterType === opt.id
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
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, nomor, atau pesan..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-3 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div className="max-h-[460px] flex-1 divide-y divide-[var(--border-subtle)]/60 overflow-y-auto">
            {filteredChats.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
                <Inbox className="mb-2 h-8 w-8 text-[var(--fg-secondary)]/50" />
                <div className="text-xs font-medium text-[var(--fg-primary)]">
                  Belum ada percakapan
                </div>
                <p className="mt-1 text-[11px] text-[var(--fg-secondary)]">
                  DM masuk akan otomatis tampil di sini begitu diterima WhatsApp.
                </p>
              </div>
            ) : (
              filteredChats.map((chat) => {
                const active = chat.chatJid === selectedJid;
                return (
                  <button
                    key={chat.chatJid}
                    type="button"
                    onClick={() => setSelectedJid(chat.chatJid)}
                    className={`flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition ${
                      active
                        ? 'bg-[var(--accent)]/12'
                        : 'hover:bg-[var(--bg-elevated)]/70'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                        chat.chatType === 'group'
                          ? 'bg-sky-500/15 text-sky-400'
                          : 'bg-[var(--accent)]/15 text-[var(--accent)]'
                      }`}
                    >
                      {chat.chatType === 'group' ? (
                        <Users className="h-4 w-4" />
                      ) : (
                        getInitials(chat.senderName)
                      )}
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

        {/* Right pane: message thread + reply composer */}
        <div className="flex flex-col bg-[var(--bg-canvas)]/40">
          {!activeChat ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]">
                <User className="h-5 w-5" />
              </div>
              <div className="text-sm font-medium text-[var(--fg-primary)]">
                Pilih percakapan untuk mulai membalas
              </div>
              <p className="mt-1 max-w-xs text-xs text-[var(--fg-secondary)]">
                Klik salah satu chat di sebelah kiri, atau tekan tombol <strong>DM Baru</strong> untuk kirim pesan ke nomor mana saja.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                    {activeChat.senderName}
                  </div>
                  <div className="truncate font-mono text-[11px] text-[var(--fg-secondary)]">
                    {activeChat.senderPhone ? `+${activeChat.senderPhone}` : activeChat.chatJid}
                  </div>
                </div>
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--fg-secondary)]">
                  {activeChat.chatType === 'group' ? 'Grup' : 'DM'}
                </span>
              </div>

              <div className="max-h-[410px] flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
                {loadingMsgs && messages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--fg-secondary)]">
                    Memuat pesan...
                  </div>
                ) : (
                  messages.map((m) => {
                    const isOut = m.direction === 'out';
                    return (
                      <div
                        key={m.id}
                        className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs ${
                            isOut
                              ? 'rounded-br-sm bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'rounded-bl-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                          }`}
                        >
                          {m.mediaType && (
                            <div
                              className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                isOut
                                  ? 'bg-black/15 text-[var(--accent-fg)]'
                                  : 'bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                              }`}
                            >
                              {MEDIA_BADGE[m.mediaType]}
                            </div>
                          )}
                          <div className="whitespace-pre-wrap break-words">{m.body}</div>
                          <div
                            className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                              isOut ? 'opacity-80' : 'text-[var(--fg-secondary)]'
                            }`}
                          >
                            <span>{formatTime(m.createdAt)}</span>
                            {isOut && <CheckCheck className="h-3 w-3" />}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <div className="flex items-end gap-2">
                  <textarea
                    rows={1}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendReply();
                      }
                    }}
                    placeholder={`Balas ${activeChat.senderName}... (Enter kirim, Shift+Enter baris baru)`}
                    className="max-h-28 min-h-[38px] flex-1 resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    disabled={sending || !replyText.trim() || !isConnected}
                    onClick={() => void handleSendReply()}
                    className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-45"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sending ? 'Mengirim...' : 'Kirim'}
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
