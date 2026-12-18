import { memo, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Menu } from '@animate-ui/react/primitives/base-ui/menu';
import { Tooltip } from '@animate-ui/react/primitives/base-ui/tooltip';
import { RippleButton, RippleButtonRipples } from '@animate-ui/react/primitives/buttons/ripple';
import {
  ReducedMotionConfig,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  Check,
  ChevronsUpDown,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  PauseCircle,
  PlayCircle,
  Search,
  ShieldCheck,
  Star,
} from 'lucide-react';
import type { RelayMode, WorkspaceRecord } from '../../../src/shared/types';
import type { TabKey, ThemeMode } from '../App';
import { NavIcon } from './NavIcons';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { ThemeIconSwap } from './ThemeIconSwap';
import { TrakteerMark } from './trakteer-shared';

interface NavBadge {
  text: string;
  danger?: boolean;
}

interface SidebarProps {
  tab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  onPrefetchTab?: (tab: TabKey) => void;
  getCount: (key: TabKey) => NavBadge | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  relayMode: RelayMode;
  switchingMode: boolean;
  onSelectMode: (mode: RelayMode) => void;
  workspaces: WorkspaceRecord[];
  workspaceId: string;
  onSelectWorkspace: (id: string) => void;
  onWorkspaceChanged: () => void;
  onOpenCommandPalette: () => void;
  onOpenTrakteer: () => void;
  githubStats: { stars: number | null; url: string };
  authEnabled: boolean;
  onLockNow: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  isMac: boolean;
  onNotify: (msg: string, isError?: boolean) => void;
}

const NAV_GROUPS: Array<{
  id: string;
  label?: string;
  items: Array<{ key: TabKey; label: string; shortcut: string }>;
}> = [
  {
    id: 'main',
    items: [
      { key: 'overview', label: 'Overview', shortcut: '1' },
      { key: 'compose', label: 'Compose', shortcut: '2' },
      { key: 'inbox', label: 'Inbox WA', shortcut: '0' },
    ],
  },
  {
    id: 'pipeline',
    label: 'Pipeline',
    items: [
      { key: 'sources', label: 'Sources', shortcut: '3' },
      { key: 'destinations', label: 'Destinations', shortcut: '4' },
      { key: 'routes', label: 'Routes', shortcut: '5' },
      { key: 'queue', label: 'Queue', shortcut: '6' },
    ],
  },
  {
    id: 'system',
    label: 'Sistem',
    items: [
      { key: 'analytics', label: 'Analytics', shortcut: '7' },
      { key: 'lookup', label: 'Cek Nomor', shortcut: '8' },
      { key: 'settings', label: 'Settings', shortcut: '9' },
    ],
  },
];

const ENGINE_MODES: Array<{
  key: RelayMode;
  label: string;
  shortDesc: string;
  dotColor: string;
  icon: typeof PlayCircle;
}> = [
  {
    key: 'autopilot',
    label: 'Autopilot',
    shortDesc: 'Terbit otomatis',
    dotColor: 'var(--signal-live)',
    icon: PlayCircle,
  },
  {
    key: 'review',
    label: 'Kurasi',
    shortDesc: 'Masuk Draft dulu',
    dotColor: 'var(--signal-warn)',
    icon: ShieldCheck,
  },
  {
    key: 'paused',
    label: 'Standby',
    shortDesc: 'Polling dijeda',
    dotColor: 'var(--fg-secondary)',
    icon: PauseCircle,
  },
];

