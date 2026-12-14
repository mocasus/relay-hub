import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { Menu } from '@animate-ui/react/primitives/base-ui/menu';
import { Tooltip } from '@animate-ui/react/primitives/base-ui/tooltip';
import {
  ReducedMotionConfig,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  Activity,
  BarChart3,
  Check,
  ChevronsUpDown,
  GitBranch,
  ListChecks,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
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
} from 'lucide-react';
import type { RelayMode, WorkspaceRecord } from '../../../src/shared/types';
import type { TabKey, ThemeMode } from '../App';
import { RelayHubLogo } from './RelayHubLogo';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { TrakteerMark } from './trakteer-shared';

interface NavBadge {
  text: string;
  danger?: boolean;
}

interface SidebarProps {
  tab: TabKey;
  onSelectTab: (tab: TabKey) => void;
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
  label: string;
  items: Array<{ key: TabKey; label: string; shortcut: string; icon: typeof Activity }>;
}> = [
  {
    id: 'main',
    label: 'Utama',
    items: [
      { key: 'overview', label: 'Overview', shortcut: '1', icon: Activity },
      { key: 'compose', label: 'Compose', shortcut: '2', icon: PenSquare },
    ],
  },
  {
    id: 'pipeline',
    label: 'Pipeline',
    items: [
      { key: 'sources', label: 'Sources', shortcut: '3', icon: Radio },
      { key: 'destinations', label: 'Destinations', shortcut: '4', icon: Send },
      { key: 'routes', label: 'Routes', shortcut: '5', icon: GitBranch },
      { key: 'queue', label: 'Queue', shortcut: '6', icon: ListChecks },
    ],
  },
  {
    id: 'system',
    label: 'Sistem',
    items: [
      { key: 'analytics', label: 'Analytics', shortcut: '7', icon: BarChart3 },
      { key: 'settings', label: 'Settings', shortcut: '8', icon: Settings },
    ],
  },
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

function RailTooltip({
  label,
  shortcut,
  enabled,
  children,
}: {
  label: string;
  shortcut?: string;
  enabled: boolean;
  children: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={<span className="block w-full" />}>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="right" sideOffset={10} className="z-50">
          <Tooltip.Popup className="base-tooltip">
            <span>{label}</span>
            {shortcut && <kbd className="kbd-cap ml-2">{shortcut}</kbd>}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function Sidebar({
  tab,
  onSelectTab,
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

  return (
    <ReducedMotionConfig>
      <Tooltip.Provider delay={180} closeDelay={70}>
        <aside
          data-collapsed={collapsed ? 'true' : 'false'}
          className={`sidebar-shell hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:flex-col lg:border-r lg:border-[var(--border-hairline)] lg:bg-[var(--bg-rail)] ${
            collapsed ? 'lg:w-[68px]' : 'lg:w-[248px]'
          }`}
        >
          {/* Brand Header + Collapse Toggle */}
          <div
            className={`flex h-14 shrink-0 items-center border-b border-[var(--border-hairline)] ${
              collapsed ? 'justify-center px-2' : 'justify-between px-4'
            }`}
          >
            {collapsed ? (
              <RailTooltip label="Perluas Sidebar" shortcut="[" enabled>
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label="Perluas sidebar"
                  className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <RelayHubLogo size={22} withWordmark={false} mode={relayMode} />
                </button>
              </RailTooltip>
            ) : (
              <>
                <div className="flex min-w-0 items-center gap-2">
                  <RelayHubLogo size={22} mode={relayMode} />
                  <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                    v2.2
                  </span>
                </div>

                <Tooltip.Root>
                  <Tooltip.Trigger
                    aria-label="Ciutkan sidebar"
                    onClick={onToggleCollapse}
                    className="btn-ghost !min-h-7 !px-1.5"
                  >
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Positioner side="right" sideOffset={8} className="z-50">
                      <Tooltip.Popup className="base-tooltip">
                        <span>Ciutkan sidebar</span>
                        <kbd className="kbd-cap ml-2">[</kbd>
                      </Tooltip.Popup>
                    </Tooltip.Positioner>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </>
            )}
          </div>

          {/* Workspace Switcher (Base UI Popover) + Command Palette Trigger */}
          <div
            className={`space-y-2 border-b border-[var(--border-hairline)] py-2.5 ${
              collapsed ? 'px-2' : 'px-3'
            }`}
          >
            <RailTooltip label="Ganti Workspace" enabled={collapsed}>
              <WorkspaceSwitcher
                workspaces={workspaces}
                activeId={workspaceId}
                collapsed={collapsed}
                onSelect={onSelectWorkspace}
                onChanged={onWorkspaceChanged}
                onNotify={onNotify}
              />
            </RailTooltip>

            <RailTooltip
              label="Command Palette"
              shortcut={isMac ? '⌘K' : 'Ctrl K'}
              enabled={collapsed}
            >
              <motion.button
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                transition={spring.press}
                onClick={onOpenCommandPalette}
                aria-label="Buka Command Palette (Ctrl+K)"
                className={
                  collapsed
                    ? 'mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]'
                    : 'group flex min-h-8 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]'
                }
              >
                {collapsed ? (
                  <Search className="h-3.5 w-3.5" strokeWidth={1.8} />
                ) : (
                  <>
                    <span className="flex min-w-0 items-center gap-2">
                      <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                      <span className="truncate">Cari perintah...</span>
                    </span>
                    <kbd className="kbd-cap shrink-0">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
                  </>
                )}
              </motion.button>
            </RailTooltip>
          </div>

          {/* Grouped Navigation with Animate UI Spring Active Pill */}
          <nav
            aria-label="Navigasi utama"
            className={`no-scrollbar flex-1 overflow-y-auto py-3 ${collapsed ? 'px-2' : 'px-3'}`}
          >
            <div className="space-y-4">
              {NAV_GROUPS.map((group, groupIdx) => (
                <div key={group.id}>
                  {collapsed ? (
                    groupIdx > 0 && (
                      <div
                        aria-hidden="true"
                        className="mx-auto mb-2.5 h-px w-6 bg-[var(--border-hairline)]"
                      />
                    )
                  ) : (
                    <p className="mb-1.5 px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--fg-secondary)]/80">
                      {group.label}
                    </p>
                  )}

                  <div className="space-y-0.5">
                    {group.items.map(({ key, label, shortcut, icon: Icon }) => {
                      const active = tab === key;
                      const badge = getCount(key);
                      return (
                        <RailTooltip
                          key={key}
                          label={badge ? `${label} (${badge.text})` : label}
                          shortcut={shortcut}
                          enabled={collapsed}
                        >
                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: scale.choice }}
                            transition={spring.press}
                            onClick={() => onSelectTab(key)}
                            aria-current={active ? 'page' : undefined}
                            className={`group relative flex h-9 w-full items-center rounded-lg text-[13px] font-medium transition-colors ${
                              collapsed ? 'justify-center px-0' : 'justify-between px-2.5'
                            } ${
                              active
                                ? 'text-[var(--fg-primary)]'
                                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="sidebar-active-pill"
                                transition={
                                  prefersReducedMotion ? transition.instant : spring.selection
                                }
                                aria-hidden="true"
                                className="sidebar-active-pill"
                              />
                            )}

                            <span
                              className={`relative z-10 flex items-center ${
                                collapsed ? 'justify-center' : 'min-w-0 gap-2.5'
                              }`}
                            >
                              <Icon
                                className={`h-4 w-4 shrink-0 transition-colors ${
                                  active ? 'text-[var(--signal-live)]' : ''
                                }`}
                                strokeWidth={1.75}
                              />
                              {!collapsed && <span className="truncate">{label}</span>}
                            </span>

                            {!collapsed && badge && (
                              <span
                                className={`relative z-10 rounded-md px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                                  badge.danger
                                    ? 'bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                                    : active
                                      ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                                      : 'text-[var(--fg-secondary)]'
                                }`}
                              >
                                {badge.text}
                              </span>
                            )}

                            {collapsed && badge && (
                              <span
                                aria-hidden="true"
                                className={`absolute top-1.5 right-1.5 z-10 h-1.5 w-1.5 rounded-full ${
                                  badge.danger ? 'bg-[var(--signal-err)]' : 'bg-[var(--signal-live)]'
                                }`}
                              />
                            )}
                          </motion.button>
                        </RailTooltip>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </nav>

          {/* Engine Mode Selector — Real Base UI Accessible Menu */}
          <div
            className={`border-t border-[var(--border-hairline)] pt-3 pb-2 ${
              collapsed ? 'px-2' : 'px-3'
            }`}
          >
            {!collapsed && (
              <p className="mb-1.5 px-1 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--fg-secondary)]/80">
                Mode Operasi
              </p>
            )}

            <Menu.Root>
              <RailTooltip
                label={`Mode: ${activeModeMeta.label} (${activeModeMeta.shortDesc})`}
                enabled={collapsed}
              >
                <Menu.Trigger
                  disabled={switchingMode}
                  aria-label={`Mode Operasi: ${activeModeMeta.label}`}
                  className={
                    collapsed
                      ? 'mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] data-[popup-open]:border-[var(--border-strong)] data-[popup-open]:bg-[var(--bg-elevated)]'
                      : 'group flex min-h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] data-[popup-open]:border-[var(--border-strong)] data-[popup-open]:bg-[var(--bg-elevated)]'
                  }
                >
                  {collapsed ? (
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 rounded-full ${relayMode === 'autopilot' ? 'live-dot' : ''}`}
                      style={{ backgroundColor: activeModeMeta.dotColor }}
                    />
                  ) : (
                    <>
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
                    </>
                  )}
                </Menu.Trigger>
              </RailTooltip>

              <Menu.Portal>
                <Menu.Positioner
                  side={collapsed ? 'right' : 'top'}
                  align={collapsed ? 'end' : 'start'}
                  sideOffset={collapsed ? 10 : 8}
                  className="z-50"
                >
                  <Menu.Popup className="base-popup w-56 p-1.5">
                    <Menu.Group>
                      <Menu.GroupLabel className="px-2.5 pt-1 pb-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
                        Pilih Mode Operasi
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
                          <Menu.RadioItem
                            key={key}
                            value={key}
                            className="base-menu-item"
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
                            <Menu.RadioItemIndicator className="shrink-0">
                              <Check className="h-3.5 w-3.5" style={{ color: dotColor }} />
                            </Menu.RadioItemIndicator>
                          </Menu.RadioItem>
                        ))}
                      </Menu.RadioGroup>
                    </Menu.Group>
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          </div>

          {/* Support Trakteer */}
          <div className={collapsed ? 'px-2 pb-2.5' : 'px-3 pb-2.5'}>
            <RailTooltip label="Dukung RelayHub di Trakteer" enabled={collapsed}>
              <button
                type="button"
                onClick={onOpenTrakteer}
                aria-label="Dukung pengembangan RelayHub di Trakteer"
                className={
                  collapsed
                    ? 'mx-auto flex h-8 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                    : 'flex min-h-8 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                }
              >
                <span className="flex min-w-0 items-center gap-2">
                  <TrakteerMark size="xs" />
                  {!collapsed && (
                    <span className="truncate text-xs font-medium text-[var(--fg-primary)]">
                      Dukung
                    </span>
                  )}
                </span>
                {!collapsed && (
                  <span className="shrink-0 font-mono text-[10px] text-[var(--fg-secondary)]">
                    Trakteer
                  </span>
                )}
              </button>
            </RailTooltip>
          </div>

          {/* Footer Utilities */}
          <div
            className={`border-t border-[var(--border-hairline)] py-2.5 ${
              collapsed
                ? 'flex flex-col items-center gap-1.5 px-2'
                : 'flex items-center justify-between gap-2 px-3.5'
            }`}
          >
            {collapsed ? (
              <>
                <RailTooltip label="Perluas Sidebar" shortcut="[" enabled>
                  <button
                    type="button"
                    onClick={onToggleCollapse}
                    aria-label="Perluas sidebar"
                    className="btn-ghost mx-auto !min-h-8 !w-9 !px-0"
                  >
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                  </button>
                </RailTooltip>

                <RailTooltip
                  label={theme === 'dark' ? 'Ganti ke Mode Terang' : 'Ganti ke Mode Gelap'}
                  enabled
                >
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
                    className="btn-ghost mx-auto !min-h-8 !w-9 !px-0"
                  >
                    {theme === 'dark' ? (
                      <Sun className="h-3.5 w-3.5" />
                    ) : (
                      <Moon className="h-3.5 w-3.5" />
                    )}
                  </button>
                </RailTooltip>

                {authEnabled && (
                  <RailTooltip label="Kunci Dashboard" enabled>
                    <button
                      type="button"
                      onClick={onLockNow}
                      aria-label="Kunci dashboard"
                      className="btn-ghost mx-auto !min-h-8 !w-9 !px-0"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                    </button>
                  </RailTooltip>
                )}
              </>
            ) : (
              <>
                <a
                  href={githubStats.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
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

                <div className="flex items-center gap-0.5">
                  {authEnabled && (
                    <Tooltip.Root>
                      <Tooltip.Trigger
                        aria-label="Kunci dashboard"
                        onClick={onLockNow}
                        className="btn-ghost !min-h-7 !px-1.5"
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
                      className="btn-ghost !min-h-7 !px-1.5"
                    >
                      {theme === 'dark' ? (
                        <Sun className="h-3.5 w-3.5" />
                      ) : (
                        <Moon className="h-3.5 w-3.5" />
                      )}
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
              </>
            )}
          </div>
        </aside>
      </Tooltip.Provider>
    </ReducedMotionConfig>
  );
}
