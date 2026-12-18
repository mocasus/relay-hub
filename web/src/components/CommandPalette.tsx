import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BarChart3,
  Clock,
  CornerDownLeft,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  LayoutGrid,
  ListChecks,
  Lock,
  Moon,
  Palette,
  PauseCircle,
  PenSquare,
  PlayCircle,
  QrCode,
  Radio,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  DestinationRecord,
  DestinationType,
  RelayMode,
  SourceRecord,
  SourceType,
  WorkspaceRecord,
} from '../../../src/shared/types';
import type { AccentTheme, DensityMode, TabKey, ThemeMode } from '../App';
import { PlatformIcon } from './PlatformIcon';

type CommandGroup =
  | 'Terakhir Dipakai'
  | 'Navigasi'
  | 'Mode Operasi'
  | 'Aksi Cepat'
  | 'Workspace'
  | 'Sumber'
  | 'Tujuan'
  | 'Tampilan';

type ScopeFilter = 'all' | 'nav' | 'actions' | 'workspace' | 'sources' | 'destinations';

const SCOPE_TABS: Array<{ id: ScopeFilter; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'nav', label: 'Navigasi' },
  { id: 'actions', label: 'Aksi' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'sources', label: 'Sumber' },
  { id: 'destinations', label: 'Tujuan' },
];

const ACCENT_OPTIONS: Array<{ id: AccentTheme; label: string; swatch: string }> = [
  { id: 'emerald', label: 'Aksen Emerald', swatch: '#34D399' },
  { id: 'blue', label: 'Aksen Biru', swatch: '#60A5FA' },
  { id: 'amber', label: 'Aksen Amber', swatch: '#FBBF24' },
  { id: 'violet', label: 'Aksen Violet', swatch: '#C084FC' },
  { id: 'mono', label: 'Aksen Monokrom', swatch: '#A1A1AA' },
];

const RECENT_STORAGE_KEY = 'relayhub-recent-cmds';

function loadRecentIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 3) : [];
  } catch {
    return [];
  }
}

