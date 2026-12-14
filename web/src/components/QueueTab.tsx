import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Edit3,
  ExternalLink,
  Film,
  RotateCcw,
  Send,
} from 'lucide-react';
import type { DeliveryRecord, DeliveryStatus } from '../../../src/shared/types';
import { api, formatCountdown, formatRelativeTime, formatTime } from '../api';
import { StatusBadge } from './OverviewTab';
import { PlatformIcon } from './PlatformIcon';
import { RefreshButton } from './RefreshButton';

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
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'SKIPPED', label: 'Skipped' },
];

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
      className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
    >
      <Clock className="h-3 w-3 shrink-0" />
      {attempts > 0 ? `Retry ${countdown}` : `Jadwal kirim ${countdown}`}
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
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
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
      const hay = `${d.sourceName ?? ''} ${d.destinationName ?? ''} ${d.renderedText ?? ''} ${d.item?.text ?? ''} ${d.lastError ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [deliveries, search]);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Queue</h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Antrean kirim, kurasi draft, dan riwayat pengiriman lintas saluran.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {counts.draft > 0 && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleApproveAllDrafts()}
              className="btn-primary whitespace-nowrap !text-xs"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Setujui Semua Draft ({counts.draft})
            </button>
          )}
          {counts.failed > 0 && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleRetryAllFailed()}
              className="btn-secondary whitespace-nowrap !text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Ulangi Gagal ({counts.failed})
            </button>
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

      {/* Queue Summary Strip */}
      <div className="surface-panel grid grid-cols-2 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-5 sm:divide-x">
        {(
          [
            { key: 'DELIVERED' as const, label: 'Terkirim', count: counts.delivered, color: 'var(--signal-live)' },
            { key: 'PENDING' as const, label: 'Antrean', count: counts.pending, color: 'var(--fg-primary)' },
            { key: 'DRAFT' as const, label: 'Draft', count: counts.draft, color: 'var(--signal-warn)' },
            { key: 'FAILED' as const, label: 'Gagal', count: counts.failed, color: counts.failed > 0 ? 'var(--signal-err)' : 'var(--fg-secondary)' },
            { key: 'SKIPPED' as const, label: 'Skipped', count: counts.skipped, color: 'var(--fg-secondary)' },
          ]
        ).map((item, idx) => {
          const active = filterStatus === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onFilterChange(active ? '' : item.key)}
              className={`px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)] ${
                idx >= 2 ? 'border-t border-[var(--border-hairline)] sm:border-t-0' : ''
              } ${idx % 2 === 1 ? 'border-l border-[var(--border-hairline)] sm:border-l-0' : ''} ${
                active ? 'bg-[var(--bg-active)]' : ''
              }`}
            >
              <span className="block text-[11px] text-[var(--fg-secondary)]">{item.label}</span>
              <span
                style={{ color: item.color }}
                className="mt-1 block font-mono text-xl font-semibold tabular-nums"
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="overflow-x-auto pb-1 sm:pb-0">
          <div className="segmented-track" role="tablist" aria-label="Filter status pengiriman">
            {QUEUE_FILTERS.map((f) => (
              <button
                key={f.value || 'ALL'}
                type="button"
                role="tab"
                aria-selected={filterStatus === f.value}
                data-active={filterStatus === f.value}
                onClick={() => onFilterChange(f.value)}
                className="segmented-item whitespace-nowrap !text-xs"
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor="queue-search" className="sr-only">
            Cari antrean pengiriman
          </label>
          <input
            id="queue-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari teks, sumber, tujuan..."
            className="field-input !min-h-9 text-xs"
          />
        </div>
      </div>

      {visibleDeliveries.length === 0 ? (
        <div className="surface-panel py-14 text-center text-sm text-[var(--fg-secondary)]">
          Belum ada catatan pengiriman untuk filter ini.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleDeliveries.map((d) => {
            const isEditing = editingDraftId === d.id;
            const textBody = d.renderedText || d.item?.text || '';
            const images = (d.item?.media ?? []).filter((m) => m.type === 'image');
            const videos = (d.item?.media ?? []).filter((m) => m.type === 'video' || m.type === 'gif');
            const countdown = d.status === 'PENDING' ? formatCountdown(d.nextAttemptAt, Date.now()) : null;
            const accentBorder =
              d.status === 'DELIVERED'
                ? 'var(--signal-live)'
                : d.status === 'FAILED'
                  ? 'var(--signal-err)'
                  : d.status === 'DRAFT' || d.status === 'PENDING'
                    ? 'var(--signal-warn)'
                    : 'var(--border-strong)';

            return (
              <article
                key={d.id}
                style={{ borderLeftColor: accentBorder, borderLeftWidth: '3px' }}
                className="surface-panel flex flex-col gap-3 px-4 py-4 transition-colors hover:border-[var(--border-strong)] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fg-secondary)]">
                    <StatusBadge status={d.status} />
                    <span className="font-medium text-[var(--fg-primary)]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                      {d.destinationType && (
                        <PlatformIcon platform={d.destinationType} size={13} branded />
                      )}
                      {d.destinationName || 'Destination'}
                    </span>
                    <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                      {d.attempts}/{d.maxAttempts}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums" title={formatTime(d.updatedAt)}>
                      {formatRelativeTime(d.updatedAt)}
                    </span>
                    {countdown && hasScheduledPending && (
                      <ScheduledCountdown nextAttemptAt={d.nextAttemptAt} attempts={d.attempts} />
                    )}
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <label htmlFor={`draft-${d.id}`} className="sr-only">
                        Edit isi draft
                      </label>
                      <textarea
                        id={`draft-${d.id}`}
                        rows={4}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        className="field-input text-sm"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleApprove(d.id, draftText)}
                          className="btn-primary !min-h-8 !px-3 !text-xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Simpan & Kirim
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDraftId(null)}
                          className="btn-secondary !min-h-8 !px-3 !text-xs"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--fg-primary)]">
                      {textBody || '(tanpa teks)'}
                    </p>
                  )}

                  {(images.length > 0 || videos.length > 0) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {images.slice(0, 4).map((img, i) => (
                        <a
                          key={`${img.url}-${i}`}
                          href={img.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block h-14 w-20 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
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
                      {videos.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--fg-secondary)]">
                          <Film className="h-3.5 w-3.5" />
                          {videos.length} video
                        </span>
                      )}
                    </div>
                  )}

                  {d.item?.url && (
                    <a
                      href={d.item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex max-w-full items-center gap-1 truncate font-mono text-xs text-[var(--fg-secondary)] underline underline-offset-2 hover:text-[var(--fg-primary)]"
                    >
                      <span className="truncate">{d.item.url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  )}
                  {d.lastError && (
                    <p
                      className={`break-words text-xs ${
                        d.status === 'FAILED'
                          ? 'text-[var(--signal-err)]'
                          : 'text-[var(--fg-secondary)]'
                      }`}
                    >
                      <span className="font-medium">
                        {d.status === 'FAILED'
                          ? 'Gagal: '
                          : d.status === 'SKIPPED'
                            ? 'Dilewati: '
                            : 'Info: '}
                      </span>
                      {d.lastError}
                    </p>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {countdown && (
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleSendNow(d.id)}
                        className="btn-primary !min-h-8 whitespace-nowrap !px-3 !text-xs"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Kirim Sekarang
                      </button>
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
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleApprove(d.id)}
                          className="btn-primary !min-h-8 whitespace-nowrap !px-3 !text-xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                      </>
                    )}
                    {(d.status === 'FAILED' || d.status === 'SKIPPED') && (
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleRetry(d.id)}
                        className="btn-secondary !min-h-8 whitespace-nowrap !px-3 !text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Kirim Ulang
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
