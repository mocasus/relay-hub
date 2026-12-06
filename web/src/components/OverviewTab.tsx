import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  LogOut,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import type { DeliveryStatus, OverviewResponse, WhatsAppDriver } from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';

interface OverviewTabProps {
  overview: OverviewResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenQr: () => void;
  onNavigate: (tab: 'sources' | 'destinations' | 'routes' | 'queue' | 'settings') => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function StatusBadge({ status }: { status: DeliveryStatus }) {
  const styles: Record<DeliveryStatus, string> = {
    DELIVERED: 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]',
    PENDING: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
    SENDING: 'bg-[#E0F2FE] text-[#075985] border-[#BAE6FD]',
    DRAFT: 'bg-[#E8E4DA] text-[#525048] border-[#DCD7CA]',
    FAILED: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
    SKIPPED: 'bg-[#F3F2EE] text-[#525048] border-[#DCD7CA]',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${styles[status]}`}
    >
      {status}
    </span>
  );
}

export function OverviewTab({
  overview,
  loading,
  onRefresh,
  onOpenQr,
  onNavigate,
  onNotify,
}: OverviewTabProps) {
  const [busyAction, setBusyAction] = useState(false);

  if (!overview) {
    return (
      <div className="panel-surface px-6 py-14 text-center text-sm text-[#525048]">
        {loading ? 'Memuat status sistem...' : 'Belum ada data overview.'}
      </div>
    );
  }

  const wa = overview.whatsapp;
  const isConnected = wa.status === 'CONNECTED';
  const needsSetup =
    !isConnected ||
    overview.counts.sources === 0 ||
    overview.counts.destinations === 0 ||
    overview.counts.routes === 0;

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
      ? 'Putuskan dan hapus sesi WhatsApp? Kamu perlu scan QR lagi (perangkat akan tersimpan sebagai "Relayhub mocasus").'
      : 'Putuskan sementara sesi WhatsApp?';
    if (!window.confirm(promptText)) return;
    setBusyAction(true);
    try {
      await api.disconnectWhatsApp(wipeAuth);
      onNotify(wipeAuth ? 'Sesi WhatsApp dihapus. Klik Scan QR untuk menautkan ulang.' : 'Sesi WhatsApp diputus.');
      onRefresh();
      if (wipeAuth) onOpenQr();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  const checklist = [
    {
      done: isConnected,
      label: 'Tautkan WhatsApp (perangkat "Relayhub mocasus")',
      cta: isConnected ? 'Terhubung' : 'Scan QR',
      action: () => (isConnected ? onNavigate('settings') : onOpenQr()),
    },
    {
      done: overview.counts.sources > 0,
      label: `Tambah sumber akun X atau RSS (${overview.counts.sources})`,
      cta: 'Sources',
      action: () => onNavigate('sources'),
    },
    {
      done: overview.counts.destinations > 0,
      label: `Tambah Saluran WA / Telegram / Discord (${overview.counts.destinations})`,
      cta: 'Destinations',
      action: () => onNavigate('destinations'),
    },
    {
      done: overview.counts.routes > 0,
      label: `Hubungkan Route Auto-Post (${overview.counts.routes})`,
      cta: 'Routes',
      action: () => onNavigate('routes'),
    },
  ];

  return (
    <div className="space-y-7">
      {/* Page Heading */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#525048]">
            Control Room
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#161614]">Overview</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="segmented-track" role="group" aria-label="Pilih driver WhatsApp">
            <button
              type="button"
              disabled={busyAction}
              data-active={wa.driver === 'baileys'}
              onClick={() => void handleSwitchDriver('baileys')}
              className="segmented-item"
            >
              Baileys Lokal
            </button>
            <button
              type="button"
              disabled={busyAction}
              data-active={wa.driver === 'waha'}
              onClick={() => void handleSwitchDriver('waha')}
              className="segmented-item"
            >
              WAHA Docker
            </button>
          </div>

          <button type="button" onClick={onRefresh} className="btn-secondary !min-h-9 !text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'spin-safe' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {/* Primary Focal Operational Strip: WhatsApp Session */}
      <section className="panel-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <span
              className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                isConnected ? 'bg-[#15803D]' : wa.status === 'ERROR' ? 'bg-[#B91C1C]' : 'bg-[#B45309]'
              }`}
              aria-hidden="true"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold tracking-tight text-[#161614]">
                  Sesi WhatsApp
                </h3>
                <span className="rounded-md border border-[#DCD7CA] bg-[#F7F5F0] px-2 py-0.5 font-mono text-[11px] font-medium text-[#525048]">
                  {wa.status}
                </span>
                <span className="rounded-md bg-[#E8E4DA] px-2 py-0.5 font-mono text-[11px] text-[#525048]">
                  Device: Relayhub mocasus
                </span>
              </div>
              <p className="mt-1.5 text-sm text-[#525048]">
                {wa.phone ? (
                  <>
                    Nomor aktif <span className="font-mono font-medium text-[#161614]">+{wa.phone}</span> —{' '}
                  </>
                ) : null}
                {wa.detail || 'Siap menerima perintah publikasi.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isConnected ? (
              <button type="button" onClick={onOpenQr} className="btn-primary">
                <QrCode className="h-4 w-4" />
                Hubungkan / Scan QR
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleDisconnect(true)}
                  className="btn-secondary !text-xs"
                  title="Hapus sesi dan scan QR ulang"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  Tautkan Ulang
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleDisconnect(false)}
                  className="btn-danger !text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Putuskan
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Shared-Hairline KPI Matrix */}
      <section aria-label="Ringkasan operasional">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#DCD7CA] bg-[#DCD7CA] sm:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="bg-white p-4 text-left transition-colors hover:bg-[#FAF9F5]"
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#525048]">Terkirim (24j)</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#161614]">
              {overview.counts.delivered24h}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('sources')}
            className="bg-white p-4 text-left transition-colors hover:bg-[#FAF9F5]"
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#525048]">Sumber Aktif</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#161614]">
              {overview.counts.activeSources}
              <span className="text-sm font-normal text-[#525048]">/{overview.counts.sources}</span>
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('routes')}
            className="bg-white p-4 text-left transition-colors hover:bg-[#FAF9F5]"
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#525048]">Route Aktif</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#161614]">
              {overview.counts.routes}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="bg-white p-4 text-left transition-colors hover:bg-[#FAF9F5]"
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#525048]">Antrean / Gagal</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#161614]">
              {overview.counts.pending + overview.counts.drafts}
              <span className="mx-1 text-sm font-normal text-[#525048]">/</span>
              <span className={overview.counts.failed > 0 ? 'text-[#B91C1C]' : 'text-[#525048]'}>
                {overview.counts.failed}
              </span>
            </p>
          </button>
        </div>
      </section>

      {/* Setup Checklist */}
      {needsSetup && (
        <section className="rounded-xl border border-[#DCD7CA] bg-[#EFECE5]/65 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#161614]">Checklist Konfigurasi Awal</h3>
            <span className="font-mono text-xs tabular-nums text-[#525048]">
              {checklist.filter((c) => c.done).length}/{checklist.length} selesai
            </span>
          </div>
          <ol className="mt-3 grid gap-2.5 text-sm sm:grid-cols-2">
            {checklist.map((step, idx) => (
              <li
                key={step.label}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#DCD7CA] bg-white px-3.5 py-2.5"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold ${
                      step.done
                        ? 'bg-[#DCFCE7] text-[#15803D]'
                        : 'bg-[#E8E4DA] text-[#525048]'
                    }`}
                  >
                    {step.done ? <Check className="h-3 w-3" /> : idx + 1}
                  </span>
                  <span className={`truncate text-xs sm:text-sm ${step.done ? 'text-[#525048] line-through' : 'text-[#161614]'}`}>
                    {step.label}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={step.action}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline"
                >
                  {step.cta}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Recent Deliveries Feed */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#161614]">Aktivitas Pengiriman Terbaru</h3>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="text-xs font-medium text-[#525048] hover:text-[#161614] hover:underline"
          >
            Buka semua antrean
          </button>
        </div>

        {overview.recentDeliveries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DCD7CA] bg-white px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#161614]">Belum ada postingan yang diproses</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#525048]">
              Begitu sumber X atau RSS menerbitkan postingan baru, status pengiriman ke saluran kamu akan tampil secara real-time di sini.
            </p>
          </div>
        ) : (
          <div className="panel-surface divide-y divide-[#DCD7CA] overflow-hidden">
            {overview.recentDeliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-[#FAF9F5] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#525048]">
                    <StatusBadge status={d.status} />
                    <span className="font-semibold text-[#161614]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="font-semibold text-[#161614]">{d.destinationName || 'Destination'}</span>
                    {d.item && d.item.media.length > 0 && (
                      <span className="rounded bg-[#E8E4DA] px-1.5 py-0.5 font-mono text-[11px] text-[#525048]">
                        {d.item.media.length} media
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 text-sm text-[#161614]">
                    {d.renderedText || d.item?.text || '(tanpa teks)'}
                  </p>
                  {d.lastError && (
                    <p className="flex items-center gap-1.5 text-xs text-[#B91C1C]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {d.lastError}
                    </p>
                  )}
                </div>

                <div
                  className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums text-[#525048]"
                  title={formatTime(d.updatedAt)}
                >
                  {d.status === 'DELIVERED' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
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
