import { useState, type FormEvent } from 'react';
import { Popover } from '@animate-ui/react/primitives/base-ui/popover';
import { Check, ChevronDown, Plus, Trash2 } from 'lucide-react';
import type { RelayMode, WorkspaceRecord } from '../../../src/shared/types';
import { api } from '../api';
import { RelayHubLogo } from './RelayHubLogo';

interface WorkspaceSwitcherProps {
  workspaces: WorkspaceRecord[];
  activeId: string;
  relayMode?: RelayMode;
  collapsed?: boolean;
  onSelect: (id: string) => void;
  onChanged: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function WorkspaceSwitcher({
  workspaces,
  activeId,
  relayMode = 'autopilot',
  collapsed = false,
  onSelect,
  onChanged,
  onNotify,
}: WorkspaceSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const activeWs = workspaces.find((w) => w.id === activeId) ?? workspaces[0];
  const activeName = activeWs?.name || 'Default Workspace';

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setCreating(true);
    try {
      const { workspace } = await api.createWorkspace(trimmed);
      setNewName('');
      onSelect(workspace.id);
      onChanged();
      setOpen(false);
      onNotify(`Workspace "${workspace.name}" dibuat.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(ws: WorkspaceRecord) {
    if (ws.id === 'default') return;
    if (!window.confirm(`Hapus workspace "${ws.name}" beserta seluruh sumber, tujuan, dan route di dalamnya?`)) {
      return;
    }
    setBusyId(ws.id);
    try {
      await api.deleteWorkspace(ws.id);
      if (activeId === ws.id) onSelect('default');
      onChanged();
      onNotify(`Workspace "${ws.name}" dihapus.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={`RelayHub · Workspace ${activeName}`}
        className={
          collapsed
            ? 'mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 shadow-[0_2px_8px_-3px_rgba(0,0,0,0.45)] transition-[transform,border-color,background-color] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] active:scale-95 data-[popup-open]:border-[var(--signal-live-border)]'
            : 'group flex min-h-9 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-1 text-left transition-colors hover:bg-[var(--bg-hover)] data-[popup-open]:bg-[var(--bg-active)]'
        }
      >
        <RelayHubLogo size={20} withWordmark={false} mode={relayMode} />
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <span className="truncate text-[13.5px] font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
                RelayHub
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 text-[var(--fg-secondary)] transition-transform duration-150 group-data-[popup-open]:rotate-180 group-hover:text-[var(--fg-primary)]" />
            </div>
            <span className="block truncate text-[11px] leading-tight text-[var(--fg-secondary)]">
              {activeName}
            </span>
          </div>
        )}
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          side={collapsed ? 'right' : 'bottom'}
          align="start"
          sideOffset={collapsed ? 12 : 6}
          className="z-50"
        >
          <Popover.Popup className="base-popup w-64 space-y-2 p-2">
            <div className="flex items-center justify-between px-2 pt-1">
              <span className="text-[11px] font-medium text-[var(--fg-secondary)]">
                Workspace
              </span>
              <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                {workspaces.length}
              </span>
            </div>

            <div className="max-h-52 space-y-0.5 overflow-y-auto">
              {workspaces.map((ws) => {
                const selected = ws.id === activeId;
                const dotColor =
                  ws.relayMode === 'autopilot'
                    ? 'var(--signal-live)'
                    : ws.relayMode === 'review'
                      ? 'var(--signal-warn)'
                      : 'var(--fg-secondary)';
                return (
                  <div
                    key={ws.id}
                    className={`flex items-center justify-between gap-1 rounded-lg transition-colors ${
                      selected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(ws.id);
                        setOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-xs text-[var(--fg-primary)]"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: dotColor }}
                      />
                      <span className="truncate font-medium">{ws.name}</span>
                      {selected && (
                        <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-[var(--signal-live)]" />
                      )}
                    </button>

                    {ws.id !== 'default' && (
                      <button
                        type="button"
                        disabled={busyId === ws.id}
                        onClick={() => void handleDelete(ws)}
                        aria-label={`Hapus workspace ${ws.name}`}
                        className="mr-1 rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--signal-err-bg)] hover:text-[var(--signal-err)]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleCreate}
              className="flex items-center gap-1.5 border-t border-[var(--border-hairline)] pt-2"
            >
              <input
                type="text"
                maxLength={60}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Buat workspace baru..."
                aria-label="Nama workspace baru"
                className="field-input !min-h-8 flex-1 !px-2.5 !py-1 text-xs"
              />
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="btn-primary !min-h-8 shrink-0 !px-2.5 !text-xs"
                aria-label="Buat workspace baru"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
