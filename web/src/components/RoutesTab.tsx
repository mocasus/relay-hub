import { useState, type FormEvent } from 'react';
import { ArrowRight, ChevronDown, Edit3, Pause, Play, Plus, Trash2 } from 'lucide-react';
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

  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const destMap = new Map(destinations.map((d) => [d.id, d]));

  function openCreateDrawer() {
    setEditingRouteId(null);
    setSourceId(sources[0]?.id ?? '');
    setDestinationId(destinations[0]?.id ?? '');
    setAutoPublish(true);
    setTemplate(DEFAULT_TEMPLATE);
    setSkipReplies(true);
    setSkipReposts(true);
    setSkipQuotes(false);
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

  function openEditDrawer(route: RouteRecord) {
    setEditingRouteId(route.id);
    setSourceId(route.sourceId);
    setDestinationId(route.destinationId);
    setAutoPublish(route.autoPublish);
    setTemplate(route.template);
    setSkipReplies(route.filters.skipReplies);
    setSkipReposts(route.filters.skipReposts);
    setSkipQuotes(Boolean(route.filters.skipQuotes));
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

  let sampleBody = 'Rekomendasi ayam bakar baru dekat gerbang kampus https://t.co/demo123 mantap!';
  if (stripUrls) {
    sampleBody = sampleBody.replace(/https?:\/\/\S+/gi, '').replace(/[ \t]{2,}/g, ' ').trim();
  }
  for (const rule of parseReplaceRules(replaceRaw)) {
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
      mediaOnly,
      mediaTypes,
      includeKeywords: splitKeywords(includeRaw),
      excludeKeywords: splitKeywords(excludeRaw),
      regexInclude: regexInclude.trim(),
      regexExclude: regexExclude.trim(),
      minTextLength: Math.max(0, Number(minTextLength) || 0),
      maxTextLength: Math.max(0, Number(maxTextLength) || 0),
      stripUrls,
      replaceRules: parseReplaceRules(replaceRaw),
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
    try {
      await api.updateRoute(route.id, { enabled: !route.enabled });
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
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

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Routes</h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Pemetaan Source → Destination dengan filter media, regex, quiet hours, dan transformasi teks.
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
        <div className="border-t border-[var(--border-hairline)] py-14 text-center">
          <p className="text-sm text-[var(--fg-primary)]">Belum ada route</p>
          <p className="mt-1 text-xs text-[var(--fg-secondary)]">
            Pastikan minimal 1 Source dan 1 Destination sudah ditambahkan, lalu klik "Buat Route".
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
          {routes.map((r) => {
            const src = sourceMap.get(r.sourceId);
            const dst = destMap.get(r.destinationId);
            const f = r.filters;
            return (
              <div
                key={r.id}
                className="flex flex-col gap-3 py-4 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--fg-primary)]">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        r.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                      }`}
                    />
                    <span className="inline-flex items-center gap-1.5">
                      {src && <PlatformIcon platform={src.type} size={13} branded={src.type === 'rss'} />}
                      {src?.name || r.sourceId}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                    <span className="inline-flex items-center gap-1.5">
                      {dst && <PlatformIcon platform={dst.type} size={13} branded />}
                      {dst?.name || r.destinationId}
                    </span>
                    <span className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                      {r.enabled ? (r.autoPublish ? 'Auto' : 'Draft') : 'Off'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 font-mono text-[11px] text-[var(--fg-secondary)]">
                    <span>{f.skipReplies ? 'Skip reply' : 'Incl reply'}</span>
                    <span>{f.skipReposts ? 'Skip RT' : 'Incl RT'}</span>
                    {f.skipQuotes && <span>Skip quote</span>}
                    {f.mediaOnly && <span>Media only</span>}
                    {f.mediaTypes && f.mediaTypes !== 'all' && <span>Only {f.mediaTypes}</span>}
                    {f.minTextLength ? <span>Min {f.minTextLength}c</span> : null}
                    {f.stripUrls && <span>Strip URLs</span>}
                    {f.quietHoursStart && f.quietHoursEnd && (
                      <span>
                        Quiet {f.quietHoursStart}–{f.quietHoursEnd}
                      </span>
                    )}
                    {f.regexInclude && <span className="text-[var(--signal-live)]">/{f.regexInclude}/</span>}
                    {f.includeKeywords.length > 0 && (
                      <span className="text-[var(--signal-live)]">+{f.includeKeywords.join(', ')}</span>
                    )}
                    {f.excludeKeywords.length > 0 && (
                      <span className="text-[var(--signal-err)]">-{f.excludeKeywords.join(', ')}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditDrawer(r)}
                    className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggle(r)}
                    className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                  >
                    {r.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {r.enabled ? 'Jeda' : 'Aktifkan'}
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
            );
          })}
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingRouteId ? 'Edit Aturan Route' : 'Buat Route'}
        subtitle="Atur template, filter konten, quiet hours, dan transformasi teks."
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {!editingRouteId && (
            <>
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
            </>
          )}

          <div>
            <label htmlFor="route-template" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Template Caption
            </label>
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
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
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

          <div>
            <p className="mb-1.5 text-xs font-medium text-[var(--fg-secondary)]">Pratinjau</p>
            <div className="whitespace-pre-wrap rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs leading-relaxed text-[var(--fg-primary)]">
              {livePreview}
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
          <details className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[var(--fg-primary)]">
              <span>Aturan Kompleks (Media, Regex, Quiet Hours, Replace)</span>
              <ChevronDown className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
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
