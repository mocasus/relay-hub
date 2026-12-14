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
  Filter,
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
  desc: string;
  includeTweets: boolean;
  includeReplies: boolean;
  includeRetweets: boolean;
}> = [
  {
    id: 'tweets-only',
    label: 'Hanya Tweet Asli',
    desc: 'Reply & Repost AMAN',
    includeTweets: true,
    includeReplies: false,
    includeRetweets: false,
  },
  {
    id: 'tweets-reposts',
    label: 'Tweet + Repost',
    desc: 'Reply tetap AMAN',
    includeTweets: true,
    includeReplies: false,
    includeRetweets: true,
  },
  {
    id: 'all-except-pin',
    label: 'Semua (Kecuali Pin)',
    desc: 'Tweet, Reply & Repost',
    includeTweets: true,
    includeReplies: true,
    includeRetweets: true,
  },
];

const AGE_OPTIONS = [
  { value: 0, label: 'Semua umur' },
  { value: 7, label: '> 7 hari' },
  { value: 30, label: '> 30 hari' },
  { value: 90, label: '> 90 hari' },
  { value: 365, label: '> 1 tahun' },
];

const LIKES_OPTIONS = [
  { value: 0, label: 'Nonaktif' },
  { value: 10, label: '≥ 10 likes' },
  { value: 50, label: '≥ 50 likes' },
  { value: 100, label: '≥ 100 likes' },
  { value: 500, label: '≥ 500 likes' },
];

const TIPPED = `perspective(500px) rotateX(-20deg) scale(${scale.dialog})`;
const UPRIGHT = 'perspective(500px) rotateX(0deg) scale(1)';

function parseCsvKeywords(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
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
    return { willDelete: false, skipReason: 'Di-pin (dilindungi)' };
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
    return { willDelete: false, skipReason: 'Tweet asli dilindungi' };
  }
  if (item.kind === 'reply' && !opts.includeReplies) {
    return { willDelete: false, skipReason: 'Reply dilindungi' };
  }
  if (item.kind === 'retweet' && !opts.includeRetweets) {
    return { willDelete: false, skipReason: 'Repost dilindungi' };
  }
  if (opts.olderThanDays > 0 && item.createdAt) {
    const ms = new Date(item.createdAt).getTime();
    if (!Number.isNaN(ms) && ms > Date.now() - opts.olderThanDays * 24 * 60 * 60 * 1000) {
      return { willDelete: false, skipReason: `Lebih baru dari ${opts.olderThanDays} hari` };
    }
  }
  if (opts.minLikesProtect > 0 && item.likeCount >= opts.minLikesProtect) {
    return { willDelete: false, skipReason: `Likes ≥ ${opts.minLikesProtect}` };
  }
  if (opts.mediaFilter === 'with-media' && !item.hasMedia) {
    return { willDelete: false, skipReason: 'Hanya teks (dilindungi)' };
  }
  if (opts.mediaFilter === 'text-only' && item.hasMedia) {
    return { willDelete: false, skipReason: 'Ada media (dilindungi)' };
  }
  const textLower = item.text.toLowerCase();
  if (opts.excludeKeywords.length > 0) {
    const matched = opts.excludeKeywords.find((kw) => textLower.includes(kw.toLowerCase()));
    if (matched) return { willDelete: false, skipReason: `Kata dilindungi: "${matched}"` };
  }
  if (opts.includeKeywords.length > 0) {
    const matched = opts.includeKeywords.some((kw) => textLower.includes(kw.toLowerCase()));
    if (!matched) return { willDelete: false, skipReason: 'Tidak cocok filter kata' };
  }
  return { willDelete: true, skipReason: null };
}

