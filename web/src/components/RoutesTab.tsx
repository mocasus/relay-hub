import { useState, type FormEvent } from 'react';
import { ArrowRight, Pause, Play, Plus, Trash2 } from 'lucide-react';
import type { DestinationRecord, RouteRecord, SourceRecord } from '../../../src/shared/types';
import { api } from '../api';
import { Drawer } from './Drawer';

interface RoutesTabProps {
  routes: RouteRecord[];
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const DEFAULT_TEMPLATE = '{{text}}\n\nSumber: {{url}}';
const TEMPLATE_TOKENS = ['{{text}}', '{{authorName}}', '{{authorHandle}}', '{{url}}', '{{publishedAt}}'];

export function RoutesTab({ routes, sources, destinations, onReload, onNotify }: RoutesTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [autoPublish, setAutoPublish] = useState(true);
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [skipReplies, setSkipReplies] = useState(true);
  const [skipReposts, setSkipReposts] = useState(true);
  const [mediaOnly, setMediaOnly] = useState(false);
  const [includeRaw, setIncludeRaw] = useState('');
  const [excludeRaw, setExcludeRaw] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const destMap = new Map(destinations.map((d) => [d.id, d]));

  function openCreateDrawer() {
    if (!sourceId && sources.length > 0) setSourceId(sources[0].id);
    if (!destinationId && destinations.length > 0) setDestinationId(destinations[0].id);
    setDrawerOpen(true);
  }

  const livePreview = template
    .replace(/\{\{\s*text\s*\}\}/gi, 'Rekomendasi ayam bakar baru dekat gerbang kampus, porsi besar dan sambalnya mantap.')
    .replace(/\{\{\s*authorName\s*\}\}/gi, 'Kuliner Semarang')
    .replace(/\{\{\s*authorHandle\s*\}\}/gi, 'kulinersemarang')
    .replace(/\{\{\s*url\s*\}\}/gi, 'https://x.com/kulinersemarang/status/1900123456789')
    .replace(/\{\{\s*publishedAt\s*\}\}/gi, '2026-12-06T14:20:00Z');

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!sourceId || !destinationId) {
      onNotify('Pilih Source dan Destination terlebih dahulu.', true);
      return;
    }

    setSubmitting(true);
    try {
      const splitKeywords = (raw: string) =>
        raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

      await api.createRoute({
        sourceId,
        destinationId,
        autoPublish,
        template,
        filters: {
          skipReplies,
          skipReposts,
          mediaOnly,
          includeKeywords: splitKeywords(includeRaw),
          excludeKeywords: splitKeywords(excludeRaw),
        },
      });
      setDrawerOpen(false);
      onNotify('Route dibuat dan langsung aktif.');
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
            Aturan pemetaan dari Source ke Destination lengkap dengan template & filter.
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
            return (
              <div
                key={r.id}
                className="flex flex-col gap-3 py-4 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--fg-primary)]">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        r.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                      }`}
                    />
                    <span>{src?.name || r.sourceId}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                    <span>{dst?.name || r.destinationId}</span>
                    <span className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                      {r.enabled ? (r.autoPublish ? 'Auto' : 'Draft') : 'Off'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 font-mono text-[11px] text-[var(--fg-secondary)]">
                    <span>{r.filters.skipReplies ? 'Skip reply' : 'Incl reply'}</span>
                    <span>{r.filters.skipReposts ? 'Skip RT' : 'Incl RT'}</span>
                    {r.filters.mediaOnly && <span>Media only</span>}
                    {r.filters.includeKeywords.length > 0 && (
                      <span className="text-[var(--signal-live)]">+{r.filters.includeKeywords.join(', ')}</span>
                    )}
                    {r.filters.excludeKeywords.length > 0 && (
                      <span className="text-[var(--signal-err)]">-{r.filters.excludeKeywords.join(', ')}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleToggle(r)}
                    className="btn-secondary !min-h-8 !px-3 !text-xs"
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
        title="Buat Route"
        subtitle="Sambungkan satu sumber ke satu saluran tujuan."
      >
        <form onSubmit={handleAdd} className="space-y-5">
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
              rows={4}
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

          <fieldset className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4">
            <legend className="text-xs font-medium text-[var(--fg-secondary)]">Mode & Filter</legend>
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
                checked={mediaOnly}
                onChange={(e) => setMediaOnly(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Hanya post dengan foto atau video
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

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Menyimpan...' : 'Buat Route'}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
