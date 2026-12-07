import { useCallback, useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { AnalyticsResponse } from '../../../src/shared/types';
import { api } from '../api';
import { AnimatedNumber } from './AnimatedNumber';
import { PlatformIcon } from './PlatformIcon';
import { RefreshButton } from './RefreshButton';
import { SpotlightCard } from './SpotlightCard';
import { TabSkeleton } from './TabSkeleton';

interface AnalyticsTabProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AnalyticsTab({ onNotify }: AnalyticsTabProps) {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAnalytics();
      setData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  if (!data) {
    if (loading) return <TabSkeleton variant="analytics" />;
    return (
      <div className="py-20 text-center text-sm text-[var(--fg-secondary)]">
        Belum ada data analitik.
      </div>
    );
  }

  const maxDay = Math.max(1, ...data.daily.map((d) => d.delivered + d.failed));
  const maxSrc = Math.max(1, ...data.topSources.map((s) => s.count));
  const maxDst = Math.max(1, ...data.topDestinations.map((d) => d.count));

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
            Analytics
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Ringkasan pengiriman 7 hari terakhir, rasio keberhasilan, serta sumber dan tujuan teraktif.
          </p>
        </div>

        <RefreshButton
          onClick={loadAnalytics}
          loading={loading}
          label="Segarkan"
          doneLabel="Tersinkron"
          className="btn-secondary self-start sm:self-auto"
        />
      </div>

      {/* KPI Summary */}
      <SpotlightCard
        asSection
        className="stagger-1 grid grid-cols-2 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-4 sm:divide-x"
      >
        <div className="px-5 py-4">
          <span className="block text-xs text-[var(--fg-secondary)]">Total Terkirim</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tabular-nums text-[var(--fg-primary)]">
            <AnimatedNumber value={data.summary.totalDelivered} />
          </span>
        </div>
        <div className="border-l border-[var(--border-hairline)] px-5 py-4 sm:border-l-0">
          <span className="block text-xs text-[var(--fg-secondary)]">Tingkat Sukses</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tabular-nums text-[var(--signal-live)]">
            <AnimatedNumber value={data.summary.successRate} suffix="%" />
          </span>
        </div>
        <div className="border-t border-[var(--border-hairline)] px-5 py-4 sm:border-t-0">
          <span className="block text-xs text-[var(--fg-secondary)]">Rata-rata / Hari</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tabular-nums text-[var(--fg-primary)]">
            <AnimatedNumber value={data.summary.avgPerDay} />
          </span>
        </div>
        <div className="border-t border-l border-[var(--border-hairline)] px-5 py-4 sm:border-t-0 sm:border-l-0">
          <span className="block text-xs text-[var(--fg-secondary)]">Broadcast Aktif</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tabular-nums text-[var(--fg-primary)]">
            <AnimatedNumber value={data.summary.activeBroadcasts} />
          </span>
        </div>
      </SpotlightCard>

      {/* 7-Day Activity Chart (Hover Focus Dimming + Live Tabular Pill) */}
      <SpotlightCard asSection className="stagger-2 p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[var(--fg-secondary)]" />
            <h2 className="text-sm font-medium text-[var(--fg-primary)]">Pengiriman 7 Hari Terakhir</h2>
          </div>
          {(() => {
            const focused = hoveredDate ? data.daily.find((d) => d.date === hoveredDate) : null;
            if (focused) {
              return (
                <div className="inline-flex items-center gap-2.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-0.5 font-mono text-[11px] tabular-nums">
                  <span className="text-[var(--fg-primary)]">{focused.label}</span>
                  <span className="text-[var(--signal-live)]">{focused.delivered} terkirim</span>
                  {focused.failed > 0 && (
                    <span className="text-[var(--signal-err)]">{focused.failed} gagal</span>
                  )}
                </div>
              );
            }
            return (
              <div className="flex items-center gap-4 font-mono text-[11px] text-[var(--fg-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-[var(--signal-live)]" />
                  Terkirim
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-[var(--signal-err)]" />
                  Gagal
                </span>
              </div>
            );
          })()}
        </div>

        <div
          className="grid grid-cols-7 items-end gap-2 sm:gap-4"
          style={{ height: '180px' }}
          onMouseLeave={() => setHoveredDate(null)}
        >
          {data.daily.map((day) => {
            const total = day.delivered + day.failed;
            const okPct = Math.round((day.delivered / maxDay) * 100);
            const errPct = Math.round((day.failed / maxDay) * 100);
            const isFocused = hoveredDate === day.date;
            const isDimmed = hoveredDate !== null && !isFocused;

            return (
              <div
                key={day.date}
                onMouseEnter={() => setHoveredDate(day.date)}
                className={`flex h-full cursor-default flex-col items-center justify-end gap-2 transition-opacity duration-150 ${
                  isDimmed ? 'opacity-40' : 'opacity-100'
                }`}
                title={`${day.label}: ${day.delivered} terkirim, ${day.failed} gagal`}
              >
                <span
                  className={`font-mono text-[11px] tabular-nums transition-colors ${
                    isFocused ? 'font-semibold text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)]'
                  }`}
                >
                  {total}
                </span>
                <div
                  className={`flex h-32 w-full max-w-[38px] flex-col justify-end overflow-hidden rounded-md bg-[var(--bg-elevated)] p-0.5 transition-[border-color,transform] duration-150 ${
                    isFocused
                      ? '-translate-y-0.5 border border-[var(--border-strong)]'
                      : 'border border-transparent'
                  }`}
                >
                  {day.failed > 0 && (
                    <div
                      style={{ height: `${Math.max(8, errPct)}%`, backgroundColor: 'var(--signal-err)' }}
                      className="w-full rounded-t-xs transition-[height] duration-300"
                    />
                  )}
                  {day.delivered > 0 && (
                    <div
                      style={{ height: `${Math.max(8, okPct)}%`, backgroundColor: 'var(--signal-live)' }}
                      className="w-full rounded-xs transition-[height] duration-300"
                    />
                  )}
                </div>
                <span
                  className={`truncate font-mono text-[10px] transition-colors ${
                    isFocused ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)]'
                  }`}
                >
                  {day.label}
                </span>
              </div>
            );
          })}
        </div>
      </SpotlightCard>

      {/* Top Sources & Top Destinations */}
      <section className="stagger-3 grid gap-6 md:grid-cols-2">
        <div className="surface-panel p-5">
          <h2 className="mb-4 text-sm font-medium text-[var(--fg-primary)]">Sumber Teraktif</h2>
          {data.topSources.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--fg-secondary)]">
              Belum ada pengiriman tercatat.
            </p>
          ) : (
            <ul className="space-y-3.5">
              {data.topSources.map((src) => (
                <li key={src.name} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--fg-primary)]">
                      <PlatformIcon platform={src.type} size={13} branded={src.type !== 'x'} />
                      <span className="truncate">{src.name}</span>
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-[var(--fg-secondary)]">
                      {src.count} post
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      style={{ width: `${Math.max(6, Math.round((src.count / maxSrc) * 100))}%` }}
                      className="h-full rounded-full bg-[var(--fg-primary)] transition-[width] duration-300"
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="surface-panel p-5">
          <h2 className="mb-4 text-sm font-medium text-[var(--fg-primary)]">Tujuan Teraktif</h2>
          {data.topDestinations.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--fg-secondary)]">
              Belum ada pengiriman tercatat.
            </p>
          ) : (
            <ul className="space-y-3.5">
              {data.topDestinations.map((dst) => (
                <li key={dst.name} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--fg-primary)]">
                      <PlatformIcon platform={dst.type} size={13} branded />
                      <span className="truncate">{dst.name}</span>
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-[var(--fg-secondary)]">
                      {dst.count} post
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      style={{ width: `${Math.max(6, Math.round((dst.count / maxDst) * 100))}%` }}
                      className="h-full rounded-full bg-[var(--signal-live)] transition-[width] duration-300"
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
