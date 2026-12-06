import { CheckCircle2, Clock, AlertTriangle, QrCode, RefreshCw, ArrowRight } from 'lucide-react';
import type { DeliveryStatus, OverviewResponse } from '../../../src/shared/types';
import { formatTime } from '../api';

interface OverviewTabProps {
  overview: OverviewResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenQr: () => void;
  onNavigate: (tab: 'sources' | 'destinations' | 'routes' | 'queue' | 'settings') => void;
}

export function StatusBadge({ status }: { status: DeliveryStatus }) {
  const styles: Record<DeliveryStatus, string> = {
    DELIVERED: 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]',
    PENDING: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
    SENDING: 'bg-[#E0F2FE] text-[#075985] border-[#BAE6FD]',
    DRAFT: 'bg-[#ECEAE3] text-[#57554E] border-[#DDD9CE]',
    FAILED: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
    SKIPPED: 'bg-[#F3F2EE] text-[#57554E] border-[#DDD9CE]',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-xs font-medium ${styles[status]}`}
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
}: OverviewTabProps) {
  if (!overview) {
    return (
      <div className="py-12 text-center text-sm text-[#57554E]">
        {loading ? 'Memuat status sistem...' : 'Belum ada data overview.'}
      </div>
    );
  }

  const wa = overview.whatsapp;
  const isConnected = wa.status === 'CONNECTED';
  const needsSetup = overview.counts.sources === 0 || overview.counts.destinations === 0 || overview.counts.routes === 0;

  return (
    <div className="space-y-8">
      {/* Primary Focal Operational Strip: WhatsApp Connection */}
      <section className="rounded-xl border border-[#DDD9CE] bg-white p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                isConnected ? 'bg-[#15803D]' : wa.status === 'ERROR' ? 'bg-[#B91C1C]' : 'bg-[#B45309]'
              }`}
              aria-hidden="true"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-[#171715]">
                  WhatsApp Session ({wa.driver.toUpperCase()})
                </h2>
                <span className="rounded border border-[#DDD9CE] bg-[#F6F5F1] px-2 py-0.5 font-mono text-xs text-[#57554E]">
                  {wa.status}
                </span>
              </div>
              <p className="mt-1 text-sm text-[#57554E]">
                {wa.phone ? `Nomor aktif: +${wa.phone} — ` : ''}
                {wa.detail || 'Siap menerima perintah kirim.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isConnected && (
              <button type="button" onClick={onOpenQr} className="btn-primary">
                <QrCode className="h-4 w-4" />
                Hubungkan / Scan QR
              </button>
            )}
            <button type="button" onClick={onRefresh} className="btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'spin-safe' : ''}`} />
              Segarkan
            </button>
          </div>
        </div>
      </section>

      {/* Hairline KPI Strip */}
      <section aria-label="Ringkasan operasional">
        <div className="grid grid-cols-2 divide-y divide-[#DDD9CE] rounded-xl border border-[#DDD9CE] bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="p-4">
            <p className="text-xs font-medium text-[#57554E]">Terkirim (24 Jam)</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#171715]">
              {overview.counts.delivered24h}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs font-medium text-[#57554E]">Akun Dipantau</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#171715]">
              {overview.counts.activeSources}
              <span className="text-sm font-normal text-[#57554E]">/{overview.counts.sources}</span>
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs font-medium text-[#57554E]">Route Aktif</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#171715]">
              {overview.counts.routes}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs font-medium text-[#57554E]">Antrean / Gagal</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#171715]">
              {overview.counts.pending}
              <span className="mx-1 text-sm font-normal text-[#57554E]">/</span>
              <span className={overview.counts.failed > 0 ? 'text-[#B91C1C]' : 'text-[#57554E]'}>
                {overview.counts.failed}
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* First-Time Setup Guide */}
      {needsSetup && (
        <section className="rounded-xl border border-[#DDD9CE] bg-[#ECEAE3]/60 p-5">
          <h3 className="text-sm font-semibold text-[#171715]">Mulai Cepat (4 Langkah)</h3>
          <ol className="mt-3 grid gap-2.5 text-sm sm:grid-cols-2">
            <li className="flex items-center justify-between rounded-lg border border-[#DDD9CE] bg-white px-3.5 py-2.5">
              <span>1. Atur cookie X & driver WA</span>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] underline"
              >
                Settings <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </li>
            <li className="flex items-center justify-between rounded-lg border border-[#DDD9CE] bg-white px-3.5 py-2.5">
              <span>2. Tambah akun X target ({overview.counts.sources})</span>
              <button
                type="button"
                onClick={() => onNavigate('sources')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] underline"
              >
                Sources <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </li>
            <li className="flex items-center justify-between rounded-lg border border-[#DDD9CE] bg-white px-3.5 py-2.5">
              <span>3. Tambah Saluran WA tujuan ({overview.counts.destinations})</span>
              <button
                type="button"
                onClick={() => onNavigate('destinations')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] underline"
              >
                Destinations <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </li>
            <li className="flex items-center justify-between rounded-lg border border-[#DDD9CE] bg-white px-3.5 py-2.5">
              <span>4. Hubungkan Route Auto-Post ({overview.counts.routes})</span>
              <button
                type="button"
                onClick={() => onNavigate('routes')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] underline"
              >
                Routes <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </li>
          </ol>
        </section>
      )}

      {/* Recent Deliveries Feed */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#171715]">Aktivitas Pengiriman Terbaru</h3>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="text-xs font-medium text-[#57554E] underline hover:text-[#171715]"
          >
            Lihat semua antrean
          </button>
        </div>

        {overview.recentDeliveries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DDD9CE] bg-white px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#171715]">Belum ada postingan yang diproses</p>
            <p className="mt-1 text-xs text-[#57554E]">
              Begitu akun X yang kamu pantau mengunggah postingan baru, status pengirimannya muncul di sini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#DDD9CE] overflow-hidden rounded-xl border border-[#DDD9CE] bg-white">
            {overview.recentDeliveries.map((d) => (
              <div key={d.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#57554E]">
                    <StatusBadge status={d.status} />
                    <span className="font-medium text-[#171715]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="font-medium text-[#171715]">{d.destinationName || 'Destination'}</span>
                    {d.item && d.item.media.length > 0 && (
                      <span className="rounded bg-[#ECEAE3] px-1.5 py-0.5 font-mono text-[11px] text-[#57554E]">
                        {d.item.media.length} media
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 text-sm text-[#171715]">
                    {d.renderedText || d.item?.text || '(tanpa teks)'}
                  </p>
                  {d.lastError && (
                    <p className="flex items-center gap-1.5 text-xs text-[#B91C1C]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {d.lastError}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums text-[#57554E]">
                  {d.status === 'DELIVERED' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )}
                  {formatTime(d.updatedAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
