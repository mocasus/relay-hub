import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { PlatformIcon, type PlatformKind } from './PlatformIcon';

export interface RichSelectOption {
  value: string;
  label: string;
  badge: string;
  subtitle?: string;
  platform: PlatformKind;
  branded?: boolean;
}

interface RichSelectDropdownProps {
  id: string;
  label: string;
  placeholder: string;
  searchPlaceholder?: string;
  options: RichSelectOption[];
  values: string[];
  multiple?: boolean;
  emptyText?: string;
  onChange: (next: string[]) => void;
}

export function RichSelectDropdown({
  id,
  label,
  placeholder,
  searchPlaceholder = 'Cari...',
  options,
  values,
  multiple = false,
  emptyText = 'Belum ada pilihan tersedia.',
  onChange,
}: RichSelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const optionMap = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const selectedOptions = useMemo(
    () => values.map((v) => optionMap.get(v)).filter((o): o is RichSelectOption => Boolean(o)),
    [values, optionMap]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.badge.toLowerCase().includes(q) ||
        (o.subtitle?.toLowerCase().includes(q) ?? false)
    );
  }, [options, query]);

  function toggleValue(val: string) {
    if (!multiple) {
      onChange([val]);
      setOpen(false);
      return;
    }
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-[var(--fg-secondary)]">
          {label}
        </label>
        {multiple && options.length > 1 && (
          <button
            type="button"
            onClick={() =>
              onChange(values.length === options.length ? [] : options.map((o) => o.value))
            }
            className="font-mono text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:underline"
          >
            {values.length === options.length ? 'Kosongkan' : `Pilih semua (${options.length})`}
          </button>
        )}
      </div>

      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
          open
            ? 'border-[var(--fg-primary)] bg-[var(--bg-surface)] shadow-[0_0_0_3px_var(--bg-active)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:border-[var(--fg-secondary)]'
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {selectedOptions.length === 0 ? (
            <span className="text-xs text-[var(--fg-secondary)]">{placeholder}</span>
          ) : multiple ? (
            selectedOptions.map((opt) => (
              <span
                key={opt.value}
                className="inline-flex max-w-[190px] items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--fg-primary)]"
              >
                <PlatformIcon platform={opt.platform} size={12} branded={opt.branded} />
                <span className="truncate">{opt.label}</span>
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={`Hapus ${opt.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(values.filter((v) => v !== opt.value));
                  }}
                  className="ml-0.5 rounded p-0.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-2.5 w-2.5" />
                </span>
              </span>
            ))
          ) : (
            <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-[var(--fg-primary)]">
              <PlatformIcon
                platform={selectedOptions[0].platform}
                size={14}
                branded={selectedOptions[0].branded}
              />
              <span className="truncate">{selectedOptions[0].label}</span>
              <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                {selectedOptions[0].badge}
              </span>
            </span>
          )}
        </div>

        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--fg-secondary)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable={multiple}
          className="dropdown-menu absolute right-0 left-0 z-50 mt-1.5"
        >
          {options.length > 3 && (
            <div className="relative mb-1.5 px-1 pt-0.5">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="field-input !min-h-8 !py-1 !pl-8 text-xs"
                autoFocus
              />
            </div>
          )}

          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-[var(--fg-secondary)]">
                {options.length === 0 ? emptyText : 'Tidak ada yang cocok.'}
              </p>
            ) : (
              filtered.map((opt) => {
                const selected = values.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-active={selected}
                    onClick={() => toggleValue(opt.value)}
                    className="dropdown-item"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                        <PlatformIcon platform={opt.platform} size={14} branded={opt.branded} />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate font-medium text-[var(--fg-primary)]">
                            {opt.label}
                          </span>
                          <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[var(--fg-secondary)]">
                            {opt.badge}
                          </span>
                        </span>
                        {opt.subtitle && (
                          <span className="block truncate font-mono text-[10px] text-[var(--fg-secondary)]">
                            {opt.subtitle}
                          </span>
                        )}
                      </span>
                    </span>
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        selected
                          ? 'border-[var(--fg-primary)] bg-[var(--fg-primary)] text-[var(--bg-canvas)]'
                          : 'border-[var(--border-strong)] bg-transparent'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" strokeWidth={2.5} />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