function XDeleteTweetsModalInner({ open, onClose, onNotify }: XDeleteTweetsModalProps) {
  const reduce = useShouldReduceMotion();
  const dialogSpring = useTempoTransition(spring.dialog);
  const dialogFade = useTempoTransition(motionTransition.dialogFade);
  const overlayTransition = useTempoTransition(motionTransition.overlay);
  const dismissTransition = useTempoTransition(motionTransition.dismiss);
  const disclosureTransition = useTempoTransition(motionTransition.disclosure);
  const selectionSpring = useTempoTransition(spring.selection);
  const pressSpring = useTempoTransition(spring.press);
  const reflowSpring = useTempoTransition(spring.reflow);
  const swapTransition = useTempoTransition(motionTransition.swap);
  const progressSpring = useTempoTransition(spring.progress);

  // Category toggles — safest default: ONLY original tweets (Replies & Reposts protected!)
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
    void loadPreviewAndStatus();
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
          : Math.round(((status.deleted + status.unretweeted + status.skippedPinned + status.skippedFiltered) / estimatedTotalForBar) * 100)
      )
    : 0;

  const hiddenDialog = {
    opacity: 0,
    filter: blur.surface,
    transform: reduce ? UPRIGHT : TIPPED,
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="x-danger-overlay"
          initial={{ backgroundColor: 'rgb(0 0 0 / 0)', backdropFilter: 'blur(0px)' }}
          animate={{ backgroundColor: 'rgb(0 0 0 / 0.82)', backdropFilter: 'blur(6px)' }}
          exit={{ backgroundColor: 'rgb(0 0 0 / 0)', backdropFilter: 'blur(0px)' }}
          transition={overlayTransition}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="x-danger-delete-title"
          aria-describedby="x-danger-delete-desc"
          onClick={() => {
            if (!isRunning) onClose();
          }}
        >
          <motion.div
            key="x-danger-dialog"
            initial={hiddenDialog}
            animate={{
              opacity: 1,
              filter: 'blur(0px)',
              transform: UPRIGHT,
              transition: { ...dialogSpring, opacity: dialogFade },
            }}
            exit={{ ...hiddenDialog, transition: dismissTransition }}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 border-red-500/75 bg-[#120708] text-[var(--fg-primary)] shadow-[0_0_60px_rgba(239,68,68,0.28)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Crimson Danger Header */}
            <div className="flex items-start justify-between gap-3 border-b border-red-500/40 bg-red-950/80 px-5 py-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-400/50 bg-red-600/25 text-red-400">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white">
                      DANGEROUS ACTION
                    </span>
                    <AnimatePresence mode="popLayout">
                      {isRunning && (
                        <motion.span
                          key="running-pill"
                          initial={{ opacity: 0, filter: blur.icon }}
                          animate={{ opacity: 1, filter: 'blur(0px)' }}
                          exit={{ opacity: 0, filter: blur.icon }}
                          transition={swapTransition}
                          className="inline-flex items-center gap-1 rounded border border-red-400/40 bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] text-red-200"
                        >
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          BERJALAN
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                  <h2
                    id="x-danger-delete-title"
                    className="mt-1 text-base font-bold tracking-tight text-red-50"
                  >
                    Milah & Hapus Postingan X (Kecuali yang Di-Pin)
                  </h2>
                  <p id="x-danger-delete-desc" className="mt-0.5 text-xs text-red-200/80">
                    Pilih jenis postingan yang mau dihapus atau dilindungi. Reply, Repost, tweet
                    dengan likes tinggi, atau tweet pilihanmu bisa dipertahankan secara selektif.
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                disabled={isRunning}
                whileTap={reduce || isRunning ? undefined : { transform: `scale(${scale.press})` }}
                transition={pressSpring}
                onClick={onClose}
                className="rounded-lg border border-red-500/30 p-1.5 text-red-200 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-red-500/20 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {loadingPreview && !preview ? (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-red-500/30 bg-red-950/30 py-12 text-center">
                  <Loader2 className="h-6 w-6 animate-spin text-red-400" />
                  <p className="text-xs text-red-200">
                    Memindai profil X, tweet di-pin, replies & repost terbaru...
                  </p>
                </div>
              ) : previewError ? (
                <div className="rounded-xl border border-red-500/50 bg-red-950/60 p-4 text-xs text-red-200">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <div className="space-y-2">
                      <p className="font-semibold text-red-100">Gagal memindai akun X</p>
                      <p>{previewError}</p>
                      <motion.button
                        type="button"
                        whileTap={reduce ? undefined : { transform: `scale(${scale.press})` }}
                        transition={pressSpring}
                        onClick={() => void loadPreviewAndStatus()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/50 bg-red-600/25 px-3 py-1.5 font-medium text-red-100 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-red-600/40"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Coba Pindai Ulang
                      </motion.button>
                    </div>
                  </div>
                </div>
              ) : preview ? (
                <>
                  {/* Account Summary + Pinned Protection Compact Strip */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/35 bg-red-950/35 px-4 py-3">
                      <div className="min-w-0">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-red-300/80">
                          Akun Target
                        </div>
                        <div className="mt-0.5 truncate text-sm font-semibold text-white">
                          {preview.user.fullName}
                        </div>
                        <div className="font-mono text-xs text-red-300">@{preview.user.userName}</div>
                      </div>
                      <div className="shrink-0 text-right font-mono">
                        <div className="text-[10px] uppercase text-red-300/75">Total Profil</div>
                        <div className="text-base font-bold tabular-nums text-red-100">
                          {preview.user.statusesCount.toLocaleString('id-ID')}
                        </div>
                      </div>
                    </div>

                    {preview.pinnedTweets.length > 0 ? (
                      <div className="rounded-xl border border-emerald-500/45 bg-emerald-950/35 px-3.5 py-3">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-300">
                          <span className="inline-flex items-center gap-1.5">
                            <Pin className="h-3.5 w-3.5 shrink-0" />
                            Pin Dilindungi ({preview.pinnedTweets.length})
                          </span>
                          <a
                            href={preview.pinnedTweets[0].url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 font-mono text-[10px] text-emerald-300/80 hover:underline"
                          >
                            Buka
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-emerald-100/90">
                          {preview.pinnedTweets[0].text}
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-red-400/70 bg-red-900/45 px-3.5 py-3 text-xs text-red-100">
                        <div className="flex items-center gap-1.5 font-bold text-red-50">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-300" />
                          Tidak ada tweet di-pin!
                        </div>
                        <p className="mt-1 text-[11px] text-red-200/90">
                          Semua post yang cocok filter akan terhapus. Pin tweet di X atau tandai aman di bawah.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Mode Switcher + Quick Presets */}
                  {!isRunning && (
                    <div className="space-y-3 rounded-xl border border-red-500/35 bg-black/40 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-red-100">
                          <Filter className="h-3.5 w-3.5 text-red-400" />
                          <span>Atur Pemilahan Hapus</span>
                        </div>

                        {/* Mode Pill Switch */}
                        <div className="inline-flex rounded-lg border border-red-500/35 bg-black/60 p-0.5 text-[11px]">
                          {(
                            [
                              { id: 'filter-bulk', label: 'Hapus Massal + Filter' },
                              { id: 'manual-pick', label: `Pilih Manual (${manualPickIds.size})` },
                            ] as const
                          ).map((mode) => {
                            const active = selectionMode === mode.id;
                            return (
                              <button
                                key={mode.id}
                                type="button"
                                onClick={() => setSelectionMode(mode.id)}
                                className={`relative rounded-md px-2.5 py-1 font-medium transition-colors ${
                                  active ? 'text-white' : 'text-red-200/70 hover:text-red-100'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="x-cleaner-mode-pill"
                                    transition={selectionSpring}
                                    className="absolute inset-0 rounded-md bg-red-600/85"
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
                          {/* 1-Click Preset Bar */}
                          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-red-500/25 bg-black/50 p-1">
                            {PRESETS.map((preset) => {
                              const isSelected = activePreset === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => applyPreset(preset)}
                                  className={`relative rounded-lg px-2.5 py-2 text-left transition-colors ${
                                    isSelected
                                      ? 'text-white'
                                      : 'text-red-200/75 [@media(hover:hover)_and_(pointer:fine)]:hover:text-red-100'
                                  }`}
                                >
                                  {isSelected && (
                                    <motion.span
                                      layoutId="x-cleaner-preset-pill"
                                      transition={selectionSpring}
                                      className="absolute inset-0 rounded-lg border border-red-400/50 bg-red-600/35"
                                    />
                                  )}
                                  <div className="relative z-10 text-xs font-semibold leading-tight">
                                    {preset.label}
                                  </div>
                                  <div className="relative z-10 mt-0.5 font-mono text-[10px] text-red-200/75">
                                    {preset.desc}
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {/* 3 Granular Category Chips (Tweet Asli / Replies / Repost) */}
                          <div className="grid gap-2 sm:grid-cols-3">
                            {(
                              [
                                {
                                  key: 'tweets',
                                  label: 'Tweet Asli',
                                  count: liveCounts.tweets,
                                  active: includeTweets,
                                  toggle: () => setIncludeTweets((v) => !v),
                                  icon: Trash2,
                                },
                                {
                                  key: 'replies',
                                  label: 'Replies / Balasan',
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
                            ).map((chip) => {
                              const Icon = chip.icon;
                              return (
                                <motion.button
                                  key={chip.key}
                                  type="button"
                                  whileTap={reduce ? undefined : { transform: `scale(${scale.press})` }}
                                  transition={pressSpring}
                                  onClick={chip.toggle}
                                  aria-pressed={chip.active}
                                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                                    chip.active
                                      ? 'border-red-500/70 bg-red-600/20 text-red-50'
                                      : 'border-emerald-500/45 bg-emerald-950/30 text-emerald-200'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                                      <Icon className="h-3.5 w-3.5 shrink-0" />
                                      <span className="truncate">{chip.label}</span>
                                    </div>
                                    <div className="mt-0.5 font-mono text-[10px]">
                                      {chip.active ? (
                                        <span className="text-red-300">AKAN DIHAPUS</span>
                                      ) : (
                                        <span className="text-emerald-300">AMAN (TIDAK DIHAPUS)</span>
                                      )}
                                    </div>
                                  </div>
                                  <span className="shrink-0 rounded-md bg-black/40 px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                                    {chip.count}
                                  </span>
                                </motion.button>
                              );
                            })}
                          </div>

                          {/* Animated Disclosure: Filter Lanjutan */}
                          <div className="rounded-xl border border-red-500/25 bg-black/35">
                            <button
                              type="button"
                              onClick={() => setAdvancedOpen((v) => !v)}
                              aria-expanded={advancedOpen}
                              className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-red-100 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
                            >
                              <span className="inline-flex items-center gap-2">
                                <SlidersHorizontal className="h-3.5 w-3.5 text-red-400" />
                                <span>Filter Lanjutan (Umur, Likes, Kata Kunci, Media)</span>
                                {activeAdvancedCount > 0 && (
                                  <span className="rounded-full bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                    {activeAdvancedCount} aktif
                                  </span>
                                )}
                              </span>
                              <ChevronDown
                                className={`h-4 w-4 text-red-300 transition-transform duration-350 ease-[cubic-bezier(0.215,0.61,0.355,1)] ${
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
                                  <div className="space-y-3 border-t border-red-500/20 px-3.5 py-3 text-xs">
                                    <div className="grid gap-3 sm:grid-cols-3">
                                      <div>
                                        <label
                                          htmlFor="x-clean-age"
                                          className="mb-1 block font-mono text-[10px] uppercase text-red-200/80"
                                        >
                                          Hapus Jika Lebih Lama Dari
                                        </label>
                                        <select
                                          id="x-clean-age"
                                          value={olderThanDays}
                                          onChange={(e) => setOlderThanDays(Number(e.target.value))}
                                          className="w-full rounded-lg border border-red-500/35 bg-black/70 px-2.5 py-1.5 text-xs text-red-50 focus:border-red-400 focus:outline-none"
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
                                          className="mb-1 block font-mono text-[10px] uppercase text-emerald-300/85"
                                        >
                                          Lindungi Tweet Populer
                                        </label>
                                        <select
                                          id="x-clean-likes"
                                          value={minLikesProtect}
                                          onChange={(e) => setMinLikesProtect(Number(e.target.value))}
                                          className="w-full rounded-lg border border-emerald-500/35 bg-black/70 px-2.5 py-1.5 text-xs text-emerald-50 focus:border-emerald-400 focus:outline-none"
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
                                          className="mb-1 block font-mono text-[10px] uppercase text-red-200/80"
                                        >
                                          Filter Media
                                        </label>
                                        <select
                                          id="x-clean-media"
                                          value={mediaFilter}
                                          onChange={(e) =>
                                            setMediaFilter(e.target.value as XTweetCleanupMediaFilter)
                                          }
                                          className="w-full rounded-lg border border-red-500/35 bg-black/70 px-2.5 py-1.5 text-xs text-red-50 focus:border-red-400 focus:outline-none"
                                        >
                                          <option value="all">Semua (Teks & Media)</option>
                                          <option value="with-media">Hanya yang Ada Foto/Video</option>
                                          <option value="text-only">Hanya Teks (Media Aman)</option>
                                        </select>
                                      </div>
                                    </div>

                                    <div className="grid gap-3 sm:grid-cols-2">
                                      <div>
                                        <label
                                          htmlFor="x-clean-exclude-kw"
                                          className="mb-1 block font-mono text-[10px] uppercase text-emerald-300/85"
                                        >
                                          Lindungi Kata Kunci (pisah koma)
                                        </label>
                                        <input
                                          id="x-clean-exclude-kw"
                                          type="text"
                                          value={excludeKeywordsRaw}
                                          onChange={(e) => setExcludeKeywordsRaw(e.target.value)}
                                          placeholder="Mis. #penting, promo, giveaway"
                                          className="w-full rounded-lg border border-emerald-500/35 bg-black/70 px-2.5 py-1.5 font-mono text-xs text-emerald-50 placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none"
                                        />
                                      </div>
                                      <div>
                                        <label
                                          htmlFor="x-clean-include-kw"
                                          className="mb-1 block font-mono text-[10px] uppercase text-red-200/80"
                                        >
                                          Hanya Hapus Jika Ada Kata (opsional)
                                        </label>
                                        <input
                                          id="x-clean-include-kw"
                                          type="text"
                                          value={includeKeywordsRaw}
                                          onChange={(e) => setIncludeKeywordsRaw(e.target.value)}
                                          placeholder="Kosongkan untuk semua tweet"
                                          className="w-full rounded-lg border border-red-500/35 bg-black/70 px-2.5 py-1.5 font-mono text-xs text-red-50 placeholder:text-zinc-500 focus:border-red-400 focus:outline-none"
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </>
                      ) : (
                        <p className="rounded-lg border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-xs text-amber-100">
                          <strong>Mode Pilih Manual aktif:</strong> Hanya tweet yang kamu klik &
                          centang merah di daftar bawah yang akan dihapus. Semua tweet lain di akun
                          kamu tetap aman.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Interactive Pemilah Postingan List */}
                  {!isRunning && (
                    <div className="space-y-2.5 rounded-xl border border-red-500/30 bg-black/40 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-red-100">
                          <span>Pemilah Postingan ({liveCounts.total} dipindai)</span>
                          <span className="rounded bg-red-600/30 px-1.5 py-0.5 font-mono text-[10px] text-red-200">
                            {liveCounts.deleteCount} hapus
                          </span>
                          <span className="rounded bg-emerald-600/25 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            {liveCounts.protectedCount} aman
                          </span>
                        </div>
                        <motion.button
                          type="button"
                          disabled={loadingPreview}
                          whileTap={reduce ? undefined : { transform: `scale(${scale.press})` }}
                          transition={pressSpring}
                          onClick={() => void loadPreviewAndStatus()}
                          className="inline-flex items-center gap-1 font-mono text-[10px] text-red-300 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:text-red-100"
                        >
                          <RefreshCw className={`h-3 w-3 ${loadingPreview ? 'animate-spin' : ''}`} />
                          Pindai ulang
                        </motion.button>
                      </div>

                      {/* Filter Tabs + Search + Sort */}
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-red-500/20 bg-black/50 p-0.5 text-[11px]">
                          {(
                            [
                              { id: 'all', label: `Semua (${liveCounts.total})` },
                              { id: 'delete', label: `Hapus (${liveCounts.deleteCount})` },
                              { id: 'protected', label: `Aman (${liveCounts.protectedCount})` },
                              { id: 'tweet', label: `Tweet (${liveCounts.tweets})` },
                              { id: 'reply', label: `Reply (${liveCounts.replies})` },
                              { id: 'retweet', label: `Repost (${liveCounts.retweets})` },
                            ] as const
                          ).map((tab) => {
                            const active = listTab === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setListTab(tab.id)}
                                className={`relative rounded-md px-2 py-1 font-mono text-[10px] transition-colors ${
                                  active
                                    ? 'text-white'
                                    : 'text-zinc-400 [@media(hover:hover)_and_(pointer:fine)]:hover:text-zinc-200'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="x-cleaner-list-tab"
                                    transition={selectionSpring}
                                    className="absolute inset-0 rounded-md bg-red-600/45"
                                  />
                                )}
                                <span className="relative z-10">{tab.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative min-w-0 flex-1">
                          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Cari isi tweet atau ID..."
                            className="w-full rounded-lg border border-red-500/25 bg-black/60 py-1.5 pr-2.5 pl-8 text-xs text-red-50 placeholder:text-zinc-500 focus:border-red-400 focus:outline-none"
                          />
                        </div>
                        <select
                          aria-label="Urutkan postingan"
                          value={sortOrder}
                          onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                          className="rounded-lg border border-red-500/25 bg-black/60 px-2.5 py-1.5 text-xs text-red-100 focus:border-red-400 focus:outline-none"
                        >
                          <option value="newest">Terbaru</option>
                          <option value="oldest">Terlama</option>
                          <option value="likes">Likes Terbanyak</option>
                          <option value="kind">Berdasarkan Tipe</option>
                        </select>
                      </div>

                      {/* Tweet Rows */}
                      <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                        {visibleItems.length === 0 ? (
                          <div className="rounded-lg border border-red-500/15 bg-black/30 py-6 text-center text-xs text-zinc-400">
                            Tidak ada postingan pada filter ini.
                          </div>
                        ) : (
                          <AnimatePresence mode="popLayout" initial={false}>
                            {visibleItems.map((item) => {
                              const willDel = item.willDelete;
                              return (
                                <motion.div
                                  key={item.id}
                                  layout="position"
                                  initial={{ opacity: 0, filter: blur.icon }}
                                  animate={{ opacity: 1, filter: 'blur(0px)' }}
                                  exit={{ opacity: 0, filter: blur.icon }}
                                  transition={reflowSpring}
                                  className={`flex items-start justify-between gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                                    item.isPinned
                                      ? 'border-emerald-500/45 bg-emerald-950/30'
                                      : willDel
                                        ? 'border-red-500/30 bg-red-950/25'
                                        : 'border-emerald-500/25 bg-emerald-950/15'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                                          item.kind === 'retweet'
                                            ? 'bg-sky-500/20 text-sky-300'
                                            : item.kind === 'reply'
                                              ? 'bg-purple-500/20 text-purple-300'
                                              : 'bg-zinc-700/70 text-zinc-200'
                                        }`}
                                      >
                                        {item.kind === 'retweet'
                                          ? 'Repost'
                                          : item.kind === 'reply'
                                            ? 'Reply'
                                            : 'Tweet'}
                                      </span>
                                      {item.isPinned && (
                                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                                          <Pin className="h-2.5 w-2.5" />
                                          PINNED
                                        </span>
                                      )}
                                      {item.hasMedia && (
                                        <span
                                          className="inline-flex items-center gap-0.5 font-mono text-[10px] text-zinc-400"
                                          title="Memiliki media"
                                        >
                                          <ImageIcon className="h-3 w-3" />
                                        </span>
                                      )}
                                      {item.likeCount > 0 && (
                                        <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-zinc-400 tabular-nums">
                                          <Heart className="h-2.5 w-2.5 text-rose-400" />
                                          {item.likeCount}
                                        </span>
                                      )}
                                      {!willDel && item.skipReason && (
                                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                                          <ShieldCheck className="h-2.5 w-2.5" />
                                          {item.skipReason}
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-1 line-clamp-2 break-words text-red-50/90">
                                      {item.text || `(Tweet #${item.id})`}
                                    </p>
                                  </div>

                                  {!item.isPinned && (
                                    <motion.button
                                      type="button"
                                      whileTap={
                                        reduce ? undefined : { transform: `scale(${scale.choice})` }
                                      }
                                      transition={pressSpring}
                                      onClick={() => toggleItemProtection(item)}
                                      className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] font-semibold transition-colors ${
                                        willDel
                                          ? 'border-emerald-500/45 bg-emerald-950/40 text-emerald-200 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-emerald-600 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
                                          : 'border-red-500/45 bg-red-950/40 text-red-200 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-red-600 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
                                      }`}
                                      title={
                                        selectionMode === 'manual-pick'
                                          ? willDel
                                            ? 'Batalkan pilihan hapus'
                                            : 'Pilih untuk dihapus'
                                          : willDel
                                            ? 'Lindungi tweet ini agar tidak dihapus'
                                            : 'Kembalikan ke daftar hapus'
                                      }
                                    >
                                      {selectionMode === 'manual-pick' ? (
                                        willDel ? (
                                          <>
                                            <Check className="h-3 w-3" />
                                            Dipilih
                                          </>
                                        ) : (
                                          'Pilih Hapus'
                                        )
                                      ) : willDel ? (
                                        <>
                                          <ShieldCheck className="h-3 w-3" />
                                          Lindungi
                                        </>
                                      ) : (
                                        'Hapus'
                                      )}
                                    </motion.button>
                                  )}
                                </motion.div>
                              );
                            })}
                          </AnimatePresence>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Live Progress & Logs */}
                  <AnimatePresence>
                    {showProgressPanel && status && (
                      <motion.div
                        key="progress-panel"
                        initial={{ opacity: 0, filter: blur.surface }}
                        animate={{ opacity: 1, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, filter: blur.surface }}
                        transition={swapTransition}
                        className="space-y-2.5 rounded-xl border border-red-500/45 bg-black/60 p-3.5"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 text-xs font-semibold text-red-100">
                            {status.state === 'running' ? (
                              <Loader2 className="h-4 w-4 animate-spin text-red-400" />
                            ) : status.state === 'completed' ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <AlertTriangle className="h-4 w-4 text-amber-400" />
                            )}
                            <AnimatePresence mode="popLayout">
                              <motion.span
                                key={status.state}
                                initial={{ opacity: 0, filter: blur.icon }}
                                animate={{ opacity: 1, filter: 'blur(0px)' }}
                                exit={{ opacity: 0, filter: blur.icon }}
                                transition={swapTransition}
                              >
                                {status.state === 'running'
                                  ? 'Sedang menghapus postingan X...'
                                  : status.state === 'completed'
                                    ? 'Pembersihan Selesai'
                                    : status.state === 'cancelled'
                                      ? 'Pembersihan Dihentikan'
                                      : 'Pembersihan Terhenti'}
                              </motion.span>
                            </AnimatePresence>
                          </div>
                          <span className="font-mono text-[10px] uppercase text-red-300/80 tabular-nums">
                            Dipindai: {status.scanned} ({progressPct}%)
                          </span>
                        </div>

                        {/* Smooth clipped progress bar (translateX, never scaleX) */}
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-red-950/80">
                          <motion.div
                            className="h-full w-full rounded-full bg-gradient-to-r from-red-600 to-rose-400"
                            initial={{ transform: 'translateX(-100%)' }}
                            animate={{
                              transform: `translateX(${reduce ? 0 : -(100 - Math.max(4, progressPct))}%)`,
                            }}
                            transition={progressSpring}
                          />
                        </div>

                        <div className="grid grid-cols-5 gap-1.5 text-center font-mono">
                          <div className="rounded-lg border border-red-500/25 bg-red-950/35 px-1.5 py-1.5">
                            <div className="text-[9px] text-red-300/80">Terhapus</div>
                            <div className="text-sm font-bold tabular-nums text-red-200">{status.deleted}</div>
                          </div>
                          <div className="rounded-lg border border-red-500/25 bg-red-950/35 px-1.5 py-1.5">
                            <div className="text-[9px] text-red-300/80">Unretweet</div>
                            <div className="text-sm font-bold tabular-nums text-red-200">{status.unretweeted}</div>
                          </div>
                          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/35 px-1.5 py-1.5">
                            <div className="text-[9px] text-emerald-300/80">Pin Aman</div>
                            <div className="text-sm font-bold tabular-nums text-emerald-300">
                              {status.skippedPinned}
                            </div>
                          </div>
                          <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/25 px-1.5 py-1.5">
                            <div className="text-[9px] text-emerald-300/80">Filter Aman</div>
                            <div className="text-sm font-bold tabular-nums text-emerald-200">
                              {status.skippedFiltered}
                            </div>
                          </div>
                          <div className="rounded-lg border border-amber-500/25 bg-amber-950/30 px-1.5 py-1.5">
                            <div className="text-[9px] text-amber-300/80">Gagal</div>
                            <div className="text-sm font-bold tabular-nums text-amber-200">{status.failed}</div>
                          </div>
                        </div>

                        {status.lastError && (
                          <p className="rounded-lg border border-red-500/40 bg-red-950/60 px-2.5 py-1.5 text-xs text-red-200">
                            {status.lastError}
                          </p>
                        )}

                        {status.recentLogs.length > 0 && (
                          <div className="max-h-32 overflow-y-auto rounded-lg border border-red-500/20 bg-black/70 p-2 font-mono text-[11px] leading-relaxed">
                            {status.recentLogs.slice(-12).map((log, i) => (
                              <div
                                key={`${log.time}-${i}`}
                                className={
                                  log.level === 'error'
                                    ? 'text-red-400'
                                    : log.level === 'warn'
                                      ? 'text-amber-300'
                                      : 'text-zinc-300'
                                }
                              >
                                {log.message}
                              </div>
                            ))}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Mandatory Typed Confirmation Guard */}
                  {!isRunning && (
                    <div className="rounded-xl border border-red-500/60 bg-red-950/50 p-3.5">
                      <label
                        htmlFor="x-delete-confirm-input"
                        className="block text-xs font-medium text-red-100"
                      >
                        Konfirmasi penghapusan permanen — ketik persis:{' '}
                        <code className="rounded bg-red-500/25 px-1.5 py-0.5 font-mono font-bold text-red-200 select-all">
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
                        className="mt-2 w-full rounded-lg border border-red-500/60 bg-black/70 px-3 py-2 font-mono text-xs text-red-50 placeholder:text-red-300/35 focus:border-red-400 focus:ring-2 focus:ring-red-500/40 focus:outline-none"
                      />
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-red-500/35 bg-red-950/55 px-5 py-3.5">
              {isRunning ? (
                <>
                  <span className="font-mono text-[11px] text-red-200/80">
                    Jeda aman ~1.2 detik/tweet aktif untuk menjaga keamanan akun X.
                  </span>
                  <motion.button
                    type="button"
                    disabled={cancelling}
                    whileTap={reduce ? undefined : { transform: `scale(${scale.press})` }}
                    transition={pressSpring}
                    onClick={() => void handleCancel()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-300/60 bg-red-600 px-4 text-xs font-bold text-white transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-red-500 disabled:opacity-50"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    {cancelling ? 'Menghentikan...' : 'Hentikan Sekarang'}
                  </motion.button>
                </>
              ) : (
                <>
                  <motion.button
                    type="button"
                    whileTap={reduce ? undefined : { transform: `scale(${scale.press})` }}
                    transition={pressSpring}
                    onClick={onClose}
                    className="inline-flex min-h-9 items-center rounded-lg border border-red-500/35 bg-transparent px-3.5 text-xs font-medium text-red-200 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-red-500/15 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
                  >
                    Batal
                  </motion.button>
                  <motion.button
                    type="button"
                    disabled={!canStart}
                    whileTap={reduce || !canStart ? undefined : { transform: `scale(${scale.press})` }}
                    transition={pressSpring}
                    onClick={() => void handleStartDelete()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-bold text-white shadow-[0_0_24px_rgba(220,38,38,0.45)] transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-red-900/50 disabled:text-red-300/50 disabled:shadow-none"
                  >
                    {starting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    <AnimatePresence mode="popLayout">
                      <motion.span
                        key={selectionMode === 'manual-pick' ? `pick-${manualPickIds.size}` : activePreset}
                        initial={{ opacity: 0, filter: blur.icon }}
                        animate={{ opacity: 1, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, filter: blur.icon }}
                        transition={swapTransition}
                      >
                        {starting
                          ? 'Memulai...'
                          : selectionMode === 'manual-pick'
                            ? `Hapus ${manualPickIds.size} Tweet Terpilih`
                            : 'Hapus Permanen Sesuai Filter'}
                      </motion.span>
                    </AnimatePresence>
                  </motion.button>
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