function RailTooltip({
  label,
  shortcut,
  enabled,
  side = 'right',
  children,
}: {
  label: string;
  shortcut?: string;
  enabled: boolean;
  side?: 'right' | 'top' | 'bottom';
  children: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={<span className="inline-flex w-full justify-center" />}>
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={12} className="z-50">
          <Tooltip.Popup className="base-tooltip">
            <span>{label}</span>
            {shortcut && <kbd className="kbd-cap ml-2">{shortcut}</kbd>}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export const Sidebar = memo(function Sidebar({
  tab,
  onSelectTab,
  onPrefetchTab,
  getCount,
  collapsed,
  onToggleCollapse,
  relayMode,
  switchingMode,
  onSelectMode,
  workspaces,
  workspaceId,
  onSelectWorkspace,
  onWorkspaceChanged,
  onOpenCommandPalette,
  onOpenTrakteer,
  githubStats,
  authEnabled,
  onLockNow,
  theme,
  onToggleTheme,
  isMac,
  onNotify,
}: SidebarProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const activeModeMeta = ENGINE_MODES.find((m) => m.key === relayMode) ?? ENGINE_MODES[0];
  const ActiveModeIcon = activeModeMeta.icon;

  return (
    <ReducedMotionConfig>
      <Tooltip.Provider delay={140} closeDelay={50}>
        <aside
          data-collapsed={collapsed ? 'true' : 'false'}
          className={`sidebar-shell hidden overflow-x-hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:flex-col lg:bg-[var(--bg-rail)] ${
            collapsed ? 'lg:w-[72px]' : 'lg:w-[244px]'
          }`}
        >
          {/* Top Brand + Quick Controls */}
          <div
            className={`flex shrink-0 items-center pt-3.5 pb-2.5 ${
              collapsed ? 'flex-col gap-2 px-3' : 'justify-between gap-1 px-3'
            }`}
          >
            <RailTooltip label="RelayHub · Ganti Workspace" enabled={collapsed}>
              <WorkspaceSwitcher
                workspaces={workspaces}
                activeId={workspaceId}
                relayMode={relayMode}
                collapsed={collapsed}
                onSelect={onSelectWorkspace}
                onChanged={onWorkspaceChanged}
                onNotify={onNotify}
              />
            </RailTooltip>

            {!collapsed && (
              <div className="flex shrink-0 items-center gap-0.5">
                <Tooltip.Root>
                  <Tooltip.Trigger
                    aria-label="Cari perintah"
                    onClick={onOpenCommandPalette}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-[transform,color,background-color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:scale-92"
                  >
                    <Search className="h-3.5 w-3.5" strokeWidth={1.8} />
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Positioner side="bottom" sideOffset={6} className="z-50">
                      <Tooltip.Popup className="base-tooltip">
                        <span>Command Palette</span>
                        <kbd className="kbd-cap ml-2">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
                      </Tooltip.Popup>
                    </Tooltip.Positioner>
                  </Tooltip.Portal>
                </Tooltip.Root>

                <Tooltip.Root>
                  <Tooltip.Trigger
                    aria-label="Ciutkan sidebar"
                    data-sfx="none"
                    onClick={onToggleCollapse}
                    className="group flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-[transform,color,background-color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:scale-92"
                  >
                    <PanelLeftClose
                      className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-x-0.5"
                      strokeWidth={1.8}
                    />
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Positioner side="bottom" sideOffset={6} className="z-50">
                      <Tooltip.Popup className="base-tooltip">
                        <span>Ciutkan sidebar</span>
                        <kbd className="kbd-cap ml-2">[</kbd>
                      </Tooltip.Popup>
                    </Tooltip.Positioner>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </div>
            )}

            {collapsed && (
              <RailTooltip
                label="Command Palette"
                shortcut={isMac ? '⌘K' : 'Ctrl K'}
                enabled
              >
                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  aria-label="Buka Command Palette"
                  className="mx-auto flex h-8 w-10 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/55 text-[var(--fg-secondary)] transition-[transform,color,border-color,background-color] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)] active:scale-95"
                >
                  <Search className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
              </RailTooltip>
            )}
          </div>

          {/* Navigation Rail (Crisp Centered 40x40 Squircles when Collapsed; Airy Rows when Expanded) */}
          <nav
            aria-label="Navigasi utama"
            className={`no-scrollbar flex-1 overflow-y-auto pt-1 pb-4 ${
              collapsed ? 'px-3' : 'px-3'
            }`}
          >
            <div className={collapsed ? 'space-y-3' : 'space-y-5'}>
              {NAV_GROUPS.map((group, groupIdx) => (
                <div key={group.id}>
                  {collapsed ? (
                    groupIdx > 0 && (
                      <div
                        aria-hidden="true"
                        className="mx-auto mb-3 h-px w-6 bg-[var(--border-hairline)]"
                      />
                    )
                  ) : (
                    group.label && (
                      <p className="mb-1.5 px-2.5 text-[11px] font-medium tracking-[0.01em] text-[var(--fg-secondary)]/65">
                        {group.label}
                      </p>
                    )
                  )}

                  <div className={collapsed ? 'flex flex-col items-center gap-1' : 'space-y-0.5'}>
                    {group.items.map(({ key, label, shortcut }) => {
                      const active = tab === key;
                      const badge = getCount(key);
                      return (
                        <RailTooltip
                          key={key}
                          label={badge ? `${label} · ${badge.text}` : label}
                          shortcut={shortcut}
                          enabled={collapsed}
                        >
                          <div
                            className={collapsed ? 'relative h-10 w-10' : 'relative w-full'}
                            onMouseEnter={onPrefetchTab ? () => onPrefetchTab(key) : undefined}
                            onFocus={onPrefetchTab ? () => onPrefetchTab(key) : undefined}
                          >
                            {active && (
                              <>
                                <motion.span
                                  layoutId="sidebar-active-pill"
                                  transition={
                                    prefersReducedMotion ? transition.instant : spring.thumb
                                  }
                                  aria-hidden="true"
                                  className={
                                    collapsed
                                      ? 'sidebar-active-pill !rounded-xl'
                                      : 'sidebar-active-pill'
                                  }
                                />
                                <motion.span
                                  layoutId="sidebar-active-rail"
                                  transition={
                                    prefersReducedMotion ? transition.instant : spring.thumb
                                  }
                                  aria-hidden="true"
                                  className={
                                    collapsed
                                      ? 'sidebar-liquid-rail-edge'
                                      : 'sidebar-liquid-rail'
                                  }
                                />
                              </>
                            )}

                            <RippleButton
                              type="button"
                              tapScale={scale.choice}
                              transition={spring.press}
                              onClick={() => onSelectTab(key)}
                              aria-current={active ? 'page' : undefined}
                              className={`group relative z-10 flex cursor-pointer items-center transition-[color,background-color] duration-150 ${
                                collapsed
                                  ? 'h-10 w-10 justify-center rounded-xl'
                                  : 'h-9 w-full justify-between rounded-[10px] pl-3 pr-2.5 text-[13.5px]'
                              } ${
                                active
                                  ? 'font-medium text-[var(--fg-primary)]'
                                  : 'font-normal text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                              }`}
                            >
                              <RippleButtonRipples scale={8} className="liquid-ripple-wave" />

                              <span
                                className={`relative z-10 flex items-center ${
                                  collapsed ? 'justify-center' : 'min-w-0 gap-2.5'
                                }`}
                              >
                                <span
                                  className={`inline-flex shrink-0 items-center justify-center transition-transform duration-150 ${
                                    active
                                      ? 'scale-[1.04]'
                                      : 'group-hover:scale-[1.06]'
                                  }`}
                                >
                                  <NavIcon
                                    name={key}
                                    active={active}
                                    size={collapsed ? 19 : 17}
                                    className={`shrink-0 transition-colors duration-150 ${
                                      active
                                        ? 'text-[var(--signal-live)]'
                                        : 'text-[var(--fg-secondary)] group-hover:text-[var(--fg-primary)]'
                                    }`}
                                  />
                                </span>
                                {!collapsed && (
                                  <span className="sidebar-label-pop truncate">{label}</span>
                                )}
                              </span>

                              {!collapsed && badge && (
                                <span
                                  className={`relative z-10 rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${
                                    badge.danger
                                      ? 'bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                                      : active
                                        ? 'bg-[var(--bg-elevated)] text-[var(--fg-primary)]'
                                        : 'text-[var(--fg-secondary)]/85'
                                  }`}
                                >
                                  {badge.text}
                                </span>
                              )}

                              {collapsed && badge && (
                                <span
                                  aria-hidden="true"
                                  className={`absolute top-1.5 right-1.5 z-10 h-1.5 w-1.5 rounded-full ring-2 ring-[var(--bg-rail)] ${
                                    badge.danger ? 'bg-[var(--signal-err)]' : 'bg-[var(--signal-live)]'
                                  }`}
                                />
                              )}
                            </RippleButton>
                          </div>
                        </RailTooltip>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </nav>

          {/* Bottom Dock: Sculpted Floating Pod when Collapsed, Calm Utility Bar when Expanded */}
          <div className="shrink-0 px-3 pb-3">
            {collapsed ? (
              <div className="mx-auto flex w-12 flex-col items-center gap-1 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 p-1.5 shadow-[0_8px_24px_-10px_rgba(0,0,0,0.45)]">
                <Menu.Root>
                  <RailTooltip
                    label={`Mode: ${activeModeMeta.label} (${activeModeMeta.shortDesc})`}
                    enabled
                  >
                    <Menu.Trigger
                      disabled={switchingMode}
                      aria-label={`Mode Operasi: ${activeModeMeta.label}`}
                      className="relative flex h-9 w-9 items-center justify-center rounded-xl transition-[transform,background-color] duration-150 hover:bg-[var(--bg-hover)] active:scale-92 data-[popup-open]:bg-[var(--bg-active)]"
                    >
                      <ActiveModeIcon
                        className="h-4 w-4"
                        style={{ color: activeModeMeta.dotColor }}
                        strokeWidth={1.9}
                      />
                      {relayMode === 'autopilot' && (
                        <span
                          aria-hidden="true"
                          className="live-dot absolute right-1.5 bottom-1.5 h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: activeModeMeta.dotColor }}
                        />
                      )}
                    </Menu.Trigger>
                  </RailTooltip>

                  <Menu.Portal>
                    <Menu.Positioner side="right" align="end" sideOffset={14} className="z-50">
                      <Menu.Popup className="base-popup w-56 p-1.5">
                        <Menu.Group>
                          <Menu.GroupLabel className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                            Mode Operasi
                          </Menu.GroupLabel>
                          <Menu.RadioGroup
                            value={relayMode}
                            onValueChange={(next) => {
                              if (next === 'autopilot' || next === 'review' || next === 'paused') {
                                onSelectMode(next);
                              }
                            }}
                            className="space-y-0.5"
                          >
                            {ENGINE_MODES.map(({ key, label, shortDesc, dotColor, icon: ModeIcon }) => (
                              <Menu.RadioItem key={key} value={key} className="base-menu-item">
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
                                <Menu.RadioItemIndicator className="shrink-0 text-[var(--signal-live)]">
                                  <Check className="h-3.5 w-3.5" />
                                </Menu.RadioItemIndicator>
                              </Menu.RadioItem>
                            ))}
                          </Menu.RadioGroup>
                        </Menu.Group>
                      </Menu.Popup>
                    </Menu.Positioner>
                  </Menu.Portal>
                </Menu.Root>

                <RailTooltip label={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'} enabled>
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--fg-secondary)] transition-[transform,color,background-color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:scale-92"
                  >
                    <ThemeIconSwap theme={theme} className="h-4 w-4" />
                  </button>
                </RailTooltip>

                {authEnabled && (
                  <RailTooltip label="Kunci Dashboard" enabled>
                    <button
                      type="button"
                      onClick={onLockNow}
                      aria-label="Kunci dashboard"
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--fg-secondary)] transition-[transform,color,background-color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:scale-92"
                    >
                      <LogOut className="h-4 w-4" />
                    </button>
                  </RailTooltip>
                )}

                <div aria-hidden="true" className="my-0.5 h-px w-6 bg-[var(--border-hairline)]" />

                <RailTooltip label="Perluas sidebar" shortcut="[" enabled>
                  <button
                    type="button"
                    data-sfx="none"
                    onClick={onToggleCollapse}
                    aria-label="Perluas sidebar"
                    className="group flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-elevated)]/80 text-[var(--fg-primary)] transition-[transform,background-color] duration-150 hover:bg-[var(--bg-active)] active:scale-92"
                  >
                    <PanelLeftOpen className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </button>
                </RailTooltip>
              </div>
            ) : (
              <div className="space-y-2">
                <Menu.Root>
                  <Menu.Trigger
                    disabled={switchingMode}
                    aria-label={`Mode Operasi: ${activeModeMeta.label}`}
                    className="group flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] data-[popup-open]:bg-[var(--bg-surface)]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <ActiveModeIcon
                        className="h-4 w-4 shrink-0"
                        style={{ color: activeModeMeta.dotColor }}
                        strokeWidth={1.9}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-[var(--fg-primary)]">
                          {activeModeMeta.label}
                        </span>
                        <span className="block truncate text-[10.5px] leading-tight text-[var(--fg-secondary)]">
                          {activeModeMeta.shortDesc}
                        </span>
                      </span>
                    </span>
                    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)] transition-colors group-hover:text-[var(--fg-primary)]" />
                  </Menu.Trigger>

                  <Menu.Portal>
                    <Menu.Positioner side="top" align="start" sideOffset={8} className="z-50">
                      <Menu.Popup className="base-popup w-56 p-1.5">
                        <Menu.Group>
                          <Menu.GroupLabel className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                            Mode Operasi
                          </Menu.GroupLabel>
                          <Menu.RadioGroup
                            value={relayMode}
                            onValueChange={(next) => {
                              if (next === 'autopilot' || next === 'review' || next === 'paused') {
                                onSelectMode(next);
                              }
                            }}
                            className="space-y-0.5"
                          >
                            {ENGINE_MODES.map(({ key, label, shortDesc, dotColor, icon: ModeIcon }) => (
                              <Menu.RadioItem key={key} value={key} className="base-menu-item">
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
                                <Menu.RadioItemIndicator className="shrink-0 text-[var(--signal-live)]">
                                  <Check className="h-3.5 w-3.5" />
                                </Menu.RadioItemIndicator>
                              </Menu.RadioItem>
                            ))}
                          </Menu.RadioGroup>
                        </Menu.Group>
                      </Menu.Popup>
                    </Menu.Positioner>
                  </Menu.Portal>
                </Menu.Root>

                <div className="flex items-center justify-between gap-1 px-0.5 pt-0.5">
                  <a
                    href={githubStats.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1.5 font-mono text-[11px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5 shrink-0 fill-current">
                      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
                    </svg>
                    <span className="truncate">v2.3</span>
                    {githubStats.stars !== null && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] tabular-nums">
                        <Star className="h-2.5 w-2.5 text-[var(--signal-warn)]" />
                        {githubStats.stars.toLocaleString('id-ID')}
                      </span>
                    )}
                  </a>

                  <div className="flex items-center gap-0.5">
                    <Tooltip.Root>
                      <Tooltip.Trigger
                        aria-label="Dukung RelayHub di Trakteer"
                        onClick={onOpenTrakteer}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                      >
                        <TrakteerMark size="xs" />
                      </Tooltip.Trigger>
                      <Tooltip.Portal>
                        <Tooltip.Positioner side="top" sideOffset={8} className="z-50">
                          <Tooltip.Popup className="base-tooltip">Dukung di Trakteer</Tooltip.Popup>
                        </Tooltip.Positioner>
                      </Tooltip.Portal>
                    </Tooltip.Root>

                    {authEnabled && (
                      <Tooltip.Root>
                        <Tooltip.Trigger
                          aria-label="Kunci dashboard"
                          onClick={onLockNow}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                        </Tooltip.Trigger>
                        <Tooltip.Portal>
                          <Tooltip.Positioner side="top" sideOffset={8} className="z-50">
                            <Tooltip.Popup className="base-tooltip">Kunci dashboard</Tooltip.Popup>
                          </Tooltip.Positioner>
                        </Tooltip.Portal>
                      </Tooltip.Root>
                    )}

                    <Tooltip.Root>
                      <Tooltip.Trigger
                        aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
                        onClick={onToggleTheme}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                      >
                        <ThemeIconSwap theme={theme} className="h-3.5 w-3.5" />
                      </Tooltip.Trigger>
                      <Tooltip.Portal>
                        <Tooltip.Positioner side="top" sideOffset={8} className="z-50">
                          <Tooltip.Popup className="base-tooltip">
                            {theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
                          </Tooltip.Popup>
                        </Tooltip.Positioner>
                      </Tooltip.Portal>
                    </Tooltip.Root>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </Tooltip.Provider>
    </ReducedMotionConfig>
  );
});
