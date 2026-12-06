import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  GitBranch,
  KeyRound,
  ListChecks,
  QrCode,
  Radio,
  Send,
  Settings,
  X,
} from 'lucide-react';
import type {
  DeliveryRecord,
  DeliveryStatus,
  DestinationRecord,
  OverviewResponse,
  RouteRecord,
  SourceRecord,
} from '../../src/shared/types';
import { api } from './api';
import { OverviewTab } from './components/OverviewTab';
import { SourcesTab } from './components/SourcesTab';
import { DestinationsTab } from './components/DestinationsTab';
import { RoutesTab } from './components/RoutesTab';
import { QueueTab, SettingsTab } from './components/QueueAndSettings';
import { QrModal } from './components/QrModal';

export type TabKey = 'overview' | 'sources' | 'destinations' | 'routes' | 'queue' | 'settings';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof Activity }> = [
  { key: 'overview', label: 'Switchboard', icon: Activity },
  { key: 'sources', label: 'Sources', icon: Radio },
  { key: 'destinations', label: 'Destinations', icon: Send },
  { key: 'routes', label: 'Routes', icon: GitBranch },
  { key: 'queue', label: 'Queue & Logs', icon: ListChecks },
  { key: 'settings', label: 'Settings', icon: Settings },
];

export function App() {
  const [tab, setTab] = useState<TabKey>('overview');
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [destinations, setDestinations] = useState<DestinationRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [queueFilter, setQueueFilter] = useState<DeliveryStatus | ''>('');
  const [loading, setLoading] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setNotice({ text, isError });
  }, []);

  useEffect(() => {
    if (!notice || notice.isError) return;
    const timer = setTimeout(() => setNotice(null), 5500);
    return () => clearTimeout(timer);
  }, [notice]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, src, dst, rts, dlv] = await Promise.all([
        api.getOverview(),
        api.listSources(),
        api.listDestinations(),
        api.listRoutes(),
        api.listDeliveries(queueFilter || undefined),
      ]);
      setOverview(ov);
      setSources(src.sources);
      setDestinations(dst.destinations);
      setRoutes(rts.routes);
      setDeliveries(dlv.deliveries);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [queueFilter, notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const evtSource = new EventSource('/api/events');
    evtSource.onopen = () => setSseConnected(true);
    evtSource.onerror = () => setSseConnected(false);
    evtSource.onmessage = () => {
      setSseConnected(true);
      void loadAll();
    };
    return () => {
      evtSource.close();
      setSseConnected(false);
    };
  }, [loadAll]);

  const wa = overview?.whatsapp;
  const waConnected = wa?.status === 'CONNECTED';
  const waDotColor = waConnected
    ? 'bg-[#34D399]'
    : wa?.status === 'ERROR'
      ? 'bg-[#F98383]'
      : 'bg-[#E5A93C]';

  const xConfigured = Boolean(overview?.xAuth?.configured);

  function getBadge(key: TabKey): { text: string; tone?: 'neutral' | 'warn' | 'danger' } | null {
    if (!overview) return null;
    if (key === 'sources' && overview.counts.sources > 0) {
      return { text: String(overview.counts.sources), tone: 'neutral' };
    }
    if (key === 'destinations' && overview.counts.destinations > 0) {
      return { text: String(overview.counts.destinations), tone: 'neutral' };
    }
    if (key === 'routes' && overview.counts.routes > 0) {
      return { text: String(overview.counts.routes), tone: 'neutral' };
    }
    if (key === 'queue') {
      if (overview.counts.failed > 0) {
        return { text: String(overview.counts.failed), tone: 'danger' };
      }
      const attention = overview.counts.pending + overview.counts.drafts;
      if (attention > 0) {
        return { text: String(attention), tone: 'warn' };
      }
    }
    return null;
  }

  return (
    <div className="min-h-dvh bg-[#0E1116] text-[#F1F3F5] lg:flex">
      {/* Desktop Console Rail */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-white/[0.09] lg:bg-[#12161D]">
        <div className="border-b border-white/[0.09] px-5 py-5">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-lg font-bold tracking-[-0.03em] text-[#F1F3F5]">
              RelayHub
            </h1>
            <span
              className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#0E1116] px-2 py-0.5 font-mono text-[11px] text-[#9EA6B5]"
              title={sseConnected ? 'Event stream terhubung' : 'Menyambungkan ulang event stream'}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${sseConnected ? 'bg-[#34D399]' : 'bg-[#E5A93C]'}`}
                aria-hidden="true"
              />
              {sseConnected ? 'sync' : 'wait'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#9EA6B5]">Broadcast relay switchboard</p>
        </div>

        <nav aria-label="Navigasi utama" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            const badge = getBadge(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-10 w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#1D232E] text-[#F1F3F5] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-[#9EA6B5] hover:bg-white/[0.04] hover:text-[#F1F3F5]'
                }`}
              >
                {active && (
                  <span
                    className="absolute inset-y-2 left-0 w-0.5 rounded-r bg-[#E5A93C]"
                    aria-hidden="true"
                  />
                )}
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-[#E5A93C]' : 'text-[#9EA6B5]'}`}
                    strokeWidth={1.8}
                  />
                  <span>{label}</span>
                </span>
                {badge && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                      badge.tone === 'danger'
                        ? 'bg-[#F98383]/15 text-[#F98383]'
                        : badge.tone === 'warn'
                          ? 'bg-[#E5A93C]/15 text-[#E5A93C]'
                          : 'bg-white/[0.07] text-[#9EA6B5]'
                    }`}
                  >
                    {badge.text}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Dual Transport Rack: WhatsApp + X Session */}
        <div className="space-y-2 border-t border-white/[0.09] p-3.5">
          <div className="rounded-lg border border-white/[0.08] bg-[#161B23] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-semibold text-[#F1F3F5]">
                <span className={`h-2 w-2 rounded-full ${waDotColor}`} aria-hidden="true" />
                WhatsApp
              </span>
              <span className="rounded bg-[#0E1116] px-1.5 py-0.5 font-mono text-[10px] text-[#9EA6B5]">
                {wa?.driver ?? 'baileys'}
              </span>
            </div>
            <p className="mt-1 truncate font-mono text-xs text-[#9EA6B5]">
              {waConnected && wa?.phone ? `+${wa.phone}` : wa?.status ?? 'Memuat...'}
            </p>
            {!waConnected && (
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="btn-primary mt-2.5 w-full !min-h-8 !text-xs"
              >
                <QrCode className="h-3.5 w-3.5" />
                Hubungkan QR
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setTab('settings')}
            className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-[#161B23] px-3 py-2.5 text-left transition-colors hover:border-white/20"
          >
            <span className="flex items-center gap-2 text-xs font-medium text-[#F1F3F5]">
              <KeyRound className={`h-3.5 w-3.5 ${xConfigured ? 'text-[#34D399]' : 'text-[#E5A93C]'}`} />
              Cookie X
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                xConfigured
                  ? 'bg-[#34D399]/15 text-[#34D399]'
                  : 'bg-[#E5A93C]/15 text-[#E5A93C]'
              }`}
            >
              {xConfigured ? 'Aktif' : 'Pasang'}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header */}
        <header className="sticky top-0 z-30 border-b border-white/[0.09] bg-[#12161D]/95 backdrop-blur-xs lg:hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <h1 className="font-display text-base font-bold tracking-[-0.02em] text-[#F1F3F5]">
              RelayHub
            </h1>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab('settings')}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#161B23] px-2.5 font-mono text-[11px] text-[#9EA6B5]"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${xConfigured ? 'bg-[#34D399]' : 'bg-[#E5A93C]'}`} />
                X
              </button>
              {wa && (
                <button
                  type="button"
                  onClick={() => (waConnected ? setTab('overview') : setQrOpen(true))}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#161B23] px-2.5 font-mono text-[11px] text-[#F1F3F5]"
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${waDotColor}`} />
                  WA {waConnected ? 'ON' : wa.status}
                </button>
              )}
            </div>
          </div>

          <nav aria-label="Navigasi mobile" className="flex gap-1 overflow-x-auto px-3 pb-2.5">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#1D232E] text-[#F1F3F5] ring-1 ring-white/10'
                      : 'text-[#9EA6B5] hover:text-[#F1F3F5]'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#E5A93C]' : ''}`} strokeWidth={1.8} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
          {notice && (
            <div
              role="status"
              className={`mb-6 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
                notice.isError
                  ? 'border-[#F98383]/30 bg-[#F98383]/10 text-[#F98383]'
                  : 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
              }`}
            >
              <p className="leading-relaxed">{notice.text}</p>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="shrink-0 rounded p-1 hover:bg-white/10"
                aria-label="Tutup notifikasi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {tab === 'overview' && (
            <OverviewTab
              overview={overview}
              sources={sources}
              destinations={destinations}
              routes={routes}
              loading={loading}
              onRefresh={() => void loadAll()}
              onOpenQr={() => setQrOpen(true)}
              onNavigate={(target) => setTab(target)}
              onNotify={notify}
            />
          )}

          {tab === 'sources' && (
            <SourcesTab
              sources={sources}
              xConfigured={xConfigured}
              onOpenSettings={() => setTab('settings')}
              onReload={() => void loadAll()}
              onNotify={notify}
            />
          )}

          {tab === 'destinations' && (
            <DestinationsTab
              destinations={destinations}
              whatsappStatus={wa ?? null}
              onOpenQr={() => setQrOpen(true)}
              onReload={() => void loadAll()}
              onNotify={notify}
            />
          )}

          {tab === 'routes' && (
            <RoutesTab
              routes={routes}
              sources={sources}
              destinations={destinations}
              onReload={() => void loadAll()}
              onNotify={notify}
            />
          )}

          {tab === 'queue' && (
            <QueueTab
              deliveries={deliveries}
              filterStatus={queueFilter}
              onFilterChange={setQueueFilter}
              onReload={() => void loadAll()}
              onNotify={notify}
            />
          )}

          {tab === 'settings' && (
            <SettingsTab
              whatsappStatus={wa ?? null}
              onOpenQr={() => setQrOpen(true)}
              onSaved={() => void loadAll()}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <QrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onConnected={() => {
          notify('WhatsApp terhubung sebagai Relayhub mocasus.');
          void loadAll();
        }}
      />
    </div>
  );
}
