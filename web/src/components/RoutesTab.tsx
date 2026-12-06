import { useState, type FormEvent } from 'react';
import { ArrowRight, ChevronDown, Copy, Edit3, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import type {
  DestinationRecord,
  RouteFilters,
  RouteRecord,
  SourceRecord,
  TextReplaceRule,
} from '../../../src/shared/types';
import { api } from '../api';
import { Drawer } from './Drawer';
import { PlatformIcon } from './PlatformIcon';

interface RoutesTabProps {
  routes: RouteRecord[];
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const DEFAULT_TEMPLATE = '{{text}}\n\nSumber: {{url}}';
const TEMPLATE_TOKENS = ['{{text}}', '{{authorName}}', '{{authorHandle}}', '{{url}}', '{{publishedAt}}'];

const TEMPLATE_PRESETS: Array<{ id: string; label: string; value: string }> = [
  { id: 'std', label: 'Standar + Link', value: '{{text}}\n\nSumber: {{url}}' },
  { id: 'clean', label: 'Teks Bersih', value: '{{text}}' },
  { id: 'author', label: 'Dengan Akun', value: '@{{authorHandle}}\n\n{{text}}\n\n{{url}}' },
  { id: 'info', label: 'Info Ringkas', value: '[{{authorName}}]\n{{text}}\n\nSelengkapnya: {{url}}' },
];

function serializeReplaceRules(rules?: TextReplaceRule[]): string {
  if (!rules || rules.length === 0) return '';
  return rules.map((r) => `${r.find} => ${r.replace}`).join('\n');
}

function parseReplaceRules(raw: string): TextReplaceRule[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf('=>');
      if (idx === -1) return null;
      const find = line.slice(0, idx).trim();
      const replace = line.slice(idx + 2).trim();
      return find ? { find, replace } : null;
    })
    .filter((item): item is TextReplaceRule => Boolean(item));
}

function countComplexRules(f: {
  mediaTypes: 'all' | 'image' | 'video';
  minTextLength: number;
  maxTextLength: number;
  regexInclude: string;
  regexExclude: string;
  quietHoursStart: string;
  quietHoursEnd: string;
  stripUrls: boolean;
  replaceCount: number;
}): number {
  let count = 0;
  if (f.mediaTypes !== 'all') count += 1;
  if (f.minTextLength > 0) count += 1;
  if (f.maxTextLength > 0) count += 1;
  if (f.regexInclude.trim()) count += 1;
  if (f.regexExclude.trim()) count += 1;
  if (f.quietHoursStart.trim() && f.quietHoursEnd.trim()) count += 1;
  if (f.stripUrls) count += 1;
  if (f.replaceCount > 0) count += 1;
  return count;
}

