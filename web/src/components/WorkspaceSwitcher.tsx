import { useState, type FormEvent } from 'react';
import { Popover } from '@animate-ui/react/primitives/base-ui/popover';
import { Check, ChevronsUpDown, Layers, Plus, Trash2 } from 'lucide-react';
import type { WorkspaceRecord } from '../../../src/shared/types';
import { api } from '../api';

interface WorkspaceSwitcherProps {
  workspaces: WorkspaceRecord[];
  activeId: string;
  collapsed?: boolean;
  onSelect: (id: string) => void;
  onChanged: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function WorkspaceSwitcher({
  workspaces,
  activeId,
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
  const activeInitial = activeName.trim().slice(0, 1).toUpperCase() || 'W';
  const activeDotColor =
    activeWs?.relayMode === 'autopilot'
      ? 'var(--signal-live)'
      : activeWs?.relayMode === 'review'
        ? 'var(--signal-warn)'
        : 'var(--fg-secondary)';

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
        aria-label={`Workspace aktif: ${activeName}`}
        className={
          collapsed
            ? 'group relative mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] data-[popup-open]:border-[var(--border-strong)] data-[popup-open]:bg-[var(--bg-elevated)]'
            : 'group flex min-h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] data-[popup-open]:border-[var(--border-strong)] data-[popup-open]:bg-[var(--bg-elevated)]'
        }
      >
        {collapsed ? (
          <>
            <span className="font-mono text-xs">{activeInitial}</span>
            <span
              aria-hidden="true"
              className="absolute right-1 bottom-1 h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: activeDotColor }}
            />
          </>
        ) : (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--signal-live)]">
                <Layers className="h-3 w-3" />
              </span>
              <span className="truncate">{activeName}</span>
            </span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)] transition-colors group-hover:text-[var(--fg-primary)]" />
          </>
        )}
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          side={collapsed ? 'right' : 'bottom'}
          align="start"
          sideOffset={collapsed ? 10 : 6}
          className="z-50"
        >
          <Popover.Popup className="base-popup w-64 space-y-2 p-2">
            <div className="flex items-center justify-between px-2 pt-1">
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-[var(--fg-secondary)]">
                Workspaces
              </span>
              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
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
                    className={`flex items-center justify-between gap-1 rounded-md transition-colors ${
                      selected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(ws.id);
                        setOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-xs text-[var(--fg-primary)]"
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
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
                        className="mr-1 rounded p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--signal-err-bg)] hover:text-[var(--signal-err)]"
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
                placeholder="Workspace baru..."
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
