import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  Eye,
  EyeOff,
  GitBranch,
  ListChecks,
  LogOut,
  Moon,
  PauseCircle,
  PenSquare,
  PlayCircle,
  Radio,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Star,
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
  WhatsAppAccountRecord,
  WorkspaceRecord,
} from '../../src/shared/types';
import { api, getActiveWorkspaceId, setActiveWorkspaceId } from './api';
import { applyModeFavicon } from './utils/modeFavicon';
import { RelayHubLogo } from './components/RelayHubLogo';
import { WorkspaceSwitcher } from './components/WorkspaceSwitcher';
import { PlatformIcon } from './components/PlatformIcon';
import { PrivacyValue } from './components/PrivacyValue';
import { RefreshButton } from './components/RefreshButton';
import { OverviewTab } from './components/OverviewTab';
import { LoginGate } from './components/LoginGate';
import { TabSkeleton } from './components/TabSkeleton';
import { TrakteerMark } from './components/trakteer-shared';

const ComposeTab = lazy(() =>
  import('./components/ComposeTab').then((m) => ({ default: m.ComposeTab }))
);
const SourcesTab = lazy(() =>
  import('./components/SourcesTab').then((m) => ({ default: m.SourcesTab }))
);
const DestinationsTab = lazy(() =>
  import('./components/DestinationsTab').then((m) => ({ default: m.DestinationsTab }))
);
const RoutesTab = lazy(() =>
  import('./components/RoutesTab').then((m) => ({ default: m.RoutesTab }))
);
const QueueTab = lazy(() =>
  import('./components/QueueTab').then((m) => ({ default: m.QueueTab }))
);
const AnalyticsTab = lazy(() =>
  import('./components/AnalyticsTab').then((m) => ({ default: m.AnalyticsTab }))
);
const SettingsTab = lazy(() =>
  import('./components/SettingsTab').then((m) => ({ default: m.SettingsTab }))
);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const QrModal = lazy(() =>
  import('./components/QrModal').then((m) => ({ default: m.QrModal }))
);
const TrakteerModal = lazy(() =>
  import('./components/TrakteerModal').then((m) => ({ default: m.TrakteerModal }))
);

export type TabKey =
  | 'overview'
  | 'compose'
  | 'sources'
  | 'destinations'
  | 'routes'
  | 'queue'
  | 'analytics'
  | 'settings';
export type ThemeMode = 'dark' | 'light';
export type DensityMode = 'comfortable' | 'compact';
export type AccentTheme = 'emerald' | 'blue' | 'amber' | 'violet' | 'mono';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof Activity }> = [
  { key: 'overview', label: 'Overview', icon: Activity },
  { key: 'compose', label: 'Compose', icon: PenSquare },
  { key: 'sources', label: 'Sources', icon: Radio },
  { key: 'destinations', label: 'Destinations', icon: Send },
  { key: 'routes', label: 'Routes', icon: GitBranch },
  { key: 'queue', label: 'Queue', icon: ListChecks },
  { key: 'analytics', label: 'Analytics', icon: BarChart3 },
  { key: 'settings', label: 'Settings', icon: Settings },
];

const ENGINE_MODES: Array<{
  key: RelayMode;
  label: string;
  shortTag: string;
  shortDesc: string;
  dotColor: string;
  icon: typeof PlayCircle;
}> = [
  {
    key: 'autopilot',
    label: 'Autopilot',
    shortTag: 'Auto',
    shortDesc: 'Terbit otomatis',
    dotColor: 'var(--signal-live)',
    icon: PlayCircle,
  },
  {
    key: 'review',
    label: 'Kurasi',
    shortTag: 'Draft',
    shortDesc: 'Masuk Draft dulu',
    dotColor: 'var(--signal-warn)',
    icon: ShieldCheck,
  },
  {
    key: 'paused',
    label: 'Standby',
    shortTag: 'Jeda',
    shortDesc: 'Polling dijeda',
    dotColor: 'var(--fg-secondary)',
    icon: PauseCircle,
  },
];

