import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, X } from 'lucide-react';
import type { DestinationRecord, DestinationType, SourceType } from '../../../src/shared/types';
import { PlatformIcon } from './PlatformIcon';
import type { SourceRecommendationEntry } from './SourceRecommendationCard';

interface SmartAddModalProps {
  entry: SourceRecommendationEntry | null;
  destinations: DestinationRecord[];
  adding: boolean;
  onClose: () => void;
  onConfirm: (destinationIds: string[]) => void;
}

const SOURCE_PLATFORM_LABELS: Record<SourceType, string> = {
  x: 'X / Twitter',
  youtube: 'YouTube',
  'telegram-public': 'Telegram Publik',
  bluesky: 'Bluesky',
  tiktok: 'TikTok',
  threads: 'Threads',
  instagram: 'Instagram',
  'github-releases': 'GitHub Releases',
  rss: 'RSS / Atom Feed',
  webhook: 'Custom Webhook',
};

const DEST_TYPE_LABELS: Record<DestinationType, string> = {
  'whatsapp-channel': 'Saluran WA',
  'whatsapp-group': 'Grup WA',
  telegram: 'Telegram',
  discord: 'Discord',
  'webhook-out': 'Webhook',
};

function displayHandle(entry: SourceRecommendationEntry): string {
  const { platform, handle } = entry;
  if (typeof handle !== 'string' || !handle) return '';
  if (
    platform === 'rss' ||
    platform === 'youtube' ||
    platform === 'bluesky' ||
    platform === 'github-releases'
  ) {
    return handle;
  }
  return handle.startsWith('@') ? handle : `@${handle}`;
}

export function SmartAddModal({ entry, destinations, adding, onClose, onConfirm }: SmartAddModalProps) {
  const [createRoute, setCreateRoute] = useState(true);
  const [selectedDestIds, setSelectedDestIds] = useState<string[]>([]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const addingRef = useRef(adding);
  onCloseRef.current = onClose;
  addingRef.current = adding;

  useEffect(() => {
    if (!entry) return;
    setCreateRoute(true);
    const firstEnabled = destinations.find((d) => d.enabled) ?? destinations[0];
    setSelectedDestIds(firstEnabled ? [firstEnabled.id] : []);
  }, [entry]);

  useEffect(() => {
    if (!entry) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !addingRef.current) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus?.();
    };
  }, [entry]);

  if (!entry) return null;

  const hasDestinations = destinations.length > 0;
  const willCreateRoutes = createRoute && hasDestinations && selectedDestIds.length > 0;

  function handleClose() {
    if (!adding) onClose();
  }

  function toggleDestination(id: string, checked: boolean) {
    setSelectedDestIds((prev) => (checked ? [...prev, id] : prev.filter((item) => item !== id)));
  }

  return createPortal(
    <div
      className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="smart-add-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="animate-modal max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 shadow-2xl outline-none"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-3">
          <div className="min-w-0">
            <h2 id="smart-add-title" className="text-base font-semibold text-[var(--fg-primary)]">
              Tambah Sumber
            </h2>
            <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
              Tambahkan sumber ini dan buat route ke destination tujuan sekaligus.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={adding}
            className="btn-ghost !min-h-8 !px-2"
            aria-label="Tutup dialog tambah sumber"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 space-y-3">
          <div className="flex items-center gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <PlatformIcon platform={entry.platform} size={20} branded={entry.platform !== 'x'} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-[var(--fg-primary)]">
                {entry.displayName}
              </span>
              <span
                className="block truncate font-mono text-[11px] text-[var(--fg-secondary)]"
                title={entry.handle}
              >
                {displayHandle(entry)}
              </span>
            </span>
            <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--fg-secondary)]">
              {SOURCE_PLATFORM_LABELS[entry.platform] ?? entry.platform}
            </span>
          </div>

          <div className="space-y-2.5">
            <label
              className={`flex items-center gap-2.5 text-xs font-medium text-[var(--fg-primary)] ${
                hasDestinations ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
              }`}
            >
              <input
                type="checkbox"
                checked={createRoute}
                disabled={!hasDestinations || adding}
                onChange={(e) => setCreateRoute(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Buat route otomatis
            </label>

            {hasDestinations ? (
              <>
                <div
                  className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5"
                  role="group"
                  aria-label="Pilih destination untuk route"
                >
                  {destinations.map((dest) => {
                    const selected = selectedDestIds.includes(dest.id);
                    return (
                      <label
                        key={dest.id}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors ${
                          selected
                            ? 'border-[var(--signal-live-border)] bg-[var(--bg-elevated)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                        } ${!createRoute || adding ? 'opacity-60' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={adding || !createRoute}
                          onChange={(e) => toggleDestination(dest.id, e.target.checked)}
                          className="h-4 w-4 shrink-0 accent-[var(--fg-primary)]"
                        />
                        <PlatformIcon platform={dest.type} size={16} branded />
                        <span className="min-w-0 flex-1 truncate text-xs text-[var(--fg-primary)]">
                          {dest.name}
                        </span>
                        {!dest.enabled && (
                          <span className="shrink-0 text-[11px] text-[var(--fg-secondary)]">Dijeda</span>
                        )}
                        <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                          {DEST_TYPE_LABELS[dest.type] ?? dest.type}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {createRoute && selectedDestIds.length === 0 && (
                  <p className="text-[11px] text-[var(--fg-secondary)]">
                    Pilih minimal satu destination, atau matikan toggle untuk menambah sumber saja.
                  </p>
                )}
              </>
            ) : (
              <p className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs text-[var(--fg-secondary)]">
                Belum ada destination — hubungkan dulu di tab Destinations
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-3">
          <button
            type="button"
            onClick={handleClose}
            disabled={adding}
            className="btn-ghost !min-h-8 !px-3 !text-xs"
          >
            Batal
          </button>
          {willCreateRoutes && (
            <button
              type="button"
              onClick={() => onConfirm([])}
              disabled={adding}
              className="btn-secondary !min-h-8 !px-3 !text-xs"
            >
              Tambah Sumber Saja
            </button>
          )}
          <button
            type="button"
            onClick={() => onConfirm(willCreateRoutes ? selectedDestIds : [])}
            disabled={adding}
            className="btn-primary !min-h-8 !px-3 !text-xs"
          >
            {adding && <RefreshCw className="h-3 w-3 spin-refresh" />}
            {adding ? 'Menambahkan...' : willCreateRoutes ? 'Tambah + Buat Route' : 'Tambah Sumber'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}