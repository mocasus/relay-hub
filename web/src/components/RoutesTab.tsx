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
      onNotify('Route auto-post berhasil dibuat dan langsung aktif.');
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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#525048]">
            Pipeline
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#161614]">Routes</h2>
          <p className="mt-1 text-sm text-[#525048]">
            Hubungkan sumber ke saluran tujuan lengkap dengan template caption dan filter otomatis.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="btn-primary self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Buat Route
        </button>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#161614]">Daftar Route ({routes.length})</h3>
        </div>

        {routes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DCD7CA] bg-white px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#161614]">Belum ada aturan auto-post</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#525048]">
              Pastikan kamu sudah menambahkan minimal 1 Source dan 1 Destination, lalu klik "Buat Route" untuk menyambungkannya.
            </p>
          </div>
        ) : (
          <div className="panel-surface divide-y divide-[#DCD7CA] overflow-hidden">
            {routes.map((r) => {
              const src = sourceMap.get(r.sourceId);
              const dst = destMap.get(r.destinationId);
              return (
                <div
                  key={r.id}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[#FAF9F5] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#161614]">
                      <span className="rounded-md border border-[#DCD7CA] bg-[#F7F5F0] px-2 py-0.5 text-xs">
                        {src?.name || r.sourceId}
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-[#525048]" />
                      <span className="rounded-md border border-[#DCD7CA] bg-[#F7F5F0] px-2 py-0.5 text-xs">
                        {dst?.name || r.destinationId}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          r.enabled
                            ? r.autoPublish
                              ? 'bg-[#DCFCE7] text-[#166534]'
                              : 'bg-[#FEF3C7] text-[#92400E]'
                            : 'bg-[#E8E4DA] text-[#525048]'
                        }`}
                      >
                        {r.enabled ? (r.autoPublish ? 'Auto-Publish' : 'Draft Review') : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-[#525048]">
                      Filter: {r.filters.skipReplies ? 'Skip Reply' : 'Incl Reply'} ·{' '}
                      {r.filters.skipReposts ? 'Skip RT' : 'Incl RT'}
                      {r.filters.mediaOnly ? ' · Media Only' : ''}
                      {r.filters.includeKeywords.length > 0
                        ? ` · Wajib: ${r.filters.includeKeywords.join(', ')}`
                        : ''}
                      {r.filters.excludeKeywords.length > 0
                        ? ` · Blokir: ${r.filters.excludeKeywords.join(', ')}`
                        : ''}
                    </p>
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
            <label htmlFor="route-source" className="mb-1.5 block text-xs font-medium text-[#525048]">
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
            <label htmlFor="route-dest" className="mb-1.5 block text-xs font-medium text-[#525048]">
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
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="route-template" className="text-xs font-medium text-[#525048]">
                Template Caption
              </label>
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {TEMPLATE_TOKENS.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => setTemplate((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') || !prev ? '' : ' '}${tok}`)}
                  className="rounded border border-[#DCD7CA] bg-white px-2 py-0.5 font-mono text-[11px] text-[#525048] hover:border-[#C6C0B1] hover:text-[#161614]"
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
            <p className="mb-1.5 text-xs font-medium text-[#525048]">Pratinjau Hasil Pesan</p>
            <div className="whitespace-pre-wrap rounded-lg border border-[#DCD7CA] bg-white p-3.5 text-xs leading-relaxed text-[#161614]">
              {livePreview}
            </div>
          </div>

          <fieldset className="space-y-2.5 rounded-lg border border-[#DCD7CA] bg-white p-3.5">
            <legend className="px-1 text-xs font-medium text-[#525048]">Mode & Filter</legend>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#161614]">
              <input
                type="checkbox"
                checked={autoPublish}
                onChange={(e) => setAutoPublish(e.target.checked)}
                className="h-4 w-4 accent-[#15803D]"
              />
              Langsung auto-publish (matikan untuk masuk Draft Queue dulu)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#161614]">
              <input
                type="checkbox"
                checked={skipReplies}
                onChange={(e) => setSkipReplies(e.target.checked)}
                className="h-4 w-4 accent-[#15803D]"
              />
              Lewati balasan (reply)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#161614]">
              <input
                type="checkbox"
                checked={skipReposts}
                onChange={(e) => setSkipReposts(e.target.checked)}
                className="h-4 w-4 accent-[#15803D]"
              />
              Lewati retweet / repost
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#161614]">
              <input
                type="checkbox"
                checked={mediaOnly}
                onChange={(e) => setMediaOnly(e.target.checked)}
                className="h-4 w-4 accent-[#15803D]"
              />
              Hanya postingan yang punya foto atau video
            </label>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="route-include" className="mb-1.5 block text-xs font-medium text-[#525048]">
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
              <label htmlFor="route-exclude" className="mb-1.5 block text-xs font-medium text-[#525048]">
                Keyword Blokir (koma)
              </label>
              <input
                id="route-exclude"
                type="text"
                value={excludeRaw}
                onChange={(e) => setExcludeRaw(e.target.value)}
                placeholder="giveaway, judi"
                className="field-input text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#DCD7CA] pt-4">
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
