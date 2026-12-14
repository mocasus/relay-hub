import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Send,
  X,
} from 'lucide-react';
import type {
  DeliveryStatus,
  DestinationRecord,
  MediaAttachment,
  PreviewPostItem,
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { Drawer } from './Drawer';

interface PostPreviewDrawerProps {
  open: boolean;
  sourceId: string | null;
  sourceName: string;
  posts: PreviewPostItem[];
  destinations: DestinationRecord[];
  xConfigured: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  onPublished: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type PreviewFilter = 'all' | 'unposted' | 'media';

function mediaProxyUrl(rawUrl: string): string {
  if (!rawUrl.startsWith('https://')) return rawUrl;
  return `/api/media-proxy?url=${encodeURIComponent(rawUrl)}`;
}

function MediaGrid({
  media,
  onZoomImage,
}: {
  media: MediaAttachment[];
  onZoomImage: (url: string) => void;
}) {
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  if (media.length === 0) return null;

  const images = media.filter((m) => m.type === 'image');
  const videos = media.filter((m) => m.type === 'video' || m.type === 'gif');

  return (
    <div className="mt-3 space-y-2.5">
      {images.length > 0 && (
        <div
          className={`grid gap-2 ${
            images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {images.slice(0, 4).map((img, idx) => {
            const proxied = mediaProxyUrl(img.url);
            const isFailed = failedUrls[img.url];
            return (
              <div
                key={`${img.url}-${idx}`}
                className={`relative overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] ${
                  images.length === 1 ? 'aspect-video' : 'aspect-4/3'
                }`}
              >
                {isFailed ? (
                  <a
                    href={img.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-center text-xs text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                  >
                    <ImageIcon className="h-5 w-5" />
                    <span className="underline underline-offset-2">Buka gambar di tab baru</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => onZoomImage(proxied)}
                    className="group block h-full w-full cursor-zoom-in"
                    aria-label={`Perbesar gambar ${idx + 1}`}
                  >
                    <img
                      src={proxied}
                      alt={`Lampiran media ${idx + 1}`}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (target.dataset.retried !== '1') {
                          target.dataset.retried = '1';
                          target.src = img.url;
                        } else {
                          setFailedUrls((prev) => ({ ...prev, [img.url]: true }));
                        }
                      }}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {videos.map((vid, idx) => (
        <div
          key={`${vid.url}-${idx}`}
          className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-black"
        >
          <video
            src={mediaProxyUrl(vid.url)}
            poster={vid.thumbnailUrl ? mediaProxyUrl(vid.thumbnailUrl) : undefined}
            controls
            playsInline
            preload={vid.thumbnailUrl ? 'none' : 'metadata'}
            className="aspect-video max-h-72 w-full object-contain"
          />
          <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] text-[var(--fg-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-mono uppercase">
              <Film className="h-3 w-3" />
              {vid.type}
            </span>
            <a
              href={vid.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-[var(--fg-primary)] hover:underline"
            >
              Sumber video
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      ))}
    </div>
  );
}

export function PostPreviewDrawer({
  open,
  sourceId,
  sourceName,
  posts,
  destinations,
  xConfigured,
  onClose,
  onOpenSettings,
  onPublished,
  onNotify,
}: PostPreviewDrawerProps) {
  const [filter, setFilter] = useState<PreviewFilter>('all');
  const [search, setSearch] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<Record<string, DeliveryStatus>>({});
  const [zoomImage, setZoomImage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedIds([]);
    setEditingId(null);
    setLocalStatus({});
    setSearch('');
    setFilter('all');
  }, [open, sourceId]);

  const enrichedPosts = useMemo(
    () =>
      posts.map((p) => {
        const status = localStatus[p.externalId] ?? p.deliveryStatus;
        return {
          ...p,
          deliveryStatus: status,
          alreadyPosted: status === 'DELIVERED' || p.alreadyPosted,
        };
      }),
    [posts, localStatus]
  );

  const unpostedCount = useMemo(
    () => enrichedPosts.filter((p) => !p.alreadyPosted && p.deliveryStatus !== 'PENDING' && p.deliveryStatus !== 'SENDING').length,
    [enrichedPosts]
  );
  const mediaCount = useMemo(
    () => enrichedPosts.filter((p) => p.media.length > 0).length,
    [enrichedPosts]
  );

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedPosts.filter((p) => {
      if (filter === 'unposted' && (p.alreadyPosted || p.deliveryStatus === 'PENDING' || p.deliveryStatus === 'SENDING')) {
        return false;
      }
      if (filter === 'media' && p.media.length === 0) return false;
      if (q && !p.text.toLowerCase().includes(q) && !p.authorHandle.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [enrichedPosts, filter, search]);

  function toggleSelect(extId: string) {
    setSelectedIds((prev) =>
      prev.includes(extId) ? prev.filter((id) => id !== extId) : [...prev, extId]
    );
  }

  async function handlePublishSingle(
    post: PreviewPostItem,
    opts?: { customText?: string; asDraft?: boolean }
  ) {
    if (!sourceId) return;
    setBusyId(post.externalId);
    try {
      const res = await api.publishPreviewPost(sourceId, {
        post,
        destinationId: destinationId || undefined,
        customText: opts?.customText,
        asDraft: opts?.asDraft,
      });
      setLocalStatus((prev) => ({ ...prev, [post.externalId]: res.status }));
      setEditingId(null);
      setSelectedIds((prev) => prev.filter((id) => id !== post.externalId));
      onNotify(
        opts?.asDraft
          ? 'Post disimpan ke antrean Draft.'
          : `Post masuk antrean kirim (${res.enqueuedCount} tujuan).`
      );
      onPublished();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleBatchPublish(asDraft = false) {
    if (!sourceId || selectedIds.length === 0) return;
    const targets = enrichedPosts.filter((p) => selectedIds.includes(p.externalId));
    if (targets.length === 0) return;

    setBatchBusy(true);
    let sent = 0;
    try {
      for (const post of targets) {
        const res = await api.publishPreviewPost(sourceId, {
          post,
          destinationId: destinationId || undefined,
          asDraft,
        });
        setLocalStatus((prev) => ({ ...prev, [post.externalId]: res.status }));
        sent += 1;
      }
      setSelectedIds([]);
      onNotify(
        asDraft
          ? `${sent} post terpilih disimpan ke Draft.`
          : `${sent} post terpilih langsung masuk antrean kirim.`
      );
      onPublished();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
    }
  }

  return (
    <>
      <Drawer
        open={open}
        wide
        onClose={onClose}
        title={`Pratinjau ${sourceName}`}
        subtitle={`${posts.length} postingan terbaru — lihat media, filter yang belum dipost, lalu kirim langsung.`}
      >
        {posts.length === 0 ? (
          <div className="space-y-3 py-12 text-center">
            <p className="text-sm font-medium text-[var(--fg-primary)]">Tidak ada postingan ditemukan.</p>
            <p className="text-xs text-[var(--fg-secondary)]">
              Pastikan sumber dapat diakses atau periksa koneksi Cookie X di Settings.
            </p>
            {!xConfigured && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="btn-primary !min-h-8 !px-3.5 !text-xs"
              >
                Pasang Cookie X di Settings
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4 pb-16">
            {/* Curator Toolbar */}
            <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="segmented-track" role="tablist" aria-label="Filter pratinjau post">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filter === 'all'}
                    data-active={filter === 'all'}
                    onClick={() => setFilter('all')}
                    className="segmented-item !min-h-7 !px-2.5 !text-xs"
                  >
                    Semua ({posts.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filter === 'unposted'}
                    data-active={filter === 'unposted'}
                    onClick={() => setFilter('unposted')}
                    className="segmented-item !min-h-7 !px-2.5 !text-xs"
                  >
                    Belum Dipost ({unpostedCount})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filter === 'media'}
                    data-active={filter === 'media'}
                    onClick={() => setFilter('media')}
                    className="segmented-item !min-h-7 !px-2.5 !text-xs"
                  >
                    Media ({mediaCount})
                  </button>
                </div>

                {unpostedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const unpostedIds = filteredPosts
                        .filter((p) => !p.alreadyPosted)
                        .map((p) => p.externalId);
                      setSelectedIds(
                        selectedIds.length === unpostedIds.length ? [] : unpostedIds
                      );
                    }}
                    className="btn-ghost !min-h-7 !px-2 !text-xs"
                  >
                    {selectedIds.length > 0 ? 'Batal pilih' : 'Pilih semua belum dipost'}
                  </button>
                )}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="preview-dest" className="mb-1 block text-[11px] font-medium text-[var(--fg-secondary)]">
                    Kirim ke Tujuan
                  </label>
                  <select
                    id="preview-dest"
                    value={destinationId}
                    onChange={(e) => setDestinationId(e.target.value)}
                    className="field-input !min-h-8 !py-1 text-xs"
                  >
                    <option value="">Sesuai Route Aktif Sumber Ini</option>
                    {destinations.map((d) => (
                      <option key={d.id} value={d.id}>
                        [{d.type === 'whatsapp-channel' ? 'WA' : d.type === 'telegram' ? 'TG' : 'DC'}] {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="preview-search" className="mb-1 block text-[11px] font-medium text-[var(--fg-secondary)]">
                    Cari Teks di Pratinjau
                  </label>
                  <input
                    id="preview-search"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter kata kunci..."
                    className="field-input !min-h-8 !py-1 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Post Cards */}
            {filteredPosts.length === 0 ? (
              <div className="rounded-lg border border-[var(--border-hairline)] py-10 text-center text-xs text-[var(--fg-secondary)]">
                Tidak ada post yang cocok dengan filter ini.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPosts.map((p) => {
                  const isSelected = selectedIds.includes(p.externalId);
                  const isEditing = editingId === p.externalId;
                  const isBusy = busyId === p.externalId || batchBusy;
                  const isDelivered = p.deliveryStatus === 'DELIVERED';
                  const isQueued = p.deliveryStatus === 'PENDING' || p.deliveryStatus === 'SENDING' || p.deliveryStatus === 'DRAFT';

                  return (
                    <article
                      key={p.externalId}
                      className={`rounded-xl border p-4 transition-colors ${
                        isSelected
                          ? 'border-[var(--fg-primary)] bg-[var(--bg-hover)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
                      }`}
                    >
                      {/* Post Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(p.externalId)}
                            aria-label={`Pilih post dari ${p.authorHandle}`}
                            className="h-4 w-4 cursor-pointer accent-[var(--fg-primary)]"
                          />
                          <span className="font-mono text-xs font-medium text-[var(--fg-primary)]">
                            @{p.authorHandle}
                          </span>
                          <span
                            className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]"
                            title={formatTime(p.publishedAt)}
                          >
                            {formatRelativeTime(p.publishedAt)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {p.media.length > 0 && (
                            <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                              <ImageIcon className="h-3 w-3" />
                              {p.media.length}
                            </span>
                          )}
                          {isDelivered ? (
                            <span
                              style={{
                                color: 'var(--signal-live)',
                                backgroundColor: 'var(--signal-live-bg)',
                                borderColor: 'var(--signal-live-border)',
                              }}
                              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Sudah dipost
                            </span>
                          ) : isQueued ? (
                            <span
                              style={{
                                color: 'var(--signal-warn)',
                                backgroundColor: 'var(--signal-warn-bg)',
                                borderColor: 'var(--signal-warn-border)',
                              }}
                              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium"
                            >
                              <Clock className="h-3 w-3" />
                              {p.deliveryStatus === 'DRAFT' ? 'Di Draft' : 'Di Antrean'}
                            </span>
                          ) : (
                            <span className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-primary)]">
                              Belum dipost
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Body or Inline Caption Editor */}
                      {isEditing ? (
                        <div className="mt-3 space-y-2">
                          <label htmlFor={`edit-${p.externalId}`} className="sr-only">
                            Edit caption sebelum dipost
                          </label>
                          <textarea
                            id={`edit-${p.externalId}`}
                            rows={4}
                            value={editCaption}
                            onChange={(e) => setEditCaption(e.target.value)}
                            className="field-input text-xs leading-relaxed"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handlePublishSingle(p, { customText: editCaption })}
                              className="btn-primary !min-h-8 !px-3 !text-xs"
                            >
                              <Send className="h-3.5 w-3.5" />
                              Kirim Caption Ini
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handlePublishSingle(p, { customText: editCaption, asDraft: true })
                              }
                              className="btn-secondary !min-h-8 !px-3 !text-xs"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Simpan Draft
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="btn-ghost !min-h-8 !px-2.5 !text-xs"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--fg-primary)]">
                          {p.text || '(postingan hanya berisi media)'}
                        </p>
                      )}

                      {/* Real Rendered Media */}
                      <MediaGrid media={p.media} onZoomImage={(url) => setZoomImage(url)} />

                      {/* Footer Actions */}
                      {!isEditing && (
                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handlePublishSingle(p)}
                              className={`!min-h-8 !px-3 !text-xs ${
                                isDelivered ? 'btn-secondary' : 'btn-primary'
                              }`}
                            >
                              <Send className="h-3.5 w-3.5" />
                              {busyId === p.externalId
                                ? 'Mengirim...'
                                : isDelivered
                                  ? 'Post Ulang'
                                  : 'Post Sekarang'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setEditingId(p.externalId);
                                setEditCaption(p.url ? `${p.text}\n\nSumber: ${p.url}`.trim() : p.text);
                              }}
                              className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit & Post
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handlePublishSingle(p, { asDraft: true })}
                              className="btn-ghost !min-h-8 !px-2.5 !text-xs"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Draft
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(p.text || p.url);
                                setCopiedId(p.externalId);
                                setTimeout(() => setCopiedId(null), 1500);
                              }}
                              className="btn-ghost !min-h-8 !px-2 !text-xs"
                              aria-label="Salin teks post"
                              title="Salin teks"
                            >
                              {copiedId === p.externalId ? (
                                <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            {p.url && (
                              <a
                                href={p.url}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-ghost !min-h-8 !px-2 !text-xs"
                                aria-label="Buka post asli"
                                title="Buka post asli"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* Floating Batch Publish Bar */}
            {selectedIds.length > 0 && (
              <div className="animate-toast sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-3 shadow-xl">
                <span className="font-mono text-xs font-medium tabular-nums text-[var(--fg-primary)]">
                  {selectedIds.length} post dipilih
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatchPublish(true)}
                    className="btn-secondary !min-h-8 !px-3 !text-xs"
                  >
                    Simpan ke Draft
                  </button>
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatchPublish(false)}
                    className="btn-primary !min-h-8 !px-3.5 !text-xs"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {batchBusy ? 'Mengirim...' : `Post ${selectedIds.length} Sekarang`}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Fullscreen Image Lightbox */}
      {zoomImage &&
        createPortal(
          <div
            className="animate-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label="Pratinjau gambar penuh"
            onClick={() => setZoomImage(null)}
          >
            <button
              type="button"
              onClick={() => setZoomImage(null)}
              className="btn-secondary fixed top-4 right-4 !min-h-9 !px-2.5"
              aria-label="Tutup gambar"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={zoomImage}
              alt="Pratinjau penuh"
              referrerPolicy="no-referrer"
              className="max-h-[88dvh] max-w-[92vw] rounded-lg border border-white/15 object-contain shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
          </div>,
          document.body
        )}
    </>
  );
}
