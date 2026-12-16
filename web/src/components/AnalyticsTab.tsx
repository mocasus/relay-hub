import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ReducedMotionConfig,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Radio,
  Send,
} from 'lucide-react';
import type {
  AnalyticsRange,
  AnalyticsResponse,
  DestinationType,
} from '../../../src/shared/types';
import { api, formatRelativeTime } from '../api';
import { AnimatedNumber } from './AnimatedNumber';
import { PlatformIcon } from './PlatformIcon';
import { RefreshButton } from './RefreshButton';
import { SpotlightCard } from './SpotlightCard';
import { TabSkeleton } from './TabSkeleton';

interface AnalyticsTabProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

const RANGE_OPTIONS: Array<{
  value: AnalyticsRange;
  label: string;
  subtitle: string;
  chartTitle: string;
}> = [
  {
    value: '24h',
    label: '24 Jam',
    subtitle: '24 Jam Terakhir',
    chartTitle: 'Aktivitas per Jam (24 Jam Terakhir)',
  },
  {
    value: '7d',
    label: '7 Hari',
    subtitle: '7 Hari Terakhir',
    chartTitle: 'Pengiriman Harian (7 Hari Terakhir)',
  },
  {
    value: '30d',
    label: '30 Hari',
    subtitle: '30 Hari Terakhir',
    chartTitle: 'Pengiriman Harian (30 Hari Terakhir)',
  },
];

