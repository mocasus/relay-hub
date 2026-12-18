import { Fragment, memo, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ReducedMotionConfig,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  Film,
  Inbox,
  Play,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DeliveryBatchAction,
  DeliveryRecord,
  DeliveryStatus,
  DeliveryStatusCounts,
  DestinationRecord,
  DestinationType,
  SourceRecord,
} from '../../../src/shared/types';
import { api, formatCountdown, formatRelativeTime, formatTime } from '../api';
import { AnimatedNumber } from './AnimatedNumber';
import { Drawer } from './Drawer';
import { StatusBadge } from './OverviewTab';
import { PlatformIcon } from './PlatformIcon';
import { RefreshButton } from './RefreshButton';

interface QueueTabProps {
  deliveries: DeliveryRecord[];
  counts?: DeliveryStatusCounts | null;
  sources?: SourceRecord[];
  destinations?: DestinationRecord[];
  filterStatus: DeliveryStatus | '';
  limit?: number;
  loading?: boolean;
  onFilterChange: (s: DeliveryStatus | '') => void;
  onLoadMore?: () => void;
  onReload: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const STATUS_BAR_ITEMS: Array<{
  value: DeliveryStatus | '';
  label: string;
  countKey: keyof DeliveryStatusCounts;
  dotColor: string;
}> = [
  { value: '', label: 'Semua', countKey: 'all', dotColor: 'var(--fg-primary)' },
  { value: 'DELIVERED', label: 'Terkirim', countKey: 'delivered', dotColor: 'var(--signal-live)' },
  { value: 'PENDING', label: 'Antrean', countKey: 'pending', dotColor: 'var(--signal-warn)' },
  { value: 'DRAFT', label: 'Draft', countKey: 'draft', dotColor: 'var(--signal-warn)' },
  { value: 'FAILED', label: 'Gagal', countKey: 'failed', dotColor: 'var(--signal-err)' },
  { value: 'SKIPPED', label: 'Skipped', countKey: 'skipped', dotColor: 'var(--fg-secondary)' },
];

function extractShortHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return rawUrl.slice(0, 32);
  }
}

function resolveMediaSrc(rawUrl: string): string {
  const url = rawUrl.trim();
  if (!url) return '';
  if (url.startsWith('/api/')) return url;
  if (/^https:\/\//i.test(url)) return `/api/media-proxy?url=${encodeURIComponent(url)}`;
  return url;
}

function getPlatformSubtitle(type?: DestinationType): string {
  switch (type) {
    case 'whatsapp-channel':
      return 'Saluran WhatsApp';
    case 'whatsapp-group':
      return 'Grup WhatsApp';
    case 'telegram':
      return 'Telegram Channel';
    case 'discord':
      return 'Discord Webhook';
    case 'webhook-out':
      return 'Outbound Webhook';
    default:
      return 'Saluran Tujuan';
  }
}

function parseSqlUtcDate(iso: string): Date | null {
  if (!iso) return null;
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getDayGroupInfo(iso: string): { key: string; label: string } {
  const d = parseSqlUtcDate(iso);
  if (!d) return { key: 'unknown', label: 'Lainnya' };

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;

  const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (key === todayKey) return { key, label: 'Hari ini' };
  if (key === yesterdayKey) return { key, label: 'Kemarin' };
  const label = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  }).format(d);
  return { key, label };
}

