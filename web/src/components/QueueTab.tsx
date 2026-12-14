import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ReducedMotionConfig,
  blur,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Film,
  Inbox,
  RotateCcw,
  Search,
  Send,
  SkipForward,
  X,
} from 'lucide-react';
import type { DeliveryRecord, DeliveryStatus } from '../../../src/shared/types';
import { api, formatCountdown, formatRelativeTime, formatTime } from '../api';
import { AnimatedNumber } from './AnimatedNumber';
import { StatusBadge } from './OverviewTab';
import { PlatformIcon } from './PlatformIcon';
import { RefreshButton } from './RefreshButton';
import { SpotlightCard } from './SpotlightCard';

interface QueueTabProps {
  deliveries: DeliveryRecord[];
  filterStatus: DeliveryStatus | '';
  loading?: boolean;
  onFilterChange: (s: DeliveryStatus | '') => void;
  onReload: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const QUEUE_FILTERS: Array<{ value: DeliveryStatus | ''; label: string }> = [
  { value: '', label: 'Semua' },
  { value: 'DELIVERED', label: 'Terkirim' },
  { value: 'PENDING', label: 'Antrean' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'FAILED', label: 'Gagal' },
  { value: 'SKIPPED', label: 'Skipped' },
];

function extractShortHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return rawUrl.slice(0, 32);
  }
}

