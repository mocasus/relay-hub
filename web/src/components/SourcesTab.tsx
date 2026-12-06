import { useState, type FormEvent } from 'react';
import { Eye, Pause, Play, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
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
      onNotify('Sumber ditambahkan. Baseline awal diambil otomatis.');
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
        onNotify(`${source.name}: postingan terbaru masuk antrean kirim (${result.enqueuedCount} job).`);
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
        onNotify('0 post terbaca di Guest Mode. Pasang Cookie X di Settings agar stabil.', true);
      } else {
        onNotify(`Membaca ${res.totalFetched} post terbaru dari ${source.name}.`);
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
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Sources</h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Akun X dan RSS feed yang dipantau secara berkala.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="btn-primary self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Tambah Sumber
        </button>
      </div>

      {hasXSource && !xConfigured && (
        <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--fg-secondary)]">
            Akun X masih berjalan di <span className="text-[var(--fg-primary)]">Guest Mode</span>. Pasang Cookie X 1 langkah di Settings agar pembacaan stabil.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-secondary !min-h-8 shrink-0 !px-3 !text-xs"
          >
            Pasang Cookie X
          </button>
        </div>
      )}

      {sources.length === 0 ? (
        <div className="border-t border-[var(--border-hairline)] py-14 text-center">
          <p className="text-sm text-[var(--fg-primary)]">Belum ada sumber pantauan</p>
          <p className="mt-1 text-xs text-[var(--fg-secondary)]">
            Tambahkan akun X atau RSS feed pertama kamu.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
          {sources.map((s) => (
            <div
              key={s.id}
              className="flex flex-col gap-3 py-4 transition-colors hover:bg-[var(--bg-hover)] lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      s.lastError ? 'bg-[var(--signal-err)]' : s.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                    }`}
                  />
                  <span className="text-sm font-medium text-[var(--fg-primary)]">{s.name}</span>
                  <span className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--fg-secondary)]">
                    {s.type}
                  </span>
                  {!s.enabled && (
                    <span className="font-mono text-[11px] text-[var(--fg-secondary)]">Dijeda</span>
                  )}
                  {!s.seeded && (
                    <span className="font-mono text-[11px] text-[var(--fg-secondary)]">Seeding...</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[var(--fg-secondary)]">
                  <span>Tiap {s.pollIntervalSec}d</span>
                  <span title={formatTime(s.lastPolledAt)}>
                    Cek: {formatRelativeTime(s.lastPolledAt)}
                  </span>
                </div>
                {s.lastError && <p className="text-xs text-[var(--signal-err)]">{s.lastError}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => void handleTest(s)}
                  className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Pratinjau
                </button>
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => void handleSync(s, false)}
                  className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busyId === s.id ? 'spin-safe' : ''}`} />
                  Sync
                </button>
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => void handleSync(s, true)}
                  className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                  title="Kirim paksa 1 postingan terbaru ke semua route aktif"
                >
                  <Send className="h-3.5 w-3.5" />
                  Kirim Terbaru
                </button>
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => void handleToggle(s)}
                  className="btn-ghost !min-h-8 !px-2"
                  aria-label={s.enabled ? 'Jeda sumber' : 'Aktifkan sumber'}
                >
                  {s.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => void handleDelete(s)}
                  className="btn-danger !min-h-8 !px-2"
                  aria-label={`Hapus ${s.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Tambah Sumber"
        subtitle="Pantau akun X atau RSS feed baru."
      >
        <form onSubmit={handleAdd} className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-medium text-[var(--fg-secondary)]">Platform</p>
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
              <label htmlFor="source-x-user" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Username atau URL profil X
              </label>
              <input
                id="source-x-user"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@kulinersemarang"
                className="field-input font-mono text-xs"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="source-rss-url" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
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
            <label htmlFor="source-label" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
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
            <label htmlFor="source-interval" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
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

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Menyimpan...' : 'Simpan Sumber'}
            </button>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview ? `Pratinjau ${preview.sourceName}` : 'Pratinjau'}
        subtitle="5 postingan terbaru dari sumber."
      >
        {!preview || preview.posts.length === 0 ? (
          <div className="space-y-3 py-8 text-center">
            <p className="text-sm text-[var(--fg-secondary)]">Tidak ada postingan ditemukan.</p>
            {!xConfigured && (
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  onOpenSettings();
                }}
                className="btn-primary !min-h-8 !px-3.5 !text-xs"
              >
                Pasang Cookie X di Settings
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {preview.posts.map((p) => (
              <article key={p.externalId} className="py-4 text-sm first:pt-0">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--fg-secondary)]">
                  <span className="font-medium text-[var(--fg-primary)]">@{p.authorHandle}</span>
                  <span className="tabular-nums">{formatTime(p.publishedAt)}</span>
                  {p.media.length > 0 && (
                    <span className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 text-[var(--fg-primary)]">
                      {p.media.map((m) => m.type).join(', ')}
                    </span>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--fg-primary)]">
                  {p.text || '(hanya media)'}
                </p>
                {p.url && (
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-block break-all font-mono text-[11px] text-[var(--fg-secondary)] underline underline-offset-2 hover:text-[var(--fg-primary)]"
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
