import { useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Trash2, Eye, Pause, Play, Send } from 'lucide-react';
import type { NormalizedPost, SourceRecord, SourceType } from '../../../src/shared/types';
import { api, formatTime } from '../api';

interface SourcesTabProps {
  sources: SourceRecord[];
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SourcesTab({ sources, onReload, onNotify }: SourcesTabProps) {
  const [type, setType] = useState<SourceType>('x');
  const [username, setUsername] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [name, setName] = useState('');
  const [pollIntervalSec, setPollIntervalSec] = useState(90);
  const [submitting, setSubmitting] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ sourceName: string; posts: NormalizedPost[] } | null>(null);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const config = type === 'x' ? { username: username.trim() } : { feedUrl: feedUrl.trim() };
      await api.createSource({
        type,
        name: name.trim() || undefined,
        config,
        pollIntervalSec,
      });
      setUsername('');
      setFeedUrl('');
      setName('');
      onNotify('Sumber berhasil ditambahkan. Baseline awal sedang diambil agar tidak spam post lama.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSync(source: SourceRecord, forceEnqueueLatest = false) {
    setBusyId(source.id);
    try {
      const { result } = await api.syncSource(source.id, forceEnqueueLatest);
      if (result.seededNow) {
        onNotify(`${source.name}: baseline ${result.fetchedCount} post lama disimpan.`);
      } else {
        onNotify(
          `${source.name}: ${result.fetchedCount} dicek, ${result.newItemsCount} baru, ${result.enqueuedCount} masuk antrean.`
        );
      }
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleTest(source: SourceRecord) {
    setBusyId(source.id);
    try {
      const res = await api.testSource(source.id);
      setPreview({ sourceName: source.name, posts: res.posts });
      onNotify(`Berhasil membaca ${res.totalFetched} post terbaru dari ${source.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggle(source: SourceRecord) {
    setBusyId(source.id);
    try {
      await api.updateSource(source.id, { enabled: !source.enabled });
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(source: SourceRecord) {
    if (!window.confirm(`Hapus source "${source.name}" beserta semua route terkait?`)) return;
    setBusyId(source.id);
    try {
      await api.deleteSource(source.id);
      onNotify(`Source ${source.name} dihapus.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      <form onSubmit={handleAdd} className="rounded-xl border border-[#DDD9CE] bg-white p-5">
        <h2 className="text-base font-semibold text-[#171715]">Tambah Sumber Pantauan</h2>
        <p className="mt-1 text-xs text-[#57554E]">
          Setiap postingan baru dari sumber ini akan otomatis diteruskan ke tujuan yang terhubung di tab Routes.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="source-type" className="mb-1 block text-xs font-medium text-[#57554E]">
              Platform Sumber
            </label>
            <select
              id="source-type"
              value={type}
              onChange={(e) => setType(e.target.value as SourceType)}
              className="field-input"
            >
              <option value="x">X / Twitter (Unofficial)</option>
              <option value="rss">RSS / Atom Feed</option>
            </select>
          </div>

          {type === 'x' ? (
            <div>
              <label htmlFor="source-x-user" className="mb-1 block text-xs font-medium text-[#57554E]">
                Username X
              </label>
              <input
                id="source-x-user"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@infoteknologi"
                className="field-input font-mono"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="source-rss-url" className="mb-1 block text-xs font-medium text-[#57554E]">
                URL RSS / Atom
              </label>
              <input
                id="source-rss-url"
                type="url"
                required
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://blog.example.org/rss.xml"
                className="field-input font-mono"
              />
            </div>
          )}

          <div>
            <label htmlFor="source-label" className="mb-1 block text-xs font-medium text-[#57554E]">
              Label (Opsional)
            </label>
            <input
              id="source-label"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Otomatis dari username"
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="source-interval" className="mb-1 block text-xs font-medium text-[#57554E]">
              Interval Cek (detik)
            </label>
            <input
              id="source-interval"
              type="number"
              min={30}
              max={86400}
              value={pollIntervalSec}
              onChange={(e) => setPollIntervalSec(Number(e.target.value))}
              className="field-input font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button type="submit" disabled={submitting} className="btn-primary">
            <Plus className="h-4 w-4" />
            {submitting ? 'Menyimpan...' : 'Tambah Sumber'}
          </button>
        </div>
      </form>

      {/* Preview Drawer */}
      {preview && (
        <section className="rounded-xl border border-[#DDD9CE] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#DDD9CE] pb-3">
            <h3 className="text-sm font-semibold text-[#171715]">
              Pratinjau Post Terbaru: {preview.sourceName}
            </h3>
            <button type="button" onClick={() => setPreview(null)} className="btn-secondary !min-h-8 !px-3 !text-xs">
              Tutup
            </button>
          </div>
          {preview.posts.length === 0 ? (
            <p className="py-4 text-sm text-[#57554E]">Tidak ada post yang dikembalikan.</p>
          ) : (
            <div className="mt-3 divide-y divide-[#DDD9CE]">
              {preview.posts.map((p) => (
                <div key={p.externalId} className="py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#57554E]">
                    <span>@{p.authorHandle}</span>
                    <span>•</span>
                    <span className="tabular-nums">{formatTime(p.publishedAt)}</span>
                    {p.media.length > 0 && (
                      <span className="rounded bg-[#ECEAE3] px-1.5 py-0.5 text-[#171715]">
                        {p.media.map((m) => m.type).join(', ')}
                      </span>
                    )}
                    {p.metadata.isReply && <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[#92400E]">reply</span>}
                    {p.metadata.isRepost && <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[#92400E]">repost</span>}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[#171715]">{p.text || '(hanya media)'}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Sources List */}
      <section>
        <h3 className="mb-3 text-sm font-semibold text-[#171715]">
          Daftar Sumber ({sources.length})
        </h3>
        {sources.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DDD9CE] bg-white px-6 py-10 text-center text-sm text-[#57554E]">
            Belum ada akun X atau RSS yang dipantau. Tambahkan lewat form di atas.
          </div>
        ) : (
          <div className="divide-y divide-[#DDD9CE] overflow-hidden rounded-xl border border-[#DDD9CE] bg-white">
            {sources.map((s) => (
              <div key={s.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-[#DDD9CE] bg-[#F6F5F1] px-2 py-0.5 font-mono text-xs uppercase text-[#57554E]">
                      {s.type}
                    </span>
                    <span className="font-semibold text-[#171715]">{s.name}</span>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-medium ${
                        s.enabled ? 'bg-[#DCFCE7] text-[#166534]' : 'bg-[#ECEAE3] text-[#57554E]'
                      }`}
                    >
                      {s.enabled ? 'Aktif' : 'Jeda'}
                    </span>
                    {!s.seeded && (
                      <span className="rounded bg-[#FEF3C7] px-2 py-0.5 text-xs text-[#92400E]">
                        Belum seed
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[#57554E]">
                    <span>Cek tiap {s.pollIntervalSec}d</span>
                    <span>Terakhir cek: {formatTime(s.lastPolledAt)}</span>
                  </div>
                  {s.lastError && <p className="text-xs text-[#B91C1C]">Error terakhir: {s.lastError}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => handleTest(s)}
                    className="btn-secondary !min-h-9 !px-3 !text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Tes Ambil
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => handleSync(s, false)}
                    className="btn-secondary !min-h-9 !px-3 !text-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busyId === s.id ? 'spin-safe' : ''}`} />
                    Sync
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => handleSync(s, true)}
                    className="btn-secondary !min-h-9 !px-3 !text-xs"
                    title="Paksa kirim 1 postingan terbaru dari akun ini ke semua route aktif"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Kirim Terbaru
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => handleToggle(s)}
                    className="btn-secondary !min-h-9 !px-2.5"
                    aria-label={s.enabled ? 'Jeda sumber' : 'Aktifkan sumber'}
                  >
                    {s.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => handleDelete(s)}
                    className="btn-secondary !min-h-9 !px-2.5 text-[#B91C1C]"
                    aria-label={`Hapus ${s.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