function saveRecentId(id: string): string[] {
  const next = [id, ...loadRecentIds().filter((x) => x !== id)].slice(0, 3);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

function highlightMatch(text: string, query: string) {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded-xs bg-[var(--signal-live-bg)] px-0.5 font-semibold text-[var(--signal-live)]">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

interface CommandItem {
  id: string;
  group: CommandGroup;
  scope: Exclude<ScopeFilter, 'all'>;
  label: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string;
  badge?: string;
  icon?: typeof Activity;
  platformIcon?: SourceType | DestinationType;
  swatch?: string;
  active?: boolean;
  statusDot?: 'live' | 'err' | 'muted';
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  instant?: boolean;
  activeTab: TabKey;
  relayMode: RelayMode;
  theme: ThemeMode;
  density: DensityMode;
  accent: AccentTheme;
  privacyHidden: boolean;
  sfxEnabled: boolean;
  authEnabled: boolean;
  workspaces: WorkspaceRecord[];
  activeWorkspaceId: string;
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  onClose: () => void;
  onNavigate: (tab: TabKey) => void;
  onSelectMode: (mode: RelayMode) => void;
  onSelectWorkspace: (wsId: string) => void;
  onSyncSource: (source: SourceRecord) => void;
  onToggleTheme: () => void;
  onChangeDensity: (d: DensityMode) => void;
  onChangeAccent: (a: AccentTheme) => void;
  onTogglePrivacy: () => void;
  onToggleSfx: () => void;
  onRefresh: () => void;
  onOpenQr: () => void;
  onLockNow: () => void;
}

export function CommandPalette({
  open,
  instant = false,
  activeTab,
  relayMode,
  theme,
  density,
  accent,
  privacyHidden,
  sfxEnabled,
  authEnabled,
  workspaces,
  activeWorkspaceId,
  sources,
  destinations,
  onClose,
  onNavigate,
  onSelectMode,
  onSelectWorkspace,
  onSyncSource,
  onToggleTheme,
  onChangeDensity,
  onChangeAccent,
  onTogglePrivacy,
  onToggleSfx,
  onRefresh,
  onOpenQr,
  onLockNow,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentIds());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const allItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      { id: 'nav-overview', group: 'Navigasi', scope: 'nav', label: 'Overview', subtitle: 'Ringkasan metrik & alur relay', keywords: 'dashboard home beranda', shortcut: '1', icon: Activity, active: activeTab === 'overview', onSelect: () => onNavigate('overview') },
      { id: 'nav-compose', group: 'Navigasi', scope: 'nav', label: 'Compose', subtitle: 'Tulis broadcast & jadwal berulang', keywords: 'kirim pesan jadwal upload', shortcut: '2', icon: PenSquare, active: activeTab === 'compose', onSelect: () => onNavigate('compose') },
      { id: 'nav-sources', group: 'Navigasi', scope: 'nav', label: 'Sources', subtitle: 'Kelola 10 platform sumber', keywords: 'x twitter youtube tiktok threads rss', shortcut: '3', icon: Radio, active: activeTab === 'sources', onSelect: () => onNavigate('sources') },
      { id: 'nav-destinations', group: 'Navigasi', scope: 'nav', label: 'Destinations', subtitle: 'Saluran WA, Grup, Telegram, Discord', keywords: 'whatsapp channel group tujuan', shortcut: '4', icon: Send, active: activeTab === 'destinations', onSelect: () => onNavigate('destinations') },
      { id: 'nav-routes', group: 'Navigasi', scope: 'nav', label: 'Routes', subtitle: 'Aturan fan-out, filter & template', keywords: 'jalur filter dedup template', shortcut: '5', icon: GitBranch, active: activeTab === 'routes', onSelect: () => onNavigate('routes') },
      { id: 'nav-queue', group: 'Navigasi', scope: 'nav', label: 'Queue', subtitle: 'Antrean kirim, draft & retry', keywords: 'antrean log gagal pending', shortcut: '6', icon: ListChecks, active: activeTab === 'queue', onSelect: () => onNavigate('queue') },
      { id: 'nav-analytics', group: 'Navigasi', scope: 'nav', label: 'Analytics', subtitle: 'Statistik 7 hari terakhir', keywords: 'grafik chart performa', shortcut: '7', icon: BarChart3, active: activeTab === 'analytics', onSelect: () => onNavigate('analytics') },
      { id: 'nav-settings', group: 'Navigasi', scope: 'nav', label: 'Settings', subtitle: 'Cookie X, Proxy, Watermark & Keamanan', keywords: 'pengaturan password backup', shortcut: '8', icon: Settings, active: activeTab === 'settings', onSelect: () => onNavigate('settings') },

      { id: 'mode-auto', group: 'Mode Operasi', scope: 'actions', label: 'Mode Autopilot', subtitle: 'Terbit otomatis ke saluran sesuai filter', icon: PlayCircle, active: relayMode === 'autopilot', onSelect: () => onSelectMode('autopilot') },
      { id: 'mode-review', group: 'Mode Operasi', scope: 'actions', label: 'Mode Kurasi (Draft)', subtitle: 'Tahan di Draft dulu untuk ditinjau', icon: ShieldCheck, active: relayMode === 'review', onSelect: () => onSelectMode('review') },
      { id: 'mode-paused', group: 'Mode Operasi', scope: 'actions', label: 'Mode Standby (Jeda)', subtitle: 'Hentikan polling sementara tanpa hapus route', icon: PauseCircle, active: relayMode === 'paused', onSelect: () => onSelectMode('paused') },

      { id: 'act-refresh', group: 'Aksi Cepat', scope: 'actions', label: 'Segarkan Semua Data', subtitle: 'Muat ulang overview, sumber & antrean', shortcut: 'R', icon: RefreshCw, onSelect: onRefresh },
      { id: 'act-privacy', group: 'Aksi Cepat', scope: 'actions', label: privacyHidden ? 'Matikan Mode Privasi' : 'Nyalakan Mode Privasi (Blur)', subtitle: 'Sensor nomor WA, JID saluran & URL proxy', shortcut: 'P', icon: privacyHidden ? Eye : EyeOff, onSelect: onTogglePrivacy },
      { id: 'act-qr', group: 'Aksi Cepat', scope: 'actions', label: 'Hubungkan WhatsApp via QR', subtitle: 'Buka modal QR perangkat tertaut', icon: QrCode, onSelect: onOpenQr },

      { id: 'ui-theme', group: 'Tampilan', scope: 'actions', label: theme === 'dark' ? 'Ganti ke Tema Terang (Light)' : 'Ganti ke Tema Gelap (True-Black)', subtitle: 'Ubah polaritas warna dashboard', keywords: 'dark light theme', icon: theme === 'dark' ? Sun : Moon, onSelect: onToggleTheme },
      {
        id: 'ui-density',
        group: 'Tampilan',
        scope: 'actions',
        label: density === 'compact' ? 'Kerapatan: Mode Nyaman' : 'Kerapatan: Mode Kompak',
        subtitle: density === 'compact' ? 'Kembalikan jarak lapang standar' : 'Padatkan daftar sumber, route & antrean',
        keywords: 'density compact comfortable',
        icon: LayoutGrid,
        onSelect: () => onChangeDensity(density === 'compact' ? 'comfortable' : 'compact'),
      },
    ];

    if (authEnabled) {
      items.push({
        id: 'act-lock',
        group: 'Aksi Cepat',
        scope: 'actions',
        label: 'Kunci Dashboard Sekarang',
        subtitle: 'Keluar dari sesi login saat ini',
        keywords: 'logout password lock',
        icon: Lock,
        onSelect: onLockNow,
      });
    }

    items.push({
      id: 'act-sfx',
      group: 'Aksi Cepat',
      scope: 'actions',
      label: sfxEnabled ? 'Matikan Efek Suara (SFX)' : 'Aktifkan Efek Suara (SFX)',
      subtitle: sfxEnabled ? 'Bisukan suara klik, tab & notifikasi' : 'Nyalakan suara taktil antarmuka',
      keywords: 'sfx suara sound audio mute unmute bisu bunyi',
      icon: sfxEnabled ? VolumeX : Volume2,
      active: sfxEnabled,
      onSelect: onToggleSfx,
    });

    for (const opt of ACCENT_OPTIONS) {
      items.push({
        id: `accent-${opt.id}`,
        group: 'Tampilan',
        scope: 'actions',
        label: opt.label,
        subtitle: 'Ubah warna aksen indikator & grafik',
        keywords: `warna color theme ${opt.id}`,
        icon: Palette,
        swatch: opt.swatch,
        active: accent === opt.id,
        onSelect: () => onChangeAccent(opt.id),
      });
    }

    for (const ws of workspaces) {
      items.push({
        id: `ws-${ws.id}`,
        group: 'Workspace',
        scope: 'workspace',
        label: ws.name,
        subtitle: ws.id === activeWorkspaceId ? 'Workspace aktif saat ini' : 'Pindah ke workspace ini',
        badge: ws.id === activeWorkspaceId ? 'Aktif' : undefined,
        icon: Layers,
        active: ws.id === activeWorkspaceId,
        onSelect: () => onSelectWorkspace(ws.id),
      });
    }

    for (const s of sources) {
      items.push({
        id: `sync-src-${s.id}`,
        group: 'Sumber',
        scope: 'sources',
        label: `Sync ${s.name}`,
        subtitle: s.lastError
          ? `Error terakhir: ${s.lastError}`
          : `Cek postingan baru sekarang (${s.type.toUpperCase()})`,
        keywords: `${s.name} ${s.type} poll fetch cek`,
        badge: 'Sync',
        platformIcon: s.type,
        statusDot: s.lastError ? 'err' : s.enabled ? 'live' : 'muted',
        onSelect: () => onSyncSource(s),
      });
    }

    for (const d of destinations) {
      items.push({
        id: `dst-${d.id}`,
        group: 'Tujuan',
        scope: 'destinations',
        label: d.name,
        subtitle: `Buka di Destinations · ${d.enabled ? 'Aktif' : 'Nonaktif'}`,
        keywords: `${d.name} ${d.type}`,
        platformIcon: d.type,
        statusDot: d.enabled ? 'live' : 'muted',
        onSelect: () => onNavigate('destinations'),
      });
    }

    return items;
  }, [
    activeTab,
    relayMode,
    theme,
    density,
    accent,
    privacyHidden,
    sfxEnabled,
    authEnabled,
    workspaces,
    activeWorkspaceId,
    sources,
    destinations,
    onNavigate,
    onSelectMode,
    onSelectWorkspace,
    onSyncSource,
    onToggleTheme,
    onChangeDensity,
    onChangeAccent,
    onTogglePrivacy,
    onToggleSfx,
    onRefresh,
    onOpenQr,
    onLockNow,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const scoped = scope === 'all' ? allItems : allItems.filter((item) => item.scope === scope);

    if (q) {
      return scoped.filter((item) => {
        const hay = `${item.label} ${item.subtitle ?? ''} ${item.group} ${item.keywords ?? ''}`.toLowerCase();
        return hay.includes(q);
      });
    }

    if (scope !== 'all') {
      return scoped;
    }

    // Curated default view: Recent + Navigasi + Aksi Cepat + Workspace + Sources (no silent clipping)
    const itemMap = new Map(allItems.map((i) => [i.id, i]));
    const recentItems: CommandItem[] = recentIds
      .map((id) => itemMap.get(id))
      .filter((x): x is CommandItem => Boolean(x))
      .map((item) => ({ ...item, id: `recent::${item.id}`, group: 'Terakhir Dipakai' as const }));

    const curated = allItems.filter(
      (i) =>
        i.group === 'Navigasi' ||
        i.group === 'Aksi Cepat' ||
        i.group === 'Mode Operasi' ||
        i.group === 'Workspace' ||
        i.group === 'Sumber'
    );
    return [...recentItems, ...curated];
  }, [allItems, query, scope, recentIds]);

  const grouped = useMemo(() => {
    const map = new Map<CommandGroup, Array<{ item: CommandItem; flatIndex: number }>>();
    filtered.forEach((item, flatIndex) => {
      const list = map.get(item.group) ?? [];
      list.push({ item, flatIndex });
      map.set(item.group, list);
    });
    return Array.from(map.entries());
  }, [filtered]);

  function executeItem(picked: CommandItem) {
    const baseId = picked.id.startsWith('recent::') ? picked.id.slice(8) : picked.id;
    setRecentIds(saveRecentId(baseId));
    onClose();
    picked.onSelect();
  }

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, scope, open]);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setQuery('');
    setScope('all');
    setRecentIds(loadRecentIds());
    window.requestAnimationFrame(() => inputRef.current?.focus());

    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const curIdx = SCOPE_TABS.findIndex((t) => t.id === scope);
        const dir = e.shiftKey ? -1 : 1;
        const nextTab = SCOPE_TABS[(curIdx + dir + SCOPE_TABS.length) % SCOPE_TABS.length];
        if (nextTab) setScope(nextTab.id);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
        return;
      }
      if (e.key === 'Enter' && filtered[selectedIdx]) {
        e.preventDefault();
        executeItem(filtered[selectedIdx]);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, selectedIdx, scope, onClose]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIdx]);

  if (!open) return null;

  return createPortal(
    <div
      className={`${instant ? '' : 'animate-backdrop '}fixed inset-0 z-50 flex items-start justify-center bg-black/68 px-3 pt-[9vh] backdrop-blur-xs sm:px-4 sm:pt-[11vh]`}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette RelayHub"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`${instant ? '' : 'animate-cmd '}w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl`}
      >
        {/* Search Input Header */}
        <div className="cmd-search-bar flex items-center gap-2.5 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
          <label htmlFor="cmd-palette-input" className="sr-only">
            Cari perintah, tab, sumber, tujuan, atau workspace
          </label>
          <input
            ref={inputRef}
            id="cmd-palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik perintah, sync sumber, ganti aksen, workspace..."
            className="cmd-input w-full bg-transparent text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/70"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Bersihkan pencarian"
              className="rounded p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="kbd-cap shrink-0">ESC</kbd>
        </div>

        {/* Scoped Filter Strip (Tab to cycle) */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 px-3 py-2">
          {SCOPE_TABS.map((t) => {
            const active = scope === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setScope(t.id)}
                className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Results List */}
        <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-xs text-[var(--fg-secondary)]">
                Tidak ada perintah cocok dengan &ldquo;{query}&rdquo;.
              </p>
              {scope !== 'all' && (
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className="btn-ghost mt-2 !min-h-7 !px-2.5 !text-xs text-[var(--fg-primary)]"
                >
                  Cari di semua kategori
                </button>
              )}
            </div>
          ) : (
            grouped.map(([groupName, rows]) => (
              <div key={groupName} className="mb-2.5 last:mb-0">
                <p className="flex items-center gap-1.5 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
                  {groupName === 'Terakhir Dipakai' && <Clock className="h-3 w-3" />}
                  {groupName}
                </p>
                <div className="space-y-0.5">
                  {rows.map(({ item, flatIndex }) => {
                    const Icon = item.icon;
                    const isSelected = flatIndex === selectedIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-selected={isSelected}
                        onMouseEnter={() => setSelectedIdx(flatIndex)}
                        onClick={() => executeItem(item)}
                        className={`cmd-row flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left ${
                          isSelected
                            ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                            : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                            {item.swatch ? (
                              <span
                                className="h-3 w-3 rounded-full ring-1 ring-white/20"
                                style={{ backgroundColor: item.swatch }}
                              />
                            ) : item.platformIcon ? (
                              <PlatformIcon
                                platform={item.platformIcon}
                                size={14}
                                branded={item.platformIcon !== 'x' && item.platformIcon !== 'threads' && item.platformIcon !== 'github-releases'}
                              />
                            ) : Icon ? (
                              <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                            ) : null}
                          </span>
                          <span className="min-w-0">
                            <span className="flex items-center gap-2">
                              <span className="truncate text-xs font-medium text-[var(--fg-primary)]">
                                {highlightMatch(item.label, query)}
                              </span>
                              {item.statusDot && (
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                    item.statusDot === 'live'
                                      ? 'bg-[var(--signal-live)]'
                                      : item.statusDot === 'err'
                                        ? 'bg-[var(--signal-err)]'
                                        : 'bg-[var(--fg-secondary)]'
                                  }`}
                                />
                              )}
                            </span>
                            {item.subtitle && (
                              <span className="block truncate text-[11px] text-[var(--fg-secondary)]">
                                {item.subtitle}
                              </span>
                            )}
                          </span>
                        </span>

                        <span className="flex shrink-0 items-center gap-1.5">
                          {item.badge && (
                            <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                              {item.badge}
                            </span>
                          )}
                          {item.active && (
                            <span
                              style={{
                                color: 'var(--signal-live)',
                                backgroundColor: 'var(--signal-live-bg)',
                                borderColor: 'var(--signal-live-border)',
                              }}
                              className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                            >
                              Aktif
                            </span>
                          )}
                          {item.shortcut && <kbd className="kbd-cap">{item.shortcut}</kbd>}
                          {isSelected && (
                            <kbd className="kbd-cap" aria-hidden="true">
                              <CornerDownLeft className="h-2.5 w-2.5" />
                            </kbd>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Keybind Legend & Live Result Counter */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-3.5 py-2 text-[11px] text-[var(--fg-secondary)]">
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <kbd className="kbd-cap">↑↓</kbd>
              <span>pilih</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="kbd-cap">Tab</kbd>
              <span>filter</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="kbd-cap">↵</kbd>
              <span>jalankan</span>
            </span>
          </span>
          <span className="font-mono text-[10px] tabular-nums">
            {filtered.length} perintah
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
}
