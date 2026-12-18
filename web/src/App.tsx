import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ThemeToggler } from '@animate-ui/react/primitives/effects/theme-toggler';
import { RippleButton, RippleButtonRipples } from '@animate-ui/react/primitives/buttons/ripple';
import {
  ReducedMotionConfig,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  LogOut,
  PauseCircle,
  PlayCircle,
  Search,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  DeliveryRecord,
  DeliveryStatus,
  DeliveryStatusCounts,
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
import {
  getSfxEnabled,
  getSfxVolume,
  installGlobalSfxListener,
  playSfx,
  setSfxEnabled,
  setSfxVolume,
  type SfxVolume,
} from './utils/sfx';
import { RelayHubLogo } from './components/RelayHubLogo';
import { NavIcon } from './components/NavIcons';
import { Sidebar } from './components/Sidebar';
import { ThemeIconSwap } from './components/ThemeIconSwap';
import { PlatformIcon } from './components/PlatformIcon';
import { PrivacyValue } from './components/PrivacyValue';
import { RefreshButton } from './components/RefreshButton';
import { OverviewTab } from './components/OverviewTab';
import { LoginGate } from './components/LoginGate';
import { TabSkeleton } from './components/TabSkeleton';
import { TrakteerMark } from './components/trakteer-shared';
import {
  WaterRippleLayer,
  getWaterRippleEnabled,
  setWaterRippleEnabled,
} from './components/WaterRippleLayer';

const loadComposeTab = () =>
  import('./components/ComposeTab').then((m) => ({ default: m.ComposeTab }));
const loadInboxTab = () =>
  import('./components/InboxTab').then((m) => ({ default: m.InboxTab }));
const loadSourcesTab = () =>
  import('./components/SourcesTab').then((m) => ({ default: m.SourcesTab }));
const loadDestinationsTab = () =>
  import('./components/DestinationsTab').then((m) => ({ default: m.DestinationsTab }));
const loadRoutesTab = () =>
  import('./components/RoutesTab').then((m) => ({ default: m.RoutesTab }));
const loadQueueTab = () =>
  import('./components/QueueTab').then((m) => ({ default: m.QueueTab }));
const loadAnalyticsTab = () =>
  import('./components/AnalyticsTab').then((m) => ({ default: m.AnalyticsTab }));
const loadPhoneLookupTab = () =>
  import('./components/PhoneLookupTab').then((m) => ({ default: m.PhoneLookupTab }));
const loadSettingsTab = () =>
  import('./components/SettingsTab').then((m) => ({ default: m.SettingsTab }));

const ComposeTab = lazy(loadComposeTab);
const InboxTab = lazy(loadInboxTab);
const SourcesTab = lazy(loadSourcesTab);
const DestinationsTab = lazy(loadDestinationsTab);
const RoutesTab = lazy(loadRoutesTab);
const QueueTab = lazy(loadQueueTab);
const AnalyticsTab = lazy(loadAnalyticsTab);
const PhoneLookupTab = lazy(loadPhoneLookupTab);
const SettingsTab = lazy(loadSettingsTab);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const QrModal = lazy(() =>
  import('./components/QrModal').then((m) => ({ default: m.QrModal }))
);
const TrakteerModal = lazy(() =>
  import('./components/TrakteerModal').then((m) => ({ default: m.TrakteerModal }))
);

const TAB_PREFETCHERS: Partial<Record<TabKey, () => Promise<unknown>>> = {
  compose: loadComposeTab,
  inbox: loadInboxTab,
  sources: loadSourcesTab,
  destinations: loadDestinationsTab,
  routes: loadRoutesTab,
  queue: loadQueueTab,
  analytics: loadAnalyticsTab,
  lookup: loadPhoneLookupTab,
  settings: loadSettingsTab,
};
const prefetchedTabs = new Set<TabKey>();
function prefetchTabChunk(key: TabKey): void {
  if (prefetchedTabs.has(key)) return;
  const loader = TAB_PREFETCHERS[key];
  if (!loader) return;
  prefetchedTabs.add(key);
  void loader().catch(() => {
    prefetchedTabs.delete(key);
  });
}

export type TabKey =
  | 'overview'
  | 'compose'
  | 'inbox'
  | 'sources'
  | 'destinations'
  | 'routes'
  | 'queue'
  | 'analytics'
  | 'lookup'
  | 'settings';
export type ThemeMode = 'dark' | 'light';
export type DensityMode = 'comfortable' | 'compact';
export type AccentTheme = 'emerald' | 'blue' | 'amber' | 'violet' | 'mono';

const NAV_ITEMS: Array<{ key: TabKey; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'compose', label: 'Compose' },
  { key: 'sources', label: 'Sources' },
  { key: 'destinations', label: 'Destinations' },
  { key: 'routes', label: 'Routes' },
  { key: 'queue', label: 'Queue' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'lookup', label: 'Cek Nomor' },
  { key: 'settings', label: 'Settings' },
  { key: 'inbox', label: 'DM X' },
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
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const [[tab, tabDir], setTabState] = useState<[TabKey, number]>(['overview', 1]);
  const selectTab = useCallback((nextTab: TabKey) => {
    setTabState(([currTab]) => {
      if (currTab === nextTab) return [currTab, 0];
      playSfx('water');
      const currIdx = NAV_ITEMS.findIndex((item) => item.key === currTab);
      const nextIdx = NAV_ITEMS.findIndex((item) => item.key === nextTab);
      return [nextTab, nextIdx >= currIdx ? 1 : -1];
    });
  }, []);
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
  const [sfxEnabled, setSfxEnabledState] = useState<boolean>(() => getSfxEnabled());
  const [sfxVolume, setSfxVolumeState] = useState<SfxVolume>(() => getSfxVolume());
  const [waterRippleEnabled, setWaterRippleState] = useState<boolean>(() => getWaterRippleEnabled());
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [workspaceId, setWorkspaceId] = useState<string>(() => getActiveWorkspaceId());
  const [waAccounts, setWaAccounts] = useState<WhatsAppAccountRecord[]>([]);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [destinations, setDestinations] = useState<DestinationRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [deliveryCounts, setDeliveryCounts] = useState<DeliveryStatusCounts | null>(null);
  const [queueFilter, setQueueFilter] = useState<DeliveryStatus | ''>('');
  const [queueLimit, setQueueLimit] = useState<number>(50);
  const [loading, setLoading] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [optimisticMode, setOptimisticMode] = useState<RelayMode | null>(null);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('relayhub-sidebar-collapsed') === '1';
  });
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
  const tabRef = useRef<TabKey>(tab);
  tabRef.current = tab;
  const queueFilterRef = useRef<DeliveryStatus | ''>(queueFilter);
  queueFilterRef.current = queueFilter;
  const queueLimitRef = useRef<number>(queueLimit);
  queueLimitRef.current = queueLimit;
  const sseInFlightRef = useRef(false);
  const sseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sseQueuedEventsRef = useRef<Set<string>>(new Set());
  const sseSkippedWhileHiddenRef = useRef(false);
  const [inboxUnread, setInboxUnread] = useState(0);
  const [inboxVersion, setInboxVersion] = useState(0);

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
    return installGlobalSfxListener();
  }, []);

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
    window.localStorage.setItem('relayhub-sidebar-collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    function onClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (modeMenuRef.current && !modeMenuRef.current.contains(target)) {
        setModeMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setModeMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modeMenuOpen]);

  const notify = useCallback((text: string, isError = false) => {
    playSfx(isError ? 'error' : 'success');
    setNotice({ id: Date.now(), text, isError });
  }, []);

  useEffect(() => {
    if (!notice || notice.isError) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const openQrFor = useCallback(
    (accountId?: string, label?: string) => {
      playSfx('pop');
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

  const loadDeliveries = useCallback(
    async (opts?: { silent?: boolean }) => {
      const silent = opts?.silent ?? false;
      if (!silent) setLoading(true);
      try {
        const dlv = await api.listDeliveries(queueFilterRef.current || undefined, queueLimitRef.current);
        setDeliveries(dlv.deliveries);
        if (dlv.counts) setDeliveryCounts(dlv.counts);
      } catch (err) {
        if (!silent) notify(err instanceof Error ? err.message : String(err), true);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [notify]
  );

  const loadAll = useCallback(
    async (opts?: { silent?: boolean; includeWorkspaces?: boolean }) => {
      const silent = opts?.silent ?? false;
      const includeWorkspaces = opts?.includeWorkspaces ?? true;
      const needDeliveries = tabRef.current === 'queue';
      if (!silent) setLoading(true);
      try {
        const [wsRes, waRes, ov, src, dst, rts, dlv] = await Promise.all([
          includeWorkspaces
            ? api.listWorkspaces().catch(() => ({ workspaces: [] as WorkspaceRecord[] }))
            : Promise.resolve(null),
          api.listWaAccounts().catch(() => ({ accounts: [] as WhatsAppAccountRecord[] })),
          api.getOverview(),
          api.listSources(),
          api.listDestinations(),
          api.listRoutes(),
          needDeliveries
            ? api.listDeliveries(queueFilterRef.current || undefined, queueLimitRef.current)
            : Promise.resolve(null),
        ]);
        if (wsRes && wsRes.workspaces.length > 0) setWorkspaces(wsRes.workspaces);
        setWaAccounts(waRes.accounts);
        setOverview(ov);
        setOptimisticMode(null);
        setSources(src.sources);
        setDestinations(dst.destinations);
        setRoutes(rts.routes);
        if (dlv) {
          setDeliveries(dlv.deliveries);
          if (dlv.counts) setDeliveryCounts(dlv.counts);
        }
      } catch (err) {
        if (!silent) notify(err instanceof Error ? err.message : String(err), true);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [notify]
  );

  const refreshForSseEvents = useCallback(
    async (types: Set<string>) => {
      const hasAll = types.size === 0 || types.has('*');
      const wantDelivery =
        hasAll || Array.from(types).some((t) => t.startsWith('delivery.') || t.startsWith('broadcast.'));
      const wantWa = hasAll || Array.from(types).some((t) => t.startsWith('whatsapp.'));
      const wantSource = hasAll || Array.from(types).some((t) => t.startsWith('source.'));
      const wantDest = hasAll || Array.from(types).some((t) => t.startsWith('destination.'));
      const wantRoute = hasAll || Array.from(types).some((t) => t.startsWith('route.'));
      const wantWorkspace = Array.from(types).some((t) => t.startsWith('workspace.'));

      const tasks: Array<Promise<unknown>> = [
        api.getOverview().then((ov) => {
          setOverview(ov);
          setOptimisticMode(null);
        }),
      ];

      if (wantWa) {
        tasks.push(
          api
            .listWaAccounts()
            .then((waRes) => setWaAccounts(waRes.accounts))
            .catch(() => {})
        );
      }
      if (wantSource) {
        tasks.push(api.listSources().then((res) => setSources(res.sources)).catch(() => {}));
      }
      if (wantDest) {
        tasks.push(
          api.listDestinations().then((res) => setDestinations(res.destinations)).catch(() => {})
        );
      }
      if (wantRoute) {
        tasks.push(api.listRoutes().then((res) => setRoutes(res.routes)).catch(() => {}));
      }
      if (wantWorkspace) {
        tasks.push(
          api
            .listWorkspaces()
            .then((res) => {
              if (res.workspaces.length > 0) setWorkspaces(res.workspaces);
            })
            .catch(() => {})
        );
      }
      if (wantDelivery && tabRef.current === 'queue') {
        tasks.push(
          api
            .listDeliveries(queueFilterRef.current || undefined, queueLimitRef.current)
            .then((dlv) => {
              setDeliveries(dlv.deliveries);
              if (dlv.counts) setDeliveryCounts(dlv.counts);
            })
            .catch(() => {})
        );
      }

      await Promise.all(tasks);
    },
    []
  );

  const handleSelectWorkspace = useCallback(
    (nextId: string) => {
      setActiveWorkspaceId(nextId);
      setWorkspaceId(nextId);
      void loadAll({ includeWorkspaces: true });
    },
    [loadAll]
  );

  useEffect(() => {
    if (!authStatus.checked || !authStatus.authenticated) return;
    void loadAll({ includeWorkspaces: true });
  }, [loadAll, authStatus.checked, authStatus.authenticated]);

  // Fetch deliveries lazily only when Queue tab is open or its filter/limit changes
  useEffect(() => {
    if (!authStatus.checked || !authStatus.authenticated || tab !== 'queue') return;
    void loadDeliveries();
  }, [authStatus.checked, authStatus.authenticated, tab, queueFilter, queueLimit, loadDeliveries]);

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
      }, 1200);
    }

    function runLoad() {
      if (disposed) return;
      if (document.hidden) {
        sseSkippedWhileHiddenRef.current = true;
        return;
      }
      if (sseInFlightRef.current) {
        return;
      }
      const batch = new Set(sseQueuedEventsRef.current);
      sseQueuedEventsRef.current.clear();
      sseInFlightRef.current = true;
      void refreshForSseEvents(batch)
        .catch(() => {})
        .finally(() => {
          sseInFlightRef.current = false;
          if (disposed) {
            sseQueuedEventsRef.current.clear();
            return;
          }
          if (sseQueuedEventsRef.current.size > 0) {
            schedule();
          }
        });
    }

    evtSource.onmessage = (msg) => {
      let eventType = '*';
      let eventPayload: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(msg.data) as { type?: unknown; payload?: Record<string, unknown> };
        if (typeof parsed?.type === 'string' && parsed.type) {
          eventType = parsed.type;
        }
        if (parsed?.payload && typeof parsed.payload === 'object') {
          eventPayload = parsed.payload;
        }
      } catch {
        eventType = '*';
      }
      sseQueuedEventsRef.current.add(eventType);
      if (eventType === 'x_dm.updated' || eventType === 'wa_inbox.updated') {
        setInboxVersion((v) => v + 1);
        if (eventType === 'x_dm.updated' && typeof eventPayload?.unreadCount === 'number') {
          setInboxUnread(eventPayload.unreadCount);
        }
        playSfx('notify');
      }
      if (eventType === 'delivery.delivered' || eventType === 'delivery.queued') {
        playSfx('notify');
      }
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
      sseQueuedEventsRef.current.clear();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      evtSource.close();
    };
  }, [refreshForSseEvents, authStatus.checked, authStatus.authenticated]);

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
        setCmdOpen((v) => {
          if (!v) playSfx('pop');
          return !v;
        });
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

      if (e.key === '0') {
        e.preventDefault();
        selectTab('inbox');
        return;
      }
      const idx = Number(e.key) - 1;
      if (e.key >= '1' && e.key <= '9' && NAV_ITEMS[idx]) {
        e.preventDefault();
        selectTab(NAV_ITEMS[idx].key);
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        setSidebarCollapsed((v) => {
          playSfx(v ? 'whooshIn' : 'whooshOut');
          return !v;
        });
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
  }, [authStatus.checked, authStatus.authenticated, loadAll, selectTab]);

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

  const getCount = useCallback(
    (key: TabKey): { text: string; danger?: boolean } | null => {
      if (key === 'inbox' && inboxUnread > 0) {
        return { text: String(inboxUnread) };
      }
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
    },
    [overview, inboxUnread]
  );

  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((v) => {
      playSfx(v ? 'whooshIn' : 'whooshOut');
      return !v;
    });
  }, []);
  const handleToggleWaterRipple = useCallback(() => {
    setWaterRippleState((prev) => {
      const next = !prev;
      setWaterRippleEnabled(next);
      playSfx(next ? 'water' : 'toggleOff');
      return next;
    });
  }, []);
  const handleTogglePrivacy = useCallback(() => {
    setPrivacyHidden((v) => {
      playSfx(v ? 'toggleOff' : 'toggleOn');
      return !v;
    });
  }, []);
  const handleToggleAutoPrivacy = useCallback(() => {
    setAutoPrivacy((v) => {
      playSfx(v ? 'toggleOff' : 'toggleOn');
      return !v;
    });
  }, []);
  const handleToggleSfx = useCallback(() => {
    setSfxEnabledState((prev) => {
      const next = !prev;
      setSfxEnabled(next);
      if (next) playSfx('toggleOn', { force: true });
      return next;
    });
  }, []);
  const handleChangeSfxVolume = useCallback((next: SfxVolume) => {
    setSfxVolume(next);
    setSfxVolumeState(next);
    playSfx('water', { force: true });
  }, []);
  const handleOpenCommandPalette = useCallback(() => {
    playSfx('pop');
    setCmdInstant(false);
    setCmdOpen(true);
  }, []);
  const handleOpenTrakteer = useCallback(() => {
    playSfx('pop');
    setTrakteerOpen(true);
  }, []);
  const handleReloadAll = useCallback(() => {
    void loadAll();
  }, [loadAll]);
  const handleSelectMode = useCallback(
    (mode: RelayMode) => {
      void handleModeChange(mode);
    },
    [handleModeChange]
  );
  const handleLockNow = useCallback(() => {
    void handleLogout();
  }, [handleLogout]);
  const handleOpenPrimaryQr = useCallback(() => openQrFor(), [openQrFor]);
  const handleOpenSettingsTab = useCallback(() => selectTab('settings'), [selectTab]);
  const handleNavigateRoutes = useCallback(() => selectTab('routes'), [selectTab]);
  const handleLoadMoreQueue = useCallback(() => {
    setQueueLimit((prev) => Math.min(200, prev + 50));
  }, []);
  const handleAuthChanged = useCallback(
    (next: { enabled: boolean; source: 'env' | 'settings' | 'none' }) => {
      setAuthStatus({
        checked: true,
        enabled: next.enabled,
        source: next.source,
        authenticated: true,
      });
    },
    []
  );

  if (!authStatus.checked) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--fg-secondary)]">
        Memuat RelayHub...
      </div>
    );
  }

  const tabAnimClass = prefersReducedMotion
    ? ''
    : tabDir < 0
      ? 'animate-panel-up'
      : 'animate-panel-down';
  const titleAnimClass = prefersReducedMotion
    ? ''
    : tabDir < 0
      ? 'animate-title-up'
      : 'animate-title-down';

  return (
    <ReducedMotionConfig>
    <ThemeToggler
      theme={theme}
      resolvedTheme={theme}
      direction="ltr"
      setTheme={(next) => setTheme(next === 'light' ? 'light' : 'dark')}
    >
      {({ resolved, toggleTheme }) => {
        const activeTheme: ThemeMode = resolved === 'light' ? 'light' : 'dark';
        const handleToggleTheme = () => {
          playSfx(activeTheme === 'dark' ? 'toggleOn' : 'toggleOff');
          toggleTheme(activeTheme === 'dark' ? 'light' : 'dark');
        };

        if (authStatus.enabled && !authStatus.authenticated) {
          return (
            <LoginGate
              theme={activeTheme}
              onToggleTheme={handleToggleTheme}
              onUnlocked={() =>
                setAuthStatus((prev) => ({ ...prev, checked: true, enabled: true, authenticated: true }))
              }
            />
          );
        }

        return (
          <div className="min-h-dvh bg-[var(--bg-rail)] text-[var(--fg-primary)]">
            {/* Collapsible Architectural Left Navigation Rail (Base UI Menu/Popover/Tooltip + Motion) */}
            <Sidebar
              tab={tab}
              onSelectTab={selectTab}
              onPrefetchTab={prefetchTabChunk}
              getCount={getCount}
              collapsed={sidebarCollapsed}
              onToggleCollapse={handleToggleSidebar}
              relayMode={relayMode}
              switchingMode={switchingMode}
              onSelectMode={handleSelectMode}
              workspaces={workspaces}
              workspaceId={workspaceId}
              onSelectWorkspace={handleSelectWorkspace}
              onWorkspaceChanged={handleReloadAll}
              onOpenCommandPalette={handleOpenCommandPalette}
              onOpenTrakteer={handleOpenTrakteer}
              githubStats={githubStats}
              authEnabled={authStatus.enabled}
              onLockNow={handleLockNow}
              theme={activeTheme}
              onToggleTheme={handleToggleTheme}
              isMac={isMac}
              onNotify={notify}
            />

      {/* Inset Workspace Surface (Linear / macOS Desktop Craft) */}
      <div
        className={`sidebar-main flex min-h-dvh min-w-0 flex-1 flex-col lg:py-2 lg:pr-2 ${
          sidebarCollapsed ? 'lg:pl-[72px]' : 'lg:pl-[244px]'
        }`}
      >
        <div className="main-stage flex min-h-dvh flex-1 flex-col bg-[var(--bg-canvas)] lg:min-h-[calc(100dvh-16px)] lg:rounded-2xl lg:border lg:border-[var(--border-hairline)] lg:shadow-[0_1px_3px_rgba(0,0,0,0.22)]">
        {/* Crisp Architectural Top Bar (zero continuous scroll backdrop-blur overhead) */}
        <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/96 lg:rounded-t-2xl">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <span className="shrink-0 sm:hidden">
                <RelayHubLogo size={22} withWordmark={false} mode={relayMode} />
              </span>
              <span className="hidden shrink-0 sm:inline lg:hidden">
                <RelayHubLogo size={20} mode={relayMode} />
              </span>
              <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
                <span
                  key={tab}
                  className={`inline-flex min-w-0 items-center gap-2 ${titleAnimClass}`}
                >
                  <NavIcon name={tab} active size={16} className="shrink-0 text-[var(--signal-live)]" />
                  <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-[var(--fg-primary)]">
                    {activeNav.label}
                  </span>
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
                onClick={() => (waConnected ? selectTab('settings') : openQrFor())}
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
                onClick={() => selectTab('settings')}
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
                data-sfx="none"
                onClick={handleToggleSfx}
                className={`inline-flex min-h-8 items-center justify-center rounded-lg px-2 text-xs transition-[transform,color,background-color] duration-150 active:scale-95 ${
                  sfxEnabled
                    ? 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                    : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]/60 hover:text-[var(--fg-primary)]'
                }`}
                aria-pressed={sfxEnabled}
                aria-label={sfxEnabled ? 'Matikan efek suara SFX' : 'Aktifkan efek suara SFX'}
                title={sfxEnabled ? 'Efek Suara (SFX) Aktif — klik untuk bisukan' : 'Efek Suara (SFX) Bisu — klik untuk aktifkan'}
              >
                <span key={sfxEnabled ? 'sfx-on' : 'sfx-off'} className="animate-pop-in inline-flex">
                  {sfxEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                </span>
              </button>

              <button
                type="button"
                data-sfx="none"
                onClick={handleTogglePrivacy}
                className={`inline-flex min-h-8 items-center justify-center rounded-lg px-2 text-xs transition-[transform,color,background-color] duration-150 active:scale-95 ${
                  privacyHidden
                    ? 'border border-[var(--border-strong)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
                aria-pressed={privacyHidden}
                aria-label={privacyHidden ? 'Tampilkan nomor & info sensitif' : 'Sembunyikan nomor & info sensitif'}
                title={privacyHidden ? 'Mode Privasi Aktif (klik untuk tampilkan)' : 'Sembunyikan nomor WA & info sensitif'}
              >
                <span key={privacyHidden ? 'priv-hide' : 'priv-show'} className="animate-pop-in inline-flex">
                  {privacyHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </span>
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
                onClick={handleToggleTheme}
                className="btn-ghost !min-h-8 !px-2 lg:hidden"
                aria-label={activeTheme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
              >
                <ThemeIconSwap theme={activeTheme} className="h-4 w-4" />
              </button>
            </div>
          </div>

          <nav
            aria-label="Navigasi mobile"
            className="no-scrollbar flex gap-1 overflow-x-auto border-t border-[var(--border-hairline)] px-3 py-2 lg:hidden"
          >
            {NAV_ITEMS.map(({ key, label }) => {
              const active = tab === key;
              return (
                <div key={key} className="relative shrink-0">
                  {active && (
                    <>
                      <motion.span
                        layoutId="mobile-nav-pill"
                        transition={prefersReducedMotion ? transition.instant : spring.thumb}
                        aria-hidden="true"
                        className="liquid-pill-active !rounded-lg"
                      />
                      <motion.span
                        layoutId="mobile-nav-meniscus"
                        transition={prefersReducedMotion ? transition.instant : spring.thumb}
                        aria-hidden="true"
                        className="liquid-meniscus"
                      />
                    </>
                  )}
                  <RippleButton
                    type="button"
                    tapScale={scale.choice}
                    transition={spring.press}
                    onClick={() => selectTab(key)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative z-10 inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
                      active
                        ? 'text-[var(--fg-primary)]'
                        : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    <RippleButtonRipples scale={8} className="liquid-ripple-wave" />
                    <NavIcon
                      name={key}
                      active={active}
                      size={15}
                      className={`relative z-10 ${
                        active ? 'text-[var(--signal-live)]' : ''
                      }`}
                    />
                    <span className="relative z-10">{label}</span>
                  </RippleButton>
                </div>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <div className="relative overflow-x-clip">
            <div key={tab} className={tabAnimClass}>
            {tab === 'overview' && (
              <OverviewTab
                overview={overview}
                sources={sources}
                destinations={destinations}
                routes={routes}
                loading={loading}
                relayMode={relayMode}
                privacyHidden={privacyHidden}
                onTogglePrivacy={handleTogglePrivacy}
                onRefresh={loadAll}
                onOpenQr={handleOpenPrimaryQr}
                onNavigate={selectTab}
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
                  onReloadAll={handleReloadAll}
                  onNotify={notify}
                />
              )}

              {tab === 'sources' && (
                <SourcesTab
                  sources={sources}
                  destinations={destinations}
                  xConfigured={xConfigured}
                  privacyHidden={privacyHidden}
                  onOpenSettings={handleOpenSettingsTab}
                  onReload={handleReloadAll}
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
                  onOpenQr={openQrFor}
                  onNavigateRoutes={handleNavigateRoutes}
                  onReload={handleReloadAll}
                  onNotify={notify}
                />
              )}

              {tab === 'routes' && (
                <RoutesTab
                  routes={routes}
                  sources={sources}
                  destinations={destinations}
                  onReload={handleReloadAll}
                  onNotify={notify}
                />
              )}

              {tab === 'queue' && (
                <QueueTab
                  deliveries={deliveries}
                  counts={deliveryCounts}
                  sources={sources}
                  destinations={destinations}
                  filterStatus={queueFilter}
                  limit={queueLimit}
                  loading={loading}
                  onFilterChange={setQueueFilter}
                  onLoadMore={handleLoadMoreQueue}
                  onReload={loadAll}
                  onNotify={notify}
                />
              )}

              {tab === 'analytics' && <AnalyticsTab key={workspaceId} onNotify={notify} />}

              {tab === 'inbox' && (
                <InboxTab
                  inboxVersion={inboxVersion}
                  onUnreadChange={setInboxUnread}
                  onOpenSettings={() => selectTab('settings')}
                  onNotify={notify}
                />
              )}

              {tab === 'lookup' && (
                <PhoneLookupTab
                  key={workspaceId}
                  waAccounts={waAccounts}
                  onNotify={notify}
                />
              )}

              {tab === 'settings' && (
                <SettingsTab
                  key={workspaceId}
                  whatsappStatus={wa ?? null}
                  waAccounts={waAccounts}
                  theme={activeTheme}
                  privacyHidden={privacyHidden}
                  autoPrivacy={autoPrivacy}
                  density={density}
                  accent={accent}
                  sfxEnabled={sfxEnabled}
                  sfxVolume={sfxVolume}
                  waterRippleEnabled={waterRippleEnabled}
                  authEnabled={authStatus.enabled}
                  authSource={authStatus.source}
                  onAuthChanged={handleAuthChanged}
                  onLockNow={handleLockNow}
                  onToggleTheme={handleToggleTheme}
                  onTogglePrivacy={handleTogglePrivacy}
                  onToggleAutoPrivacy={handleToggleAutoPrivacy}
                  onToggleSfx={handleToggleSfx}
                  onChangeSfxVolume={handleChangeSfxVolume}
                  onToggleWaterRipple={handleToggleWaterRipple}
                  onChangeDensity={setDensity}
                  onChangeAccent={setAccent}
                  onOpenQr={openQrFor}
                  onSaved={handleReloadAll}
                  onNotify={notify}
                />
              )}
            </Suspense>
            </div>
          </div>
        </main>
        </div>
      </div>

      {/* Sonner-style Floating Toast with Motion Enter/Exit & Pause-on-Hover Progress Bar */}
      {createPortal(
        <AnimatePresence>
          {notice && (
            <motion.div
              key={notice.id}
              role="status"
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.94 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.95 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.14 }
                  : { type: 'spring', stiffness: 420, damping: 26, mass: 0.85 }
              }
              style={{
                borderColor: notice.isError ? 'var(--signal-err-border)' : 'var(--signal-live-border)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--fg-primary)',
              }}
              className="toast-shell fixed right-4 bottom-4 left-4 z-50 overflow-hidden rounded-xl border px-4 py-3 text-sm shadow-2xl sm:left-auto sm:w-full sm:max-w-md"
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
            theme={activeTheme}
            density={density}
            accent={accent}
            privacyHidden={privacyHidden}
            sfxEnabled={sfxEnabled}
            authEnabled={authStatus.enabled}
            workspaces={workspaces}
            activeWorkspaceId={workspaceId}
            sources={sources}
            destinations={destinations}
            onClose={() => setCmdOpen(false)}
            onNavigate={(nextTab) => selectTab(nextTab)}
            onSelectMode={(mode) => void handleModeChange(mode)}
            onSelectWorkspace={handleSelectWorkspace}
            onSyncSource={(src) => void handleSyncSourceFromCmd(src)}
            onToggleTheme={handleToggleTheme}
            onChangeDensity={setDensity}
            onChangeAccent={setAccent}
            onTogglePrivacy={handleTogglePrivacy}
            onToggleSfx={handleToggleSfx}
            onRefresh={handleReloadAll}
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

      <WaterRippleLayer enabled={waterRippleEnabled} />
    </div>
        );
      }}
    </ThemeToggler>
    </ReducedMotionConfig>
  );
}
