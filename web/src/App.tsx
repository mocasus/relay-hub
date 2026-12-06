import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  GitBranch,
  ListChecks,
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
  { key: 'overview', label: 'Overview', icon: Activity },
  { key: 'sources', label: 'Sources', icon: Radio },
  { key: 'destinations', label: 'Destinations', icon: Send },
  { key: 'routes', label: 'Routes', icon: GitBranch },
  { key: 'queue', label: 'Queue', icon: ListChecks },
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
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setNotice({ text, isError });
  }, []);

  useEffect(() => {
    if (!notice || notice.isError) return;
    const timer = setTimeout(() => setNotice(null), 5000);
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
    evtSource.onmessage = () => {
      void loadAll();
    };
    return () => evtSource.close();
  }, [loadAll]);

  const wa = overview?.whatsapp;
  const waConnected = wa?.status === 'CONNECTED';
  const xConfigured = Boolean(overview?.xAuth?.configured);
  const activeNav = NAV_ITEMS.find((n) => n.key === tab) ?? NAV_ITEMS[0];

  function getCount(key: TabKey): { text: string; danger?: boolean } | null {
    if (!overview) return null;
    if (key === 'sources' && overview.counts.sources > 0) return { text: String(overview.counts.sources) };
    if (key === 'destinations' && overview.counts.destinations > 0) {
      return { text: String(overview.counts.destinations) };
    }
    if (key === 'routes' && overview.counts.routes > 0) return { text: String(overview.counts.routes) };
    if (key === 'queue') {
      if (overview.counts.failed > 0) return { text: String(overview.counts.failed), danger: true };
      const pending = overview.counts.pending + overview.counts.drafts;
      if (pending > 0) return { text: String(pending) };
    }
    return null;
  }

  return (
    <div className="min-h-dvh bg-[#09090B] text-[#FAFAFA] lg:flex">
      {/* Minimal Seamless Left Rail */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-56 lg:shrink-0 lg:flex-col lg:border-r lg:border-white/[0.08] lg:bg-[#09090B]">
        <div className="flex h-14 items-center gap-2.5 border-b border-white/[0.08] px-5">
          <span className="h-2 w-2 rounded-full bg-[#FAFAFA]" aria-hidden="true" />
          <span className="text-sm font-semibold tracking-[-0.02em] text-[#FAFAFA]">RelayHub</span>
        </div>

        <nav aria-label="Navigasi utama" className="flex-1 space-y-0.5 px-3 py-4">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            const badge = getCount(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-9 w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-white/[0.08] text-[#FAFAFA]'
                    : 'text-[#A1A1AA] hover:bg-white/[0.04] hover:text-[#FAFAFA]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" strokeWidth={1.7} />
                  <span>{label}</span>
                </span>
                {badge && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      badge.danger ? 'text-[#F87171]' : 'text-[#A1A1AA]'
                    }`}
                  >
                    {badge.text}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.08] px-5 py-3.5 font-mono text-[11px] text-[#A1A1AA]">
          Relayhub mocasus
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Unified Top Bar (Single source of live connection status — no duplicate cards) */}
        <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090B]/90 backdrop-blur-xs">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-8">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-[#FAFAFA] lg:hidden" aria-hidden="true" />
              <span className="text-sm font-semibold tracking-[-0.02em] text-[#FAFAFA] lg:hidden">
                RelayHub
              </span>
              <span className="hidden text-sm font-medium text-[#FAFAFA] lg:inline">
                {activeNav.label}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => (waConnected ? setTab('settings') : setQrOpen(true))}
                className="inline-flex min-h-8 items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.03] px-3 text-xs text-[#FAFAFA] transition-colors hover:border-white/[0.22] hover:bg-white/[0.06]"
                title={wa?.detail || 'Status koneksi WhatsApp'}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    waConnected
                      ? 'live-dot bg-[#34D399]'
                      : wa?.status === 'ERROR'
                        ? 'bg-[#F87171]'
                        : 'bg-[#A1A1AA]'
                  }`}
                />
                <span className="font-mono text-[11px]">
                  {waConnected && wa?.phone ? `WA +${wa.phone}` : `WA ${wa?.status ?? '...'}`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('settings')}
                className="inline-flex min-h-8 items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.03] px-3 text-xs text-[#FAFAFA] transition-colors hover:border-white/[0.22] hover:bg-white/[0.06]"
                title={xConfigured ? 'Cookie X aktif' : 'Guest Mode — klik untuk tempel Cookie X'}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    xConfigured ? 'bg-[#34D399]' : 'bg-[#A1A1AA]'
                  }`}
                />
                <span className="font-mono text-[11px]">{xConfigured ? 'X Cookie' : 'X Guest'}</span>
              </button>
            </div>
          </div>

          {/* Mobile Tab Bar */}
          <nav
            aria-label="Navigasi mobile"
            className="flex gap-1 overflow-x-auto border-t border-white/[0.06] px-3 py-2 lg:hidden"
          >
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    active ? 'bg-white/[0.1] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-8">
          {notice && (
            <div
              role="status"
              className={`animate-toast mb-7 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
                notice.isError
                  ? 'border-[#F87171]/30 bg-[#F87171]/[0.08] text-[#F87171]'
                  : 'border-[#34D399]/30 bg-[#34D399]/[0.08] text-[#34D399]'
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

          <div key={tab} className="animate-view">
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
          </div>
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
