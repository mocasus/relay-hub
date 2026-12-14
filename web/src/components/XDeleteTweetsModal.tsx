import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  blur,
  ReducedMotionConfig,
  scale,
  spring,
  transition as motionTransition,
  useShouldReduceMotion,
  useTempoTransition,
} from '@animate-ui/react/utils/motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Pin,
  RefreshCw,
  Repeat2,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  XTweetCleanupFilterOptions,
  XTweetCleanupMediaFilter,
  XTweetCleanupPreview,
  XTweetCleanupSample,
  XTweetCleanupStatus,
} from '../../../src/shared/types';
import { api } from '../api';

interface XDeleteTweetsModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type PresetId = 'tweets-only' | 'tweets-reposts' | 'all-except-pin' | 'custom';
type ListFilterTab = 'all' | 'delete' | 'protected' | 'tweet' | 'reply' | 'retweet';
type SortOrder = 'newest' | 'oldest' | 'likes' | 'kind';
type CleanupSelectionMode = 'filter-bulk' | 'manual-pick';

const PRESETS: Array<{
  id: Exclude<PresetId, 'custom'>;
  label: string;
  hint: string;
  includeTweets: boolean;
  includeReplies: boolean;
  includeRetweets: boolean;
}> = [
  {
    id: 'tweets-only',
    label: 'Hanya Tweet Asli',
    hint: 'Reply & repost aman',
    includeTweets: true,
    includeReplies: false,
    includeRetweets: false,
  },
  {
    id: 'tweets-reposts',
    label: 'Tweet & Repost',
    hint: 'Reply tetap aman',
    includeTweets: true,
    includeReplies: false,
    includeRetweets: true,
  },
  {
    id: 'all-except-pin',
    label: 'Semua kecuali pin',
    hint: 'Tweet, reply & repost',
    includeTweets: true,
    includeReplies: true,
    includeRetweets: true,
  },
];

const AGE_OPTIONS = [
  { value: 0, label: 'Semua umur' },
  { value: 7, label: 'Lebih dari 7 hari' },
  { value: 30, label: 'Lebih dari 30 hari' },
  { value: 90, label: 'Lebih dari 90 hari' },
  { value: 365, label: 'Lebih dari 1 tahun' },
];

const LIKES_OPTIONS = [
  { value: 0, label: 'Tidak dibatasi' },
  { value: 10, label: 'Minimal 10 likes' },
  { value: 50, label: 'Minimal 50 likes' },
  { value: 100, label: 'Minimal 100 likes' },
  { value: 500, label: 'Minimal 500 likes' },
];

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];
const MODAL_ENTER = { duration: 0.22, ease: EASE_OUT };
const MODAL_EXIT = { duration: 0.16, ease: EASE_OUT };
const BACKDROP_TRANSITION = { duration: 0.18, ease: EASE_OUT };

function parseCsvKeywords(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : '2-digit',
  }).format(d);
}

function evaluateClientItem(
  item: XTweetCleanupSample,
  opts: {
    selectionMode: CleanupSelectionMode;
    includeTweets: boolean;
    includeReplies: boolean;
    includeRetweets: boolean;
    olderThanDays: number;
    minLikesProtect: number;
    mediaFilter: XTweetCleanupMediaFilter;
    excludeKeywords: string[];
    includeKeywords: string[];
    protectedIds: Set<string>;
    manualPickIds: Set<string>;
  }
): { willDelete: boolean; skipReason: string | null } {
  if (item.isPinned) {
    return { willDelete: false, skipReason: 'Di-pin' };
  }
  if (opts.selectionMode === 'manual-pick') {
    return opts.manualPickIds.has(item.id)
      ? { willDelete: true, skipReason: null }
      : { willDelete: false, skipReason: 'Tidak dipilih' };
  }
  if (opts.protectedIds.has(item.id)) {
    return { willDelete: false, skipReason: 'Dipilih aman' };
  }
  if (item.kind === 'tweet' && !opts.includeTweets) {
    return { willDelete: false, skipReason: 'Tweet asli aman' };
  }
  if (item.kind === 'reply' && !opts.includeReplies) {
    return { willDelete: false, skipReason: 'Reply aman' };
  }
  if (item.kind === 'retweet' && !opts.includeRetweets) {
    return { willDelete: false, skipReason: 'Repost aman' };
  }
  if (opts.olderThanDays > 0 && item.createdAt) {
    const ms = new Date(item.createdAt).getTime();
    if (!Number.isNaN(ms) && ms > Date.now() - opts.olderThanDays * 24 * 60 * 60 * 1000) {
      return { willDelete: false, skipReason: `Umur < ${opts.olderThanDays}h` };
    }
  }
  if (opts.minLikesProtect > 0 && item.likeCount >= opts.minLikesProtect) {
    return { willDelete: false, skipReason: `Likes ≥ ${opts.minLikesProtect}` };
  }
  if (opts.mediaFilter === 'with-media' && !item.hasMedia) {
    return { willDelete: false, skipReason: 'Teks saja' };
  }
  if (opts.mediaFilter === 'text-only' && item.hasMedia) {
    return { willDelete: false, skipReason: 'Ada media' };
  }
  const textLower = item.text.toLowerCase();
  if (opts.excludeKeywords.length > 0) {
    const matched = opts.excludeKeywords.find((kw) => textLower.includes(kw.toLowerCase()));
    if (matched) return { willDelete: false, skipReason: `Kata "${matched}"` };
  }
  if (opts.includeKeywords.length > 0) {
    const matched = opts.includeKeywords.some((kw) => textLower.includes(kw.toLowerCase()));
    if (!matched) return { willDelete: false, skipReason: 'Tidak cocok kata' };
  }
  return { willDelete: true, skipReason: null };
}

