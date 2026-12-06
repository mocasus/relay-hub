import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  LogOut,
  PauseCircle,
  PlayCircle,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  DeliveryStatus,
  DestinationRecord,
  OverviewResponse,
  RelayMode,
  RouteRecord,
  SourceRecord,
  WhatsAppDriver,
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { PlatformIcon } from './PlatformIcon';

interface OverviewTabProps {
  overview: OverviewResponse | null;
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  routes: RouteRecord[];
  loading: boolean;
  onRefresh: () => void;
  onOpenQr: () => void;
  onNavigate: (tab: 'sources' | 'destinations' | 'routes' | 'queue' | 'settings') => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const RELAY_MODES: Array<{
  key: RelayMode;
  label: string;
  desc: string;
  icon: typeof PlayCircle;
}> = [
  {
    key: 'autopilot',
    label: 'Autopilot',
    desc: 'Post baru otomatis terbit ke saluran sesuai filter & jeda anti-spam.',
    icon: PlayCircle,
  },
  {
    key: 'review',
    label: 'Kurasi (Draft)',
    desc: 'Semua post masuk ke antrean Draft dulu untuk kamu cek/edit sebelum tayang.',
    icon: ShieldCheck,
  },
  {
    key: 'paused',
    label: 'Standby (Jeda)',
    desc: 'Hentikan sementara polling otomatis & pengiriman tanpa mematikan route.',
    icon: PauseCircle,
  },
];

export function StatusBadge({ status }: { status: DeliveryStatus }) {
  const isLive = status === 'DELIVERED';
  const isErr = status === 'FAILED';
  return (
    <span
      style={
        isLive
          ? {
              color: 'var(--signal-live)',
              backgroundColor: 'var(--signal-live-bg)',
              borderColor: 'var(--signal-live-border)',
            }
          : isErr
            ? {
                color: 'var(--signal-err)',
                backgroundColor: 'var(--signal-err-bg)',
                borderColor: 'var(--signal-err-border)',
              }
            : undefined
      }
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
        !isLive && !isErr
          ? 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
          : ''
      }`}
    >
      {status}
    </span>
  );
}

export function OverviewTab({
  overview,
  sources,
  destinations,
  routes,
  loading,
  onRefresh,
  onOpenQr,
  onNavigate,
  onNotify,
}: OverviewTabProps) {
  const [busyAction, setBusyAction] = useState(false);

  if (!overview) {
    return (
      <div className="py-20 text-center text-sm text-[var(--fg-secondary)]">
        {loading ? 'Memuat...' : 'Belum ada data.'}
      </div>
    );
  }

  const wa = overview.whatsapp;
  const isConnected = wa.status === 'CONNECTED';
  const xConfigured = overview.xAuth.configured;
  const currentMode = overview.relayMode ?? 'autopilot';
  const activeModeInfo = RELAY_MODES.find((m) => m.key === currentMode) ?? RELAY_MODES[0];

  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const destMap = new Map(destinations.map((d) => [d.id, d]));

  async function handleModeChange(mode: RelayMode) {
    if (mode === currentMode) return;
    setBusyAction(true);
    try {
      await api.updateSettings({ relayMode: mode });
      const label = RELAY_MODES.find((m) => m.key === mode)?.label ?? mode;
      onNotify(`Mode Relay diubah ke ${label}.`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSwitchDriver(driver: WhatsAppDriver) {
    if (driver === wa.driver) return;
    setBusyAction(true);
    try {
      await api.switchWhatsAppDriver(driver);
      onNotify(`Driver WhatsApp diganti ke ${driver.toUpperCase()}.`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDisconnect(wipeAuth: boolean) {
    const promptText = wipeAuth
      ? 'Hapus sesi WhatsApp dan scan QR ulang? Setelah tersambung kembali, nama perangkat di HP menjadi "Relayhub mocasus".'
      : 'Putuskan sementara koneksi WhatsApp?';
    if (!window.confirm(promptText)) return;
    setBusyAction(true);
    try {
      await api.disconnectWhatsApp(wipeAuth);
      onNotify(wipeAuth ? 'Sesi dihapus. Silakan scan QR ulang.' : 'WhatsApp diputus.');
      onRefresh();
      if (wipeAuth) onOpenQr();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div className="space-y-10">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
            Overview
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Auto-post dari X & RSS ke Saluran WhatsApp, Telegram, dan Discord.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={onRefresh} className="btn-secondary">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'spin-safe' : ''}`} />
            Segarkan
          </button>
          <button type="button" onClick={() => onNavigate('routes')} className="btn-primary">
            <Plus className="h-3.5 w-3.5" />
            Buat Route
          </button>
        </div>
      </div>

