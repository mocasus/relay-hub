import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import type {
  DeliveryStatus,
  DestinationRecord,
  OverviewResponse,
  RouteRecord,
  SourceRecord,
  WhatsAppDriver,
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';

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

export function StatusBadge({ status }: { status: DeliveryStatus }) {
  const styles: Record<DeliveryStatus, string> = {
    DELIVERED: 'text-[#34D399] bg-[#34D399]/10 border-[#34D399]/25',
    PENDING: 'text-[#FAFAFA] bg-white/[0.08] border-white/15',
    SENDING: 'text-[#FAFAFA] bg-white/[0.12] border-white/20',
    DRAFT: 'text-[#A1A1AA] bg-white/[0.04] border-white/10',
    FAILED: 'text-[#F87171] bg-[#F87171]/10 border-[#F87171]/25',
    SKIPPED: 'text-[#A1A1AA] bg-transparent border-white/10',
  };

  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${styles[status]}`}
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
      <div className="py-20 text-center text-sm text-[#A1A1AA]">
        {loading ? 'Memuat...' : 'Belum ada data.'}
      </div>
    );
  }

  const wa = overview.whatsapp;
  const isConnected = wa.status === 'CONNECTED';
  const xConfigured = overview.xAuth.configured;
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const destMap = new Map(destinations.map((d) => [d.id, d]));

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
      {/* Clean Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[#FAFAFA]">
            Overview
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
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

      {/* Open-Canvas KPI Metrics (Zero Boxes — Pure Typography + Hairlines) */}
      <section aria-label="Metrik pengiriman" className="grid grid-cols-2 border-y border-white/[0.08] sm:grid-cols-4 sm:divide-x sm:divide-white/[0.08]">
        <button
          type="button"
          onClick={() => onNavigate('queue')}
          className="px-0 py-5 text-left transition-colors hover:bg-white/[0.02] sm:px-5 sm:first:pl-0"
        >
          <span className="block text-xs text-[#A1A1AA]">Terkirim 24 jam</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#FAFAFA]">
            {overview.counts.delivered24h}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sources')}
          className="px-4 py-5 text-left transition-colors hover:bg-white/[0.02] sm:px-5"
        >
          <span className="block text-xs text-[#A1A1AA]">Sources aktif</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#FAFAFA]">
            {overview.counts.activeSources}
            <span className="text-base font-normal text-[#A1A1AA]">/{overview.counts.sources}</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('routes')}
          className="border-t border-white/[0.08] px-0 py-5 text-left transition-colors hover:bg-white/[0.02] sm:border-t-0 sm:px-5"
        >
          <span className="block text-xs text-[#A1A1AA]">Routes aktif</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#FAFAFA]">
            {overview.counts.routes}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('queue')}
          className="border-t border-white/[0.08] px-4 py-5 text-left transition-colors hover:bg-white/[0.02] sm:border-t-0 sm:px-5"
        >
          <span className="block text-xs text-[#A1A1AA]">Antrean / Gagal</span>
          <span className="mt-2 block font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#FAFAFA]">
            {overview.counts.pending + overview.counts.drafts}
            <span className="mx-1.5 text-base font-normal text-[#A1A1AA]">/</span>
            <span className={overview.counts.failed > 0 ? 'text-[#F87171]' : 'text-[#A1A1AA]'}>
              {overview.counts.failed}
            </span>
          </span>
        </button>
      </section>

      {/* Unified Single-Layer Pipeline Bar (No Nested Cards) */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-[#FAFAFA]">Alur Relay</h2>
          <span className="font-mono text-xs text-[#A1A1AA]">Sources → Routes → Destinations</span>
        </div>

        <div className="grid divide-y divide-white/[0.08] overflow-hidden rounded-lg border border-white/[0.08] bg-[#0F0F12] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {/* Column 1: Sources */}
          <div className="flex flex-col p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#A1A1AA]">
                Sources ({sources.length})
              </span>
              <button
                type="button"
                onClick={() => onNavigate('sources')}
                className="inline-flex items-center gap-1 text-xs text-[#FAFAFA] hover:underline"
              >
                Kelola
                <ArrowUpRight className="h-3 w-3 text-[#A1A1AA]" />
              </button>
            </div>
            {sources.length === 0 ? (
              <p className="mt-4 text-xs text-[#A1A1AA]">Belum ada akun X atau RSS.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06]">
                {sources.slice(0, 4).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <span className="truncate font-medium text-[#FAFAFA]">{s.name}</span>
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        s.lastError ? 'bg-[#F87171]' : s.enabled ? 'bg-[#34D399]' : 'bg-[#A1A1AA]'
                      }`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Column 2: Routes */}
          <div className="flex flex-col p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#A1A1AA]">
                Routes ({routes.length})
              </span>
              <button
                type="button"
                onClick={() => onNavigate('routes')}
                className="inline-flex items-center gap-1 text-xs text-[#FAFAFA] hover:underline"
              >
                Kelola
                <ArrowUpRight className="h-3 w-3 text-[#A1A1AA]" />
              </button>
            </div>
            {routes.length === 0 ? (
              <p className="mt-4 text-xs text-[#A1A1AA]">Belum ada jalur terhubung.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06]">
                {routes.slice(0, 4).map((r) => (
                  <li key={r.id} className="truncate py-2 font-mono text-[11px] text-[#FAFAFA]">
                    {sourceMap.get(r.sourceId)?.name ?? 'Source'} → {destMap.get(r.destinationId)?.name ?? 'Dest'}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Column 3: Destinations */}
          <div className="flex flex-col p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#A1A1AA]">
                Destinations ({destinations.length})
              </span>
              <button
                type="button"
                onClick={() => onNavigate('destinations')}
                className="inline-flex items-center gap-1 text-xs text-[#FAFAFA] hover:underline"
              >
                Kelola
                <ArrowUpRight className="h-3 w-3 text-[#A1A1AA]" />
              </button>
            </div>
            {destinations.length === 0 ? (
              <p className="mt-4 text-xs text-[#A1A1AA]">Belum ada Saluran WA tujuan.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06]">
                {destinations.slice(0, 4).map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <span className="truncate font-medium text-[#FAFAFA]">{d.name}</span>
                    <span className="shrink-0 font-mono text-[10px] text-[#A1A1AA]">
                      {d.type === 'whatsapp-channel' ? 'WA' : d.type === 'telegram' ? 'TG' : 'DC'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Single Clean Connections List (WhatsApp + X in 2 flat rows) */}
      <section>
        <h2 className="mb-3 text-sm font-medium text-[#FAFAFA]">Koneksi</h2>
        <div className="divide-y divide-white/[0.08] overflow-hidden rounded-lg border border-white/[0.08] bg-[#0F0F12]">
          {/* Row 1: WhatsApp */}
          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isConnected ? 'bg-[#34D399]' : wa.status === 'ERROR' ? 'bg-[#F87171]' : 'bg-[#A1A1AA]'
                  }`}
                />
                <span className="text-sm font-medium text-[#FAFAFA]">WhatsApp</span>
                <span className="font-mono text-xs text-[#A1A1AA]">
                  {isConnected && wa.phone ? `+${wa.phone}` : wa.status}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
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

          {/* Row 2: X Session */}
          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    xConfigured ? 'bg-[#34D399]' : 'bg-[#A1A1AA]'
                  }`}
                />
                <span className="text-sm font-medium text-[#FAFAFA]">X (Twitter)</span>
                <span className="font-mono text-xs text-[#A1A1AA]">
                  {xConfigured ? 'Cookie aktif' : 'Guest Mode'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                {xConfigured
                  ? 'Timeline, foto, dan video MP4 diambil memakai sesi cookie.'
                  : 'Guest Mode sering dibatasi X. Tempel cookie 1 langkah di Settings agar stabil.'}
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

      {/* Borderless Recent Activity Stream */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-[#FAFAFA]">Aktivitas Terbaru</h2>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="text-xs text-[#A1A1AA] underline underline-offset-4 hover:text-[#FAFAFA]"
          >
            Semua antrean
          </button>
        </div>

        {overview.recentDeliveries.length === 0 ? (
          <div className="border-t border-white/[0.08] py-10 text-center">
            <p className="text-sm text-[#A1A1AA]">Belum ada postingan terkirim.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07] border-t border-white/[0.08]">
            {overview.recentDeliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-col gap-2 py-3.5 transition-colors hover:bg-white/[0.02] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                    <StatusBadge status={d.status} />
                    <span className="font-medium text-[#FAFAFA]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="font-medium text-[#FAFAFA]">{d.destinationName || 'Destination'}</span>
                    {d.item && d.item.media.length > 0 && (
                      <span className="font-mono text-[11px] text-[#A1A1AA]">
                        ({d.item.media.length} media)
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 text-sm text-[#FAFAFA]">
                    {d.renderedText || d.item?.text || '(tanpa teks)'}
                  </p>
                  {d.lastError && (
                    <p className="flex items-center gap-1.5 text-xs text-[#F87171]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {d.lastError}
                    </p>
                  )}
                </div>

                <div
                  className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums text-[#A1A1AA]"
                  title={formatTime(d.updatedAt)}
                >
                  {d.status === 'DELIVERED' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" />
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