function XDeleteTweetsModalInner({ open, onClose, onNotify }: XDeleteTweetsModalProps) {
  const reduce = useShouldReduceMotion();
  const disclosureTransition = useTempoTransition(motionTransition.disclosure);
  const selectionSpring = useTempoTransition(spring.selection);
  const pressSpring = useTempoTransition(spring.press);
  const swapTransition = useTempoTransition(motionTransition.swap);
  const progressSpring = useTempoTransition(spring.progress);

  // Safest default: ONLY original tweets (Replies & Reposts stay protected)
  const [includeTweets, setIncludeTweets] = useState(true);
  const [includeReplies, setIncludeReplies] = useState(false);
  const [includeRetweets, setIncludeRetweets] = useState(false);

  // Advanced filters
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [olderThanDays, setOlderThanDays] = useState(0);
  const [minLikesProtect, setMinLikesProtect] = useState(0);
  const [mediaFilter, setMediaFilter] = useState<XTweetCleanupMediaFilter>('all');
  const [excludeKeywordsRaw, setExcludeKeywordsRaw] = useState('');
  const [includeKeywordsRaw, setIncludeKeywordsRaw] = useState('');

  // Per-tweet cherry-pick & sorting
  const [selectionMode, setSelectionMode] = useState<CleanupSelectionMode>('filter-bulk');
  const [protectedIds, setProtectedIds] = useState<Set<string>>(() => new Set());
  const [manualPickIds, setManualPickIds] = useState<Set<string>>(() => new Set());
  const [listTab, setListTab] = useState<ListFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');

  // Preview, job status & confirmation
  const [preview, setPreview] = useState<XTweetCleanupPreview | null>(null);
  const [status, setStatus] = useState<XTweetCleanupStatus | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  const isRunning = status?.state === 'running';
  const expectedPhrase = preview?.user.userName ? `HAPUS @${preview.user.userName}` : '';
  const isConfirmed =
    Boolean(expectedPhrase) &&
    confirmText.trim().replace(/\s+/g, ' ').toLowerCase() === expectedPhrase.toLowerCase();

  const excludeKeywords = useMemo(() => parseCsvKeywords(excludeKeywordsRaw), [excludeKeywordsRaw]);
  const includeKeywords = useMemo(() => parseCsvKeywords(includeKeywordsRaw), [includeKeywordsRaw]);

  const activePreset: PresetId = useMemo(() => {
    const matched = PRESETS.find(
      (p) =>
        p.includeTweets === includeTweets &&
        p.includeReplies === includeReplies &&
        p.includeRetweets === includeRetweets
    );
    return matched ? matched.id : 'custom';
  }, [includeTweets, includeReplies, includeRetweets]);

  const activeAdvancedCount = useMemo(() => {
    let n = 0;
    if (olderThanDays > 0) n += 1;
    if (minLikesProtect > 0) n += 1;
    if (mediaFilter !== 'all') n += 1;
    if (excludeKeywords.length > 0) n += 1;
    if (includeKeywords.length > 0) n += 1;
    return n;
  }, [olderThanDays, minLikesProtect, mediaFilter, excludeKeywords.length, includeKeywords.length]);

  const loadPreviewAndStatus = useCallback(async () => {
    setLoadingPreview(true);
    setPreviewError(null);
    try {
      const res = await api.previewXCleanup({
        includeTweets: true,
        includeReplies: false,
        includeRetweets: false,
      });
      setPreview(res.preview);
      setStatus(res.status);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Gagal memuat pratinjau akun X.');
      try {
        const st = await api.getXCleanerStatus();
        setStatus(st.status);
      } catch {
        // ignore
      }
    } finally {
      setLoadingPreview(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setConfirmText('');
      setPreviewError(null);
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    void loadPreviewAndStatus();
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, loadPreviewAndStatus]);

  useEffect(() => {
    if (!open || !isRunning) {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    const poll = async () => {
      try {
        const res = await api.getXCleanerStatus();
        setStatus(res.status);
        if (res.status.state !== 'running') {
          if (res.status.state === 'completed') {
            onNotify(
              `Selesai: ${res.status.deleted} tweet & ${res.status.unretweeted} repost dihapus (${res.status.skippedPinned} pin + ${res.status.skippedFiltered} filter aman).`
            );
          } else if (res.status.state === 'failed' && res.status.lastError) {
            onNotify(res.status.lastError, true);
          }
        }
      } catch {
        // transient poll error
      }
    };

    pollTimerRef.current = window.setInterval(() => {
      void poll();
    }, 1500);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [open, isRunning, onNotify]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isRunning) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isRunning, onClose]);

  const evaluatedItems = useMemo(() => {
    const raw = preview?.items ?? [];
    return raw.map((item) => {
      const verdict = evaluateClientItem(item, {
        selectionMode,
        includeTweets,
        includeReplies,
        includeRetweets,
        olderThanDays,
        minLikesProtect,
        mediaFilter,
        excludeKeywords,
        includeKeywords,
        protectedIds,
        manualPickIds,
      });
      return {
        ...item,
        willDelete: verdict.willDelete,
        skipReason: verdict.skipReason,
      };
    });
  }, [
    preview?.items,
    selectionMode,
    includeTweets,
    includeReplies,
    includeRetweets,
    olderThanDays,
    minLikesProtect,
    mediaFilter,
    excludeKeywords,
    includeKeywords,
    protectedIds,
    manualPickIds,
  ]);

  const liveCounts = useMemo(() => {
    let deleteCount = 0;
    let protectedCount = 0;
    let tweets = 0;
    let replies = 0;
    let retweets = 0;
    for (const item of evaluatedItems) {
      if (item.willDelete) deleteCount += 1;
      else protectedCount += 1;
      if (item.kind === 'tweet') tweets += 1;
      else if (item.kind === 'reply') replies += 1;
      else retweets += 1;
    }
    return {
      total: evaluatedItems.length,
      deleteCount,
      protectedCount,
      tweets,
      replies,
      retweets,
    };
  }, [evaluatedItems]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = evaluatedItems.filter((item) => {
      if (listTab === 'delete' && !item.willDelete) return false;
      if (listTab === 'protected' && item.willDelete) return false;
      if (listTab === 'tweet' && item.kind !== 'tweet') return false;
      if (listTab === 'reply' && item.kind !== 'reply') return false;
      if (listTab === 'retweet' && item.kind !== 'retweet') return false;
      if (q && !item.text.toLowerCase().includes(q) && !item.id.includes(q)) return false;
      return true;
    });

    const sorted = [...filtered];
    if (sortOrder === 'oldest') {
      sorted.sort((a, b) => new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime());
    } else if (sortOrder === 'likes') {
      sorted.sort((a, b) => b.likeCount - a.likeCount);
    } else if (sortOrder === 'kind') {
      const rank = { tweet: 0, reply: 1, retweet: 2 };
      sorted.sort((a, b) => rank[a.kind] - rank[b.kind]);
    } else {
      sorted.sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
    }
    return sorted;
  }, [evaluatedItems, listTab, searchQuery, sortOrder]);

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setSelectionMode('filter-bulk');
    setIncludeTweets(preset.includeTweets);
    setIncludeReplies(preset.includeReplies);
    setIncludeRetweets(preset.includeRetweets);
  }

  function toggleItemProtection(item: XTweetCleanupSample) {
    if (item.isPinned) return;
    if (selectionMode === 'manual-pick') {
      setManualPickIds((prev) => {
        const next = new Set(prev);
        if (next.has(item.id)) next.delete(item.id);
        else next.add(item.id);
        return next;
      });
      return;
    }
    setProtectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  }

  const canStart =
    isConfirmed &&
    !starting &&
    !loadingPreview &&
    Boolean(preview) &&
    (selectionMode === 'manual-pick'
      ? manualPickIds.size > 0
      : includeTweets || includeReplies || includeRetweets);

  async function handleStartDelete() {
    if (!canStart || isRunning) return;
    setStarting(true);
    try {
      const payload: XTweetCleanupFilterOptions & { confirmText: string } =
        selectionMode === 'manual-pick'
          ? {
              confirmText: confirmText.trim(),
              onlyIds: Array.from(manualPickIds),
              includeTweets: true,
              includeReplies: true,
              includeRetweets: true,
            }
          : {
              confirmText: confirmText.trim(),
              includeTweets,
              includeReplies,
              includeRetweets,
              olderThanDays,
              minLikesProtect,
              mediaFilter,
              excludeKeywords,
              includeKeywords,
              excludeIds: Array.from(protectedIds),
            };

      const res = await api.startXCleanup(payload);
      setStatus(res.status);
      setConfirmText('');
      onNotify(`Pembersihan akun @${res.status.userName ?? ''} dimulai (tweet di-pin & filter dilindungi).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memulai penghapusan tweet.', true);
    } finally {
      setStarting(false);
    }
  }

  async function handleCancel() {
    setCancelling(true);
    try {
      const res = await api.cancelXCleanup();
      setStatus(res.status);
      onNotify('Permintaan berhenti dikirim ke proses penghapusan X.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghentikan proses.', true);
    } finally {
      setCancelling(false);
    }
  }

  const showProgressPanel =
    status &&
    (status.state === 'running' ||
      status.state === 'completed' ||
      status.state === 'cancelled' ||
      status.state === 'failed');

  const estimatedTotalForBar = Math.max(
    1,
    selectionMode === 'manual-pick' && manualPickIds.size > 0
      ? manualPickIds.size
      : preview?.user.statusesCount ?? liveCounts.total
  );
  const progressPct = status
    ? Math.min(
        100,
        status.state === 'completed'
          ? 100
          : Math.round(
              ((status.deleted +
                status.unretweeted +
                status.skippedPinned +
                status.skippedFiltered) /
                estimatedTotalForBar) *
                100
            )
      )
    : 0;

  const hiddenDialog = {
    opacity: 0,
    transform: reduce ? 'scale(1) translateY(0px)' : 'scale(0.96) translateY(8px)',
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="x-cleaner-overlay"
          initial={{ backgroundColor: 'rgb(0 0 0 / 0)', backdropFilter: 'blur(0px)' }}
          animate={{ backgroundColor: 'rgb(0 0 0 / 0.72)', backdropFilter: 'blur(6px)' }}
          exit={{ backgroundColor: 'rgb(0 0 0 / 0)', backdropFilter: 'blur(0px)' }}
          transition={BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="x-cleaner-modal-title"
          aria-describedby="x-cleaner-modal-desc"
          onClick={() => {
            if (!isRunning) onClose();
          }}
        >
          <motion.div
            key="x-cleaner-dialog"
            initial={hiddenDialog}
            animate={{
              opacity: 1,
              transform: 'scale(1) translateY(0px)',
              transition: MODAL_ENTER,
            }}
            exit={{ ...hiddenDialog, transition: MODAL_EXIT }}
            className="flex h-[min(88vh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-[0_28px_80px_-16px_rgba(0,0,0,0.72)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Architectural Header */}
            <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-6 py-4">
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err)]">
                  <ShieldAlert className="h-5 w-5" strokeWidth={1.8} />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2
                      id="x-cleaner-modal-title"
                      className="text-base font-semibold tracking-tight text-[var(--fg-primary)]"
                    >
                      Bersihkan Postingan X
                    </h2>
                    {preview && (
                      <span className="font-mono text-xs text-[var(--fg-secondary)]">
                        @{preview.user.userName} · {preview.user.statusesCount.toLocaleString('id-ID')} post
                      </span>
                    )}
                    {isRunning && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--signal-err-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--signal-err)]">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Menghapus...
                      </span>
                    )}
                  </div>
                  <p id="x-cleaner-modal-desc" className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                    Hapus permanen secara terukur. Tweet yang di-pin selalu dilindungi, dan kamu bisa memilah Reply, Repost, atau tiap postingan.
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {preview && !isRunning && (
                  <button
                    type="button"
                    disabled={loadingPreview}
                    onClick={() => void loadPreviewAndStatus()}
                    className="btn-ghost !min-h-8 !px-2.5 !text-xs"
                    title="Pindai ulang timeline X"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingPreview ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">Pindai ulang</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={onClose}
                  className="btn-ghost !min-h-8 !px-2 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Tutup dialog"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Body: Loading / Error / Split-Pane Curation Workspace */}
            {loadingPreview && !preview ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--fg-secondary)]" />
                <div>
                  <p className="text-sm font-medium text-[var(--fg-primary)]">Memindai timeline akun X</p>
                  <p className="mt-1 text-xs text-[var(--fg-secondary)]">
                    Membaca profil, tweet yang di-pin, balasan, dan repost terbaru...
                  </p>
                </div>
              </div>
            ) : previewError ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <div className="max-w-md space-y-3 rounded-xl border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] p-5 text-center">
                  <AlertTriangle className="mx-auto h-6 w-6 text-[var(--signal-err)]" />
                  <div>
                    <p className="text-sm font-semibold text-[var(--fg-primary)]">Gagal memindai akun X</p>
                    <p className="mt-1 text-xs text-[var(--fg-secondary)]">{previewError}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadPreviewAndStatus()}
                    className="btn-secondary !min-h-9 !px-4 !text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Coba Pindai Ulang
                  </button>
                </div>
              </div>
            ) : preview ? (
              <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-hairline)] overflow-y-auto lg:grid-cols-[330px_minmax(0,1fr)] lg:divide-x lg:divide-y-0 lg:overflow-hidden">
                {/* LEFT RAIL: Pin Protection + Filter Controls */}
                <aside className="flex flex-col gap-5 bg-[var(--bg-canvas)]/55 p-5 lg:overflow-y-auto">
                  {/* Pinned Tweet Protection Anchor */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-primary)]">
                        <Pin className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                        Perlindungan Pin
                      </span>
                      {preview.pinnedTweets.length > 0 && (
                        <a
                          href={preview.pinnedTweets[0].url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                        >
                          Lihat di X
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>

                    {preview.pinnedTweets.length > 0 ? (
                      <div className="rounded-xl border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-3.5 py-3">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--signal-live)]">
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>Dipertahankan otomatis ({preview.pinnedTweets.length} tweet)</span>
                        </div>
                        <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[var(--fg-primary)]">
                          {preview.pinnedTweets[0].text}
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-3.5 py-3 text-xs">
                        <div className="flex items-center gap-1.5 font-medium text-[var(--signal-warn)]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Belum ada tweet di-pin
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[var(--fg-secondary)]">
                          Pin satu tweet di X dulu jika ingin menyisakannya, atau tandai aman di daftar sebelah.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Mode Switcher */}
                  {!isRunning && (
                    <div className="space-y-4">
                      <div>
                        <span className="mb-2 block text-xs font-medium text-[var(--fg-primary)]">
                          Cara kerja
                        </span>
                        <div className="grid grid-cols-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-0.5 text-xs">
                          {(
                            [
                              { id: 'filter-bulk', label: 'Filter massal' },
                              { id: 'manual-pick', label: `Pilih manual (${manualPickIds.size})` },
                            ] as const
                          ).map((mode) => {
                            const active = selectionMode === mode.id;
                            return (
                              <button
                                key={mode.id}
                                type="button"
                                onClick={() => setSelectionMode(mode.id)}
                                className={`relative rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                                  active
                                    ? 'text-[var(--fg-primary)]'
                                    : 'text-[var(--fg-secondary)] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--fg-primary)]'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="x-cleaner-mode-pill"
                                    transition={selectionSpring}
                                    className="absolute inset-0 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xs"
                                  />
                                )}
                                <span className="relative z-10">{mode.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {selectionMode === 'filter-bulk' ? (
                        <>
                          {/* Preset Selector */}
                          <div>
                            <span className="mb-2 block text-xs font-medium text-[var(--fg-primary)]">
                              Preset cepat
                            </span>
                            <div className="space-y-1">
                              {PRESETS.map((preset) => {
                                const isSelected = activePreset === preset.id;
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => applyPreset(preset)}
                                    className={`relative flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition-colors ${
                                      isSelected
                                        ? 'text-[var(--fg-primary)]'
                                        : 'text-[var(--fg-secondary)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--bg-hover)] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--fg-primary)]'
                                    }`}
                                  >
                                    {isSelected && (
                                      <motion.span
                                        layoutId="x-cleaner-preset-pill"
                                        transition={selectionSpring}
                                        className="absolute inset-0 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]"
                                      />
                                    )}
                                    <span className="relative z-10 text-xs font-medium">{preset.label}</span>
                                    <span className="relative z-10 text-[11px] text-[var(--fg-secondary)]">
                                      {preset.hint}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Granular Category Switches */}
                          <div className="border-t border-[var(--border-hairline)] pt-4">
                            <span className="mb-2.5 block text-xs font-medium text-[var(--fg-primary)]">
                              Jenis postingan
                            </span>
                            <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                              {(
                                [
                                  {
                                    key: 'tweets',
                                    label: 'Tweet asli',
                                    count: liveCounts.tweets,
                                    active: includeTweets,
                                    toggle: () => setIncludeTweets((v) => !v),
                                    icon: Trash2,
                                  },
                                  {
                                    key: 'replies',
                                    label: 'Balasan (Replies)',
                                    count: liveCounts.replies,
                                    active: includeReplies,
                                    toggle: () => setIncludeReplies((v) => !v),
                                    icon: MessageCircle,
                                  },
                                  {
                                    key: 'retweets',
                                    label: 'Repost / RT',
                                    count: liveCounts.retweets,
                                    active: includeRetweets,
                                    toggle: () => setIncludeRetweets((v) => !v),
                                    icon: Repeat2,
                                  },
                                ] as const
                              ).map((row) => {
                                const Icon = row.icon;
                                return (
                                  <button
                                    key={row.key}
                                    type="button"
                                    onClick={row.toggle}
                                    aria-pressed={row.active}
                                    className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--bg-hover)]"
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <Icon
                                        className={`h-3.5 w-3.5 shrink-0 ${
                                          row.active
                                            ? 'text-[var(--signal-err)]'
                                            : 'text-[var(--fg-secondary)]'
                                        }`}
                                      />
                                      <div className="min-w-0">
                                        <div className="text-xs font-medium text-[var(--fg-primary)]">
                                          {row.label}
                                        </div>
                                        <div
                                          className={`text-[11px] ${
                                            row.active
                                              ? 'text-[var(--signal-err)]'
                                              : 'text-[var(--signal-live)]'
                                          }`}
                                        >
                                          {row.active ? 'Ikut dihapus' : 'Dilindungi'}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2.5">
                                      <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                                        {row.count}
                                      </span>
                                      <span
                                        className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                                          row.active
                                            ? 'border-[var(--signal-err)] bg-[var(--signal-err)] text-white'
                                            : 'border-[var(--border-strong)] bg-transparent'
                                        }`}
                                      >
                                        {row.active && <Check className="h-3 w-3" strokeWidth={2.5} />}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Collapsible Advanced Filters */}
                          <div className="border-t border-[var(--border-hairline)] pt-3">
                            <button
                              type="button"
                              onClick={() => setAdvancedOpen((v) => !v)}
                              aria-expanded={advancedOpen}
                              className="flex w-full items-center justify-between py-1 text-xs font-medium text-[var(--fg-secondary)] transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--fg-primary)]"
                            >
                              <span className="inline-flex items-center gap-2">
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                                <span>Filter lanjutan</span>
                                {activeAdvancedCount > 0 && (
                                  <span className="rounded-full bg-[var(--bg-active)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-primary)]">
                                    {activeAdvancedCount}
                                  </span>
                                )}
                              </span>
                              <ChevronDown
                                className={`h-4 w-4 transition-transform duration-300 ease-[var(--ease-out)] ${
                                  advancedOpen ? 'rotate-180' : ''
                                }`}
                              />
                            </button>

                            <AnimatePresence initial={false}>
                              {advancedOpen && (
                                <motion.div
                                  key="advanced-filters-body"
                                  initial={{ height: 0, opacity: 0, filter: blur.disclosure }}
                                  animate={{
                                    height: 'auto',
                                    opacity: 1,
                                    filter: 'blur(0px)',
                                    transitionEnd: { filter: 'none' },
                                  }}
                                  exit={{ height: 0, opacity: 0, filter: blur.disclosure }}
                                  transition={disclosureTransition}
                                  style={{ overflow: 'hidden' }}
                                >
                                  <div className="space-y-3 pt-3 text-xs">
                                    <div>
                                      <label
                                        htmlFor="x-clean-age"
                                        className="mb-1 block text-[11px] text-[var(--fg-secondary)]"
                                      >
                                        Hapus hanya yang lebih lama dari
                                      </label>
                                      <select
                                        id="x-clean-age"
                                        value={olderThanDays}
                                        onChange={(e) => setOlderThanDays(Number(e.target.value))}
                                        className="field-input !min-h-8 !py-1 !text-xs"
                                      >
                                        {AGE_OPTIONS.map((o) => (
                                          <option key={o.value} value={o.value}>
                                            {o.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div>
                                      <label
                                        htmlFor="x-clean-likes"
                                        className="mb-1 block text-[11px] text-[var(--fg-secondary)]"
                                      >
                                        Lindungi tweet populer
                                      </label>
                                      <select
                                        id="x-clean-likes"
                                        value={minLikesProtect}
                                        onChange={(e) => setMinLikesProtect(Number(e.target.value))}
                                        className="field-input !min-h-8 !py-1 !text-xs"
                                      >
                                        {LIKES_OPTIONS.map((o) => (
                                          <option key={o.value} value={o.value}>
                                            {o.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div>
                                      <label
                                        htmlFor="x-clean-media"
                                        className="mb-1 block text-[11px] text-[var(--fg-secondary)]"
                                      >
                                        Filter media
                                      </label>
                                      <select
                                        id="x-clean-media"
                                        value={mediaFilter}
                                        onChange={(e) =>
                                          setMediaFilter(e.target.value as XTweetCleanupMediaFilter)
                                        }
                                        className="field-input !min-h-8 !py-1 !text-xs"
                                      >
                                        <option value="all">Semua (teks & media)</option>
                                        <option value="with-media">Hanya foto atau video</option>
                                        <option value="text-only">Hanya teks (media aman)</option>
                                      </select>
                                    </div>

                                    <div>
                                      <label
                                        htmlFor="x-clean-exclude-kw"
                                        className="mb-1 block text-[11px] text-[var(--fg-secondary)]"
                                      >
                                        Lindungi kata kunci (pisah koma)
                                      </label>
                                      <input
                                        id="x-clean-exclude-kw"
                                        type="text"
                                        value={excludeKeywordsRaw}
                                        onChange={(e) => setExcludeKeywordsRaw(e.target.value)}
                                        placeholder="#penting, promo, giveaway"
                                        className="field-input !min-h-8 !py-1 !text-xs"
                                      />
                                    </div>

                                    <div>
                                      <label
                                        htmlFor="x-clean-include-kw"
                                        className="mb-1 block text-[11px] text-[var(--fg-secondary)]"
                                      >
                                        Hanya hapus jika mengandung kata
                                      </label>
                                      <input
                                        id="x-clean-include-kw"
                                        type="text"
                                        value={includeKeywordsRaw}
                                        onChange={(e) => setIncludeKeywordsRaw(e.target.value)}
                                        placeholder="Opsional, kosongkan untuk semua"
                                        className="field-input !min-h-8 !py-1 !text-xs"
                                      />
                                    </div>
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </>
                      ) : (
                        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 text-xs leading-relaxed text-[var(--fg-secondary)]">
                          Klik tombol <strong className="text-[var(--fg-primary)]">Pilih hapus</strong> pada
                          postingan di sebelah kanan. Hanya tweet yang kamu tandai yang akan dihapus;
                          sisanya tetap utuh.
                        </div>
                      )}
                    </div>
                  )}
                </aside>

                {/* RIGHT PANE: Spacious Curation List OR Live Progress */}
                <section className="flex min-h-0 flex-col bg-[var(--bg-surface)]">
                  {showProgressPanel && status && (
                    <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-5 py-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--fg-primary)]">
                          {status.state === 'running' ? (
                            <Loader2 className="h-4 w-4 animate-spin text-[var(--signal-err)]" />
                          ) : status.state === 'completed' ? (
                            <CheckCircle2 className="h-4 w-4 text-[var(--signal-live)]" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 text-[var(--signal-warn)]" />
                          )}
                          <span>
                            {status.state === 'running'
                              ? 'Menghapus postingan X...'
                              : status.state === 'completed'
                                ? 'Pembersihan selesai'
                                : status.state === 'cancelled'
                                  ? 'Pembersihan dihentikan'
                                  : 'Pembersihan terhenti'}
                          </span>
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[var(--fg-secondary)]">
                          {progressPct}% · {status.scanned} dipindai
                        </span>
                      </div>

                      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <motion.div
                          className="h-full w-full rounded-full bg-[var(--signal-err)]"
                          initial={{ transform: 'translateX(-100%)' }}
                          animate={{
                            transform: `translateX(${reduce ? 0 : -(100 - Math.max(4, progressPct))}%)`,
                          }}
                          transition={progressSpring}
                        />
                      </div>

                      <div className="mt-3 grid grid-cols-5 gap-2 text-center font-mono text-xs">
                        <div>
                          <div className="text-[10px] text-[var(--fg-secondary)]">Terhapus</div>
                          <div className="font-semibold tabular-nums text-[var(--signal-err)]">
                            {status.deleted}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--fg-secondary)]">Unretweet</div>
                          <div className="font-semibold tabular-nums text-[var(--signal-err)]">
                            {status.unretweeted}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--fg-secondary)]">Pin aman</div>
                          <div className="font-semibold tabular-nums text-[var(--signal-live)]">
                            {status.skippedPinned}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--fg-secondary)]">Filter aman</div>
                          <div className="font-semibold tabular-nums text-[var(--signal-live)]">
                            {status.skippedFiltered}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--fg-secondary)]">Gagal</div>
                          <div className="font-semibold tabular-nums text-[var(--signal-warn)]">
                            {status.failed}
                          </div>
                        </div>
                      </div>

                      {status.lastError && (
                        <p className="mt-2.5 text-xs text-[var(--signal-err)]">{status.lastError}</p>
                      )}

                      {status.recentLogs.length > 0 && (
                        <div className="mt-2.5 max-h-24 overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11px] leading-relaxed">
                          {status.recentLogs.slice(-8).map((log, i) => (
                            <div
                              key={`${log.time}-${i}`}
                              className={
                                log.level === 'error'
                                  ? 'text-[var(--signal-err)]'
                                  : log.level === 'warn'
                                    ? 'text-[var(--signal-warn)]'
                                    : 'text-[var(--fg-secondary)]'
                              }
                            >
                              {log.message}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Right Pane Toolbar: Summary Tabs + Search + Sort */}
                  <div className="space-y-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1 text-xs">
                        {(
                          [
                            { id: 'all', label: 'Semua', count: liveCounts.total },
                            { id: 'delete', label: 'Akan dihapus', count: liveCounts.deleteCount },
                            { id: 'protected', label: 'Aman', count: liveCounts.protectedCount },
                            { id: 'tweet', label: 'Tweet', count: liveCounts.tweets },
                            { id: 'reply', label: 'Reply', count: liveCounts.replies },
                            { id: 'retweet', label: 'Repost', count: liveCounts.retweets },
                          ] as const
                        ).map((tab) => {
                          const active = listTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setListTab(tab.id)}
                              className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                                active
                                  ? 'text-[var(--fg-primary)]'
                                  : 'text-[var(--fg-secondary)] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--fg-primary)]'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="x-cleaner-list-tab"
                                  transition={selectionSpring}
                                  className="absolute inset-0 rounded-md bg-[var(--bg-active)]"
                                />
                              )}
                              <span className="relative z-10">
                                {tab.label}{' '}
                                <span className="font-mono text-[10px] opacity-75 tabular-nums">
                                  {tab.count}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative min-w-0 flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Cari isi tweet atau ID..."
                          className="field-input !min-h-8 !py-1 !pl-8 !text-xs"
                        />
                      </div>
                      <select
                        aria-label="Urutkan postingan"
                        value={sortOrder}
                        onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                        className="field-input !min-h-8 !w-auto !py-1 !text-xs"
                      >
                        <option value="newest">Terbaru</option>
                        <option value="oldest">Terlama</option>
                        <option value="likes">Likes terbanyak</option>
                        <option value="kind">Tipe</option>
                      </select>
                    </div>
                  </div>

                  {/* Clean Hairline-Divided Tweet List (No Box-in-Box!) */}
                  <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
                    {visibleItems.length === 0 ? (
                      <div className="flex h-full min-h-[200px] flex-col items-center justify-center px-6 text-center">
                        <p className="text-sm font-medium text-[var(--fg-primary)]">
                          Tidak ada postingan pada filter ini
                        </p>
                        <p className="mt-1 text-xs text-[var(--fg-secondary)]">
                          Ubah tab atau kata pencarian untuk melihat postingan lain.
                        </p>
                      </div>
                    ) : (
                      visibleItems.map((item) => {
                        const willDel = item.willDelete;
                        const shortDate = formatShortDate(item.createdAt);
                        return (
                          <div
                            key={item.id}
                            className={`group flex items-start justify-between gap-4 px-5 py-3.5 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--bg-hover)] ${
                              willDel
                                ? 'border-l-2 border-l-[var(--signal-err)]'
                                : 'border-l-2 border-l-transparent'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--fg-secondary)]">
                                <span className="font-medium text-[var(--fg-primary)]">
                                  {item.kind === 'retweet'
                                    ? 'Repost'
                                    : item.kind === 'reply'
                                      ? 'Reply'
                                      : 'Tweet'}
                                </span>
                                {shortDate && <span>{shortDate}</span>}
                                {item.likeCount > 0 && (
                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                    <Heart className="h-3 w-3" />
                                    {item.likeCount}
                                  </span>
                                )}
                                {item.hasMedia && (
                                  <span title="Ada lampiran media">
                                    <ImageIcon className="h-3 w-3" />
                                  </span>
                                )}
                                {item.isPinned ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--signal-live-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--signal-live)]">
                                    <Pin className="h-2.5 w-2.5" />
                                    Di-pin (aman)
                                  </span>
                                ) : willDel ? (
                                  <span className="rounded-full bg-[var(--signal-err-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--signal-err)]">
                                    Akan dihapus
                                  </span>
                                ) : (
                                  item.skipReason && (
                                    <span className="rounded-full bg-[var(--signal-live-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--signal-live)]">
                                      {item.skipReason}
                                    </span>
                                  )
                                )}
                              </div>
                              <p
                                className={`mt-1.5 line-clamp-2 text-[13px] leading-relaxed break-words ${
                                  willDel ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)]'
                                }`}
                              >
                                {item.text || `(Postingan #${item.id})`}
                              </p>
                            </div>

                            {!item.isPinned && !isRunning && (
                              <motion.button
                                type="button"
                                whileTap={reduce ? undefined : { transform: `scale(${scale.press})` }}
                                transition={pressSpring}
                                onClick={() => toggleItemProtection(item)}
                                className={`mt-0.5 shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                  willDel
                                    ? 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--fg-primary)] [@media(hover:hover)_and_(pointer:fine)]:hover:border-[var(--signal-live-border)] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--signal-live)]'
                                    : 'border-[var(--border-hairline)] bg-transparent text-[var(--fg-secondary)] [@media(hover:hover)_and_(pointer:fine)]:hover:border-[var(--signal-err-border)] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--signal-err)]'
                                }`}
                              >
                                {selectionMode === 'manual-pick'
                                  ? willDel
                                    ? 'Batal pilih'
                                    : 'Pilih hapus'
                                  : willDel
                                    ? 'Lindungi'
                                    : 'Ikut hapus'}
                              </motion.button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              </div>
            ) : null}

            {/* Docked Bottom Action Bar */}
            <div className="flex flex-col gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              {isRunning ? (
                <>
                  <span className="text-xs text-[var(--fg-secondary)]">
                    Jeda aman ~1.2 detik per postingan aktif untuk mencegah rate-limit X.
                  </span>
                  <motion.button
                    type="button"
                    disabled={cancelling}
                    whileTap={reduce ? undefined : { transform: `scale(${scale.press})` }}
                    transition={pressSpring}
                    onClick={() => void handleCancel()}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-red-500 disabled:opacity-50"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    {cancelling ? 'Menghentikan...' : 'Hentikan sekarang'}
                  </motion.button>
                </>
              ) : (
                <>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                    {preview && (
                      <>
                        <label
                          htmlFor="x-delete-confirm-input"
                          className="shrink-0 text-xs text-[var(--fg-secondary)]"
                        >
                          Ketik{' '}
                          <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--fg-primary)] select-all">
                            {expectedPhrase}
                          </code>
                        </label>
                        <input
                          id="x-delete-confirm-input"
                          type="text"
                          autoComplete="off"
                          spellCheck={false}
                          value={confirmText}
                          onChange={(e) => setConfirmText(e.target.value)}
                          placeholder={expectedPhrase}
                          className="field-input !min-h-9 max-w-xs !py-1.5 font-mono !text-xs"
                        />
                      </>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="btn-secondary !min-h-9 !px-3.5 !text-xs"
                    >
                      Batal
                    </button>
                    <motion.button
                      type="button"
                      disabled={!canStart}
                      whileTap={
                        reduce || !canStart ? undefined : { transform: `scale(${scale.press})` }
                      }
                      transition={pressSpring}
                      onClick={() => void handleStartDelete()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      {starting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      <AnimatePresence mode="popLayout">
                        <motion.span
                          key={
                            selectionMode === 'manual-pick'
                              ? `pick-${manualPickIds.size}`
                              : `${activePreset}-${liveCounts.deleteCount}`
                          }
                          initial={{ opacity: 0, filter: blur.icon }}
                          animate={{ opacity: 1, filter: 'blur(0px)' }}
                          exit={{ opacity: 0, filter: blur.icon }}
                          transition={swapTransition}
                        >
                          {starting
                            ? 'Memulai...'
                            : selectionMode === 'manual-pick'
                              ? `Hapus ${manualPickIds.size} terpilih`
                              : 'Hapus permanen'}
                        </motion.span>
                      </AnimatePresence>
                    </motion.button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export function XDeleteTweetsModal(props: XDeleteTweetsModalProps) {
  return (
    <ReducedMotionConfig>
      <XDeleteTweetsModalInner {...props} />
    </ReducedMotionConfig>
  );
}