export function App() {
  const prefersReducedMotion = useReducedMotion();
  const [tab, setTab] = useState<TabKey>('overview');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window === 'undefined') return 'dark';
    return window.localStorage.getItem('relayhub-theme') === 'light' ? 'light' : 'dark';
  });
  const [privacyHidden, setPrivacyHidden] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('relayhub-privacy') === '1';
  });
  const [autoPrivacy, setAutoPrivacy] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('relayhub-auto-privacy') === '1';
  });
  const [density, setDensity] = useState<DensityMode>(() => {
    if (typeof window === 'undefined') return 'comfortable';
    return window.localStorage.getItem('relayhub-density') === 'compact' ? 'compact' : 'comfortable';
  });
  const [accent, setAccent] = useState<AccentTheme>(() => {
    if (typeof window === 'undefined') return 'emerald';
    const saved = window.localStorage.getItem('relayhub-accent');
    if (saved === 'blue' || saved === 'amber' || saved === 'violet' || saved === 'mono') return saved;
    return 'emerald';
  });
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [workspaceId, setWorkspaceId] = useState<string>(() => getActiveWorkspaceId());
  const [waAccounts, setWaAccounts] = useState<WhatsAppAccountRecord[]>([]);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [destinations, setDestinations] = useState<DestinationRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [queueFilter, setQueueFilter] = useState<DeliveryStatus | ''>('');
  const [loading, setLoading] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [optimisticMode, setOptimisticMode] = useState<RelayMode | null>(null);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [sidebarModeOpen, setSidebarModeOpen] = useState(false);
  const [qrTarget, setQrTarget] = useState<{ open: boolean; accountId: string; label: string }>({
    open: false,
    accountId: 'primary',
    label: 'WhatsApp Utama',
  });
  const [githubStats, setGithubStats] = useState<{ stars: number | null; url: string }>({
    stars: null,
    url: 'https://github.com/mocasus/relay-hub',
  });
  const [notice, setNotice] = useState<{ id: number; text: string; isError: boolean } | null>(null);
  const [trakteerOpen, setTrakteerOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdInstant, setCmdInstant] = useState(false);
  const [authStatus, setAuthStatus] = useState<{
    checked: boolean;
    enabled: boolean;
    authenticated: boolean;
    source: 'env' | 'settings' | 'none';
  }>({ checked: false, enabled: false, authenticated: true, source: 'none' });
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const sidebarModeRef = useRef<HTMLDivElement | null>(null);
  const sseInFlightRef = useRef(false);
  const sseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sseQueuedRef = useRef(false);
  const sseSkippedWhileHiddenRef = useRef(false);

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

  useEffect(() => {
    window.localStorage.setItem('relayhub-privacy', privacyHidden ? '1' : '0');
  }, [privacyHidden]);

  useEffect(() => {
    window.localStorage.setItem('relayhub-auto-privacy', autoPrivacy ? '1' : '0');
    if (!autoPrivacy) return;
    function onVisibilityChange() {
      if (document.hidden) {
        setPrivacyHidden(true);
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [autoPrivacy]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
    window.localStorage.setItem('relayhub-density', density);
  }, [density]);

  useEffect(() => {
    document.documentElement.dataset.accent = accent;
    window.localStorage.setItem('relayhub-accent', accent);
  }, [accent]);

  useEffect(() => {
    let active = true;
    void api
      .getAuthStatus()
      .then((res) => {
        if (active) {
          setAuthStatus({
            checked: true,
            enabled: res.enabled,
            authenticated: res.authenticated,
            source: res.source,
          });
        }
      })
      .catch(() => {
        if (active) {
          setAuthStatus({ checked: true, enabled: false, authenticated: true, source: 'none' });
        }
      });

    function onUnauthorized() {
      setAuthStatus((prev) => ({ ...prev, checked: true, enabled: true, authenticated: false }));
    }
    window.addEventListener('relayhub:unauthorized', onUnauthorized);
    return () => {
      active = false;
      window.removeEventListener('relayhub:unauthorized', onUnauthorized);
    };
  }, []);

  useEffect(() => {
    if (!authStatus.checked || !authStatus.authenticated) return;
    let active = true;
    void api
      .getGithubStats()
      .then((res) => {
        if (active) setGithubStats({ stars: res.stars, url: res.url });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authStatus.checked, authStatus.authenticated]);

  useEffect(() => {
    if (!modeMenuOpen && !sidebarModeOpen) return;
    function onClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (modeMenuOpen && modeMenuRef.current && !modeMenuRef.current.contains(target)) {
        setModeMenuOpen(false);
      }
      if (sidebarModeOpen && sidebarModeRef.current && !sidebarModeRef.current.contains(target)) {
        setSidebarModeOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setModeMenuOpen(false);
        setSidebarModeOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modeMenuOpen, sidebarModeOpen]);

  const notify = useCallback((text: string, isError = false) => {
    setNotice({ id: Date.now(), text, isError });
  }, []);

  useEffect(() => {
    if (!notice || notice.isError) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const openQrFor = useCallback(
    (accountId?: string, label?: string) => {
      const targetId = accountId || waAccounts[0]?.id || 'primary';
      const found = waAccounts.find((a) => a.id === targetId);
      setQrTarget({
        open: true,
        accountId: targetId,
        label: label || found?.label || 'WhatsApp Utama',
      });
    },
    [waAccounts]
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wsRes, waRes, ov, src, dst, rts, dlv] = await Promise.all([
        api.listWorkspaces().catch(() => ({ workspaces: [] as WorkspaceRecord[] })),
        api.listWaAccounts().catch(() => ({ accounts: [] as WhatsAppAccountRecord[] })),
        api.getOverview(),
        api.listSources(),
        api.listDestinations(),
        api.listRoutes(),
        api.listDeliveries(queueFilter || undefined),
      ]);
      if (wsRes.workspaces.length > 0) setWorkspaces(wsRes.workspaces);
      setWaAccounts(waRes.accounts);
      setOverview(ov);
      setOptimisticMode(null);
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

  const handleSelectWorkspace = useCallback(
    (nextId: string) => {
      setActiveWorkspaceId(nextId);
      setWorkspaceId(nextId);
      void loadAll();
    },
    [loadAll]
  );

  useEffect(() => {
    if (!authStatus.checked || !authStatus.authenticated) return;
    void loadAll();
  }, [loadAll, authStatus.checked, authStatus.authenticated]);

  useEffect(() => {
    if (!authStatus.checked || !authStatus.authenticated) return;
    const evtSource = new EventSource('/api/events');
    let disposed = false;

    function clearTimer() {
      if (sseTimerRef.current) {
        clearTimeout(sseTimerRef.current);
        sseTimerRef.current = null;
      }
    }

    function schedule() {
      if (disposed) return;
      clearTimer();
      sseTimerRef.current = setTimeout(() => {
        sseTimerRef.current = null;
        runLoad();
      }, 500);
    }

    function runLoad() {
      if (disposed) return;
      if (document.hidden) {
        sseSkippedWhileHiddenRef.current = true;
        return;
      }
      if (sseInFlightRef.current) {
        sseQueuedRef.current = true;
        return;
      }
      sseInFlightRef.current = true;
      void loadAll()
        .catch(() => {})
        .finally(() => {
          sseInFlightRef.current = false;
          if (disposed) {
            sseQueuedRef.current = false;
            return;
          }
          if (sseQueuedRef.current) {
            sseQueuedRef.current = false;
            schedule();
          }
        });
    }

    evtSource.onmessage = () => {
      if (document.hidden) {
        sseSkippedWhileHiddenRef.current = true;
        return;
      }
      schedule();
    };

    function onVisibilityChange() {
      if (!document.hidden && sseSkippedWhileHiddenRef.current) {
        sseSkippedWhileHiddenRef.current = false;
        schedule();
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      disposed = true;
      clearTimer();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      evtSource.close();
    };
  }, [loadAll, authStatus.checked, authStatus.authenticated]);

  const handleSyncSourceFromCmd = useCallback(
    async (source: SourceRecord) => {
      notify(`Menyinkronkan ${source.name}...`);
      try {
        const res = await api.syncSource(source.id);
        notify(
          `${source.name} tersinkron: ${res.result.fetchedCount} post terbaca, ${res.result.newItemsCount} baru.`
        );
        void loadAll();
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), true);
      }
    },
    [notify, loadAll]
  );

  const isMac =
    typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setAuthStatus((prev) => ({ ...prev, checked: true, enabled: true, authenticated: false }));
    }
  }, []);

  // Global keyboard shortcuts (Ctrl/Cmd+K command palette, 1-8 tabs, P privacy, R refresh)
  useEffect(() => {
    if (!authStatus.checked || !authStatus.authenticated) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdInstant(true);
        setCmdOpen((v) => !v);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;

      const idx = Number(e.key) - 1;
      if (e.key >= '1' && e.key <= '8' && NAV_ITEMS[idx]) {
        e.preventDefault();
        setTab(NAV_ITEMS[idx].key);
        return;
      }
      if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPrivacyHidden((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        void loadAll();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authStatus.checked, authStatus.authenticated, loadAll]);

  const wa = overview?.whatsapp;
  const waConnected = wa?.status === 'CONNECTED';
  const xConfigured = Boolean(overview?.xAuth?.configured);
  const relayMode: RelayMode = optimisticMode ?? overview?.relayMode ?? 'autopilot';
  const modeIndex = Math.max(
    0,
    ENGINE_MODES.findIndex((m) => m.key === relayMode)
  );
  const activeModeMeta = ENGINE_MODES[modeIndex] ?? ENGINE_MODES[0];
  const activeNavIdx = Math.max(0, NAV_ITEMS.findIndex((n) => n.key === tab));
  const activeNav = NAV_ITEMS[activeNavIdx] ?? NAV_ITEMS[0];

  useEffect(() => {
    applyModeFavicon(relayMode);
  }, [relayMode]);

  const handleModeChange = useCallback(
    async (mode: RelayMode) => {
      setModeMenuOpen(false);
      setSidebarModeOpen(false);
      if (mode === relayMode || switchingMode) return;
      setOptimisticMode(mode);
      setSwitchingMode(true);
      try {
        await api.updateSettings({ relayMode: mode });
        const label = ENGINE_MODES.find((m) => m.key === mode)?.label ?? mode;
        notify(`Mode Relay diubah ke ${label}.`);
        await loadAll();
      } catch (err) {
        setOptimisticMode(null);
        notify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setSwitchingMode(false);
      }
    },
    [relayMode, switchingMode, notify, loadAll]
  );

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

  if (!authStatus.checked) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--fg-secondary)]">
        Memuat RelayHub...
      </div>
    );
  }

  if (authStatus.enabled && !authStatus.authenticated) {
    return (
      <LoginGate
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onUnlocked={() =>
          setAuthStatus((prev) => ({ ...prev, checked: true, enabled: true, authenticated: true }))
        }
      />
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--fg-primary)]">
      {/* Fixed Left Navigation Rail with Integrated Engine Mode */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-[var(--border-hairline)] lg:bg-[var(--bg-rail)]">
        <div className="flex h-14 items-center justify-between border-b border-[var(--border-hairline)] px-4">
          <RelayHubLogo size={22} mode={relayMode} />
          <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
            v2.2
          </span>
        </div>

        {/* Multi-Workspace Switcher + Linear-Style Sidebar Command Trigger */}
        <div className="space-y-2 border-b border-[var(--border-hairline)] px-3 py-2.5">
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeId={workspaceId}
            onSelect={handleSelectWorkspace}
            onChanged={() => void loadAll()}
            onNotify={notify}
          />
          <button
            type="button"
            onClick={() => {
              setCmdInstant(false);
              setCmdOpen(true);
            }}
            className="group flex min-h-8 w-full items-center justify-between gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--fg-secondary)] transition-[border-color,background-color,color,transform] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)] active:scale-[0.985]"
            aria-label="Buka Command Palette (Ctrl+K)"
            title="Cari perintah, sumber, atau workspace (Ctrl+K)"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
              <span className="truncate">Cari perintah...</span>
            </span>
            <kbd className="kbd-cap shrink-0">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
        </div>

        <nav aria-label="Navigasi utama" className="flex-1 px-3 py-3">
          <div className="relative flex flex-col gap-0.5">
            <span
              aria-hidden="true"
              className="nav-rail-indicator"
              style={{ transform: `translateY(${activeNavIdx * 38}px)` }}
            />
            {NAV_ITEMS.map(({ key, label, icon: Icon }, navIdx) => {
              const active = tab === key;
              const badge = getCount(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-current={active ? 'page' : undefined}
                  title={`${label} (tombol ${navIdx + 1})`}
                  className={`group relative z-10 flex h-9 w-full items-center justify-between rounded-md px-2.5 text-[13px] font-medium transition-colors ${
                    active
                      ? 'text-[var(--fg-primary)]'
                      : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                      strokeWidth={1.7}
                    />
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
          </div>
        </nav>

        {/* Engine Mode Selector */}
        <div ref={sidebarModeRef} className="relative border-t border-[var(--border-hairline)] px-3 pt-3 pb-2">
          <p className="mb-1.5 px-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
            Mode Operasi
          </p>
          <button
            type="button"
            disabled={switchingMode}
            aria-expanded={sidebarModeOpen}
            aria-haspopup="menu"
            onClick={() => setSidebarModeOpen((v) => !v)}
            className={`group flex min-h-9 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left transition-colors ${
              sidebarModeOpen
                ? 'border-[var(--border-strong)] bg-[var(--bg-hover)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
            }`}
            title={`Mode Operasi: ${activeModeMeta.label} (${activeModeMeta.shortDesc})`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${relayMode === 'autopilot' ? 'live-dot' : ''}`}
                style={{ backgroundColor: activeModeMeta.dotColor }}
              />
              <span className="truncate text-xs font-medium text-[var(--fg-primary)]">
                {activeModeMeta.label}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="font-mono text-[10px] text-[var(--fg-secondary)]">
                {activeModeMeta.shortTag}
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 text-[var(--fg-secondary)] transition-colors group-hover:text-[var(--fg-primary)]" />
            </span>
          </button>

          {sidebarModeOpen && (
            <div
              role="menu"
              className="dropdown-menu dropdown-menu-up absolute right-3 bottom-full left-3 z-50 mb-1.5"
            >
              <p className="px-2.5 pt-1 pb-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
                Pilih Mode
              </p>
              <div className="space-y-0.5">
                {ENGINE_MODES.map(({ key, label, shortDesc, dotColor, icon: ModeIcon }) => {
                  const active = relayMode === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      data-active={active}
                      onClick={() => void handleModeChange(key)}
                      className="dropdown-item"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <ModeIcon
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: dotColor }}
                          strokeWidth={1.9}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-[var(--fg-primary)]">
                            {label}
                          </span>
                          <span className="block truncate text-[11px] text-[var(--fg-secondary)]">
                            {shortDesc}
                          </span>
                        </span>
                      </span>
                      {active && (
                        <Check
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: dotColor }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="px-3 pb-2.5">
          <button
            type="button"
            onClick={() => setTrakteerOpen(true)}
            className="flex min-h-8 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
            title="Dukung pengembangan RelayHub di Trakteer.id"
          >
            <span className="flex min-w-0 items-center gap-2">
              <TrakteerMark size="xs" />
              <span className="truncate text-xs font-medium text-[var(--fg-primary)]">Dukung</span>
            </span>
            <span className="shrink-0 font-mono text-[10px] text-[var(--fg-secondary)]">Trakteer</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] px-4 py-3">
          <a
            href={githubStats.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
            title="Buka repositori mocasus/relay-hub di GitHub"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5 shrink-0 fill-current">
              <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
            </svg>
            <span className="truncate">relay-hub</span>
            {githubStats.stars !== null && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] tabular-nums text-[var(--fg-secondary)]">
                <Star className="h-2.5 w-2.5 text-[var(--signal-warn)]" />
                {githubStats.stars.toLocaleString('id-ID')}
              </span>
            )}
          </a>
          <div className="flex items-center gap-1">
            {authStatus.enabled && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="btn-ghost !min-h-7 !px-1.5"
                aria-label="Kunci dashboard"
                title="Kunci dashboard"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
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
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-stage flex min-h-dvh min-w-0 flex-1 flex-col lg:pl-60">
        {/* Frosted Architectural Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/78 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <span className="shrink-0 sm:hidden">
                <RelayHubLogo size={22} withWordmark={false} mode={relayMode} />
              </span>
              <span className="hidden shrink-0 sm:inline lg:hidden">
                <RelayHubLogo size={20} mode={relayMode} />
              </span>
              <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
                <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-[var(--fg-primary)]">
                  {activeNav.label}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${relayMode === 'autopilot' ? 'live-dot' : ''}`}
                    style={{ backgroundColor: activeModeMeta.dotColor }}
                  />
                  {activeModeMeta.label}
                </span>
              </div>
            </div>

            {/* Minimal Status & Action Cluster */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Mobile/Tablet Mode Dropdown (hidden on desktop where Sidebar owns Mode Operasi) */}
              <div ref={modeMenuRef} className="relative lg:hidden">
                <button
                  type="button"
                  disabled={switchingMode}
                  aria-expanded={modeMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setModeMenuOpen((v) => !v)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
                  title="Ganti mode operasi RelayHub"
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${relayMode === 'autopilot' ? 'live-dot' : ''}`}
                    style={{ backgroundColor: activeModeMeta.dotColor }}
                  />
                  <span className="font-mono text-[11px]">{activeModeMeta.label}</span>
                  <ChevronDown
                    className={`h-3 w-3 text-[var(--fg-secondary)] transition-transform duration-150 ${
                      modeMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {modeMenuOpen && (
                  <div
                    role="menu"
                    className="dropdown-menu absolute right-0 z-50 mt-2 w-56"
                  >
                    <p className="px-2.5 pt-1.5 pb-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
                      Mode Operasi
                    </p>
                    <div className="space-y-0.5">
                      {ENGINE_MODES.map(({ key, label, shortDesc, dotColor, icon: ModeIcon }) => {
                        const active = relayMode === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            data-active={active}
                            onClick={() => void handleModeChange(key)}
                            className="dropdown-item"
                          >
                            <span className="flex items-center gap-2.5">
                              <ModeIcon
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: dotColor }}
                                strokeWidth={1.9}
                              />
                              <span>
                                <span className="block text-xs font-medium text-[var(--fg-primary)]">{label}</span>
                                <span className="block text-[11px] text-[var(--fg-secondary)]">{shortDesc}</span>
                              </span>
                            </span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: dotColor }} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => (waConnected ? setTab('settings') : openQrFor())}
                className="inline-flex min-h-8 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] sm:px-3"
                title={wa?.detail || 'Status koneksi WhatsApp'}
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    waConnected
                      ? 'live-dot bg-[var(--signal-live)]'
                      : wa?.status === 'ERROR'
                        ? 'bg-[var(--signal-err)]'
                        : 'bg-[var(--fg-secondary)]'
                  }`}
                />
                <PlatformIcon platform="whatsapp-channel" size={13} branded />
                <span className="hidden max-w-[110px] truncate font-mono text-[11px] sm:inline">
                  {waConnected && wa?.phone ? (
                    <PrivacyValue
                      value={`+${wa.phone}`}
                      hidden={privacyHidden}
                      interactive={false}
                      label="nomor WhatsApp"
                    />
                  ) : (
                    wa?.status ?? '...'
                  )}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('settings')}
                className="hidden min-h-8 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] md:inline-flex"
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

              <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-[var(--border-hairline)] sm:inline-block" />

              <button
                type="button"
                onClick={() => setTrakteerOpen(true)}
                className="btn-ghost !min-h-8 !px-2 lg:hidden"
                title="Dukung pengembangan RelayHub di Trakteer.id"
                aria-label="Dukung pengembangan RelayHub di Trakteer"
              >
                <TrakteerMark size="xs" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyHidden((v) => !v)}
                className={`inline-flex min-h-8 items-center justify-center rounded-lg px-2 text-xs transition-colors ${
                  privacyHidden
                    ? 'border border-[var(--border-strong)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
                aria-pressed={privacyHidden}
                aria-label={privacyHidden ? 'Tampilkan nomor & info sensitif' : 'Sembunyikan nomor & info sensitif'}
                title={privacyHidden ? 'Mode Privasi Aktif (klik untuk tampilkan)' : 'Sembunyikan nomor WA & info sensitif'}
              >
                {privacyHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setCmdInstant(false);
                  setCmdOpen(true);
                }}
                className="btn-ghost !min-h-8 !px-2 lg:hidden"
                aria-label="Buka Command Palette"
                title="Command Palette (Ctrl+K)"
              >
                <Search className="h-3.5 w-3.5" />
              </button>

              <RefreshButton
                onClick={loadAll}
                loading={loading}
                iconOnly
                ariaLabel="Segarkan semua data"
                className="btn-ghost hidden !min-h-8 !px-2 sm:inline-flex"
              />

              {authStatus.enabled && (
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="btn-ghost !min-h-8 !px-2 lg:hidden"
                  aria-label="Kunci dashboard"
                  title="Kunci dashboard"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )}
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

          <nav
            aria-label="Navigasi mobile"
            className="no-scrollbar flex gap-1 overflow-x-auto border-t border-[var(--border-hairline)] px-3 py-2 lg:hidden"
          >
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'text-[var(--fg-primary)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-nav-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: 0.22, ease: [0.23, 1, 0.32, 1] }
                      }
                      aria-hidden="true"
                      className="absolute inset-0 rounded-md border border-[var(--border-strong)] bg-[var(--bg-active)]"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" strokeWidth={1.7} />
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <div key={tab} className="animate-view">
            {tab === 'overview' && (
              <OverviewTab
                overview={overview}
                sources={sources}
                destinations={destinations}
                routes={routes}
                loading={loading}
                relayMode={relayMode}
                privacyHidden={privacyHidden}
                onTogglePrivacy={() => setPrivacyHidden((v) => !v)}
                onRefresh={loadAll}
                onOpenQr={() => openQrFor()}
                onNavigate={(target) => setTab(target)}
                onNotify={notify}
              />
            )}

            <Suspense
              fallback={
                <TabSkeleton
                  variant={
                    tab === 'analytics'
                      ? 'analytics'
                      : tab === 'settings'
                        ? 'settings'
                        : 'list'
                  }
                />
              }
            >
              {tab === 'compose' && (
                <ComposeTab
                  key={workspaceId}
                  destinations={destinations}
                  onReloadAll={() => void loadAll()}
                  onNotify={notify}
                />
              )}

              {tab === 'sources' && (
                <SourcesTab
                  sources={sources}
                  destinations={destinations}
                  xConfigured={xConfigured}
                  privacyHidden={privacyHidden}
                  onOpenSettings={() => setTab('settings')}
                  onReload={() => void loadAll()}
                  onNotify={notify}
                />
              )}

              {tab === 'destinations' && (
                <DestinationsTab
                  key={workspaceId}
                  destinations={destinations}
                  routes={routes}
                  waAccounts={waAccounts}
                  whatsappStatus={wa ?? null}
                  privacyHidden={privacyHidden}
                  onOpenQr={(accId) => openQrFor(accId)}
                  onNavigateRoutes={() => setTab('routes')}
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
                  loading={loading}
                  onFilterChange={setQueueFilter}
                  onReload={loadAll}
                  onNotify={notify}
                />
              )}

              {tab === 'analytics' && <AnalyticsTab key={workspaceId} onNotify={notify} />}

              {tab === 'settings' && (
                <SettingsTab
                  key={workspaceId}
                  whatsappStatus={wa ?? null}
                  waAccounts={waAccounts}
                  theme={theme}
                  privacyHidden={privacyHidden}
                  autoPrivacy={autoPrivacy}
                  density={density}
                  accent={accent}
                  authEnabled={authStatus.enabled}
                  authSource={authStatus.source}
                  onAuthChanged={(next) =>
                    setAuthStatus({
                      checked: true,
                      enabled: next.enabled,
                      source: next.source,
                      authenticated: true,
                    })
                  }
                  onLockNow={() => void handleLogout()}
                  onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                  onTogglePrivacy={() => setPrivacyHidden((v) => !v)}
                  onToggleAutoPrivacy={() => setAutoPrivacy((v) => !v)}
                  onChangeDensity={setDensity}
                  onChangeAccent={setAccent}
                  onOpenQr={(accId) => openQrFor(accId)}
                  onSaved={() => void loadAll()}
                  onNotify={notify}
                />
              )}
            </Suspense>
          </div>
        </main>
      </div>

      {/* Sonner-style Floating Toast with Motion Enter/Exit & Pause-on-Hover Progress Bar */}
      {createPortal(
        <AnimatePresence>
          {notice && (
            <motion.div
              key={notice.id}
              role="status"
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
              style={{
                borderColor: notice.isError ? 'var(--signal-err-border)' : 'var(--signal-live-border)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--fg-primary)',
              }}
              className="toast-shell fixed right-4 bottom-4 left-4 z-50 overflow-hidden rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-md sm:left-auto sm:w-full sm:max-w-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  {notice.isError ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--signal-err)]" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--signal-live)]" />
                  )}
                  <p className="min-w-0 flex-1 break-words text-xs leading-relaxed text-[var(--fg-primary)]">
                    {notice.text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="shrink-0 rounded p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]"
                  aria-label="Tutup notifikasi"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {!notice.isError && (
                <div
                  aria-hidden="true"
                  className="toast-progress"
                  style={{ backgroundColor: 'var(--signal-live)' }}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {cmdOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={cmdOpen}
            instant={cmdInstant}
            activeTab={tab}
            relayMode={relayMode}
            theme={theme}
            density={density}
            accent={accent}
            privacyHidden={privacyHidden}
            authEnabled={authStatus.enabled}
            workspaces={workspaces}
            activeWorkspaceId={workspaceId}
            sources={sources}
            destinations={destinations}
            onClose={() => setCmdOpen(false)}
            onNavigate={(nextTab) => setTab(nextTab)}
            onSelectMode={(mode) => void handleModeChange(mode)}
            onSelectWorkspace={handleSelectWorkspace}
            onSyncSource={(src) => void handleSyncSourceFromCmd(src)}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onChangeDensity={setDensity}
            onChangeAccent={setAccent}
            onTogglePrivacy={() => setPrivacyHidden((v) => !v)}
            onRefresh={() => void loadAll()}
            onOpenQr={() => openQrFor()}
            onLockNow={() => void handleLogout()}
          />
        </Suspense>
      )}

      {qrTarget.open && (
        <Suspense fallback={null}>
          <QrModal
            open={qrTarget.open}
            accountId={qrTarget.accountId}
            accountLabel={qrTarget.label}
            onClose={() => setQrTarget((prev) => ({ ...prev, open: false }))}
            onConnected={() => {
              notify(`${qrTarget.label} terhubung sebagai Relayhub mocasus.`);
              void loadAll();
            }}
          />
        </Suspense>
      )}

      {trakteerOpen && (
        <Suspense fallback={null}>
          <TrakteerModal
            open={trakteerOpen}
            onClose={() => setTrakteerOpen(false)}
            onNotify={(msg) => notify(msg)}
          />
        </Suspense>
      )}
    </div>
  );
}