const PLATFORM_LABELS: Record<DestinationType, string> = {
  'whatsapp-channel': 'WhatsApp Channel',
  'whatsapp-group': 'WhatsApp Group',
  telegram: 'Telegram',
  discord: 'Discord',
  'webhook-out': 'Webhook Out',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildAnalyticsCsv(data: AnalyticsResponse, rangeSubtitle: string): string {
  const lines: string[] = [];
  const pushRow = (cells: Array<string | number>) => {
    lines.push(cells.map(escapeCsvCell).join(','));
  };

  pushRow(['Section', 'Ringkasan Analitik']);
  pushRow([
    'range',
    'period',
    'total_delivered',
    'total_failed',
    'total_pending',
    'total_drafts',
    'success_rate_pct',
    'avg_per_day',
    'active_broadcasts',
  ]);
  pushRow([
    data.range,
    rangeSubtitle,
    data.summary.totalDelivered,
    data.summary.totalFailed,
    data.summary.totalPending,
    data.summary.totalDrafts,
    data.summary.successRate,
    data.summary.avgPerDay,
    data.summary.activeBroadcasts,
  ]);

  lines.push('');
  pushRow(['Section', 'Aktivitas Pengiriman']);
  pushRow(['date', 'label', 'delivered', 'failed']);
  for (const bucket of data.daily) {
    pushRow([bucket.date, bucket.label, bucket.delivered, bucket.failed]);
  }

  lines.push('');
  pushRow(['Section', 'Performa per Platform']);
  pushRow(['platform', 'label', 'delivered', 'failed', 'success_rate_pct']);
  for (const row of data.platformBreakdown ?? []) {
    const total = row.delivered + row.failed;
    const rate = total > 0 ? Math.round((row.delivered / total) * 100) : 100;
    pushRow([row.type, PLATFORM_LABELS[row.type] ?? row.type, row.delivered, row.failed, rate]);
  }

  lines.push('');
  pushRow(['Section', 'Top Penyebab Gagal']);
  pushRow(['reason', 'count', 'last_seen_at']);
  for (const item of data.topFailureReasons ?? []) {
    pushRow([item.reason, item.count, item.lastSeenAt]);
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function AnalyticsTab({ onNotify }: AnalyticsTabProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();

  const [range, setRange] = useState<AnalyticsRange>('7d');
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const requestSeqRef = useRef(0);

  const loadAnalytics = useCallback(
    async (targetRange: AnalyticsRange) => {
      const reqId = ++requestSeqRef.current;
      setLoading(true);
      try {
        const res = await api.getAnalytics(targetRange);
        if (requestSeqRef.current === reqId) {
          setData(res);
          setHoveredDate(null);
          setHoveredHour(null);
        }
      } catch (err) {
        if (requestSeqRef.current === reqId) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (requestSeqRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadAnalytics(range);
  }, [loadAnalytics, range]);

  const activeRangeMeta = useMemo(
    () => RANGE_OPTIONS.find((opt) => opt.value === range) ?? RANGE_OPTIONS[1],
    [range]
  );

  const dataRangeMeta = useMemo(
    () => RANGE_OPTIONS.find((opt) => opt.value === (data?.range ?? range)) ?? RANGE_OPTIONS[1],
    [data?.range, range]
  );

  const handleSelectRange = useCallback((next: AnalyticsRange) => {
    setRange(next);
  }, []);

  const handleExportCsv = useCallback(() => {
    if (!data) return;
    try {
      const csv = buildAnalyticsCsv(data, dataRangeMeta.subtitle);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `relayhub-analytics-${data.range}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      onNotify('Ringkasan analitik berhasil diunduh (CSV).');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengekspor CSV.', true);
    }
  }, [data, dataRangeMeta.subtitle, onNotify]);

  const normalizedHeatmap = useMemo(() => {
    const countMap = new Map<number, number>();
    for (const entry of data?.hourlyHeatmap ?? []) {
      if (entry.hour >= 0 && entry.hour <= 23) {
        countMap.set(entry.hour, entry.count);
      }
    }
    return Array.from({ length: 24 }, (_, hour) => ({
      hour,
      count: countMap.get(hour) ?? 0,
    }));
  }, [data?.hourlyHeatmap]);

  const peakHour = useMemo(() => {
    let best: { hour: number; count: number } | null = null;
    for (const slot of normalizedHeatmap) {
      if (slot.count > 0 && (!best || slot.count > best.count)) {
        best = slot;
      }
    }
    return best;
  }, [normalizedHeatmap]);

  if (!data) {
    if (loading) return <TabSkeleton variant="analytics" />;
    return (
      <div className="py-20 text-center text-sm text-[var(--fg-secondary)]">
        Belum ada data analitik.
      </div>
    );
  }

  const dailyBuckets = data.daily ?? [];
  const platformBreakdown = data.platformBreakdown ?? [];
  const topFailureReasons = data.topFailureReasons ?? [];
  const topSources = data.topSources ?? [];
  const topDestinations = data.topDestinations ?? [];

  const maxBucket = Math.max(1, ...dailyBuckets.map((d) => d.delivered + d.failed));
  const maxHourCount = Math.max(1, ...normalizedHeatmap.map((h) => h.count));
  const maxSrc = Math.max(1, ...topSources.map((s) => s.count));
  const maxDst = Math.max(1, ...topDestinations.map((d) => d.count));
  const totalProcessed = data.summary.totalDelivered + data.summary.totalFailed;
  const srcShareBase = Math.max(
    data.summary.totalDelivered,
    topSources.reduce((acc, item) => acc + item.count, 0),
    1
  );
  const dstShareBase = Math.max(
    data.summary.totalDelivered,
    topDestinations.reduce((acc, item) => acc + item.count, 0),
    1
  );

  const successRateColor =
    data.summary.successRate >= 90
      ? 'var(--signal-live)'
      : data.summary.successRate >= 70
        ? 'var(--signal-warn)'
        : 'var(--signal-err)';

  const failedColor =
    data.summary.totalFailed > 0 ? 'var(--signal-err)' : 'var(--fg-secondary)';

  const queueNotes: string[] = [];
  if (data.summary.totalPending > 0) queueNotes.push(`${data.summary.totalPending} antrean`);
  if (data.summary.totalDrafts > 0) queueNotes.push(`${data.summary.totalDrafts} draft`);

  const isHourly = data.range === '24h';
  const is30d = data.range === '30d';
  const isDenseChart = dailyBuckets.length > 10;

  const focusedBucket = hoveredDate
    ? dailyBuckets.find((d) => d.date === hoveredDate) ?? null
    : null;
  const focusedBucketTotal = focusedBucket
    ? focusedBucket.delivered + focusedBucket.failed
    : 0;
  const focusedBucketRate =
    focusedBucketTotal > 0 && focusedBucket
      ? Math.round((focusedBucket.delivered / focusedBucketTotal) * 100)
      : null;

  const hoveredHourSlot =
    hoveredHour !== null
      ? normalizedHeatmap.find((slot) => slot.hour === hoveredHour) ?? null
      : null;

  return (
    <ReducedMotionConfig>
      <div className="space-y-8" aria-busy={loading}>
        {/* Header & Controls */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
              Analytics
            </h1>
            <p className="mt-1 text-sm text-[var(--fg-secondary)]">
              Observabilitas pengiriman{' '}
              <span className="font-medium text-[var(--fg-primary)]">
                {activeRangeMeta.subtitle}
              </span>
              , distribusi jam tersibuk, performa platform, dan diagnosis kegagalan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Rentang waktu analitik"
              className="liquid-nav-track inline-flex items-center gap-0.5 !rounded-xl p-1"
            >
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectRange(opt.value)}
                    className={`relative min-h-[30px] cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'text-[var(--fg-primary)]'
                        : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="analytics-range-pill"
                        transition={prefersReducedMotion ? transition.instant : spring.thumb}
                        aria-hidden="true"
                        className="liquid-pill-active !rounded-lg"
                      />
                    )}
                    <span className="relative z-10 whitespace-nowrap">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-secondary whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ekspor CSV</span>
            </button>

            <RefreshButton
              onClick={() => loadAnalytics(range)}
              loading={loading}
              label="Segarkan"
              doneLabel="Tersinkron"
              className="btn-secondary whitespace-nowrap"
            />
          </div>
        </div>

        {/* KPI Summary Strip */}
        <SpotlightCard
          asSection
          className="stagger-1 grid grid-cols-2 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-4 sm:divide-x"
        >
          <div className="kpi-cell relative px-5 py-4">
            <span className="block text-xs text-[var(--fg-secondary)]">Terkirim</span>
            <span className="mt-2 block font-mono text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--fg-primary)]">
              <AnimatedNumber value={data.summary.totalDelivered} />
            </span>
            <span className="mt-1.5 block font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
              {dataRangeMeta.subtitle}
            </span>
          </div>

          <div className="kpi-cell relative border-l border-[var(--border-hairline)] px-5 py-4 sm:border-l-0">
            <span className="block text-xs text-[var(--fg-secondary)]">Tingkat Sukses</span>
            <span
              style={{ color: successRateColor }}
              className="mt-2 block font-mono text-3xl font-semibold tracking-[-0.03em] tabular-nums"
            >
              <AnimatedNumber value={data.summary.successRate} suffix="%" />
            </span>
            <span className="mt-1.5 block font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
              {totalProcessed > 0
                ? `${totalProcessed} percobaan selesai`
                : 'Belum ada pengiriman'}
            </span>
          </div>

          <div className="kpi-cell relative border-t border-[var(--border-hairline)] px-5 py-4 sm:border-t-0">
            <span className="block text-xs text-[var(--fg-secondary)]">Gagal</span>
            <span
              style={{ color: failedColor }}
              className="mt-2 block font-mono text-3xl font-semibold tracking-[-0.03em] tabular-nums"
            >
              <AnimatedNumber value={data.summary.totalFailed} />
            </span>
            <span className="mt-1.5 block truncate font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
              {queueNotes.length > 0
                ? queueNotes.join(' · ')
                : data.summary.totalFailed === 0
                  ? 'Nihil kegagalan'
                  : 'Perlu pemeriksaan'}
            </span>
          </div>

          <div className="kpi-cell relative border-t border-l border-[var(--border-hairline)] px-5 py-4 sm:border-t-0 sm:border-l-0">
            <span className="block text-xs text-[var(--fg-secondary)]">
              {isHourly ? 'Total 24 Jam' : 'Rata-rata / Hari'}
            </span>
            <span className="mt-2 block font-mono text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--fg-primary)]">
              <AnimatedNumber value={data.summary.avgPerDay} />
            </span>
            <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)] tabular-nums">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{
                  backgroundColor:
                    data.summary.activeBroadcasts > 0
                      ? 'var(--signal-live)'
                      : 'var(--fg-secondary)',
                  opacity: data.summary.activeBroadcasts > 0 ? 1 : 0.45,
                }}
              />
              <span>Broadcast Aktif:</span>
              <strong className="font-semibold text-[var(--fg-primary)]">
                {data.summary.activeBroadcasts}
              </strong>
            </span>
          </div>
        </SpotlightCard>

        {/* Adaptive Activity Bar Chart */}
        <SpotlightCard asSection className="stagger-2 p-5">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[var(--fg-secondary)]" aria-hidden="true" />
              <h2 className="text-sm font-medium text-[var(--fg-primary)]">
                {dataRangeMeta.chartTitle}
              </h2>
            </div>

            {focusedBucket ? (
              <div className="inline-flex flex-wrap items-center gap-2.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-0.5 font-mono text-[11px] tabular-nums">
                <span className="font-medium text-[var(--fg-primary)]">{focusedBucket.label}</span>
                <span className="text-[var(--signal-live)]">
                  {focusedBucket.delivered} terkirim
                </span>
                <span
                  className={
                    focusedBucket.failed > 0
                      ? 'text-[var(--signal-err)]'
                      : 'text-[var(--fg-secondary)]'
                  }
                >
                  {focusedBucket.failed} gagal
                </span>
                <span className="text-[var(--fg-secondary)]">
                  {focusedBucketRate !== null ? `${focusedBucketRate}% sukses` : '—'}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-4 font-mono text-[11px] text-[var(--fg-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-xs bg-[var(--signal-live)]"
                  />
                  Terkirim
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="h-2 w-2 rounded-xs bg-[var(--signal-err)]" />
                  Gagal
                </span>
              </div>
            )}
          </div>

          <div
            className={`grid items-end ${
              is30d
                ? 'gap-[3px] sm:gap-1'
                : isHourly
                  ? 'gap-1 sm:gap-1.5'
                  : 'gap-2 sm:gap-4'
            }`}
            style={{
              height: '188px',
              gridTemplateColumns: `repeat(${Math.max(1, dailyBuckets.length)}, minmax(0, 1fr))`,
            }}
            onMouseLeave={() => setHoveredDate(null)}
          >
            {dailyBuckets.map((bucket, idx) => {
              const total = bucket.delivered + bucket.failed;
              const totalHeightPct =
                total > 0 ? Math.max(8, Math.round((total / maxBucket) * 100)) : 0;
              const okFlexPct = total > 0 ? (bucket.delivered / total) * 100 : 0;
              const errFlexPct = total > 0 ? (bucket.failed / total) * 100 : 0;

              const isFocused = hoveredDate === bucket.date;
              const isDimmed = hoveredDate !== null && !isFocused;

              const isFirst = idx === 0;
              const isLast = idx === dailyBuckets.length - 1;
              const showTickLabel = is30d
                ? idx % 5 === 0 || isLast
                : isHourly
                  ? idx % 4 === 0 || isLast
                  : true;

              return (
                <div
                  key={bucket.date}
                  tabIndex={0}
                  onMouseEnter={() => setHoveredDate(bucket.date)}
                  onFocus={() => setHoveredDate(bucket.date)}
                  onBlur={() => setHoveredDate((cur) => (cur === bucket.date ? null : cur))}
                  className={`flex h-full cursor-default flex-col items-center justify-end gap-2 rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-strong)] ${
                    prefersReducedMotion ? '' : 'transition-opacity duration-150'
                  } ${isDimmed ? 'opacity-35' : 'opacity-100'}`}
                  title={`${bucket.label}: ${bucket.delivered} terkirim, ${bucket.failed} gagal`}
                >
                  <span
                    className={`h-4 font-mono text-[11px] leading-4 tabular-nums transition-colors ${
                      !isDenseChart || isFocused
                        ? isFocused
                          ? 'font-semibold text-[var(--fg-primary)]'
                          : 'text-[var(--fg-secondary)]'
                        : 'opacity-0'
                    }`}
                  >
                    {total}
                  </span>

                  <div
                    className={`flex h-32 w-full flex-col justify-end overflow-hidden rounded-md bg-[var(--bg-elevated)] p-0.5 ${
                      is30d
                        ? 'max-w-[14px] rounded-[4px] p-[1px]'
                        : isHourly
                          ? 'max-w-[18px] rounded-[4px] p-[1.5px]'
                          : 'max-w-[40px]'
                    } ${
                      prefersReducedMotion ? '' : 'transition-[border-color,transform] duration-150'
                    } ${
                      isFocused
                        ? '-translate-y-0.5 border border-[var(--border-strong)]'
                        : 'border border-transparent'
                    }`}
                  >
                    {total > 0 && (
                      <div
                        style={{ height: `${totalHeightPct}%` }}
                        className={`flex w-full flex-col justify-end overflow-hidden rounded-[3px] ${
                          prefersReducedMotion ? '' : 'transition-[height] duration-300'
                        }`}
                      >
                        {bucket.failed > 0 && (
                          <div
                            style={{
                              height: `${errFlexPct}%`,
                              minHeight: '3px',
                              backgroundColor: 'var(--signal-err)',
                            }}
                            className="w-full"
                          />
                        )}
                        {bucket.delivered > 0 && (
                          <div
                            style={{
                              height: `${okFlexPct}%`,
                              minHeight: '3px',
                              backgroundColor: 'var(--signal-live)',
                            }}
                            className="w-full"
                          />
                        )}
                      </div>
                    )}
                  </div>

                  <div className="relative h-4 w-full">
                    {showTickLabel && (
                      <span
                        className={`absolute top-0 whitespace-nowrap font-mono leading-4 transition-colors ${
                          isDenseChart ? 'text-[9px] sm:text-[10px]' : 'text-[10px]'
                        } ${
                          isDenseChart
                            ? isFirst
                              ? 'left-0'
                              : isLast
                                ? 'right-0'
                                : 'left-1/2 -translate-x-1/2'
                            : 'left-1/2 -translate-x-1/2'
                        } ${
                          isFocused
                            ? 'font-medium text-[var(--fg-primary)]'
                            : 'text-[var(--fg-secondary)]'
                        }`}
                      >
                        {bucket.label}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </SpotlightCard>

        {/* 24-Hour Peak Activity Heatmap */}
        <section className="surface-panel stagger-3 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--fg-secondary)]" aria-hidden="true" />
              <h2 className="text-sm font-medium text-[var(--fg-primary)]">
                Pola Aktivitas 24 Jam
              </h2>
            </div>

            {hoveredHourSlot ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-0.5 font-mono text-[11px] tabular-nums">
                <span className="text-[var(--fg-primary)]">
                  {pad2(hoveredHourSlot.hour)}:00–{pad2(hoveredHourSlot.hour)}:59
                </span>
                <span
                  className={
                    hoveredHourSlot.count > 0
                      ? 'text-[var(--signal-live)]'
                      : 'text-[var(--fg-secondary)]'
                  }
                >
                  {hoveredHourSlot.count} terkirim
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
                <span>Jam Tersibuk:</span>
                <strong className="font-semibold text-[var(--fg-primary)]">
                  {peakHour ? `${pad2(peakHour.hour)}:00` : '—'}
                </strong>
                {peakHour && (
                  <span className="text-[var(--signal-live)]">({peakHour.count})</span>
                )}
              </div>
            )}
          </div>

          <div
            className="grid grid-cols-12 gap-1.5 sm:grid-cols-[repeat(24,minmax(0,1fr))] sm:gap-1"
            onMouseLeave={() => setHoveredHour(null)}
          >
            {normalizedHeatmap.map((slot) => {
              const isPeak = peakHour !== null && peakHour.hour === slot.hour;
              const isHovered = hoveredHour === slot.hour;
              const pct =
                slot.count > 0 ? Math.round(16 + (slot.count / maxHourCount) * 84) : 0;
              const cellBg =
                slot.count > 0
                  ? `color-mix(in srgb, var(--signal-live) ${pct}%, var(--bg-elevated))`
                  : 'var(--bg-elevated)';
              const labelEmphasized = isHovered || isPeak || slot.hour % 3 === 0;

              return (
                <button
                  key={slot.hour}
                  type="button"
                  onMouseEnter={() => setHoveredHour(slot.hour)}
                  onFocus={() => setHoveredHour(slot.hour)}
                  onBlur={() => setHoveredHour((cur) => (cur === slot.hour ? null : cur))}
                  aria-label={`Jam ${pad2(slot.hour)}:00, ${slot.count} terkirim`}
                  title={`Jam ${pad2(slot.hour)}:00 — ${slot.count} terkirim`}
                  className="group flex cursor-default flex-col items-center gap-1.5 outline-none"
                >
                  <span
                    style={{ backgroundColor: cellBg }}
                    className={`block h-9 w-full rounded-[5px] border sm:h-11 ${
                      prefersReducedMotion
                        ? ''
                        : 'transition-[border-color,transform] duration-150'
                    } ${
                      isHovered
                        ? '-translate-y-0.5 border-[var(--fg-primary)]'
                        : isPeak
                          ? 'border-[var(--signal-live-border)]'
                          : 'border-[var(--border-hairline)]'
                    }`}
                  />
                  <span
                    className={`font-mono text-[9px] tabular-nums transition-colors ${
                      isHovered || isPeak
                        ? 'font-semibold text-[var(--fg-primary)]'
                        : labelEmphasized
                          ? 'text-[var(--fg-secondary)]'
                          : 'text-[var(--fg-secondary)]/55'
                    }`}
                  >
                    {pad2(slot.hour)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 font-mono text-[10px] text-[var(--fg-secondary)]">
            <span>Distribusi berdasarkan jam lokal (00:00–23:00)</span>
            <div className="flex items-center gap-1.5">
              <span>Rendah</span>
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                {[0, 25, 50, 75, 100].map((step) => (
                  <span
                    key={step}
                    className="h-2.5 w-2.5 rounded-[3px] border border-[var(--border-hairline)]"
                    style={{
                      backgroundColor:
                        step === 0
                          ? 'var(--bg-elevated)'
                          : `color-mix(in srgb, var(--signal-live) ${step}%, var(--bg-elevated))`,
                    }}
                  />
                ))}
              </span>
              <span>Tinggi</span>
            </div>
          </div>
        </section>

        {/* Platform Breakdown & Top Failure Reasons */}
        <section className="stagger-4 grid gap-6 md:grid-cols-2">
          {/* Platform Breakdown */}
          <div className="surface-panel p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-[var(--fg-secondary)]" aria-hidden="true" />
                <h2 className="text-sm font-medium text-[var(--fg-primary)]">
                  Performa per Platform
                </h2>
              </div>
              <span className="font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
                {platformBreakdown.length} platform
              </span>
            </div>

            {platformBreakdown.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--fg-secondary)]">
                Belum ada data performa platform pada rentang ini.
              </p>
            ) : (
              <ul className="space-y-4">
                {platformBreakdown.map((item) => {
                  const rowTotal = item.delivered + item.failed;
                  const okPct = rowTotal > 0 ? Math.round((item.delivered / rowTotal) * 100) : 100;
                  const errPct = rowTotal > 0 ? 100 - okPct : 0;
                  const errBarWidth = item.failed > 0 ? Math.max(4, errPct) : 0;
                  const okBarWidth = item.delivered > 0 ? Math.max(0, 100 - errBarWidth) : 0;

                  return (
                    <li key={item.type} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--fg-primary)]">
                          <PlatformIcon platform={item.type} size={14} branded />
                          <span className="truncate">
                            {PLATFORM_LABELS[item.type] ?? item.type}
                          </span>
                        </span>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                          <span className="text-[var(--signal-live)]">
                            {item.delivered} ok
                          </span>
                          {item.failed > 0 && (
                            <span className="text-[var(--signal-err)]">
                              {item.failed} gagal
                            </span>
                          )}
                          <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--fg-primary)]">
                            {okPct}%
                          </span>
                        </div>
                      </div>

                      <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        {item.delivered > 0 && (
                          <div
                            style={{
                              width: `${okBarWidth}%`,
                              backgroundColor: 'var(--signal-live)',
                            }}
                            className={`h-full ${
                              prefersReducedMotion ? '' : 'transition-[width] duration-300'
                            }`}
                          />
                        )}
                        {item.failed > 0 && (
                          <div
                            style={{
                              width: `${errBarWidth}%`,
                              backgroundColor: 'var(--signal-err)',
                            }}
                            className={`h-full ${
                              prefersReducedMotion ? '' : 'transition-[width] duration-300'
                            }`}
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Top Failure Reasons */}
          <div className="surface-panel p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className="h-4 w-4 text-[var(--fg-secondary)]"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-medium text-[var(--fg-primary)]">
                  Top Penyebab Gagal
                </h2>
              </div>
              <span className="font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
                {topFailureReasons.length > 0
                  ? `${topFailureReasons.length} pola error`
                  : '0 error'}
              </span>
            </div>

            {topFailureReasons.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-4 py-8 text-center">
                <CheckCircle2
                  className="h-5 w-5 text-[var(--signal-live)]"
                  aria-hidden="true"
                />
                <p className="mt-2.5 text-sm font-medium text-[var(--fg-primary)]">
                  Tidak ada kegagalan pada rentang ini.
                </p>
                <p className="mt-1 text-xs text-[var(--fg-secondary)]">
                  Seluruh pengiriman tercatat bersih tanpa error.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {topFailureReasons.map((item) => (
                  <li
                    key={`${item.reason}-${item.lastSeenAt}`}
                    className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        title={item.reason}
                        className="line-clamp-2 break-words text-xs font-medium text-[var(--fg-primary)]"
                      >
                        {item.reason}
                      </p>
                      <span className="mt-1 block font-mono text-[11px] text-[var(--fg-secondary)]">
                        Terakhir: {formatRelativeTime(item.lastSeenAt)}
                      </span>
                    </div>
                    <span
                      style={{
                        backgroundColor: 'var(--signal-err-bg)',
                        borderColor: 'var(--signal-err-border)',
                        color: 'var(--signal-err)',
                      }}
                      className="shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                    >
                      {item.count}×
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Top Sources & Top Destinations */}
        <section className="stagger-4 grid gap-6 md:grid-cols-2">
          <div className="surface-panel p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-[var(--fg-secondary)]" aria-hidden="true" />
                <h2 className="text-sm font-medium text-[var(--fg-primary)]">Sumber Teraktif</h2>
              </div>
              <span className="font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
                Top {topSources.length}
              </span>
            </div>

            {topSources.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--fg-secondary)]">
                Belum ada pengiriman tercatat.
              </p>
            ) : (
              <ul className="space-y-3.5">
                {topSources.map((src) => {
                  const sharePct = Math.round((src.count / srcShareBase) * 100);
                  return (
                    <li key={`${src.type}-${src.name}`} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--fg-primary)]">
                          <PlatformIcon
                            platform={src.type}
                            size={13}
                            branded={src.type !== 'x'}
                          />
                          <span className="truncate">{src.name}</span>
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-[var(--fg-secondary)]">
                          <strong className="font-medium text-[var(--fg-primary)]">
                            {src.count}
                          </strong>{' '}
                          post · {sharePct}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                          style={{
                            width: `${Math.max(6, Math.round((src.count / maxSrc) * 100))}%`,
                          }}
                          className={`h-full rounded-full bg-[var(--fg-primary)] ${
                            prefersReducedMotion ? '' : 'transition-[width] duration-300'
                          }`}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="surface-panel p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-[var(--fg-secondary)]" aria-hidden="true" />
                <h2 className="text-sm font-medium text-[var(--fg-primary)]">Tujuan Teraktif</h2>
              </div>
              <span className="font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
                Top {topDestinations.length}
              </span>
            </div>

            {topDestinations.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--fg-secondary)]">
                Belum ada pengiriman tercatat.
              </p>
            ) : (
              <ul className="space-y-3.5">
                {topDestinations.map((dst) => {
                  const sharePct = Math.round((dst.count / dstShareBase) * 100);
                  return (
                    <li key={`${dst.type}-${dst.name}`} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--fg-primary)]">
                          <PlatformIcon platform={dst.type} size={13} branded />
                          <span className="truncate">{dst.name}</span>
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-[var(--fg-secondary)]">
                          <strong className="font-medium text-[var(--fg-primary)]">
                            {dst.count}
                          </strong>{' '}
                          post · {sharePct}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                          style={{
                            width: `${Math.max(6, Math.round((dst.count / maxDst) * 100))}%`,
                          }}
                          className={`h-full rounded-full bg-[var(--signal-live)] ${
                            prefersReducedMotion ? '' : 'transition-[width] duration-300'
                          }`}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </ReducedMotionConfig>
  );
}
