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

type TabKey = 'overview' | 'sources' | 'destinations' | 'routes' | 'queue' | 'settings';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof Activity }> = [
  { key: 'overview', label: 'Overview', icon: Activity },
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
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setNotice({ text, isError });
  }, []);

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

  return (
    <div className="min-h-dvh bg-[#F6F5F1] text-[#171715]">
      <header className="sticky top-0 z-30 border-b border-[#DDD9CE] bg-[#F6F5F1]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-baseline gap-2.5">
              <h1 className="text-lg font-bold tracking-tight text-[#171715]">RelayHub</h1>
              <span className="hidden text-xs text-[#57554E] sm:inline">
                Multi-Platform Auto-Post Hub
              </span>
            </div>

            {overview && (
              <button
                type="button"
                onClick={() => (overview.whatsapp.status === 'CONNECTED' ? setTab('settings') : setQrOpen(true))}
                className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[#DDD9CE] bg-white px-3 text-xs font-medium text-[#171715] hover:bg-[#ECEAE3]"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    overview.whatsapp.status === 'CONNECTED'
                      ? 'bg-[#15803D]'
                      : overview.whatsapp.status === 'ERROR'
                        ? 'bg-[#B91C1C]'
                        : 'bg-[#B45309]'
                  }`}
                />
                <span>
                  WA {overview.whatsapp.driver.toUpperCase()}: {overview.whatsapp.status}
                </span>
              </button>
            )}
          </div>

          <nav aria-label="Navigasi utama" className="-mb-3.5 flex gap-1 overflow-x-auto pb-0">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'border-[#15803D] text-[#171715]'
                      : 'border-transparent text-[#57554E] hover:text-[#171715]'
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {notice && (
          <div
            role="status"
            className={`mb-6 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
              notice.isError
                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                : 'border-[#BBF7D0] bg-[#DCFCE7] text-[#166534]'
            }`}
          >
            <p>{notice.text}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="shrink-0 rounded p-1 hover:bg-black/5"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {tab === 'overview' && (
          <OverviewTab
            overview={overview}
            loading={loading}
            onRefresh={() => void loadAll()}
            onOpenQr={() => setQrOpen(true)}
            onNavigate={(target) => setTab(target)}
          />
        )}

        {tab === 'sources' && (
          <SourcesTab sources={sources} onReload={() => void loadAll()} onNotify={notify} />
        )}

        {tab === 'destinations' && (
          <DestinationsTab destinations={destinations} onReload={() => void loadAll()} onNotify={notify} />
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

        {tab === 'settings' && <SettingsTab onSaved={() => void loadAll()} onNotify={notify} />}
      </main>

      <QrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onConnected={() => {
          notify('WhatsApp berhasil terhubung.');
          void loadAll();
        }}
      />
    </div>
  );
}