      {/* Open-Canvas KPI Metrics */}
      <section
        aria-label="Metrik pengiriman"
        className="grid grid-cols-2 border-y border-[var(--border-hairline)] sm:grid-cols-4 sm:divide-x sm:divide-[var(--border-hairline)]"
      >
        <button
          type="button"
          onClick={() => onNavigate('queue')}
          className="px-0 py-5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:px-5 sm:first:pl-0"
        >
          <span className="block text-xs text-[var(--fg-secondary)]">Terkirim 24 jam</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tracking-tight tabular-nums text-[var(--fg-primary)]">
            {overview.counts.delivered24h}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sources')}
          className="px-4 py-5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:px-5"
        >
          <span className="block text-xs text-[var(--fg-secondary)]">Sources aktif</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tracking-tight tabular-nums text-[var(--fg-primary)]">
            {overview.counts.activeSources}
            <span className="text-base font-normal text-[var(--fg-secondary)]">
              /{overview.counts.sources}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('routes')}
          className="border-t border-[var(--border-hairline)] px-0 py-5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:border-t-0 sm:px-5"
        >
          <span className="block text-xs text-[var(--fg-secondary)]">Routes aktif</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tracking-tight tabular-nums text-[var(--fg-primary)]">
            {overview.counts.routes}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('queue')}
          className="border-t border-[var(--border-hairline)] px-4 py-5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:border-t-0 sm:px-5"
        >
          <span className="block text-xs text-[var(--fg-secondary)]">Antrean / Gagal</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tracking-tight tabular-nums text-[var(--fg-primary)]">
            {overview.counts.pending + overview.counts.drafts}
            <span className="mx-1.5 text-base font-normal text-[var(--fg-secondary)]">/</span>
            <span
              className={
                overview.counts.failed > 0
                  ? 'text-[var(--signal-err)]'
                  : 'text-[var(--fg-secondary)]'
              }
            >
              {overview.counts.failed}
            </span>
          </span>
        </button>
      </section>

      {/* Operational Relay Modes Selector */}
      <section>
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-medium text-[var(--fg-primary)]">Mode Operasi</h2>
            <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">{activeModeInfo.desc}</p>
          </div>

          <div className="segmented-track self-start sm:self-auto" role="group" aria-label="Pilih mode operasi RelayHub">
            {RELAY_MODES.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                disabled={busyAction}
                data-active={currentMode === key}
                onClick={() => void handleModeChange(key)}
                className="segmented-item"
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Unified Pipeline Strip */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-[var(--fg-primary)]">Alur Relay</h2>
          <span className="font-mono text-xs text-[var(--fg-secondary)]">
            Sources → Routes → Destinations
          </span>
        </div>

        <div className="surface-panel grid divide-y divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="flex flex-col p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--fg-secondary)]">
                Sources ({sources.length})
              </span>
              <button
                type="button"
                onClick={() => onNavigate('sources')}
                className="inline-flex items-center gap-1 text-xs text-[var(--fg-primary)] hover:underline"
              >
                Kelola
                <ArrowUpRight className="h-3 w-3 text-[var(--fg-secondary)]" />
              </button>
            </div>
            {sources.length === 0 ? (
              <p className="mt-4 text-xs text-[var(--fg-secondary)]">Belum ada akun X atau RSS.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--border-hairline)]">
                {sources.slice(0, 4).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <PlatformIcon platform={s.type} size={13} branded={s.type === 'rss'} />
                      <span className="truncate font-medium text-[var(--fg-primary)]">{s.name}</span>
                    </span>
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        s.lastError
                          ? 'bg-[var(--signal-err)]'
                          : s.enabled
                            ? 'bg-[var(--signal-live)]'
                            : 'bg-[var(--fg-secondary)]'
                      }`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--fg-secondary)]">
                Routes ({routes.length})
              </span>
              <button
                type="button"
                onClick={() => onNavigate('routes')}
                className="inline-flex items-center gap-1 text-xs text-[var(--fg-primary)] hover:underline"
              >
                Kelola
                <ArrowUpRight className="h-3 w-3 text-[var(--fg-secondary)]" />
              </button>
            </div>
            {routes.length === 0 ? (
              <p className="mt-4 text-xs text-[var(--fg-secondary)]">Belum ada jalur terhubung.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--border-hairline)]">
                {routes.slice(0, 4).map((r) => (
                  <li key={r.id} className="truncate py-2 font-mono text-[11px] text-[var(--fg-primary)]">
                    {sourceMap.get(r.sourceId)?.name ?? 'Source'} →{' '}
                    {destMap.get(r.destinationId)?.name ?? 'Dest'}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--fg-secondary)]">
                Destinations ({destinations.length})
              </span>
              <button
                type="button"
                onClick={() => onNavigate('destinations')}
                className="inline-flex items-center gap-1 text-xs text-[var(--fg-primary)] hover:underline"
              >
                Kelola
                <ArrowUpRight className="h-3 w-3 text-[var(--fg-secondary)]" />
              </button>
            </div>
            {destinations.length === 0 ? (
              <p className="mt-4 text-xs text-[var(--fg-secondary)]">Belum ada Saluran WA tujuan.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--border-hairline)]">
                {destinations.slice(0, 4).map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <PlatformIcon platform={d.type} size={13} branded />
                      <span className="truncate font-medium text-[var(--fg-primary)]">{d.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[var(--fg-secondary)]">
                      {d.type === 'whatsapp-channel' ? 'WA' : d.type === 'telegram' ? 'TG' : 'DC'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Connections 2-row List */}
      <section>
        <h2 className="mb-3 text-sm font-medium text-[var(--fg-primary)]">Koneksi</h2>
        <div className="surface-panel hairline-divider overflow-hidden">
          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isConnected
                      ? 'live-dot bg-[var(--signal-live)]'
                      : wa.status === 'ERROR'
                        ? 'bg-[var(--signal-err)]'
                        : 'bg-[var(--fg-secondary)]'
                  }`}
                />
                <PlatformIcon platform="whatsapp-channel" size={15} branded />
                <span className="text-sm font-medium text-[var(--fg-primary)]">WhatsApp</span>
                <span className="font-mono text-xs text-[var(--fg-secondary)]">
                  {isConnected && wa.phone ? `+${wa.phone}` : wa.status}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                {wa.detail || 'Siap mengirim ke Saluran WA.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="segmented-track" role="group" aria-label="Pilih driver WhatsApp">
                <button
                  type="button"
                  disabled={busyAction}
                  data-active={wa.driver === 'baileys'}
                  onClick={() => void handleSwitchDriver('baileys')}
                  className="segmented-item !min-h-7 !px-2.5 !text-xs"
                >
                  Baileys
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  data-active={wa.driver === 'waha'}
                  onClick={() => void handleSwitchDriver('waha')}
                  className="segmented-item !min-h-7 !px-2.5 !text-xs"
                >
                  WAHA
                </button>
              </div>

              {!isConnected ? (
                <button type="button" onClick={onOpenQr} className="btn-primary !min-h-8 !px-3 !text-xs">
                  <QrCode className="h-3.5 w-3.5" />
                  Scan QR
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleDisconnect(true)}
                    className="btn-secondary !min-h-8 !px-3 !text-xs"
                  >
                    Tautkan Ulang
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleDisconnect(false)}
                    className="btn-danger !min-h-8 !px-2.5"
                    aria-label="Putuskan WhatsApp"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    xConfigured ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                  }`}
                />
                <PlatformIcon platform="x" size={14} />
                <span className="text-sm font-medium text-[var(--fg-primary)]">X (Twitter)</span>
                <span className="font-mono text-xs text-[var(--fg-secondary)]">
                  {xConfigured ? 'Cookie aktif' : 'Guest Mode'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                {xConfigured
                  ? 'Timeline, foto, dan video MP4 diambil memakai sesi cookie.'
                  : 'X membatasi timeline pada Guest Mode. Tempel cookie 1 langkah di Settings.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className={`shrink-0 !min-h-8 !px-3 !text-xs ${xConfigured ? 'btn-secondary' : 'btn-primary'}`}
            >
              {xConfigured ? 'Kelola Cookie' : 'Pasang Cookie X'}
            </button>
          </div>
        </div>
      </section>

      {/* Activity Feed */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-[var(--fg-primary)]">Aktivitas Terbaru</h2>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="text-xs text-[var(--fg-secondary)] underline underline-offset-4 hover:text-[var(--fg-primary)]"
          >
            Semua antrean
          </button>
        </div>

        {overview.recentDeliveries.length === 0 ? (
          <div className="border-t border-[var(--border-hairline)] py-10 text-center">
            <p className="text-sm text-[var(--fg-secondary)]">Belum ada postingan terkirim.</p>
          </div>
        ) : (
          <div className="hairline-divider border-t border-[var(--border-hairline)]">
            {overview.recentDeliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-col gap-2 py-3.5 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fg-secondary)]">
                    <StatusBadge status={d.status} />
                    <span className="font-medium text-[var(--fg-primary)]">
                      {d.sourceName || 'Source'}
                    </span>
                    <span aria-hidden="true">→</span>
                    <span className="font-medium text-[var(--fg-primary)]">
                      {d.destinationName || 'Destination'}
                    </span>
                    {d.item && d.item.media.length > 0 && (
                      <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
                        ({d.item.media.length} media)
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 text-sm text-[var(--fg-primary)]">
                    {d.renderedText || d.item?.text || '(tanpa teks)'}
                  </p>
                  {d.lastError && (
                    <p className="flex items-center gap-1.5 text-xs text-[var(--signal-err)]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {d.lastError}
                    </p>
                  )}
                </div>

                <div
                  className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums text-[var(--fg-secondary)]"
                  title={formatTime(d.updatedAt)}
                >
                  {d.status === 'DELIVERED' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )}
                  {formatRelativeTime(d.updatedAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