function renderFormattedLine(line: string): ReactNode[] {
  const tokenRegex = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`|https?:\/\/[^\s]+)/g;
  const parts: ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) parts.push(line.slice(lastIdx, match.index));
    const token = match[0];
    const key = `${match.index}-${token.slice(0, 8)}`;
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      parts.push(<strong key={key} className="font-semibold">{token.slice(1, -1)}</strong>);
    } else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
      parts.push(<em key={key} className="italic">{token.slice(1, -1)}</em>);
    } else if (token.startsWith('~') && token.endsWith('~') && token.length > 2) {
      parts.push(<del key={key} className="line-through opacity-75">{token.slice(1, -1)}</del>);
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      parts.push(
        <code key={key} className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 font-mono text-[0.86em]">
          {token.slice(1, -1)}
        </code>
      );
    } else if (/^https?:\/\//i.test(token)) {
      parts.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noreferrer"
          className="text-[#53BDEB] underline underline-offset-2"
        >
          {token}
        </a>
      );
    } else {
      parts.push(token);
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < line.length) parts.push(line.slice(lastIdx));
  return parts;
}

function FormattedMessageBody({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-0.5 break-words text-[13.5px] leading-[1.52]">
      {lines.map((line, i) => (
        <Fragment key={i}>
          {line === '' ? <div className="h-2" /> : <p>{renderFormattedLine(line)}</p>}
        </Fragment>
      ))}
    </div>
  );
}

/** Isolated 1-second leaf ticker so countdown badges never re-render the entire Queue list */
const LiveCountdownPill = memo(function LiveCountdownPill({
  nextAttemptAt,
  attempts,
  variant = 'pill',
}: {
  nextAttemptAt: string | null | undefined;
  attempts: number;
  variant?: 'pill' | 'inline';
}) {
  const [text, setText] = useState<string | null>(() => formatCountdown(nextAttemptAt, Date.now()));

  useEffect(() => {
    const update = () => {
      const next = formatCountdown(nextAttemptAt, Date.now());
      setText(next);
      return Boolean(next);
    };
    if (!update()) return;
    const timer = window.setInterval(() => {
      if (!update()) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [nextAttemptAt]);

  if (!text) return null;
  if (variant === 'inline') {
    return (
      <span className="font-mono text-[11px] tabular-nums text-[var(--signal-warn)]">
        ({text})
      </span>
    );
  }
  return (
    <span
      title={`Dijadwalkan pada ${formatTime(nextAttemptAt)}`}
      className="inline-flex items-center gap-1 rounded-full border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--signal-warn)]"
    >
      <Clock className="h-2.5 w-2.5 shrink-0" />
      {attempts > 0 ? `Retry ${text}` : text}
    </span>
  );
});

export const QueueTab = memo(function QueueTab({
  deliveries,
  counts: serverCounts,
  sources = [],
  destinations = [],
  filterStatus,
  limit = 100,
  loading = false,
  onFilterChange,
  onLoadMore,
  onReload,
  onNotify,
}: QueueTabProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [destFilter, setDestFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Slide-over Inspector Drawer state
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [drawerDraftText, setDrawerDraftText] = useState('');
  const [drawerEditingDraft, setDrawerEditingDraft] = useState(false);
  const [activeMediaIdx, setActiveMediaIdx] = useState(0);

  // Fallback counts when serverCounts not yet received
  const resolvedCounts: DeliveryStatusCounts = useMemo(() => {
    if (serverCounts) return serverCounts;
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
    return { all: deliveries.length, delivered, pending, draft, failed, skipped };
  }, [serverCounts, deliveries]);

  // Build dropdown options from workspace sources/destinations + items present in deliveries
  const destOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of destinations) map.set(d.id, d.name);
    for (const item of deliveries) {
      if (item.destinationId && item.destinationName && !map.has(item.destinationId)) {
        map.set(item.destinationId, item.destinationName);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [destinations, deliveries]);

  const sourceOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of sources) set.add(s.name);
    for (const item of deliveries) {
      if (item.sourceName) set.add(item.sourceName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [sources, deliveries]);

  const visibleDeliveries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deliveries.filter((d) => {
      if (destFilter && d.destinationId !== destFilter) return false;
      if (sourceFilter && (d.sourceName ?? '') !== sourceFilter) return false;
      if (!q) return true;
      const hay =
        `${d.sourceName ?? ''} ${d.destinationName ?? ''} ${d.renderedText ?? ''} ${d.item?.text ?? ''} ${d.lastError ?? ''} ${d.externalMessageId ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [deliveries, destFilter, sourceFilter, search]);

  const groupedByDay = useMemo(() => {
    const groups: Array<{ key: string; label: string; items: DeliveryRecord[] }> = [];
    const map = new Map<string, { key: string; label: string; items: DeliveryRecord[] }>();
    for (const d of visibleDeliveries) {
      const info = getDayGroupInfo(d.createdAt || d.updatedAt);
      let g = map.get(info.key);
      if (!g) {
        g = { key: info.key, label: info.label, items: [] };
        map.set(info.key, g);
        groups.push(g);
      }
      g.items.push(d);
    }
    return groups;
  }, [visibleDeliveries]);

  // Prune stale selections when list changes
  useEffect(() => {
    const validIds = new Set(visibleDeliveries.map((d) => d.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [visibleDeliveries]);

  // Clear selection on Escape (when Drawer is closed)
  useEffect(() => {
    if (selectedIds.size === 0 || inspectId) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedIds(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedIds.size, inspectId]);

  const inspectedDelivery = useMemo(
    () => (inspectId ? deliveries.find((d) => d.id === inspectId) ?? null : null),
    [deliveries, inspectId]
  );

  function openInspector(d: DeliveryRecord, startEditing = false) {
    setInspectId(d.id);
    setDrawerDraftText(d.renderedText || d.item?.text || '');
    setDrawerEditingDraft(startEditing && d.status === 'DRAFT');
    setActiveMediaIdx(0);
  }

  function closeInspector() {
    setInspectId(null);
    setDrawerEditingDraft(false);
  }

  const selectedRecords = useMemo(
    () => visibleDeliveries.filter((d) => selectedIds.has(d.id)),
    [visibleDeliveries, selectedIds]
  );
  const selectedDraftCount = selectedRecords.filter((d) => d.status === 'DRAFT').length;
  const selectedRetryableCount = selectedRecords.filter(
    (d) => d.status === 'FAILED' || d.status === 'SKIPPED'
  ).length;
  const selectedSkippableCount = selectedRecords.filter(
    (d) => d.status === 'DRAFT' || d.status === 'PENDING' || d.status === 'FAILED'
  ).length;

  const allVisibleSelected =
    visibleDeliveries.length > 0 && visibleDeliveries.every((d) => selectedIds.has(d.id));

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleDeliveries.map((d) => d.id)));
    }
  }

  async function handleCopyText(key: string, text: string) {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === key ? null : curr));
      }, 1500);
    } catch {
      onNotify('Gagal menyalin ke clipboard.', true);
    }
  }

  async function handleRetry(id: string) {
    setBusyId(id);
    try {
      await api.retryDelivery(id);
      onNotify('Dijadwalkan kirim ulang.');
      await onReload();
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
      onNotify('Dilepaskan dari jadwal tunda dan dikirim sekarang.');
      await onReload();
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
      setDrawerEditingDraft(false);
      onNotify('Draft disetujui dan masuk antrean kirim.');
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSkip(id: string) {
    setBusyId(id);
    try {
      await api.skipDelivery(id);
      onNotify('Item ditolak / dilewati.');
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Hapus item ini dari riwayat Queue?')) return;
    setBusyId(id);
    try {
      await api.deleteDelivery(id);
      if (inspectId === id) closeInspector();
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      onNotify('Item dihapus dari Queue.');
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleBatchAction(action: DeliveryBatchAction) {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (action === 'delete' && !window.confirm(`Hapus ${ids.length} item terpilih dari Queue?`)) {
      return;
    }
    setBatchBusy(true);
    try {
      const res = await api.batchDeliveries(ids, action);
      const label =
        action === 'approve'
          ? 'disetujui'
          : action === 'retry'
            ? 'dijadwalkan ulang'
            : action === 'skip'
              ? 'ditolak / dilewati'
              : 'dihapus';
      onNotify(`${res.count} item ${label}.`);
      setSelectedIds(new Set());
      if (action === 'delete' && inspectId && ids.includes(inspectId)) {
        closeInspector();
      }
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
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

  function handleDraftKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, deliveryId: string) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && busyId !== deliveryId) {
      e.preventDefault();
      void handleApprove(deliveryId, drawerDraftText);
    }
  }

  const hasActiveFilters = Boolean(filterStatus || search.trim() || destFilter || sourceFilter);
  const canLoadMore = Boolean(onLoadMore) && deliveries.length >= limit && limit < 200;

  return (
    <ReducedMotionConfig>
      <div className="space-y-6 pb-16">
        {/* Clean Header */}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
              Queue
            </h1>
            <p className="mt-1 text-sm text-[var(--fg-secondary)]">
              Pantau antrean kirim, kurasi draft, dan inspeksi riwayat pengiriman lintas saluran.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {resolvedCounts.draft > 0 && (
              <motion.button
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                transition={spring.press}
                disabled={batchBusy}
                onClick={() => void handleApproveAllDrafts()}
                className="btn-primary whitespace-nowrap !text-xs"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Setujui Semua Draft ({resolvedCounts.draft})
              </motion.button>
            )}
            {resolvedCounts.failed > 0 && (
              <motion.button
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                transition={spring.press}
                disabled={batchBusy}
                onClick={() => void handleRetryAllFailed()}
                className="btn-secondary whitespace-nowrap !text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Ulangi Gagal ({resolvedCounts.failed})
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

        {/* Single Unified Interactive Status Bar (Accurate Workspace-Wide Counts) */}
        <div
          role="tablist"
          aria-label="Filter status antrean"
          className="surface-panel grid grid-cols-3 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-6 sm:divide-x"
        >
          {STATUS_BAR_ITEMS.map((item, idx) => {
            const active = filterStatus === item.value;
            const count = resolvedCounts[item.countKey];
            const highlightColor =
              item.value === 'DELIVERED'
                ? 'var(--signal-live)'
                : item.value === 'FAILED' && count > 0
                  ? 'var(--signal-err)'
                  : (item.value === 'DRAFT' || item.value === 'PENDING') && count > 0
                    ? 'var(--signal-warn)'
                    : 'var(--fg-primary)';

            return (
              <button
                key={item.value || 'ALL'}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onFilterChange(item.value)}
                className={`relative px-4 py-3.5 text-left transition-colors hover:bg-[var(--bg-hover)] ${
                  idx >= 3 ? 'border-t border-[var(--border-hairline)] sm:border-t-0' : ''
                } ${idx % 3 !== 0 ? 'border-l border-[var(--border-hairline)] sm:border-l-0' : ''} ${
                  active ? 'bg-[var(--bg-active)]/75' : ''
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="queue-status-indicator"
                    transition={prefersReducedMotion ? transition.instant : spring.selection}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
                    style={{ backgroundColor: item.dotColor }}
                  />
                )}
                <span className="flex items-center gap-1.5 text-xs text-[var(--fg-secondary)]">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.dotColor, opacity: count > 0 || active ? 1 : 0.35 }}
                  />
                  <span className={active ? 'font-medium text-[var(--fg-primary)]' : ''}>
                    {item.label}
                  </span>
                </span>
                <span
                  style={{ color: count > 0 ? highlightColor : 'var(--fg-secondary)' }}
                  className="mt-1.5 block font-mono text-xl leading-none font-semibold tracking-[-0.02em] tabular-nums"
                >
                  <AnimatedNumber value={count} />
                </span>
              </button>
            );
          })}
        </div>

        {/* Filter & Selection Toolbar */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {visibleDeliveries.length > 0 && (
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="h-3.5 w-3.5 accent-[var(--fg-primary)]"
                />
                <span>
                  {selectedIds.size > 0 ? `${selectedIds.size} dipilih` : 'Pilih semua'}
                </span>
              </label>
            )}

            <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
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
                  className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {destOptions.length > 1 && (
              <select
                aria-label="Filter berdasarkan tujuan"
                value={destFilter}
                onChange={(e) => setDestFilter(e.target.value)}
                className="field-input !min-h-9 !w-auto max-w-[190px] text-xs"
              >
                <option value="">Semua Tujuan</option>
                {destOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                  </option>
                ))}
              </select>
            )}

            {sourceOptions.length > 1 && (
              <select
                aria-label="Filter berdasarkan sumber"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="field-input !min-h-9 !w-auto max-w-[180px] text-xs"
              >
                <option value="">Semua Sumber</option>
                {sourceOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  onFilterChange('');
                  setSearch('');
                  setDestFilter('');
                  setSourceFilter('');
                }}
                className="btn-ghost !min-h-9 !px-2.5 !text-xs"
              >
                <X className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Day-Grouped Operational Feed */}
        {visibleDeliveries.length === 0 ? (
          <div className="surface-panel flex flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]">
              <Inbox className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm font-medium text-[var(--fg-primary)]">
              {hasActiveFilters ? 'Tidak ada item yang cocok dengan filter' : 'Antrean pengiriman masih kosong'}
            </p>
            <p className="mt-1 max-w-sm text-xs text-[var(--fg-secondary)]">
              {hasActiveFilters
                ? 'Ubah filter status, sumber/tujuan, atau hapus kata kunci pencarian.'
                : 'Setiap post dari source yang dijadwalkan, masuk Draft, atau terkirim akan muncul secara real-time di sini.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  onFilterChange('');
                  setSearch('');
                  setDestFilter('');
                  setSourceFilter('');
                }}
                className="btn-secondary mt-4 !min-h-8 !px-3 !text-xs"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {groupedByDay.map((group) => (
              <section key={group.key} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-semibold text-[var(--fg-secondary)]">
                    {group.label}
                  </h2>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                    {group.items.length} item
                  </span>
                </div>

                <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
                  {group.items.map((d) => {
                    const checked = selectedIds.has(d.id);
                    const textBody = d.renderedText || d.item?.text || '';
                    const images = (d.item?.media ?? []).filter((m) => m.type === 'image');
                    const videos = (d.item?.media ?? []).filter(
                      (m) => m.type === 'video' || m.type === 'gif'
                    );
                    const hasCountdown =
                      d.status === 'PENDING' && Boolean(formatCountdown(d.nextAttemptAt));
                    const statusDotColor =
                      d.status === 'DELIVERED'
                        ? 'var(--signal-live)'
                        : d.status === 'FAILED'
                          ? 'var(--signal-err)'
                          : d.status === 'DRAFT' || d.status === 'PENDING' || d.status === 'SENDING'
                            ? 'var(--signal-warn)'
                            : 'var(--fg-secondary)';
                    const canSkip =
                      d.status === 'DRAFT' || d.status === 'PENDING' || d.status === 'FAILED';

                    return (
                      <article
                        key={d.id}
                        className={`list-row-virtual group flex items-start gap-3 px-4 py-3.5 transition-colors sm:px-5 ${
                          checked ? 'bg-[var(--bg-active)]/55' : 'hover:bg-[var(--bg-hover)]/70'
                        }`}
                      >
                        {/* Row Checkbox */}
                        <div className="pt-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(d.id)}
                            aria-label={`Pilih item ${d.sourceName ?? ''} ke ${d.destinationName ?? ''}`}
                            className="h-3.5 w-3.5 cursor-pointer accent-[var(--fg-primary)]"
                          />
                        </div>

                        {/* Clickable Row Body (Opens Detail Drawer) */}
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => openInspector(d)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openInspector(d);
                            }
                          }}
                          className="min-w-0 flex-1 cursor-pointer space-y-2 focus:outline-none"
                        >
                          {/* Top Meta Line */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                d.status === 'PENDING' || d.status === 'SENDING' ? 'live-dot' : ''
                              }`}
                              style={{ backgroundColor: statusDotColor }}
                            />
                            <StatusBadge status={d.status} />

                            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                              <span className="max-w-[160px] truncate">{d.sourceName || 'Source'}</span>
                              <ArrowRight className="h-3 w-3 shrink-0 text-[var(--fg-secondary)]" />
                              {d.destinationType && (
                                <PlatformIcon platform={d.destinationType} size={13} branded />
                              )}
                              <span className="max-w-[180px] truncate">
                                {d.destinationName || 'Destination'}
                              </span>
                            </span>

                            {(d.attempts > 1 || d.status === 'FAILED') && (
                              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                                {d.attempts}/{d.maxAttempts}×
                              </span>
                            )}

                            <span
                              className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]"
                              title={formatTime(d.updatedAt)}
                            >
                              · {formatRelativeTime(d.updatedAt)}
                            </span>

                            {hasCountdown && (
                              <LiveCountdownPill
                                nextAttemptAt={d.nextAttemptAt}
                                attempts={d.attempts}
                              />
                            )}
                          </div>

                          {/* 2-Line Scannable Text Excerpt */}
                          <p className="line-clamp-2 break-words text-[13.5px] leading-relaxed text-[var(--fg-primary)]">
                            {textBody || '(tanpa teks)'}
                          </p>

                          {/* Compact Media & Link Indicators */}
                          {(images.length > 0 || videos.length > 0 || d.item?.url) && (
                            <div className="flex flex-wrap items-center gap-2">
                              {images.slice(0, 3).map((img, i) => (
                                <div
                                  key={`${img.url}-${i}`}
                                  className="h-10 w-14 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
                                >
                                  <img
                                    src={resolveMediaSrc(img.url)}
                                    alt=""
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                </div>
                              ))}
                              {images.length > 3 && (
                                <span className="font-mono text-[10px] text-[var(--fg-secondary)]">
                                  +{images.length - 3} foto
                                </span>
                              )}
                              {videos.length > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[10px] text-[var(--fg-primary)]">
                                  <Play className="h-2.5 w-2.5 fill-current" />
                                  {videos.length} video
                                </span>
                              )}
                              {d.item?.url && (
                                <span className="inline-flex max-w-[200px] items-center gap-1 font-mono text-[11px] text-[var(--fg-secondary)]">
                                  <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                                  <span className="truncate">{extractShortHost(d.item.url)}</span>
                                </span>
                              )}
                            </div>
                          )}

                          {/* Concise Single-Line Error/Skip Hint */}
                          {d.lastError && (
                            <p
                              className={`line-clamp-1 text-xs ${
                                d.status === 'FAILED'
                                  ? 'text-[var(--signal-err)]'
                                  : 'text-[var(--fg-secondary)]'
                              }`}
                            >
                              {d.status === 'FAILED' ? 'Error: ' : 'Info: '}
                              {d.lastError}
                            </p>
                          )}
                        </div>

                        {/* Right Action Cluster */}
                        <div className="flex shrink-0 flex-wrap items-center gap-1 pt-0.5">
                          {hasCountdown && (
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => void handleSendNow(d.id)}
                              className="btn-primary !min-h-7 !px-2.5 !text-xs"
                            >
                              <Send className="h-3 w-3" />
                              Kirim
                            </button>
                          )}

                          {d.status === 'DRAFT' && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === d.id}
                                onClick={() => openInspector(d, true)}
                                title="Edit caption & pratinjau"
                                className="btn-secondary !min-h-7 !px-2 !text-xs"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={busyId === d.id}
                                onClick={() => void handleApprove(d.id)}
                                className="btn-primary !min-h-7 !px-2.5 !text-xs"
                              >
                                <Check className="h-3 w-3" />
                                Approve
                              </button>
                            </>
                          )}

                          {(d.status === 'FAILED' || d.status === 'SKIPPED') && (
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => void handleRetry(d.id)}
                              className="btn-secondary !min-h-7 !px-2.5 !text-xs"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Ulangi
                            </button>
                          )}

                          {canSkip && (
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => void handleSkip(d.id)}
                              title="Tolak / Lewati item ini"
                              aria-label="Tolak atau lewati item"
                              className="btn-ghost !min-h-7 !px-1.5"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => void handleDelete(d.id)}
                            title="Hapus dari Queue"
                            aria-label="Hapus dari Queue"
                            className="btn-ghost !min-h-7 !px-1.5 hover:!text-[var(--signal-err)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openInspector(d)}
                            title="Buka inspektor detail"
                            aria-label="Buka inspektor detail"
                            className="btn-ghost !min-h-7 !px-1.5"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}

            {canLoadMore && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={onLoadMore}
                  className="btn-secondary !text-xs"
                >
                  {loading ? 'Memuat...' : `Muat Lebih Banyak (saat ini ${deliveries.length} item)`}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Floating Multi-Select Batch Action Bar */}
        {typeof document !== 'undefined' &&
          createPortal(
            <AnimatePresence>
              {selectedIds.size > 0 && (
                <motion.div
                  key="queue-batch-bar"
                  initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
                  transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                  className="fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 shadow-2xl"
                >
                  <span className="mr-1 font-mono text-xs font-semibold tabular-nums text-[var(--fg-primary)]">
                    {selectedIds.size} dipilih
                  </span>

                  {selectedDraftCount > 0 && (
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => void handleBatchAction('approve')}
                      className="btn-primary !min-h-8 !px-3 !text-xs"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve ({selectedDraftCount})
                    </button>
                  )}

                  {selectedRetryableCount > 0 && (
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => void handleBatchAction('retry')}
                      className="btn-secondary !min-h-8 !px-3 !text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Ulangi ({selectedRetryableCount})
                    </button>
                  )}

                  {selectedSkippableCount > 0 && (
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => void handleBatchAction('skip')}
                      className="btn-secondary !min-h-8 !px-3 !text-xs"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Skip ({selectedSkippableCount})
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatchAction('delete')}
                    className="btn-danger !min-h-8 !px-2.5 !text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    aria-label="Batalkan pilihan"
                    className="btn-ghost !min-h-8 !px-2"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>,
            document.body
          )}

        {/* Slide-Over Detail Inspector Drawer */}
        <Drawer
          open={Boolean(inspectedDelivery)}
          wide
          title={
            inspectedDelivery
              ? `${inspectedDelivery.sourceName || 'Source'} → ${inspectedDelivery.destinationName || 'Destination'}`
              : 'Detail Pengiriman'
          }
          subtitle={
            inspectedDelivery
              ? `${getPlatformSubtitle(inspectedDelivery.destinationType)} · ${formatTime(inspectedDelivery.updatedAt)}`
              : undefined
          }
          onClose={closeInspector}
        >
          {inspectedDelivery && (() => {
            const d = inspectedDelivery;
            const mediaList = d.item?.media ?? [];
            const activeMedia = mediaList[activeMediaIdx] ?? mediaList[0] ?? null;
            const displayText = drawerEditingDraft
              ? drawerDraftText
              : d.renderedText || d.item?.text || '';
            const hasCountdown =
              d.status === 'PENDING' && Boolean(formatCountdown(d.nextAttemptAt));
            const canSkip =
              d.status === 'DRAFT' || d.status === 'PENDING' || d.status === 'FAILED';
            const clockStr = (() => {
              const dt = parseSqlUtcDate(d.updatedAt);
              if (!dt) return '--:--';
              return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
            })();

            const mediaViewer = activeMedia ? (
              <div className="space-y-2 bg-black">
                {activeMedia.type === 'video' || activeMedia.type === 'gif' ? (
                  <video
                    key={activeMedia.url}
                    src={resolveMediaSrc(activeMedia.url)}
                    poster={activeMedia.thumbnailUrl ? resolveMediaSrc(activeMedia.thumbnailUrl) : undefined}
                    controls
                    playsInline
                    className="max-h-[340px] w-full bg-black object-contain"
                  />
                ) : (
                  <img
                    src={resolveMediaSrc(activeMedia.url)}
                    alt="Lampiran media"
                    referrerPolicy="no-referrer"
                    className="max-h-[340px] w-full object-contain"
                  />
                )}
                {mediaList.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto bg-black/85 px-3 py-2">
                    {mediaList.map((m, idx) => (
                      <button
                        key={`${m.url}-${idx}`}
                        type="button"
                        onClick={() => setActiveMediaIdx(idx)}
                        className={`relative h-11 w-16 shrink-0 overflow-hidden rounded border transition-colors ${
                          idx === activeMediaIdx
                            ? 'border-white ring-1 ring-white'
                            : 'border-white/20 opacity-65 hover:opacity-100'
                        }`}
                      >
                        {m.type === 'video' || m.type === 'gif' ? (
                          <div className="flex h-full w-full items-center justify-center bg-zinc-900 text-white">
                            <Film className="h-3.5 w-3.5" />
                          </div>
                        ) : (
                          <img
                            src={resolveMediaSrc(m.url)}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null;

            return (
              <div className="space-y-6">
                {/* 1. Authentic Platform Preview */}
                {d.destinationType === 'webhook-out' ? (
                  <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                    <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5 text-xs">
                      <span className="inline-flex items-center gap-2 font-medium text-[var(--fg-primary)]">
                        <PlatformIcon platform="webhook-out" size={14} branded />
                        {d.destinationName || 'Webhook'}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--fg-secondary)]">POST JSON</span>
                    </div>
                    <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[var(--fg-primary)]">
                      {JSON.stringify(
                        {
                          text: displayText,
                          sourceUrl: d.item?.url || undefined,
                          media: mediaList.map((m) => ({ type: m.type, url: m.url })),
                        },
                        null,
                        2
                      )}
                    </pre>
                  </div>
                ) : d.destinationType === 'discord' ? (
                  <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5865F2]/15">
                        <PlatformIcon platform="discord" size={16} branded />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                            {d.destinationName || 'Discord'}
                          </span>
                          <span className="rounded bg-[#5865F2] px-1.5 py-0.2 font-mono text-[9px] font-semibold text-white">
                            APP
                          </span>
                          <span className="font-mono text-[10px] text-[var(--fg-secondary)]">
                            {clockStr}
                          </span>
                        </div>
                        <div className="text-[var(--fg-primary)]">
                          <FormattedMessageBody text={displayText || '(tanpa teks)'} />
                        </div>
                        {mediaViewer && (
                          <div className="overflow-hidden rounded-lg border-l-4 border-[#5865F2]">
                            {mediaViewer}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ) : d.destinationType === 'telegram' ? (
                  <div className="tg-chat-surface overflow-hidden rounded-2xl border border-[var(--border-hairline)]">
                    <div className="tg-header-surface flex items-center gap-2.5 px-4 py-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2AABEE]/20">
                        <PlatformIcon platform="telegram" size={15} branded />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                          {d.destinationName || 'Telegram'}
                        </p>
                        <p className="text-[10px] text-[var(--fg-secondary)]">Telegram Channel</p>
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="tg-bubble-surface overflow-hidden rounded-xl">
                        {mediaViewer}
                        <div className="space-y-2 p-3.5 text-[var(--fg-primary)]">
                          <FormattedMessageBody text={displayText || '(tanpa teks)'} />
                          <div className="flex items-center justify-end gap-1.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                            <Eye className="h-3 w-3" />
                            <span>1</span>
                            <span>·</span>
                            <span>{clockStr}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="wa-chat-surface overflow-hidden rounded-2xl border border-[var(--border-hairline)]">
                    <div className="wa-header-surface flex items-center gap-2.5 px-4 py-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15">
                        <PlatformIcon
                          platform={d.destinationType ?? 'whatsapp-channel'}
                          size={15}
                          branded
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                          {d.destinationName || 'Saluran WhatsApp'}
                        </p>
                        <p className="text-[10px] text-[var(--fg-secondary)]">
                          {getPlatformSubtitle(d.destinationType)}
                        </p>
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="wa-bubble-surface overflow-hidden rounded-xl rounded-tl-xs">
                        {mediaViewer}
                        <div className="space-y-1.5 p-3.5 text-[var(--fg-primary)]">
                          <FormattedMessageBody text={displayText || '(tanpa teks)'} />
                          <div className="flex items-center justify-end gap-1 font-mono text-[10px] text-[var(--fg-secondary)]">
                            <span>{clockStr}</span>
                            <CheckCheck className="h-3.5 w-3.5 text-[#53BDEB]" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. Inline Draft Caption Editor */}
                {d.status === 'DRAFT' && (
                  <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--fg-primary)]">
                        Edit Caption Draft
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                        {drawerDraftText.length} karakter · Ctrl+↵ kirim
                      </span>
                    </div>
                    <textarea
                      rows={5}
                      value={drawerDraftText}
                      onFocus={() => setDrawerEditingDraft(true)}
                      onKeyDown={(e) => handleDraftKeyDown(e, d.id)}
                      onChange={(e) => {
                        setDrawerEditingDraft(true);
                        setDrawerDraftText(e.target.value);
                      }}
                      className="field-input text-sm leading-relaxed"
                    />
                  </div>
                )}

                {/* 3. Full Error / Skip Notice */}
                {d.lastError && (
                  <div
                    className={`space-y-1.5 rounded-lg border px-3.5 py-3 text-xs ${
                      d.status === 'FAILED'
                        ? 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        {d.status === 'FAILED' && <AlertTriangle className="h-3.5 w-3.5" />}
                        {d.status === 'FAILED' ? 'Detail Error Pengiriman' : 'Catatan Status'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`err-${d.id}`, d.lastError || '')}
                        className="font-mono text-[10px] underline underline-offset-2 opacity-80 hover:opacity-100"
                      >
                        {copiedId === `err-${d.id}` ? 'Tersalin' : 'Salin'}
                      </button>
                    </div>
                    <p className="break-words font-mono text-[11px] leading-relaxed">
                      {d.lastError}
                    </p>
                  </div>
                )}

                {/* 4. Structured Technical Metadata */}
                <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] text-xs">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-[var(--fg-secondary)]">Status</span>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={d.status} />
                      {hasCountdown && (
                        <LiveCountdownPill
                          nextAttemptAt={d.nextAttemptAt}
                          attempts={d.attempts}
                          variant="inline"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-[var(--fg-secondary)]">Percobaan</span>
                    <span className="font-mono tabular-nums text-[var(--fg-primary)]">
                      {d.attempts} / {d.maxAttempts} kali
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-[var(--fg-secondary)]">Dibuat</span>
                    <span className="font-mono tabular-nums text-[var(--fg-primary)]">
                      {formatTime(d.createdAt)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-[var(--fg-secondary)]">Diperbarui</span>
                    <span className="font-mono tabular-nums text-[var(--fg-primary)]">
                      {formatTime(d.updatedAt)}
                    </span>
                  </div>

                  {d.externalMessageId && (
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <span className="text-[var(--fg-secondary)]">ID Pesan</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`ext-${d.id}`, d.externalMessageId || '')}
                        className="inline-flex max-w-[260px] items-center gap-1.5 font-mono text-[11px] text-[var(--fg-primary)] hover:underline"
                      >
                        <span className="truncate">{d.externalMessageId}</span>
                        {copiedId === `ext-${d.id}` ? (
                          <Check className="h-3 w-3 shrink-0 text-[var(--signal-live)]" />
                        ) : (
                          <Copy className="h-3 w-3 shrink-0 text-[var(--fg-secondary)]" />
                        )}
                      </button>
                    </div>
                  )}

                  {d.item?.url && (
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <span className="text-[var(--fg-secondary)]">Tautan Asli</span>
                      <a
                        href={d.item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex max-w-[280px] items-center gap-1 font-mono text-[11px] text-[var(--fg-primary)] hover:underline"
                      >
                        <span className="truncate">{d.item.url}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                  )}
                </div>

                {/* 5. Drawer Action Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {displayText.trim() && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`cap-${d.id}`, displayText)}
                        className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                      >
                        {copiedId === `cap-${d.id}` ? (
                          <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === `cap-${d.id}` ? 'Tersalin' : 'Salin Teks'}
                      </button>
                    )}

                    {canSkip && (
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleSkip(d.id)}
                        className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Tolak / Skip
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleDelete(d.id)}
                      className="btn-danger !min-h-8 !px-2.5 !text-xs"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {hasCountdown && (
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleSendNow(d.id)}
                        className="btn-primary !min-h-8 !px-3 !text-xs"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Kirim Sekarang
                      </button>
                    )}

                    {d.status === 'DRAFT' && (
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() =>
                          void handleApprove(
                            d.id,
                            drawerEditingDraft ? drawerDraftText : undefined
                          )
                        }
                        className="btn-primary !min-h-8 !px-3 !text-xs"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {drawerEditingDraft ? 'Simpan & Kirim' : 'Approve & Kirim'}
                      </button>
                    )}

                    {(d.status === 'FAILED' || d.status === 'SKIPPED') && (
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleRetry(d.id)}
                        className="btn-primary !min-h-8 !px-3 !text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Kirim Ulang
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
        </Drawer>
      </div>
    </ReducedMotionConfig>
  );
});