export function RoutesTab({ routes, sources, destinations, onReload, onNotify }: RoutesTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [autoPublish, setAutoPublish] = useState(true);
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);

  // Basic filters
  const [skipReplies, setSkipReplies] = useState(true);
  const [skipReposts, setSkipReposts] = useState(true);
  const [skipQuotes, setSkipQuotes] = useState(false);
  const [combineThreads, setCombineThreads] = useState(false);
  const [mediaOnly, setMediaOnly] = useState(false);
  const [mediaTypes, setMediaTypes] = useState<'all' | 'image' | 'video'>('all');
  const [includeRaw, setIncludeRaw] = useState('');
  const [excludeRaw, setExcludeRaw] = useState('');

  // Complex rules
  const [regexInclude, setRegexInclude] = useState('');
  const [regexExclude, setRegexExclude] = useState('');
  const [minTextLength, setMinTextLength] = useState(0);
  const [maxTextLength, setMaxTextLength] = useState(0);
  const [stripUrls, setStripUrls] = useState(false);
  const [replaceRaw, setReplaceRaw] = useState('');
  const [quietHoursStart, setQuietHoursStart] = useState('');
  const [quietHoursEnd, setQuietHoursEnd] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const destMap = new Map(destinations.map((d) => [d.id, d]));

  function populateFromRoute(route: RouteRecord, asClone: boolean) {
    setEditingRouteId(asClone ? null : route.id);
    setSourceId(route.sourceId);
    setDestinationId(route.destinationId);
    setAutoPublish(route.autoPublish);
    setTemplate(route.template);
    setSkipReplies(route.filters.skipReplies);
    setSkipReposts(route.filters.skipReposts);
    setSkipQuotes(Boolean(route.filters.skipQuotes));
    setCombineThreads(Boolean(route.filters.combineThreads));
    setMediaOnly(route.filters.mediaOnly);
    setMediaTypes(route.filters.mediaTypes ?? 'all');
    setIncludeRaw(route.filters.includeKeywords.join(', '));
    setExcludeRaw(route.filters.excludeKeywords.join(', '));
    setRegexInclude(route.filters.regexInclude ?? '');
    setRegexExclude(route.filters.regexExclude ?? '');
    setMinTextLength(route.filters.minTextLength ?? 0);
    setMaxTextLength(route.filters.maxTextLength ?? 0);
    setStripUrls(Boolean(route.filters.stripUrls));
    setReplaceRaw(serializeReplaceRules(route.filters.replaceRules));
    setQuietHoursStart(route.filters.quietHoursStart ?? '');
    setQuietHoursEnd(route.filters.quietHoursEnd ?? '');
    setDrawerOpen(true);
  }

  function openCreateDrawer() {
    setEditingRouteId(null);
    setSourceId(sources[0]?.id ?? '');
    setDestinationId(destinations[0]?.id ?? '');
    setAutoPublish(true);
    setTemplate(DEFAULT_TEMPLATE);
    setSkipReplies(true);
    setSkipReposts(true);
    setSkipQuotes(false);
    setCombineThreads(false);
    setMediaOnly(false);
    setMediaTypes('all');
    setIncludeRaw('');
    setExcludeRaw('');
    setRegexInclude('');
    setRegexExclude('');
    setMinTextLength(0);
    setMaxTextLength(0);
    setStripUrls(false);
    setReplaceRaw('');
    setQuietHoursStart('');
    setQuietHoursEnd('');
    setDrawerOpen(true);
  }

  const parsedReplaces = parseReplaceRules(replaceRaw);
  const activeComplexCount = countComplexRules({
    mediaTypes,
    minTextLength,
    maxTextLength,
    regexInclude,
    regexExclude,
    quietHoursStart,
    quietHoursEnd,
    stripUrls,
    replaceCount: parsedReplaces.length,
  });

  let sampleBody = 'Rekomendasi ayam bakar baru dekat gerbang kampus https://t.co/demo123 mantap!';
  if (stripUrls) {
    sampleBody = sampleBody.replace(/https?:\/\/\S+/gi, '').replace(/[ \t]{2,}/g, ' ').trim();
  }
  for (const rule of parsedReplaces) {
    const escaped = rule.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    sampleBody = sampleBody.replace(new RegExp(escaped, 'gi'), rule.replace);
  }

  const livePreview = template
    .replace(/\{\{\s*text\s*\}\}/gi, sampleBody)
    .replace(/\{\{\s*authorName\s*\}\}/gi, 'Kuliner Semarang')
    .replace(/\{\{\s*authorHandle\s*\}\}/gi, 'kulinersemarang')
    .replace(/\{\{\s*url\s*\}\}/gi, 'https://x.com/kulinersemarang/status/1900123456789')
    .replace(/\{\{\s*publishedAt\s*\}\}/gi, '2026-12-06T14:20:00Z');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editingRouteId && (!sourceId || !destinationId)) {
      onNotify('Pilih Source dan Destination terlebih dahulu.', true);
      return;
    }

    const splitKeywords = (raw: string) =>
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    const filters: Partial<RouteFilters> = {
      skipReplies,
      skipReposts,
      skipQuotes,
      combineThreads,
      mediaOnly,
      mediaTypes,
      includeKeywords: splitKeywords(includeRaw),
      excludeKeywords: splitKeywords(excludeRaw),
      regexInclude: regexInclude.trim(),
      regexExclude: regexExclude.trim(),
      minTextLength: Math.max(0, Number(minTextLength) || 0),
      maxTextLength: Math.max(0, Number(maxTextLength) || 0),
      stripUrls,
      replaceRules: parsedReplaces,
      quietHoursStart: quietHoursStart.trim(),
      quietHoursEnd: quietHoursEnd.trim(),
    };

    setSubmitting(true);
    try {
      if (editingRouteId) {
        await api.updateRoute(editingRouteId, { autoPublish, template, filters });
        onNotify('Aturan route diperbarui.');
      } else {
        await api.createRoute({ sourceId, destinationId, autoPublish, template, filters });
        onNotify('Route dibuat dan langsung aktif.');
      }
      setDrawerOpen(false);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(route: RouteRecord) {
    setTogglingId(route.id);
    try {
      await api.updateRoute(route.id, { enabled: !route.enabled });
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete(route: RouteRecord) {
    if (!window.confirm('Hapus aturan route ini?')) return;
    try {
      await api.deleteRoute(route.id);
      onNotify('Route dihapus.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  const activeRoutesCount = routes.filter((r) => r.enabled).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Routes</h1>
            {routes.length > 0 && (
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                {activeRoutesCount}/{routes.length} aktif
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Alur otomatis Source → Destination lengkap dengan filter media, regex, quiet hours, dan transformasi teks.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateDrawer}
          className="btn-primary self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Buat Route
        </button>
      </div>

      {routes.length === 0 ? (
        <div className="surface-panel py-14 text-center">
          <p className="text-sm font-medium text-[var(--fg-primary)]">Belum ada route</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[var(--fg-secondary)]">
            Pastikan minimal 1 Source dan 1 Destination sudah ditambahkan, lalu klik "Buat Route" atau pakai Setup 1-Klik di Overview.
          </p>
          <button type="button" onClick={openCreateDrawer} className="btn-primary mt-4 !min-h-8 !text-xs">
            <Plus className="h-3.5 w-3.5" />
            Buat Route Pertama
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {routes.map((r) => {
            const src = sourceMap.get(r.sourceId);
            const dst = destMap.get(r.destinationId);
            const f = r.filters;
            const replaceLen = f.replaceRules?.length ?? 0;

            return (
              <article
                key={r.id}
                className={`surface-panel overflow-hidden transition-colors hover:border-[var(--border-strong)] ${
                  !r.enabled ? 'opacity-75' : ''
                }`}
              >
                {/* Pipeline Header Row */}
                <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
                    {/* Source Pill */}
                    <span className="inline-flex max-w-[200px] items-center gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--fg-primary)]">
                      {src && (
                        <PlatformIcon
                          platform={src.type}
                          size={13}
                          branded={src.type === 'rss' || src.type === 'youtube' || src.type === 'webhook'}
                        />
                      )}
                      <span className="truncate">{src?.name || r.sourceId}</span>
                    </span>

                    {/* Live Flow Connector */}
                    <div className="flex items-center gap-1.5">
                      <div className="pipeline-beam w-8 sm:w-12" aria-hidden="true">
                        {r.enabled && (
                          <div
                            className="pipeline-beam-runner"
                            style={{
                              background: r.autoPublish
                                ? 'linear-gradient(90deg, transparent, var(--signal-live), transparent)'
                                : 'linear-gradient(90deg, transparent, var(--signal-warn), transparent)',
                            }}
                          />
                        )}
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)]" />
                    </div>

                    {/* Destination Pill */}
                    <span className="inline-flex max-w-[220px] items-center gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--fg-primary)]">
                      {dst && <PlatformIcon platform={dst.type} size={13} branded />}
                      <span className="truncate">{dst?.name || r.destinationId}</span>
                    </span>

                    {/* Publish Mode Badge */}
                    <span
                      style={
                        r.enabled
                          ? r.autoPublish
                            ? {
                                color: 'var(--signal-live)',
                                backgroundColor: 'var(--signal-live-bg)',
                                borderColor: 'var(--signal-live-border)',
                              }
                            : {
                                color: 'var(--signal-warn)',
                                backgroundColor: 'var(--signal-warn-bg)',
                                borderColor: 'var(--signal-warn-border)',
                              }
                          : undefined
                      }
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                        !r.enabled
                          ? 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                          : ''
                      }`}
                    >
                      {!r.enabled ? 'Dijeda' : r.autoPublish ? 'Auto-Publish' : 'Draft Review'}
                    </span>
                  </div>

                  {/* Action Controls */}
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={r.enabled}
                      disabled={togglingId === r.id}
                      data-checked={r.enabled}
                      onClick={() => void handleToggle(r)}
                      aria-label={r.enabled ? 'Jeda route ini' : 'Aktifkan route ini'}
                      title={r.enabled ? 'Aktif — klik untuk jeda' : 'Dijeda — klik untuk aktifkan'}
                      className="toggle-switch"
                    >
                      <span className="toggle-switch-knob" />
                    </button>

                    <button
                      type="button"
                      onClick={() => populateFromRoute(r, false)}
                      className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => populateFromRoute(r, true)}
                      className="btn-ghost !min-h-8 !px-2"
                      aria-label="Duplikat aturan route"
                      title="Duplikat aturan route"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(r)}
                      className="btn-danger !min-h-8 !px-2"
                      aria-label="Hapus route"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Rule Chips & Template Footer */}
                <div className="flex flex-col gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                    <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                      {f.skipReplies ? 'Skip reply' : 'Incl reply'}
                    </span>
                    <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                      {f.skipReposts ? 'Skip RT' : 'Incl RT'}
                    </span>
                    {f.skipQuotes && (
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                        Skip quote
                      </span>
                    )}
                    {f.combineThreads && (
                      <span className="rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                        Auto-Thread
                      </span>
                    )}
                    {f.mediaOnly && (
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-primary)]">
                        Media only
                      </span>
                    )}
                    {f.mediaTypes && f.mediaTypes !== 'all' && (
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-primary)]">
                        {f.mediaTypes === 'image' ? 'Khusus foto' : 'Khusus video'}
                      </span>
                    )}
                    {f.minTextLength ? (
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                        Min {f.minTextLength}c
                      </span>
                    ) : null}
                    {f.maxTextLength ? (
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                        Max {f.maxTextLength}c
                      </span>
                    ) : null}
                    {f.stripUrls && (
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                        Strip URL
                      </span>
                    )}
                    {replaceLen > 0 && (
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                        Replace x{replaceLen}
                      </span>
                    )}
                    {f.quietHoursStart && f.quietHoursEnd && (
                      <span className="rounded border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1.5 py-0.5 text-[var(--signal-warn)]">
                        Quiet {f.quietHoursStart}–{f.quietHoursEnd}
                      </span>
                    )}
                    {f.regexInclude && (
                      <span className="rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                        /{f.regexInclude}/
                      </span>
                    )}
                    {f.regexExclude && (
                      <span className="rounded border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] px-1.5 py-0.5 text-[var(--signal-err)]">
                        !/{f.regexExclude}/
                      </span>
                    )}
                    {f.includeKeywords.length > 0 && (
                      <span className="rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                        +{f.includeKeywords.join(', ')}
                      </span>
                    )}
                    {f.excludeKeywords.length > 0 && (
                      <span className="rounded border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] px-1.5 py-0.5 text-[var(--signal-err)]">
                        -{f.excludeKeywords.join(', ')}
                      </span>
                    )}
                  </div>

                  <span className="max-w-xs truncate font-mono text-[11px] text-[var(--fg-secondary)]">
                    {r.template.replace(/\n+/g, ' ↵ ')}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingRouteId ? 'Edit Aturan Route' : 'Buat Route'}
        subtitle="Atur template caption, filter konten, quiet hours, dan transformasi teks."
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {!editingRouteId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="route-source" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Dari Sumber
                </label>
                <select
                  id="route-source"
                  required
                  value={sourceId}
                  onChange={(e) => setSourceId(e.target.value)}
                  className="field-input"
                >
                  <option value="">-- Pilih Source --</option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.type.toUpperCase()}] {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="route-dest" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Ke Tujuan
                </label>
                <select
                  id="route-dest"
                  required
                  value={destinationId}
                  onChange={(e) => setDestinationId(e.target.value)}
                  className="field-input"
                >
                  <option value="">-- Pilih Destination --</option>
                  {destinations.map((d) => (
                    <option key={d.id} value={d.id}>
                      [{d.type}] {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="route-template" className="text-xs font-medium text-[var(--fg-secondary)]">
                Template Caption
              </label>
              <div className="flex flex-wrap gap-1">
                {TEMPLATE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setTemplate(preset.value)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                      template === preset.value
                        ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-2 flex flex-wrap gap-1.5">
              {TEMPLATE_TOKENS.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() =>
                    setTemplate(
                      (prev) =>
                        `${prev}${prev.endsWith(' ') || prev.endsWith('\n') || !prev ? '' : ' '}${tok}`
                    )
                  }
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                >
                  +{tok}
                </button>
              ))}
            </div>
            <textarea
              id="route-template"
              rows={3}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              className="field-input font-mono text-xs"
            />
          </div>

          {/* Realistic Channel Preview Bubble */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-xs font-medium text-[var(--fg-secondary)]">Pratinjau Saluran</p>
              <span className="font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                {livePreview.length} karakter
              </span>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--fg-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                  <PlatformIcon platform="whatsapp-channel" size={13} branded />
                  {destMap.get(destinationId)?.name || 'Saluran Tujuan'}
                </span>
                <span className="font-mono text-[10px] tabular-nums">14:20</span>
              </div>
              <div className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--fg-primary)]">
                {livePreview}
              </div>
            </div>
          </div>

          <fieldset className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
            <legend className="text-xs font-medium text-[var(--fg-secondary)]">Filter Dasar</legend>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={autoPublish}
                onChange={(e) => setAutoPublish(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Langsung auto-publish (matikan untuk Draft Review)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={skipReplies}
                onChange={(e) => setSkipReplies(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Lewati reply
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={skipReposts}
                onChange={(e) => setSkipReposts(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Lewati retweet / repost
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={skipQuotes}
                onChange={(e) => setSkipQuotes(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Lewati quote tweet
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={combineThreads}
                onChange={(e) => setCombineThreads(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Gabungkan utas (Auto-Thread X) menjadi satu caption rapi
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={mediaOnly}
                onChange={(e) => setMediaOnly(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Hanya post dengan media
            </label>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="route-include" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Keyword Wajib (koma)
              </label>
              <input
                id="route-include"
                type="text"
                value={includeRaw}
                onChange={(e) => setIncludeRaw(e.target.value)}
                placeholder="kuliner, promo"
                className="field-input text-xs"
              />
            </div>
            <div>
              <label htmlFor="route-exclude" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Keyword Blokir (koma)
              </label>
              <input
                id="route-exclude"
                type="text"
                value={excludeRaw}
                onChange={(e) => setExcludeRaw(e.target.value)}
                placeholder="giveaway, iklan"
                className="field-input text-xs"
              />
            </div>
          </div>

          {/* Complex Rules Accordion */}
          <details
            open={activeComplexCount > 0}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-[var(--fg-primary)]">
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                <span>Aturan Kompleks</span>
                {activeComplexCount > 0 && (
                  <span className="rounded-full border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--signal-live)]">
                    {activeComplexCount} aktif
                  </span>
                )}
              </span>
              <ChevronDown className="details-chevron h-3.5 w-3.5 text-[var(--fg-secondary)]" />
            </summary>

            <div className="space-y-4 border-t border-[var(--border-hairline)] p-3.5">
              <div>
                <p className="mb-1.5 text-xs font-medium text-[var(--fg-secondary)]">Filter Jenis Media</p>
                <div className="segmented-track w-full">
                  {(['all', 'image', 'video'] as const).map((mt) => (
                    <button
                      key={mt}
                      type="button"
                      data-active={mediaTypes === mt}
                      onClick={() => setMediaTypes(mt)}
                      className="segmented-item flex-1 justify-center !text-xs"
                    >
                      {mt === 'all' ? 'Semua' : mt === 'image' ? 'Khusus Foto' : 'Khusus Video'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="route-min-len" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Min Karakter (0 = bebas)
                  </label>
                  <input
                    id="route-min-len"
                    type="number"
                    min={0}
                    max={5000}
                    value={minTextLength}
                    onChange={(e) => setMinTextLength(Number(e.target.value))}
                    className="field-input font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="route-max-len" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Max Karakter (0 = bebas)
                  </label>
                  <input
                    id="route-max-len"
                    type="number"
                    min={0}
                    max={5000}
                    value={maxTextLength}
                    onChange={(e) => setMaxTextLength(Number(e.target.value))}
                    className="field-input font-mono text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="route-regex-inc" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Regex Wajib
                  </label>
                  <input
                    id="route-regex-inc"
                    type="text"
                    value={regexInclude}
                    onChange={(e) => setRegexInclude(e.target.value)}
                    placeholder="kuliner|bakso|kopi"
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="route-regex-exc" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Regex Blokir
                  </label>
                  <input
                    id="route-regex-exc"
                    type="text"
                    value={regexExclude}
                    onChange={(e) => setRegexExclude(e.target.value)}
                    placeholder="slot|gacor|open bo"
                    className="field-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="route-quiet-start" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Quiet Hours Mulai (HH:MM)
                  </label>
                  <input
                    id="route-quiet-start"
                    type="time"
                    value={quietHoursStart}
                    onChange={(e) => setQuietHoursStart(e.target.value)}
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="route-quiet-end" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Quiet Hours Selesai (HH:MM)
                  </label>
                  <input
                    id="route-quiet-end"
                    type="time"
                    value={quietHoursEnd}
                    onChange={(e) => setQuietHoursEnd(e.target.value)}
                    className="field-input font-mono text-xs"
                  />
                </div>
              </div>
              <p className="-mt-2 text-[11px] text-[var(--fg-secondary)]">
                Post yang masuk pada jam tenang (misal 23:00–06:00) otomatis ditahan dan terkirim saat jam selesai.
              </p>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
                <input
                  type="checkbox"
                  checked={stripUrls}
                  onChange={(e) => setStripUrls(e.target.checked)}
                  className="h-4 w-4 accent-[var(--fg-primary)]"
                />
                Hapus tautan URL di dalam teks post (variabel {'{{url}}'} tetap berfungsi)
              </label>

              <div>
                <label htmlFor="route-replace" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                  Find & Replace Teks (format: <code className="font-mono">lama =&gt; baru</code> per baris)
                </label>
                <textarea
                  id="route-replace"
                  rows={3}
                  value={replaceRaw}
                  onChange={(e) => setReplaceRaw(e.target.value)}
                  placeholder={'@akunlama => @eaterygunpat\n#iklan =>'}
                  className="field-input font-mono text-xs"
                />
              </div>
            </div>
          </details>

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Menyimpan...' : editingRouteId ? 'Simpan Perubahan' : 'Buat Route'}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
