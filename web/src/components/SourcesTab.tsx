import { useState, type FormEvent } from 'react';
import { Eye, KeyRound, Pause, Play, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import type { NormalizedPost, SourceRecord, SourceType } from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { Drawer } from './Drawer';

interface SourcesTabProps {
  sources: SourceRecord[];
  xConfigured: boolean;
  onOpenSettings: () => void;
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SourcesTab({
  sources,
  xConfigured,
  onOpenSettings,
  onReload,
  onNotify,
}: SourcesTabProps) {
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
      onNotify('Sumber ditambahkan. Baseline awal diambil otomatis agar post lama tidak ikut terkirim.');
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
      if (forceEnqueueLatest) {
        onNotify(`${source.name}: postingan terbaru dimasukkan ke antrean kirim (${result.enqueuedCount} job).`);
      } else if (result.seededNow) {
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
      if (res.totalFetched === 0 && source.type === 'x' && !xConfigured) {
        onNotify('0 post terbaca di Guest Mode. Pasang Cookie X di Settings agar timeline bisa dibaca.', true);
      } else {
        onNotify(`Berhasil membaca ${res.totalFetched} post terbaru dari ${source.name}.`);
      }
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

  const hasXSource = sources.some((s) => s.type === 'x');

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-4 border-b border-white/[0.09] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-[-0.03em] text-[#F1F3F5] sm:text-3xl">
            Sources
          </h2>
          <p className="mt-1 text-sm text-[#9EA6B5]">
            Akun X (Twitter) dan RSS/Atom feed yang dipantau secara berkala.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="btn-primary self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Tambah Sumber
        </button>
      </div>

      {hasXSource && !xConfigured && (
        <div className="flex flex-col gap-3 rounded-lg border border-[#E5A93C]/30 bg-[#E5A93C]/10 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed text-[#E5A93C]">
            Akun X masih dipantau pakai Guest Mode (sering dibatasi atau kosong). Pasang Cookie X 1x paste di Settings agar stabil.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-primary !min-h-8 shrink-0 !text-xs"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Pasang Cookie X
          </button>
        </div>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F1F3F5]">
            Sumber Dipantau ({sources.length})
          </h3>
        </div>

        {sources.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/15 bg-[#12161D] px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#F1F3F5]">Belum ada sumber pantauan</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#9EA6B5]">
              Klik "Tambah Sumber" untuk memantau akun X atau RSS feed. Postingan lama ditandai seen secara otomatis pada polling pertama.
            </p>
          </div>
        ) : (
          <div className="deck-surface divide-y divide-white/[0.07] overflow-hidden">
            {sources.map((s) => (
              <div
                key={s.id}
                className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-white/[0.02] lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-white/10 bg-[#0E1116] px-2 py-0.5 font-mono text-[11px] uppercase text-[#9EA6B5]">
                      {s.type}
                    </span>
                    <span className="font-semibold text-[#F1F3F5]">{s.name}</span>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        s.enabled
                          ? 'bg-[#34D399]/12 text-[#34D399]'
                          : 'bg-white/[0.07] text-[#9EA6B5]'
                      }`}
                    >
                      {s.enabled ? 'Aktif' : 'Jeda'}
                    </span>
                    {!s.seeded && (
                      <span className="rounded bg-[#E5A93C]/15 px-2 py-0.5 text-[11px] font-medium text-[#E5A93C]">
                        Menunggu baseline
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[#9EA6B5]">
                    <span>Interval {s.pollIntervalSec}d</span>
                    <span title={formatTime(s.lastPolledAt)}>
                      Cek terakhir: {formatRelativeTime(s.lastPolledAt)}
                    </span>
                  </div>
                  {s.lastError && (
                    <p className="text-xs text-[#F98383]">Error: {s.lastError}</p>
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
                    title="Kirim paksa 1 postingan terbaru ke semua route aktif"
                  >
                    <Send className="h-3.5 w-3.5 text-[#E5A93C]" />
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

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Tambah Sumber Pantauan"
        subtitle="Postingan baru dari sumber ini akan diproses oleh aturan di menu Routes."
      >
        <form onSubmit={handleAdd} className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-medium text-[#9EA6B5]">Platform Sumber</p>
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
              <label htmlFor="source-x-user" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
                Username atau URL profil X
              </label>
              <input
                id="source-x-user"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@kulinersemarang atau https://x.com/..."
                className="field-input font-mono text-xs"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="source-rss-url" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
            <label htmlFor="source-label" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
            <label htmlFor="source-interval" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
            <p className="mt-1 text-[11px] text-[#9EA6B5]">
              Minimal 30 detik. Untuk akun X, 90–180 detik aman dari rate-limit.
            </p>
          </div>

          <div className="flex justify-end gap-2 border-t border-white/[0.09] pt-4">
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

      <Drawer
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview ? `Pratinjau: ${preview.sourceName}` : 'Pratinjau Post'}
        subtitle="5 postingan terbaru yang berhasil dibaca dari sumber."
      >
        {!preview || preview.posts.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#9EA6B5]">
            Tidak ada postingan yang dikembalikan.
          </p>
        ) : (
          <div className="space-y-3">
            {preview.posts.map((p) => (
              <article key={p.externalId} className="deck-surface p-3.5 text-sm">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#9EA6B5]">
                  <span className="font-semibold text-[#F1F3F5]">@{p.authorHandle}</span>
                  <span className="tabular-nums">{formatTime(p.publishedAt)}</span>
                  {p.media.length > 0 && (
                    <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[#F1F3F5]">
                      {p.media.map((m) => m.type).join(', ')}
                    </span>
                  )}
                  {p.metadata.isReply && (
                    <span className="rounded bg-[#E5A93C]/15 px-1.5 py-0.5 text-[#E5A93C]">reply</span>
                  )}
                  {p.metadata.isRepost && (
                    <span className="rounded bg-[#E5A93C]/15 px-1.5 py-0.5 text-[#E5A93C]">repost</span>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#F1F3F5]">
                  {p.text || '(hanya media)'}
                </p>
                {p.url && (
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-block break-all font-mono text-[11px] text-[#9EA6B5] underline underline-offset-2 hover:text-[#F1F3F5]"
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
