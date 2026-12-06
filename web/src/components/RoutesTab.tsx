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
      onNotify('Route auto-post berhasil dibuat dan aktif.');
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
    <div className="space-y-7">
      <div className="flex flex-col gap-4 border-b border-white/[0.09] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-[-0.03em] text-[#F1F3F5] sm:text-3xl">
            Routes
          </h2>
          <p className="mt-1 text-sm text-[#9EA6B5]">
            Hubungkan sumber ke saluran tujuan lengkap dengan template pesan dan filter konten.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateDrawer}
          className="btn-primary self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Buat Route
        </button>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F1F3F5]">Aturan Routing ({routes.length})</h3>
        </div>

        {routes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/15 bg-[#12161D] px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#F1F3F5]">Belum ada aturan auto-post</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#9EA6B5]">
              Pastikan kamu sudah punya minimal 1 Source dan 1 Destination, lalu klik "Buat Route" untuk menyambungkannya.
            </p>
          </div>
        ) : (
          <div className="deck-surface divide-y divide-white/[0.07] overflow-hidden">
            {routes.map((r) => {
              const src = sourceMap.get(r.sourceId);
              const dst = destMap.get(r.destinationId);
              return (
                <div
                  key={r.id}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-white/[0.02] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#F1F3F5]">
                      <span className="rounded border border-white/10 bg-[#0E1116] px-2 py-0.5 text-xs">
                        {src?.name || r.sourceId}
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-[#9EA6B5]" />
                      <span className="rounded border border-white/10 bg-[#0E1116] px-2 py-0.5 text-xs">
                        {dst?.name || r.destinationId}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          r.enabled
                            ? r.autoPublish
                              ? 'bg-[#34D399]/12 text-[#34D399]'
                              : 'bg-[#E5A93C]/15 text-[#E5A93C]'
                            : 'bg-white/[0.07] text-[#9EA6B5]'
                        }`}
                      >
                        {r.enabled ? (r.autoPublish ? 'Auto-Publish' : 'Draft Review') : 'Nonaktif'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 font-mono text-[11px] text-[#9EA6B5]">
                      <span>{r.filters.skipReplies ? 'Skip Reply' : 'Incl Reply'}</span>
                      <span>{r.filters.skipReposts ? 'Skip RT' : 'Incl RT'}</span>
                      {r.filters.mediaOnly && <span>Media Only</span>}
                      {r.filters.includeKeywords.length > 0 && (
                        <span className="text-[#34D399]">Wajib: {r.filters.includeKeywords.join(', ')}</span>
                      )}
                      {r.filters.excludeKeywords.length > 0 && (
                        <span className="text-[#F98383]">Blokir: {r.filters.excludeKeywords.join(', ')}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggle(r)}
                      className="btn-secondary !min-h-9 !px-3 !text-xs"
                    >
                      {r.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {r.enabled ? 'Jeda' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(r)}
                      className="btn-danger !min-h-9 !px-2.5"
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
      </section>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Buat Aturan Auto-Post"
        subtitle="Atur sumber, tujuan, format caption, dan filter konten."
      >
        <form onSubmit={handleAdd} className="space-y-5">
          <div>
            <label htmlFor="route-source" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
            <label htmlFor="route-dest" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
            <label htmlFor="route-template" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
                  className="rounded border border-white/10 bg-[#161B23] px-2 py-0.5 font-mono text-[11px] text-[#9EA6B5] hover:border-white/25 hover:text-[#F1F3F5]"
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
            <p className="mb-1.5 text-xs font-medium text-[#9EA6B5]">Pratinjau Pesan</p>
            <div className="whitespace-pre-wrap rounded-lg border border-white/10 bg-[#0E1116] p-3.5 text-xs leading-relaxed text-[#F1F3F5]">
              {livePreview}
            </div>
          </div>

          <fieldset className="space-y-2.5 rounded-lg border border-white/10 bg-[#161B23] p-3.5">
            <legend className="px-1 text-xs font-medium text-[#9EA6B5]">Mode & Filter</legend>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#F1F3F5]">
              <input
                type="checkbox"
                checked={autoPublish}
                onChange={(e) => setAutoPublish(e.target.checked)}
                className="h-4 w-4 accent-[#E5A93C]"
              />
              Langsung auto-publish (matikan untuk masuk Draft Review dulu)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#F1F3F5]">
              <input
                type="checkbox"
                checked={skipReplies}
                onChange={(e) => setSkipReplies(e.target.checked)}
                className="h-4 w-4 accent-[#E5A93C]"
              />
              Lewati balasan (reply)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#F1F3F5]">
              <input
                type="checkbox"
                checked={skipReposts}
                onChange={(e) => setSkipReposts(e.target.checked)}
                className="h-4 w-4 accent-[#E5A93C]"
              />
              Lewati retweet / repost
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#F1F3F5]">
              <input
                type="checkbox"
                checked={mediaOnly}
                onChange={(e) => setMediaOnly(e.target.checked)}
                className="h-4 w-4 accent-[#E5A93C]"
              />
              Hanya postingan yang punya foto atau video
            </label>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="route-include" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
              <label htmlFor="route-exclude" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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

          <div className="flex justify-end gap-2 border-t border-white/[0.09] pt-4">
            <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              <Plus className="h-4 w-4" />
              {submitting ? 'Menyimpan...' : 'Buat Route'}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
