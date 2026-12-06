import { useState, type FormEvent } from 'react';
import { Eye, Pause, Play, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import type { NormalizedPost, SourceRecord, SourceType } from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { Drawer } from './Drawer';

interface SourcesTabProps {
  sources: SourceRecord[];
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SourcesTab({ sources, onReload, onNotify }: SourcesTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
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
      setDrawerOpen(false);
      onNotify('Sumber berhasil ditambahkan. Baseline awal sedang diambil agar tidak mengirim post lama.');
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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#525048]">
            Pemantauan
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#161614]">Sources</h2>
          <p className="mt-1 text-sm text-[#525048]">
            Akun X (Twitter) dan RSS/Atom feed yang dipantau secara berkala.
          </p>
        </div>

        <button type="button" onClick={() => setDrawerOpen(true)} className="btn-primary self-start sm:self-auto">
          <Plus className="h-4 w-4" />
          Tambah Sumber
        </button>
      </div>

      {/* Sources List */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#161614]">
            Daftar Sumber ({sources.length})
          </h3>
        </div>

        {sources.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DCD7CA] bg-white px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#161614]">Belum ada sumber pantauan</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#525048]">
              Tambahkan akun X atau RSS feed pertama kamu. Saat pertama kali dibuat, postingan lama otomatis ditandai seen agar saluran tidak terkena spam.
            </p>
          </div>
        ) : (
          <div className="panel-surface divide-y divide-[#DCD7CA] overflow-hidden">
            {sources.map((s) => (
              <div
                key={s.id}
                className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[#FAF9F5] lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[#DCD7CA] bg-[#F7F5F0] px-2 py-0.5 font-mono text-[11px] font-medium uppercase text-[#525048]">
                      {s.type}
                    </span>
                    <span className="font-semibold text-[#161614]">{s.name}</span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        s.enabled
                          ? 'bg-[#DCFCE7] text-[#166534]'
                          : 'bg-[#E8E4DA] text-[#525048]'
                      }`}
                    >
                      {s.enabled ? 'Aktif' : 'Jeda'}
                    </span>
                    {!s.seeded && (
                      <span className="rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-medium text-[#92400E]">
                        Menunggu baseline
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[#525048]">
                    <span>Interval {s.pollIntervalSec}d</span>
                    <span title={formatTime(s.lastPolledAt)}>
                      Terakhir cek: {formatRelativeTime(s.lastPolledAt)}
                    </span>
                  </div>
                  {s.lastError && (
                    <p className="text-xs text-[#B91C1C]">Error terakhir: {s.lastError}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => void handleTest(s)}
                    className="btn-secondary !min-h-9 !px-3 !text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Pratinjau
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => void handleSync(s, false)}
                    className="btn-secondary !min-h-9 !px-3 !text-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busyId === s.id ? 'spin-safe' : ''}`} />
                    Sync
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => void handleSync(s, true)}
                    className="btn-secondary !min-h-9 !px-3 !text-xs"
                    title="Paksa kirim 1 postingan terbaru dari akun ini ke semua route aktif"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Kirim Terbaru
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => void handleToggle(s)}
                    className="btn-secondary !min-h-9 !px-2.5"
                    aria-label={s.enabled ? 'Jeda sumber' : 'Aktifkan sumber'}
                  >
                    {s.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => void handleDelete(s)}
                    className="btn-danger !min-h-9 !px-2.5"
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

      {/* Add Source Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Tambah Sumber Pantauan"
        subtitle="Postingan baru dari sumber ini akan diteruskan lewat aturan di tab Routes."
      >
        <form onSubmit={handleAdd} className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-medium text-[#525048]">Platform Sumber</p>
            <div className="segmented-track w-full">
              <button
                type="button"
                data-active={type === 'x'}
                onClick={() => setType('x')}
                className="segmented-item flex-1 justify-center"
              >
                X / Twitter
              </button>
              <button
                type="button"
                data-active={type === 'rss'}
                onClick={() => setType('rss')}
                className="segmented-item flex-1 justify-center"
              >
                RSS / Atom
              </button>
            </div>
          </div>

          {type === 'x' ? (
            <div>
              <label htmlFor="source-x-user" className="mb-1.5 block text-xs font-medium text-[#525048]">
                Username X
              </label>
              <input
                id="source-x-user"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@infoteknologi atau https://x.com/..."
                className="field-input font-mono text-xs"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="source-rss-url" className="mb-1.5 block text-xs font-medium text-[#525048]">
                URL RSS / Atom Feed
              </label>
              <input
                id="source-rss-url"
                type="url"
                required
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://blog.example.org/rss.xml"
                className="field-input font-mono text-xs"
              />
            </div>
          )}

          <div>
            <label htmlFor="source-label" className="mb-1.5 block text-xs font-medium text-[#525048]">
              Label Tampilan (Opsional)
            </label>
            <input
              id="source-label"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Otomatis dari username atau URL"
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="source-interval" className="mb-1.5 block text-xs font-medium text-[#525048]">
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
            <p className="mt-1 text-[11px] text-[#525048]">
              Minimal 30 detik. Untuk akun X, 90–180 detik disarankan agar aman dari rate-limit.
            </p>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#DCD7CA] pt-4">
            <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              <Plus className="h-4 w-4" />
              {submitting ? 'Menyimpan...' : 'Simpan Sumber'}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Post Preview Drawer */}
      <Drawer
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview ? `Pratinjau: ${preview.sourceName}` : 'Pratinjau Post'}
        subtitle="5 postingan terbaru yang berhasil diambil dari sumber."
      >
        {!preview || preview.posts.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#525048]">Tidak ada postingan yang dikembalikan.</p>
        ) : (
          <div className="space-y-3">
            {preview.posts.map((p) => (
              <article key={p.externalId} className="panel-surface p-3.5 text-sm">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#525048]">
                  <span className="font-semibold text-[#161614]">@{p.authorHandle}</span>
                  <span>·</span>
                  <span className="tabular-nums">{formatTime(p.publishedAt)}</span>
                  {p.media.length > 0 && (
                    <span className="rounded bg-[#E8E4DA] px-1.5 py-0.5 text-[#161614]">
                      {p.media.map((m) => m.type).join(', ')}
                    </span>
                  )}
                  {p.metadata.isReply && (
                    <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[#92400E]">reply</span>
                  )}
                  {p.metadata.isRepost && (
                    <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[#92400E]">repost</span>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#161614]">
                  {p.text || '(hanya media)'}
                </p>
                {p.url && (
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-block break-all font-mono text-[11px] text-[#525048] underline hover:text-[#161614]"
                  >
                    {p.url}
                  </a>
                )}
              </article>
            ))}
          </div>
        )}
      </Drawer>
    </div>
  );
}