function ScheduledCountdown({
  nextAttemptAt,
  attempts,
}: {
  nextAttemptAt: string;
  attempts: number;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const countdown = formatCountdown(nextAttemptAt, nowMs);

  useEffect(() => {
    if (!countdown) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  if (!countdown) return null;

  return (
    <span
      title={`Dijadwalkan pada ${formatTime(nextAttemptAt)}`}
      style={{
        color: 'var(--signal-warn)',
        backgroundColor: 'var(--signal-warn-bg)',
        borderColor: 'var(--signal-warn-border)',
      }}
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums"
    >
      <Clock className="h-2.5 w-2.5 shrink-0" />
      {attempts > 0 ? `Retry ${countdown}` : `Jadwal ${countdown}`}
    </span>
  );
}

export function QueueTab({
  deliveries,
  filterStatus,
  loading = false,
  onFilterChange,
  onReload,
  onNotify,
}: QueueTabProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const hasScheduledPending = useMemo(
    () => deliveries.some((d) => d.status === 'PENDING' && Boolean(d.nextAttemptAt)),
    [deliveries]
  );

  const counts = useMemo(() => {
    let delivered = 0;
    let pending = 0;
    let draft = 0;
    let failed = 0;
    let skipped = 0;
    for (const d of deliveries) {
      if (d.status === 'DELIVERED') delivered += 1;
      else if (d.status === 'PENDING' || d.status === 'SENDING') pending += 1;
      else if (d.status === 'DRAFT') draft += 1;
      else if (d.status === 'FAILED') failed += 1;
      else if (d.status === 'SKIPPED') skipped += 1;
    }
    return { delivered, pending, draft, failed, skipped };
  }, [deliveries]);

  const visibleDeliveries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return deliveries;
    return deliveries.filter((d) => {
      const hay =
        `${d.sourceName ?? ''} ${d.destinationName ?? ''} ${d.renderedText ?? ''} ${d.item?.text ?? ''} ${d.lastError ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [deliveries, search]);

  function getFilterCount(val: DeliveryStatus | ''): number {
    if (val === '') return deliveries.length;
    if (val === 'DELIVERED') return counts.delivered;
    if (val === 'PENDING') return counts.pending;
    if (val === 'DRAFT') return counts.draft;
    if (val === 'FAILED') return counts.failed;
    if (val === 'SKIPPED') return counts.skipped;
    return 0;
  }

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleCopyCaption(id: string, text: string) {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 1500);
    } catch {
      onNotify('Gagal menyalin teks ke clipboard.', true);
    }
  }

  async function handleRetry(id: string) {
    setBusyId(id);
    try {
      await api.retryDelivery(id);
      onNotify('Job dijadwalkan ulang.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSendNow(id: string) {
    setBusyId(id);
    try {
      await api.sendDeliveryNow(id);
      onNotify('Job dilepaskan dari jadwal tunda dan akan dikirim sekarang.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleApprove(id: string, customText?: string) {
    setBusyId(id);
    try {
      await api.approveDelivery(id, customText);
      setEditingDraftId(null);
      onNotify('Draft disetujui dan masuk antrean kirim.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleApproveAllDrafts() {
    setBatchBusy(true);
    try {
      const res = await api.approveAllDrafts();
      onNotify(`${res.count} draft disetujui dan masuk antrean kirim.`);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleRetryAllFailed() {
    setBatchBusy(true);
    try {
      const res = await api.retryAllFailed();
      onNotify(`${res.count} job gagal dijadwalkan kirim ulang.`);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
    }
  }

  const kpiCards = [
    {
      key: 'DELIVERED' as const,
      label: 'Terkirim',
      count: counts.delivered,
      color: 'var(--signal-live)',
      icon: CheckCircle2,
    },
    {
      key: 'PENDING' as const,
      label: 'Antrean',
      count: counts.pending,
      color: 'var(--fg-primary)',
      icon: Clock,
    },
    {
      key: 'DRAFT' as const,
      label: 'Draft',
      count: counts.draft,
      color: counts.draft > 0 ? 'var(--signal-warn)' : 'var(--fg-secondary)',
      icon: Edit3,
    },
    {
      key: 'FAILED' as const,
      label: 'Gagal',
      count: counts.failed,
      color: counts.failed > 0 ? 'var(--signal-err)' : 'var(--fg-secondary)',
      icon: AlertTriangle,
    },
    {
      key: 'SKIPPED' as const,
      label: 'Skipped',
      count: counts.skipped,
      color: 'var(--fg-secondary)',
      icon: SkipForward,
    },
  ];

  const isFiltered = Boolean(filterStatus || search.trim());

  return (
    <ReducedMotionConfig>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
                Queue
              </h1>
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                {visibleDeliveries.length}
                {search.trim() ? ` / ${deliveries.length}` : ''} item
              </span>
            </div>
            <p className="mt-1.5 text-sm text-[var(--fg-secondary)]">
              Antrean kirim, kurasi draft, dan riwayat pengiriman lintas saluran.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {counts.draft > 0 && (
              <motion.button
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                transition={spring.press}
                disabled={batchBusy}
                onClick={() => void handleApproveAllDrafts()}
                className="btn-primary whitespace-nowrap !text-xs"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Setujui Semua Draft ({counts.draft})
              </motion.button>
            )}
            {counts.failed > 0 && (
              <motion.button
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                transition={spring.press}
                disabled={batchBusy}
                onClick={() => void handleRetryAllFailed()}
                className="btn-secondary whitespace-nowrap !text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Ulangi Gagal ({counts.failed})
              </motion.button>
            )}
            <RefreshButton
              onClick={onReload}
              loading={loading}
              label="Segarkan"
              doneLabel="Tersinkron"
              className="btn-secondary whitespace-nowrap"
            />
          </div>
        </div>

        {/* Interactive Queue Telemetry Strip */}
        <SpotlightCard
          asSection
          aria-label="Ringkasan status antrean"
          className="grid grid-cols-2 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-5 sm:divide-x"
        >
          {kpiCards.map((item, idx) => {
            const Icon = item.icon;
            const active = filterStatus === item.key;
            return (
              <motion.button
                key={item.key}
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: scale.choice }}
                transition={spring.press}
                onClick={() => onFilterChange(active ? '' : item.key)}
                aria-pressed={active}
                className={`kpi-cell group relative px-4 py-4 text-left transition-colors hover:bg-[var(--bg-hover)] ${
                  idx >= 2 ? 'border-t border-[var(--border-hairline)] sm:border-t-0' : ''
                } ${idx % 2 === 1 ? 'border-l border-[var(--border-hairline)] sm:border-l-0' : ''} ${
                  active ? 'bg-[var(--bg-active)]/70' : ''
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="queue-kpi-active"
                    transition={prefersReducedMotion ? transition.instant : spring.selection}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
                    style={{ backgroundColor: item.color }}
                  />
                )}
                <span className="flex items-center justify-between gap-2 text-xs text-[var(--fg-secondary)]">
                  <span className="font-medium">{item.label}</span>
                  <Icon
                    className="h-3.5 w-3.5 shrink-0 opacity-75 transition-opacity group-hover:opacity-100"
                    style={{ color: item.color }}
                  />
                </span>
                <span
                  style={{ color: item.color }}
                  className="mt-2 block font-mono text-2xl leading-none font-semibold tracking-[-0.02em] tabular-nums"
                >
                  <AnimatedNumber value={item.count} />
                </span>
              </motion.button>
            );
          })}
        </SpotlightCard>

        {/* Unified Filter Bar + Search */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="no-scrollbar overflow-x-auto pb-0.5 sm:pb-0">
            <div className="segmented-track" role="tablist" aria-label="Filter status pengiriman">
              {QUEUE_FILTERS.map((f) => {
                const active = filterStatus === f.value;
                const count = getFilterCount(f.value);
                return (
                  <button
                    key={f.value || 'ALL'}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onFilterChange(f.value)}
                    className={`segmented-item relative whitespace-nowrap !text-xs ${
                      active ? 'text-[var(--fg-primary)]' : ''
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="queue-filter-pill"
                        transition={prefersReducedMotion ? transition.instant : spring.selection}
                        aria-hidden="true"
                        className="segmented-thumb-motion"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <span>{f.label}</span>
                      {count > 0 && (
                        <span className="font-mono text-[10px] tabular-nums opacity-70">
                          {count}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <label htmlFor="queue-search" className="sr-only">
              Cari antrean pengiriman
            </label>
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
            <input
              id="queue-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari teks, sumber, tujuan, error..."
              className="field-input !min-h-9 pr-8 pl-8.5 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Hapus pencarian"
                className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* Unified Hairline Feed Surface (Zero Card Soup) */}
        {visibleDeliveries.length === 0 ? (
          <div className="surface-panel flex flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]">
              <Inbox className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm font-medium text-[var(--fg-primary)]">
              {isFiltered ? 'Tidak ada item yang cocok dengan filter' : 'Antrean pengiriman masih kosong'}
            </p>
            <p className="mt-1 max-w-sm text-xs text-[var(--fg-secondary)]">
              {isFiltered
                ? 'Coba ubah status filter atau hapus kata kunci pencarian untuk melihat seluruh riwayat.'
                : 'Setiap postingan yang dijadwalkan, masuk Draft, atau terkirim akan muncul secara real-time di sini.'}
            </p>
            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  onFilterChange('');
                  setSearch('');
                }}
                className="btn-secondary mt-4 !min-h-8 !px-3 !text-xs"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
            <AnimatePresence initial={false}>
              {visibleDeliveries.map((d) => {
                const isEditing = editingDraftId === d.id;
                const textBody = d.renderedText || d.item?.text || '';
                const isLongText = textBody.length > 220 || textBody.split('\n').length > 4;
                const isExpanded = expandedIds.has(d.id);
                const images = (d.item?.media ?? []).filter((m) => m.type === 'image');
                const videos = (d.item?.media ?? []).filter(
                  (m) => m.type === 'video' || m.type === 'gif'
                );
                const countdown =
                  d.status === 'PENDING' ? formatCountdown(d.nextAttemptAt, Date.now()) : null;
                const statusDotColor =
                  d.status === 'DELIVERED'
                    ? 'var(--signal-live)'
                    : d.status === 'FAILED'
                      ? 'var(--signal-err)'
                      : d.status === 'DRAFT' || d.status === 'PENDING' || d.status === 'SENDING'
                        ? 'var(--signal-warn)'
                        : 'var(--fg-secondary)';

                return (
                  <motion.article
                    key={d.id}
                    layout={!prefersReducedMotion ? 'position' : false}
                    initial={false}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.99 }}
                    transition={prefersReducedMotion ? transition.fade : spring.reflow}
                    className="group flex flex-col gap-3.5 px-4 py-4 transition-colors hover:bg-[var(--bg-hover)]/65 sm:flex-row sm:items-start sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 flex-1 space-y-2.5">
                      {/* Top Meta Line */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            d.status === 'PENDING' || d.status === 'SENDING' ? 'live-dot' : ''
                          }`}
                          style={{ backgroundColor: statusDotColor }}
                        />
                        <StatusBadge status={d.status} />

                        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                          <span className="truncate">{d.sourceName || 'Source'}</span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-[var(--fg-secondary)]" />
                          {d.destinationType && (
                            <PlatformIcon platform={d.destinationType} size={13} branded />
                          )}
                          <span className="truncate">{d.destinationName || 'Destination'}</span>
                        </span>

                        {(d.attempts > 1 || d.status === 'FAILED') && (
                          <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                            {d.attempts}/{d.maxAttempts}×
                          </span>
                        )}

                        <span
                          className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]"
                          title={formatTime(d.updatedAt)}
                        >
                          · {formatRelativeTime(d.updatedAt)}
                        </span>

                        {countdown && hasScheduledPending && (
                          <ScheduledCountdown
                            nextAttemptAt={d.nextAttemptAt}
                            attempts={d.attempts}
                          />
                        )}
                      </div>

                      {/* Body / Inline Draft Editor */}
                      <AnimatePresence mode="wait" initial={false}>
                        {isEditing ? (
                          <motion.div
                            key="editor"
                            initial={
                              prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, filter: blur.disclosure }
                            }
                            animate={{ opacity: 1, filter: 'blur(0px)' }}
                            exit={
                              prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, filter: blur.disclosure }
                            }
                            transition={prefersReducedMotion ? transition.fade : transition.disclosure}
                            className="space-y-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3"
                          >
                            <div className="flex items-center justify-between text-[11px] text-[var(--fg-secondary)]">
                              <span className="font-medium text-[var(--fg-primary)]">
                                Edit caption draft sebelum kirim
                              </span>
                              <span className="font-mono tabular-nums">
                                {draftText.length.toLocaleString('id-ID')} karakter
                              </span>
                            </div>
                            <label htmlFor={`draft-${d.id}`} className="sr-only">
                              Edit isi draft
                            </label>
                            <textarea
                              id={`draft-${d.id}`}
                              rows={4}
                              value={draftText}
                              onChange={(e) => setDraftText(e.target.value)}
                              className="field-input text-sm leading-relaxed"
                            />
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingDraftId(null)}
                                className="btn-secondary !min-h-8 !px-3 !text-xs"
                              >
                                Batal
                              </button>
                              <motion.button
                                type="button"
                                whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                                transition={spring.press}
                                disabled={busyId === d.id}
                                onClick={() => void handleApprove(d.id, draftText)}
                                className="btn-primary !min-h-8 !px-3 !text-xs"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Simpan &amp; Kirim
                              </motion.button>
                            </div>
                          </motion.div>
                        ) : (
                          <div key="preview" className="space-y-1">
                            <p
                              className={`whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--fg-primary)] ${
                                isLongText && !isExpanded ? 'line-clamp-3' : ''
                              }`}
                            >
                              {textBody || '(tanpa teks)'}
                            </p>
                            {isLongText && (
                              <button
                                type="button"
                                onClick={() => toggleExpand(d.id)}
                                className="text-[11px] font-medium text-[var(--fg-secondary)] underline underline-offset-4 transition-colors hover:text-[var(--fg-primary)]"
                              >
                                {isExpanded ? 'Ringkas teks' : 'Lihat teks penuh'}
                              </button>
                            )}
                          </div>
                        )}
                      </AnimatePresence>

                      {/* Media Thumbnails & Source Link Strip */}
                      {(images.length > 0 || videos.length > 0 || d.item?.url) && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {images.slice(0, 4).map((img, i) => (
                            <a
                              key={`${img.url}-${i}`}
                              href={img.url}
                              target="_blank"
                              rel="noreferrer"
                              className="group/img block h-12 w-16 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--border-strong)]"
                            >
                              <img
                                src={
                                  img.url.startsWith('https://')
                                    ? `/api/media-proxy?url=${encodeURIComponent(img.url)}`
                                    : img.url
                                }
                                alt={`Media ${i + 1}`}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            </a>
                          ))}
                          {images.length > 4 && (
                            <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[10px] text-[var(--fg-secondary)]">
                              +{images.length - 4} foto
                            </span>
                          )}
                          {videos.length > 0 && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--fg-secondary)]">
                              <Film className="h-3.5 w-3.5" />
                              {videos.length} video
                            </span>
                          )}
                          {d.item?.url && (
                            <a
                              href={d.item.url}
                              target="_blank"
                              rel="noreferrer"
                              title={d.item.url}
                              className="inline-flex max-w-[240px] items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                            >
                              <span className="truncate">{extractShortHost(d.item.url)}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          )}
                        </div>
                      )}

                      {/* Structured Error / Skip / Info Banner */}
                      {d.lastError && (
                        <div
                          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                            d.status === 'FAILED'
                              ? 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 text-[var(--fg-secondary)]'
                          }`}
                        >
                          {d.status === 'FAILED' && (
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          )}
                          <p className="min-w-0 break-words leading-relaxed">
                            <span className="font-medium">
                              {d.status === 'FAILED'
                                ? 'Gagal: '
                                : d.status === 'SKIPPED'
                                  ? 'Dilewati: '
                                  : 'Info: '}
                            </span>
                            {d.lastError}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Right Action Cluster */}
                    {!isEditing && (
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:pt-0.5">
                        {textBody.trim() && (
                          <button
                            type="button"
                            onClick={() => void handleCopyCaption(d.id, textBody)}
                            aria-label="Salin teks postingan"
                            title="Salin teks"
                            className="btn-ghost !min-h-8 !px-2"
                          >
                            {copiedId === d.id ? (
                              <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}

                        {countdown && (
                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                            transition={spring.press}
                            disabled={busyId === d.id}
                            onClick={() => void handleSendNow(d.id)}
                            className="btn-primary !min-h-8 whitespace-nowrap !px-3 !text-xs"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Kirim Sekarang
                          </motion.button>
                        )}

                        {d.status === 'DRAFT' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => {
                                setEditingDraftId(d.id);
                                setDraftText(textBody);
                              }}
                              className="btn-secondary !min-h-8 whitespace-nowrap !px-2.5 !text-xs"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            <motion.button
                              type="button"
                              whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                              transition={spring.press}
                              disabled={busyId === d.id}
                              onClick={() => void handleApprove(d.id)}
                              className="btn-primary !min-h-8 whitespace-nowrap !px-3 !text-xs"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Approve
                            </motion.button>
                          </>
                        )}

                        {(d.status === 'FAILED' || d.status === 'SKIPPED') && (
                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                            transition={spring.press}
                            disabled={busyId === d.id}
                            onClick={() => void handleRetry(d.id)}
                            className="btn-secondary !min-h-8 whitespace-nowrap !px-3 !text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Kirim Ulang
                          </motion.button>
                        )}
                      </div>
                    )}
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
    </ReducedMotionConfig>
  );
}
