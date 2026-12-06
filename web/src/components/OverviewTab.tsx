import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  KeyRound,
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
    DELIVERED: 'bg-[#34D399]/12 text-[#34D399] border-[#34D399]/30',
    PENDING: 'bg-[#E5A93C]/12 text-[#E5A93C] border-[#E5A93C]/30',
    SENDING: 'bg-sky-400/12 text-sky-300 border-sky-400/30',
    DRAFT: 'bg-white/[0.06] text-[#9EA6B5] border-white/15',
    FAILED: 'bg-[#F98383]/12 text-[#F98383] border-[#F98383]/30',
    SKIPPED: 'bg-white/[0.04] text-[#9EA6B5] border-white/10',
  };

  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${styles[status]}`}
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
      <div className="deck-surface px-6 py-16 text-center text-sm text-[#9EA6B5]">
        {loading ? 'Memuat status switchboard...' : 'Belum ada data sistem.'}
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
      onNotify(`Driver WhatsApp dialihkan ke ${driver.toUpperCase()}.`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDisconnect(wipeAuth: boolean) {
    const promptText = wipeAuth
      ? 'Hapus sesi WhatsApp dan scan QR ulang? Setelah tersambung kembali, nama perangkat di HP otomatis tersimpan sebagai "Relayhub mocasus".'
      : 'Putuskan sementara koneksi WhatsApp?';
    if (!window.confirm(promptText)) return;
    setBusyAction(true);
    try {
      await api.disconnectWhatsApp(wipeAuth);
      onNotify(wipeAuth ? 'Sesi dihapus. Silakan scan QR untuk menautkan ulang.' : 'Koneksi WhatsApp diputus.');
      onRefresh();
      if (wipeAuth) onOpenQr();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Masthead */}
      <div className="flex flex-col gap-4 border-b border-white/[0.09] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-[-0.03em] text-[#F1F3F5] sm:text-3xl">
            Broadcast Switchboard
          </h2>
          <p className="mt-1 text-sm text-[#9EA6B5]">
            Pantau alur konten X & RSS menuju Saluran WhatsApp, Telegram, dan Discord secara langsung.
          </p>
        </div>

        <button type="button" onClick={onRefresh} className="btn-secondary self-start sm:self-auto">
          <RefreshCw className={`h-4 w-4 ${loading ? 'spin-safe' : ''}`} />
          Segarkan
        </button>
      </div>

      {/* Primary Focal Anchor: Asymmetric 7fr / 5fr Live Signal Patchbay + Transport Deck */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left (7 cols): Live Signal Patchbay */}
        <section className="deck-surface flex flex-col justify-between p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3.5">
            <div>
              <h3 className="text-base font-semibold text-[#F1F3F5]">Jalur Siaran Aktif</h3>
              <p className="text-xs text-[#9EA6B5]">
                Ringkasan sumber, saluran tujuan, dan aturan routing yang terhubung.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('routes')}
              className="btn-secondary !min-h-8 !px-3 !text-xs"
            >
              Atur Routes
            </button>
          </div>

          {/* 3-Column Patchbay Matrix */}
          <div className="my-4 grid gap-3 sm:grid-cols-3">
            {/* Sources Slot */}
            <div className="rounded-lg border border-white/[0.07] bg-[#0E1116] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9EA6B5]">Sources</span>
                <span className="font-mono text-xs tabular-nums text-[#F1F3F5]">{sources.length}</span>
              </div>
              {sources.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('sources')}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-white/15 py-2.5 text-xs font-medium text-[#E5A93C] hover:border-[#E5A93C]/50 hover:bg-[#E5A93C]/5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Source
                </button>
              ) : (
                <ul className="mt-2.5 space-y-1.5">
                  {sources.slice(0, 3).map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between gap-2 rounded bg-[#161B23] px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-medium text-[#F1F3F5]">{s.name}</span>
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          s.lastError ? 'bg-[#F98383]' : s.enabled ? 'bg-[#34D399]' : 'bg-[#9EA6B5]'
                        }`}
                      />
                    </li>
                  ))}
                  {sources.length > 3 && (
                    <li className="px-1 font-mono text-[11px] text-[#9EA6B5]">
                      +{sources.length - 3} lainnya
                    </li>
                  )}
                </ul>
              )}
            </div>

            {/* Routes Slot */}
            <div className="rounded-lg border border-white/[0.07] bg-[#0E1116] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9EA6B5]">Routes</span>
                <span className="font-mono text-xs tabular-nums text-[#F1F3F5]">{routes.length}</span>
              </div>
              {routes.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('routes')}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-white/15 py-2.5 text-xs font-medium text-[#E5A93C] hover:border-[#E5A93C]/50 hover:bg-[#E5A93C]/5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Sambungkan
                </button>
              ) : (
                <ul className="mt-2.5 space-y-1.5">
                  {routes.slice(0, 3).map((r) => (
                    <li
                      key={r.id}
                      className="truncate rounded bg-[#161B23] px-2.5 py-1.5 font-mono text-[11px] text-[#F1F3F5]"
                      title={`${sourceMap.get(r.sourceId)?.name ?? 'Source'} -> ${destMap.get(r.destinationId)?.name ?? 'Dest'}`}
                    >
                      {sourceMap.get(r.sourceId)?.name ?? 'Src'} → {destMap.get(r.destinationId)?.name ?? 'Dst'}
                    </li>
                  ))}
                  {routes.length > 3 && (
                    <li className="px-1 font-mono text-[11px] text-[#9EA6B5]">
                      +{routes.length - 3} lainnya
                    </li>
                  )}
                </ul>
              )}
            </div>

            {/* Destinations Slot */}
            <div className="rounded-lg border border-white/[0.07] bg-[#0E1116] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9EA6B5]">Destinations</span>
                <span className="font-mono text-xs tabular-nums text-[#F1F3F5]">{destinations.length}</span>
              </div>
              {destinations.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('destinations')}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-white/15 py-2.5 text-xs font-medium text-[#E5A93C] hover:border-[#E5A93C]/50 hover:bg-[#E5A93C]/5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Pilih Saluran
                </button>
              ) : (
                <ul className="mt-2.5 space-y-1.5">
                  {destinations.slice(0, 3).map((d) => (
                    <li
                      key={d.id}
                      className="flex items-center justify-between gap-2 rounded bg-[#161B23] px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-medium text-[#F1F3F5]">{d.name}</span>
                      <span className="shrink-0 font-mono text-[10px] text-[#9EA6B5]">
                        {d.type === 'whatsapp-channel' ? 'WA' : d.type === 'telegram' ? 'TG' : 'DC'}
                      </span>
                    </li>
                  ))}
                  {destinations.length > 3 && (
                    <li className="px-1 font-mono text-[11px] text-[#9EA6B5]">
                      +{destinations.length - 3} lainnya
                    </li>
                  )}
                </ul>
              )}
            </div>
          </div>

          {/* Integrated Hairline Telemetry Strip */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.08] sm:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate('queue')}
              className="bg-[#12161D] px-3.5 py-3 text-left transition-colors hover:bg-[#191F29]"
            >
              <span className="block text-[11px] text-[#9EA6B5]">Terkirim 24 jam</span>
              <span className="mt-1 block font-mono text-xl font-semibold tabular-nums text-[#34D399]">
                {overview.counts.delivered24h}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sources')}
              className="bg-[#12161D] px-3.5 py-3 text-left transition-colors hover:bg-[#191F29]"
            >
              <span className="block text-[11px] text-[#9EA6B5]">Sumber aktif</span>
              <span className="mt-1 block font-mono text-xl font-semibold tabular-nums text-[#F1F3F5]">
                {overview.counts.activeSources}
                <span className="text-xs font-normal text-[#9EA6B5]">/{overview.counts.sources}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('queue')}
              className="bg-[#12161D] px-3.5 py-3 text-left transition-colors hover:bg-[#191F29]"
            >
              <span className="block text-[11px] text-[#9EA6B5]">Antrean / Draft</span>
              <span className="mt-1 block font-mono text-xl font-semibold tabular-nums text-[#E5A93C]">
                {overview.counts.pending + overview.counts.drafts}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('queue')}
              className="bg-[#12161D] px-3.5 py-3 text-left transition-colors hover:bg-[#191F29]"
            >
              <span className="block text-[11px] text-[#9EA6B5]">Gagal kirim</span>
              <span
                className={`mt-1 block font-mono text-xl font-semibold tabular-nums ${
                  overview.counts.failed > 0 ? 'text-[#F98383]' : 'text-[#9EA6B5]'
                }`}
              >
                {overview.counts.failed}
              </span>
            </button>
          </div>
        </section>

        {/* Right (5 cols): Dual Transport Control Deck (WhatsApp + X) */}
        <section className="flex flex-col gap-4 lg:col-span-5">
          {/* WhatsApp Transport Module */}
          <div className="deck-surface p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isConnected ? 'bg-[#34D399]' : wa.status === 'ERROR' ? 'bg-[#F98383]' : 'bg-[#E5A93C]'
                    }`}
                    aria-hidden="true"
                  />
                  <h3 className="text-base font-semibold text-[#F1F3F5]">WhatsApp Transport</h3>
                </div>
                <p className="mt-1 text-xs text-[#9EA6B5]">
                  Nama perangkat: <span className="font-mono text-[#F1F3F5]">Relayhub mocasus</span>
                </p>
              </div>
              <span className="rounded border border-white/10 bg-[#0E1116] px-2 py-0.5 font-mono text-[11px] text-[#9EA6B5]">
                {wa.status}
              </span>
            </div>

            <div className="mt-3.5 rounded-lg border border-white/[0.07] bg-[#0E1116] px-3.5 py-2.5 text-xs text-[#9EA6B5]">
              {wa.phone ? (
                <p>
                  Nomor aktif <span className="font-mono font-medium text-[#F1F3F5]">+{wa.phone}</span>
                </p>
              ) : null}
              <p className={wa.phone ? 'mt-0.5' : ''}>{wa.detail || 'Siap menerima perintah kirim.'}</p>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="segmented-track" role="group" aria-label="Pilih driver WhatsApp">
                <button
                  type="button"
                  disabled={busyAction}
                  data-active={wa.driver === 'baileys'}
                  onClick={() => void handleSwitchDriver('baileys')}
                  className="segmented-item !text-xs"
                >
                  Baileys
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  data-active={wa.driver === 'waha'}
                  onClick={() => void handleSwitchDriver('waha')}
                  className="segmented-item !text-xs"
                >
                  WAHA
                </button>
              </div>

              <div className="flex items-center gap-2">
                {!isConnected ? (
                  <button type="button" onClick={onOpenQr} className="btn-primary !min-h-9 !text-xs">
                    <QrCode className="h-3.5 w-3.5" />
                    Scan QR
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleDisconnect(true)}
                      className="btn-secondary !min-h-9 !px-3 !text-xs"
                    >
                      Tautkan Ulang
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleDisconnect(false)}
                      className="btn-danger !min-h-9 !px-2.5"
                      aria-label="Putuskan WhatsApp"
                      title="Putuskan koneksi"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* X Cookie Module */}
          <div className="deck-surface flex-1 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${xConfigured ? 'bg-[#34D399]' : 'bg-[#E5A93C]'}`}
                    aria-hidden="true"
                  />
                  <h3 className="text-base font-semibold text-[#F1F3F5]">Koneksi X (Twitter)</h3>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#9EA6B5]">
                  {xConfigured
                    ? 'Sesi cookie aktif. Pengambilan timeline, foto, dan video MP4 berjalan stabil.'
                    : 'Sedang memakai Guest Mode (sering dibatasi X). Tempel cookie 1x di Settings agar stabil.'}
                </p>
              </div>
              <span
                className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[11px] ${
                  xConfigured
                    ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
                    : 'border-[#E5A93C]/30 bg-[#E5A93C]/10 text-[#E5A93C]'
                }`}
              >
                {xConfigured ? 'Cookie' : 'Guest'}
              </span>
            </div>

            <div className="mt-4">
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className={`w-full !min-h-9 !text-xs ${xConfigured ? 'btn-secondary' : 'btn-primary'}`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {xConfigured ? 'Kelola & Tes Cookie X' : 'Pasang Cookie X (1x Paste)'}
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Live Dispatch Log */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#F1F3F5]">Riwayat Pengiriman Terbaru</h3>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="text-xs font-medium text-[#9EA6B5] underline underline-offset-4 hover:text-[#F1F3F5]"
          >
            Buka semua antrean
          </button>
        </div>

        {overview.recentDeliveries.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/15 bg-[#12161D] px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#F1F3F5]">Belum ada siaran terkirim</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#9EA6B5]">
              Setelah Source, Destination, dan Route aktif, kamu bisa coba tombol "Kirim Terbaru" di halaman Sources untuk mengetes pengiriman langsung.
            </p>
          </div>
        ) : (
          <div className="deck-surface divide-y divide-white/[0.07] overflow-hidden">
            {overview.recentDeliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-white/[0.02] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#9EA6B5]">
                    <StatusBadge status={d.status} />
                    <span className="font-medium text-[#F1F3F5]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="font-medium text-[#F1F3F5]">{d.destinationName || 'Destination'}</span>
                    {d.item && d.item.media.length > 0 && (
                      <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] text-[#9EA6B5]">
                        {d.item.media.length} media
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 text-sm text-[#F1F3F5]">
                    {d.renderedText || d.item?.text || '(tanpa teks)'}
                  </p>
                  {d.lastError && (
                    <p className="flex items-center gap-1.5 text-xs text-[#F98383]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {d.lastError}
                    </p>
                  )}
                </div>

                <div
                  className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums text-[#9EA6B5]"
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
