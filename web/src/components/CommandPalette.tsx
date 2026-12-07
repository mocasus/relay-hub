import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BarChart3,
  CornerDownLeft,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  ListChecks,
  Lock,
  Moon,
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
} from 'lucide-react';
import type {
  DestinationRecord,
  RelayMode,
  SourceRecord,
  WorkspaceRecord,
} from '../../../src/shared/types';
import type { TabKey, ThemeMode } from '../App';

interface CommandItem {
  id: string;
  group: 'Navigasi' | 'Mode Operasi' | 'Workspace' | 'Aksi Cepat' | 'Sumber' | 'Tujuan';
  label: string;
  subtitle?: string;
  shortcut?: string;
  icon: typeof Activity;
  active?: boolean;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  activeTab: TabKey;
  relayMode: RelayMode;
  theme: ThemeMode;
  privacyHidden: boolean;
  authEnabled: boolean;
  workspaces: WorkspaceRecord[];
  activeWorkspaceId: string;
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  onClose: () => void;
  onNavigate: (tab: TabKey) => void;
  onSelectMode: (mode: RelayMode) => void;
  onSelectWorkspace: (wsId: string) => void;
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
  onRefresh: () => void;
  onOpenQr: () => void;
  onLockNow: () => void;
}

export function CommandPalette({
  open,
  activeTab,
  relayMode,
  theme,
  privacyHidden,
  authEnabled,
  workspaces,
  activeWorkspaceId,
  sources,
  destinations,
  onClose,
  onNavigate,
  onSelectMode,
  onSelectWorkspace,
  onToggleTheme,
  onTogglePrivacy,
  onRefresh,
  onOpenQr,
  onLockNow,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const allItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      { id: 'nav-overview', group: 'Navigasi', label: 'Overview', subtitle: 'Ringkasan metrik & alur relay', shortcut: '1', icon: Activity, active: activeTab === 'overview', onSelect: () => onNavigate('overview') },
      { id: 'nav-compose', group: 'Navigasi', label: 'Compose', subtitle: 'Tulis broadcast & jadwal berulang', shortcut: '2', icon: PenSquare, active: activeTab === 'compose', onSelect: () => onNavigate('compose') },
      { id: 'nav-sources', group: 'Navigasi', label: 'Sources', subtitle: 'Kelola 10 platform sumber', shortcut: '3', icon: Radio, active: activeTab === 'sources', onSelect: () => onNavigate('sources') },
      { id: 'nav-destinations', group: 'Navigasi', label: 'Destinations', subtitle: 'Saluran WA, Grup, Telegram, Discord', shortcut: '4', icon: Send, active: activeTab === 'destinations', onSelect: () => onNavigate('destinations') },
      { id: 'nav-routes', group: 'Navigasi', label: 'Routes', subtitle: 'Aturan fan-out, filter & template', shortcut: '5', icon: GitBranch, active: activeTab === 'routes', onSelect: () => onNavigate('routes') },
      { id: 'nav-queue', group: 'Navigasi', label: 'Queue', subtitle: 'Antrean kirim, draft & retry', shortcut: '6', icon: ListChecks, active: activeTab === 'queue', onSelect: () => onNavigate('queue') },
      { id: 'nav-analytics', group: 'Navigasi', label: 'Analytics', subtitle: 'Statistik 7 hari terakhir', shortcut: '7', icon: BarChart3, active: activeTab === 'analytics', onSelect: () => onNavigate('analytics') },
      { id: 'nav-settings', group: 'Navigasi', label: 'Settings', subtitle: 'Cookie X, Proxy, Watermark & Keamanan', shortcut: '8', icon: Settings, active: activeTab === 'settings', onSelect: () => onNavigate('settings') },

      { id: 'mode-auto', group: 'Mode Operasi', label: 'Mode Autopilot', subtitle: 'Terbit otomatis ke saluran', icon: PlayCircle, active: relayMode === 'autopilot', onSelect: () => onSelectMode('autopilot') },
      { id: 'mode-review', group: 'Mode Operasi', label: 'Mode Kurasi (Draft)', subtitle: 'Tahan di Draft sebelum terbit', icon: ShieldCheck, active: relayMode === 'review', onSelect: () => onSelectMode('review') },
      { id: 'mode-paused', group: 'Mode Operasi', label: 'Mode Standby (Jeda)', subtitle: 'Hentikan polling sementara', icon: PauseCircle, active: relayMode === 'paused', onSelect: () => onSelectMode('paused') },

      { id: 'act-refresh', group: 'Aksi Cepat', label: 'Segarkan Semua Data', subtitle: 'Muat ulang overview, sumber & antrean', shortcut: 'R', icon: RefreshCw, onSelect: onRefresh },
      { id: 'act-privacy', group: 'Aksi Cepat', label: privacyHidden ? 'Matikan Mode Privasi' : 'Nyalakan Mode Privasi (Blur)', subtitle: 'Sensor nomor WA, JID & proxy', shortcut: 'P', icon: privacyHidden ? Eye : EyeOff, onSelect: onTogglePrivacy },
      { id: 'act-theme', group: 'Aksi Cepat', label: theme === 'dark' ? 'Ganti ke Tema Terang' : 'Ganti ke Tema Gelap', subtitle: 'Ubah polaritas tampilan', icon: theme === 'dark' ? Sun : Moon, onSelect: onToggleTheme },
      { id: 'act-qr', group: 'Aksi Cepat', label: 'Hubungkan WhatsApp via QR', subtitle: 'Buka modal QR perangkat tertaut', icon: QrCode, onSelect: onOpenQr },
    ];

    if (authEnabled) {
      items.push({
        id: 'act-lock',
        group: 'Aksi Cepat',
        label: 'Kunci Dashboard Sekarang',
        subtitle: 'Keluar dari sesi login saat ini',
        icon: Lock,
        onSelect: onLockNow,
      });
    }

    for (const ws of workspaces) {
      items.push({
        id: `ws-${ws.id}`,
        group: 'Workspace',
        label: ws.name,
        subtitle: ws.id === activeWorkspaceId ? 'Workspace aktif saat ini' : 'Pindah ke workspace ini',
        icon: Layers,
        active: ws.id === activeWorkspaceId,
        onSelect: () => onSelectWorkspace(ws.id),
      });
    }

    for (const s of sources.slice(0, 8)) {
      items.push({
        id: `src-${s.id}`,
        group: 'Sumber',
        label: s.name,
        subtitle: `${s.type.toUpperCase()} · ${s.enabled ? 'Aktif' : 'Dijeda'}`,
        icon: Radio,
        onSelect: () => onNavigate('sources'),
      });
    }

    for (const d of destinations.slice(0, 8)) {
      items.push({
        id: `dst-${d.id}`,
        group: 'Tujuan',
        label: d.name,
        subtitle: `${d.type} · ${d.enabled ? 'Aktif' : 'Nonaktif'}`,
        icon: Send,
        onSelect: () => onNavigate('destinations'),
      });
    }

    return items;
  }, [
    activeTab,
    relayMode,
    theme,
    privacyHidden,
    authEnabled,
    workspaces,
    activeWorkspaceId,
    sources,
    destinations,
    onNavigate,
    onSelectMode,
    onSelectWorkspace,
    onToggleTheme,
    onTogglePrivacy,
    onRefresh,
    onOpenQr,
    onLockNow,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 16);
    return allItems.filter((item) => {
      const hay = `${item.label} ${item.subtitle ?? ''} ${item.group}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allItems, query]);

  const grouped = useMemo(() => {
    const map = new Map<CommandItem['group'], Array<{ item: CommandItem; flatIndex: number }>>();
    filtered.forEach((item, flatIndex) => {
      const list = map.get(item.group) ?? [];
      list.push({ item, flatIndex });
      map.set(item.group, list);
    });
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setQuery('');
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
        const picked = filtered[selectedIdx];
        onClose();
        picked.onSelect();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, selectedIdx, onClose]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIdx]);

  if (!open) return null;

  return createPortal(
    <div
      className="animate-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-[12vh] backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette RelayHub"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-cmd w-full max-w-lg overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
          <label htmlFor="cmd-palette-input" className="sr-only">
            Cari perintah, tab, sumber, atau workspace
          </label>
          <input
            ref={inputRef}
            id="cmd-palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik perintah, tab, workspace, sumber..."
            className="w-full rounded bg-transparent px-1 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/70"
          />
          <kbd className="kbd-cap shrink-0">ESC</kbd>
        </div>

        <div ref={listRef} className="max-h-[54vh] overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--fg-secondary)]">
              Tidak ada perintah cocok dengan &ldquo;{query}&rdquo;.
            </p>
          ) : (
            grouped.map(([groupName, rows]) => (
              <div key={groupName} className="mb-2 last:mb-0">
                <p className="px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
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
                        onClick={() => {
                          onClose();
                          item.onSelect();
                        }}
                        className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          isSelected
                            ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                            : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" strokeWidth={1.7} />
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-medium text-[var(--fg-primary)]">
                              {item.label}
                            </span>
                            {item.subtitle && (
                              <span className="block truncate text-[11px] text-[var(--fg-secondary)]">
                                {item.subtitle}
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {item.active && (
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--signal-live)]" />
                          )}
                          {item.shortcut && <kbd className="kbd-cap">{item.shortcut}</kbd>}
                          {isSelected && <CornerDownLeft className="h-3 w-3 text-[var(--fg-secondary)]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-3.5 py-2 text-[11px] text-[var(--fg-secondary)]">
          <span className="inline-flex items-center gap-2">
            <kbd className="kbd-cap">↑↓</kbd>
            <span>navigasi</span>
            <kbd className="kbd-cap">↵</kbd>
            <span>jalankan</span>
          </span>
          <span className="font-mono text-[10px]">RelayHub Command</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
