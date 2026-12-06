import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  GitBranch,
  ListChecks,
  Moon,
  Radio,
  Send,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type {
  DeliveryRecord,
  DeliveryStatus,
  DestinationRecord,
  OverviewResponse,
  RelayMode,
  RouteRecord,
  SourceRecord,
} from '../../src/shared/types';
import { api } from './api';
import { RelayHubLogo } from './components/RelayHubLogo';
import { PlatformIcon } from './components/PlatformIcon';
import { OverviewTab } from './components/OverviewTab';
import { SourcesTab } from './components/SourcesTab';
import { DestinationsTab } from './components/DestinationsTab';
import { RoutesTab } from './components/RoutesTab';
import { QueueTab, SettingsTab } from './components/QueueAndSettings';
import { QrModal } from './components/QrModal';

export type TabKey = 'overview' | 'sources' | 'destinations' | 'routes' | 'queue' | 'settings';
type ThemeMode = 'dark' | 'light';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof Activity }> = [
  { key: 'overview', label: 'Overview', icon: Activity },
  { key: 'sources', label: 'Sources', icon: Radio },
  { key: 'destinations', label: 'Destinations', icon: Send },
  { key: 'routes', label: 'Routes', icon: GitBranch },
  { key: 'queue', label: 'Queue', icon: ListChecks },
  { key: 'settings', label: 'Settings', icon: Settings },
];

const MODE_LABEL: Record<RelayMode, string> = {
  autopilot: 'Autopilot',
  review: 'Kurasi',
  paused: 'Standby',
};

export function App() {
  const [tab, setTab] = useState<TabKey>('overview');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window === 'undefined') return 'dark';
    return window.localStorage.getItem('relayhub-theme') === 'light' ? 'light' : 'dark';
  });
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [destinations, setDestinations] = useState<DestinationRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [queueFilter, setQueueFilter] = useState<DeliveryStatus | ''>('');
  const [loading, setLoading] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.add('light');
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }
    window.localStorage.setItem('relayhub-theme', theme);
  }, [theme]);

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
  const relayMode: RelayMode = overview?.relayMode ?? 'autopilot';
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
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--fg-primary)] lg:flex">
      {/* Minimal Seamless Left Rail */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-56 lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--border-hairline)] lg:bg-[var(--bg-canvas)]">
        <div className="flex h-14 items-center border-b border-[var(--border-hairline)] px-5">
          <RelayHubLogo size={22} />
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
                    ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" strokeWidth={1.7} />
                  <span>{label}</span>
                </span>
                {badge && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      badge.danger ? 'text-[var(--signal-err)]' : 'text-[var(--fg-secondary)]'
                    }`}
                  >
                    {badge.text}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] px-4 py-3">
          <span className="truncate font-mono text-[11px] text-[var(--fg-secondary)]">
            Relayhub mocasus
          </span>
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="btn-ghost !min-h-7 !px-1.5"
            aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
            title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Unified Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 backdrop-blur-xs">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-8">
            <div className="flex items-center gap-3">
              <span className="lg:hidden">
                <RelayHubLogo size={20} />
              </span>
              <span className="hidden text-sm font-medium text-[var(--fg-primary)] lg:inline">
                {activeNav.label}
              </span>
              {relayMode !== 'autopilot' && (
                <button
                  type="button"
                  onClick={() => setTab('overview')}
                  className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                >
                  Mode: {MODE_LABEL[relayMode]}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => (waConnected ? setTab('settings') : setQrOpen(true))}
                className="inline-flex min-h-8 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
                title={wa?.detail || 'Status koneksi WhatsApp'}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    waConnected
                      ? 'live-dot bg-[var(--signal-live)]'
                      : wa?.status === 'ERROR'
                        ? 'bg-[var(--signal-err)]'
                        : 'bg-[var(--fg-secondary)]'
                  }`}
                />
                <PlatformIcon platform="whatsapp-channel" size={13} branded />
                <span className="font-mono text-[11px]">
                  {waConnected && wa?.phone ? `+${wa.phone}` : wa?.status ?? '...'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('settings')}
                className="inline-flex min-h-8 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
                title={xConfigured ? 'Cookie X aktif' : 'Guest Mode — klik untuk tempel Cookie X'}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    xConfigured ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                  }`}
                />
                <PlatformIcon platform="x" size={12} />
                <span className="font-mono text-[11px]">{xConfigured ? 'Cookie' : 'Guest'}</span>
              </button>

              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                className="btn-ghost !min-h-8 !px-2 lg:hidden"
                aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Mobile Tab Bar */}
          <nav
            aria-label="Navigasi mobile"
            className="flex gap-1 overflow-x-auto border-t border-[var(--border-hairline)] px-3 py-2 lg:hidden"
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
                    active
                      ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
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
              style={{
                borderColor: notice.isError ? 'var(--signal-err-border)' : 'var(--signal-live-border)',
                backgroundColor: notice.isError ? 'var(--signal-err-bg)' : 'var(--signal-live-bg)',
                color: notice.isError ? 'var(--signal-err)' : 'var(--signal-live)',
              }}
              className="animate-toast mb-7 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
            >
              <p className="leading-relaxed">{notice.text}</p>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="shrink-0 rounded p-1 hover:bg-[var(--bg-active)]"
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
                destinations={destinations}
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
