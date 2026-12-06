import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  GitBranch,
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
    evtSource.onmessage = () => {
      void loadAll();
    };
    return () => evtSource.close();
  }, [loadAll]);

  const wa = overview?.whatsapp;
  const waConnected = wa?.status === 'CONNECTED';
  const waDotColor = waConnected
    ? 'bg-[#15803D]'
    : wa?.status === 'ERROR'
      ? 'bg-[#B91C1C]'
      : 'bg-[#B45309]';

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
    <div className="min-h-dvh bg-[#F7F5F0] text-[#161614] lg:flex">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-[#DCD7CA] lg:bg-[#EFECE5]">
        <div className="border-b border-[#DCD7CA] px-5 py-5">
          <div className="flex items-center justify-between">
            <h1 className="text-base font-bold tracking-tight text-[#161614]">RelayHub</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD7CA] bg-[#F7F5F0] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#525048]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" aria-hidden="true" />
              Live
            </span>
          </div>
          <p className="mt-1 text-xs text-[#525048]">Multi-Platform Auto-Post Control</p>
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
                className={`flex min-h-10 w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-white text-[#161614] shadow-[0_1px_2px_rgba(22,22,20,0.08),inset_0_1px_0_#FFFFFF] ring-1 ring-[#DCD7CA]'
                    : 'text-[#525048] hover:bg-[#E8E4DA]/70 hover:text-[#161614]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-[#15803D]' : 'text-[#525048]'}`}
                    strokeWidth={1.8}
                  />
                  <span>{label}</span>
                </span>
                {badge && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                      badge.tone === 'danger'
                        ? 'bg-[#FEE2E2] text-[#991B1B]'
                        : badge.tone === 'warn'
                          ? 'bg-[#FEF3C7] text-[#92400E]'
                          : 'bg-[#E8E4DA] text-[#525048]'
                    }`}
                  >
                    {badge.text}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Anchored WhatsApp Session Telemetry Card */}
        <div className="border-t border-[#DCD7CA] p-3.5">
          <div className="panel-surface p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-semibold text-[#161614]">
                <span className={`h-2 w-2 rounded-full ${waDotColor}`} aria-hidden="true" />
                WhatsApp
              </span>
              <span className="rounded bg-[#E8E4DA] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[#525048]">
                {wa?.driver ?? 'baileys'}
              </span>
            </div>
            <p className="mt-1.5 truncate text-xs text-[#525048]">
              {waConnected && wa?.phone ? `+${wa.phone}` : wa?.status ?? 'Memuat...'}
            </p>
            <button
              type="button"
              onClick={() => (waConnected ? setTab('overview') : setQrOpen(true))}
              className={`mt-3 w-full !min-h-8 !text-xs ${waConnected ? 'btn-secondary' : 'btn-primary'}`}
            >
              {waConnected ? (
                'Kelola Sesi'
              ) : (
                <>
                  <QrCode className="h-3.5 w-3.5" />
                  Scan QR
                </>
              )}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile & Tablet Header */}
        <header className="sticky top-0 z-30 border-b border-[#DCD7CA] bg-[#EFECE5]/95 backdrop-blur-xs lg:hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <h1 className="text-base font-bold tracking-tight text-[#161614]">RelayHub</h1>
              <p className="text-[11px] text-[#525048]">Auto-Post Control Room</p>
            </div>

            {wa && (
              <button
                type="button"
                onClick={() => (waConnected ? setTab('settings') : setQrOpen(true))}
                className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[#DCD7CA] bg-white px-3 text-xs font-medium text-[#161614]"
              >
                <span className={`h-2 w-2 rounded-full ${waDotColor}`} />
                <span className="font-mono text-[11px]">{wa.status}</span>
              </button>
            )}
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
                  className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white text-[#161614] shadow-xs ring-1 ring-[#DCD7CA]'
                      : 'text-[#525048] hover:text-[#161614]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {notice && (
            <div
              role="status"
              className={`mb-6 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
                notice.isError
                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  : 'border-[#BBF7D0] bg-[#DCFCE7] text-[#166534]'
              }`}
            >
              <p className="leading-relaxed">{notice.text}</p>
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
              onNotify={notify}
            />
          )}

          {tab === 'sources' && (
            <SourcesTab sources={sources} onReload={() => void loadAll()} onNotify={notify} />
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
          notify('WhatsApp berhasil terhubung sebagai Relayhub mocasus.');
          void loadAll();
        }}
      />
    </div>
  );
}
