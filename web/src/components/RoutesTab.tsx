import { useState, type FormEvent } from 'react';
import { ArrowRight, Pause, Play, Plus, Trash2 } from 'lucide-react';
import type { DestinationRecord, RouteRecord, SourceRecord } from '../../../src/shared/types';
import { api } from '../api';

interface RoutesTabProps {
  routes: RouteRecord[];
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const DEFAULT_TEMPLATE = '{{text}}\n\nSumber: {{url}}';

export function RoutesTab({ routes, sources, destinations, onReload, onNotify }: RoutesTabProps) {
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
    .replace(/\{\{\s*text\s*\}\}/gi, 'Rilis versi baru sudah tersedia hari ini untuk semua pengguna.')
    .replace(/\{\{\s*authorName\s*\}\}/gi, 'Info Teknologi')
    .replace(/\{\{\s*authorHandle\s*\}\}/gi, 'infoteknologi')
    .replace(/\{\{\s*url\s*\}\}/gi, 'https://x.com/infoteknologi/status/1900123456789');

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
    <div className="space-y-8">
      <form onSubmit={handleAdd} className="rounded-xl border border-[#DDD9CE] bg-white p-5">
        <h2 className="text-base font-semibold text-[#171715]">Buat Aturan Auto-Post (Route)</h2>
        <p className="mt-1 text-xs text-[#57554E]">
          Hubungkan satu sumber ke satu atau banyak tujuan. Variabel template:{' '}
          <code className="rounded bg-[#ECEAE3] px-1 font-mono">{'{{text}}'}</code>,{' '}
          <code className="rounded bg-[#ECEAE3] px-1 font-mono">{'{{authorHandle}}'}</code>,{' '}
          <code className="rounded bg-[#ECEAE3] px-1 font-mono">{'{{url}}'}</code>.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="route-source" className="mb-1 block text-xs font-medium text-[#57554E]">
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
            <label htmlFor="route-dest" className="mb-1 block text-xs font-medium text-[#57554E]">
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

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="route-template" className="mb-1 block text-xs font-medium text-[#57554E]">
              Template Caption
            </label>
            <textarea
              id="route-template"
              rows={4}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              className="field-input font-mono text-xs"
            />
          </div>

          <div>
            <p className="mb-1 text-xs font-medium text-[#57554E]">Pratinjau Hasil Pesan</p>
            <div className="min-h-[104px] whitespace-pre-wrap rounded-lg border border-[#DDD9CE] bg-[#F6F5F1] p-3 text-xs text-[#171715]">
              {livePreview}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#171715]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={autoPublish}
              onChange={(e) => setAutoPublish(e.target.checked)}
              className="h-4 w-4 accent-[#15803D]"
            />
            Langsung auto-upload (matikan jika ingin masuk Draft dulu)
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={skipReplies}
              onChange={(e) => setSkipReplies(e.target.checked)}
              className="h-4 w-4 accent-[#15803D]"
            />
            Lewati Reply
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={skipReposts}
              onChange={(e) => setSkipReposts(e.target.checked)}
              className="h-4 w-4 accent-[#15803D]"
            />
            Lewati Retweet / Repost
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={mediaOnly}
              onChange={(e) => setMediaOnly(e.target.checked)}
              className="h-4 w-4 accent-[#15803D]"
            />
            Hanya post dengan foto/video
          </label>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="route-include" className="mb-1 block text-xs font-medium text-[#57554E]">
              Keyword Wajib (pisahkan koma, opsional)
            </label>
            <input
              id="route-include"
              type="text"
              value={includeRaw}
              onChange={(e) => setIncludeRaw(e.target.value)}
              placeholder="breaking, rilis, update"
              className="field-input"
            />
          </div>
          <div>
            <label htmlFor="route-exclude" className="mb-1 block text-xs font-medium text-[#57554E]">
              Keyword Blokir (pisahkan koma, opsional)
            </label>
            <input
              id="route-exclude"
              type="text"
              value={excludeRaw}
              onChange={(e) => setExcludeRaw(e.target.value)}
              placeholder="promo, giveaway"
              className="field-input"
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button type="submit" disabled={submitting} className="btn-primary">
            <Plus className="h-4 w-4" />
            {submitting ? 'Menyimpan...' : 'Buat Route'}
          </button>
        </div>
      </form>

      <section>
        <h3 className="mb-3 text-sm font-semibold text-[#171715]">Route Aktif ({routes.length})</h3>
        {routes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DDD9CE] bg-white px-6 py-10 text-center text-sm text-[#57554E]">
            Belum ada route. Hubungkan minimal 1 Source dan 1 Destination di atas.
          </div>
        ) : (
          <div className="divide-y divide-[#DDD9CE] overflow-hidden rounded-xl border border-[#DDD9CE] bg-white">
            {routes.map((r) => {
              const src = sourceMap.get(r.sourceId);
              const dst = destMap.get(r.destinationId);
              return (
                <div key={r.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#171715]">
                      <span>{src?.name || r.sourceId}</span>
                      <ArrowRight className="h-4 w-4 text-[#57554E]" />
                      <span>{dst?.name || r.destinationId}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-medium ${
                          r.enabled ? 'bg-[#DCFCE7] text-[#166534]' : 'bg-[#ECEAE3] text-[#57554E]'
                        }`}
                      >
                        {r.enabled ? (r.autoPublish ? 'Auto-Upload' : 'Draft Queue') : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-[#57554E]">
                      Filter: {r.filters.skipReplies ? 'Skip Reply' : 'Incl Reply'} ·{' '}
                      {r.filters.skipReposts ? 'Skip RT' : 'Incl RT'}
                      {r.filters.mediaOnly ? ' · Media Only' : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggle(r)}
                      className="btn-secondary !min-h-9 !px-3 !text-xs"
                    >
                      {r.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {r.enabled ? 'Jeda' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(r)}
                      className="btn-secondary !min-h-9 !px-2.5 text-[#B91C1C]"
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
    </div>
  );
}
