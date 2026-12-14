import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pin,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  XTweetCleanupPreview,
  XTweetCleanupStatus,
} from '../../../src/shared/types';
import { api } from '../api';

interface XDeleteTweetsModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function XDeleteTweetsModal({ open, onClose, onNotify }: XDeleteTweetsModalProps) {
  const [includeReplies, setIncludeReplies] = useState(true);
  const [includeRetweets, setIncludeRetweets] = useState(true);
  const [preview, setPreview] = useState<XTweetCleanupPreview | null>(null);
  const [status, setStatus] = useState<XTweetCleanupStatus | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  const isRunning = status?.state === 'running';
  const expectedPhrase = preview?.user.userName ? `HAPUS @${preview.user.userName}` : '';
  const isConfirmed =
    Boolean(expectedPhrase) &&
    confirmText.trim().replace(/\s+/g, ' ').toLowerCase() === expectedPhrase.toLowerCase();

  const loadPreviewAndStatus = useCallback(
    async (opts?: { replies?: boolean; retweets?: boolean }) => {
      const nextReplies = opts?.replies ?? includeReplies;
      const nextRetweets = opts?.retweets ?? includeRetweets;
      setLoadingPreview(true);
      setPreviewError(null);
      try {
        const res = await api.previewXCleanup({
          includeReplies: nextReplies,
          includeRetweets: nextRetweets,
        });
        setPreview(res.preview);
        setStatus(res.status);
      } catch (err) {
        setPreviewError(err instanceof Error ? err.message : 'Gagal memuat pratinjau akun X.');
        try {
          const st = await api.getXCleanerStatus();
          setStatus(st.status);
        } catch {
          // ignore
        }
      } finally {
        setLoadingPreview(false);
      }
    },
    [includeReplies, includeRetweets]
  );

  useEffect(() => {
    if (!open) {
      setConfirmText('');
      setPreviewError(null);
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }
    void loadPreviewAndStatus();
  }, [open, loadPreviewAndStatus]);

  useEffect(() => {
    if (!open || !isRunning) {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    const poll = async () => {
      try {
        const res = await api.getXCleanerStatus();
        setStatus(res.status);
        if (res.status.state !== 'running') {
          if (res.status.state === 'completed') {
            onNotify(
              `Selesai menghapus ${res.status.deleted} tweet & ${res.status.unretweeted} repost (${res.status.skippedPinned} pin dilindungi).`
            );
          } else if (res.status.state === 'failed' && res.status.lastError) {
            onNotify(res.status.lastError, true);
          }
        }
      } catch {
        // transient poll error
      }
    };

    pollTimerRef.current = window.setInterval(() => {
      void poll();
    }, 1500);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [open, isRunning, onNotify]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isRunning) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isRunning, onClose]);

  if (!open) return null;

  async function handleStartDelete() {
    if (!isConfirmed || starting || isRunning) return;
    setStarting(true);
    try {
      const res = await api.startXCleanup({
        confirmText: confirmText.trim(),
        includeReplies,
        includeRetweets,
      });
      setStatus(res.status);
      setConfirmText('');
      onNotify(`Pembersihan tweet @${res.status.userName ?? ''} dimulai (tweet di-pin dilindungi).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memulai penghapusan tweet.', true);
    } finally {
      setStarting(false);
    }
  }

  async function handleCancel() {
    setCancelling(true);
    try {
      const res = await api.cancelXCleanup();
      setStatus(res.status);
      onNotify('Permintaan berhenti dikirim ke proses penghapusan X.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghentikan proses.', true);
    } finally {
      setCancelling(false);
    }
  }

  const showProgressPanel =
    status && (status.state === 'running' || status.state === 'completed' || status.state === 'cancelled' || status.state === 'failed');

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="x-danger-delete-title"
      aria-describedby="x-danger-delete-desc"
      onClick={() => {
        if (!isRunning) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border-2 border-red-500/75 bg-[#120708] text-[var(--fg-primary)] shadow-[0_0_55px_rgba(239,68,68,0.28)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Crimson Danger Header */}
        <div className="flex items-start justify-between gap-3 border-b border-red-500/40 bg-red-950/75 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-400/50 bg-red-600/25 text-red-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white">
                  DANGEROUS ACTION
                </span>
                {isRunning && (
                  <span className="inline-flex items-center gap-1 rounded border border-red-400/40 bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] text-red-200">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    BERJALAN
                  </span>
                )}
              </div>
              <h2
                id="x-danger-delete-title"
                className="mt-1 text-base font-bold tracking-tight text-red-100"
              >
                Hapus Semua Post Tweet X (Kecuali yang Di-Pin)
              </h2>
              <p id="x-danger-delete-desc" className="mt-0.5 text-xs text-red-200/80">
                Aksi ini <strong>PERMANEN</strong> dan tidak bisa dibatalkan. Semua postingan di akun X
                aktif akan dihapus dari <span className="font-mono">x.com</span> kecuali tweet yang
                sedang di-pin.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            className="rounded-lg border border-red-500/30 p-1.5 text-red-200 transition-colors hover:bg-red-500/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="Tutup dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {loadingPreview && !preview ? (
            <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-red-500/30 bg-red-950/30 py-10 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-red-400" />
              <p className="text-xs text-red-200">
                Memindai akun X & mendeteksi tweet yang di-pin...
              </p>
            </div>
          ) : previewError ? (
            <div className="rounded-xl border border-red-500/50 bg-red-950/60 p-4 text-xs text-red-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div className="space-y-2">
                  <p className="font-semibold text-red-100">Gagal memindai akun X</p>
                  <p>{previewError}</p>
                  <button
                    type="button"
                    onClick={() => void loadPreviewAndStatus()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/50 bg-red-600/25 px-3 py-1.5 font-medium text-red-100 hover:bg-red-600/40"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Coba Pindai Ulang
                  </button>
                </div>
              </div>
            </div>
          ) : preview ? (
            <>
              {/* Target Account Summary */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/35 bg-red-950/35 px-4 py-3">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-red-300/80">
                    Akun Target
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">{preview.user.fullName}</span>
                    <span className="font-mono text-xs text-red-300">@{preview.user.userName}</span>
                  </div>
                </div>
                <div className="flex items-center gap-4 text-right font-mono">
                  <div>
                    <div className="text-[10px] uppercase text-red-300/75">Total Post</div>
                    <div className="text-sm font-bold tabular-nums text-red-100">
                      {preview.user.statusesCount.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-emerald-300/80">Di-Pin Aman</div>
                    <div className="text-sm font-bold tabular-nums text-emerald-300">
                      {preview.pinnedTweetIds.length}
                    </div>
                  </div>
                </div>
              </div>

              {/* Pinned Tweet Protection Status */}
              {preview.pinnedTweets.length > 0 ? (
                <div className="rounded-xl border border-emerald-500/45 bg-emerald-950/35 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <Pin className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Tweet Di-Pin Terdeteksi & Dilindungi ({preview.pinnedTweets.length})
                    </span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {preview.pinnedTweets.map((pin) => (
                      <div
                        key={pin.id}
                        className="rounded-lg border border-emerald-500/25 bg-black/40 px-3 py-2 text-xs text-emerald-100/90"
                      >
                        <p className="line-clamp-3 whitespace-pre-wrap break-words">{pin.text}</p>
                        <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-emerald-300/75">
                          <span>ID: {pin.id}</span>
                          <a
                            href={pin.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 hover:underline"
                          >
                            Lihat di X
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-red-400/70 bg-red-900/45 p-3.5 text-xs text-red-100">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
                    <div>
                      <p className="font-bold text-red-50">
                        PERINGATAN: Tidak ada tweet yang di-pin pada akun ini!
                      </p>
                      <p className="mt-0.5 text-red-200/90">
                        Jika kamu melanjutkan sekarang, <strong>SEMUA tweet</strong> di{' '}
                        <span className="font-mono">@{preview.user.userName}</span> akan terhapus.
                        Pin dulu satu tweet di X jika ingin menyisakannya.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Scope Options */}
              {!isRunning && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-red-500/30 bg-black/35 px-3.5 py-2.5 text-xs hover:border-red-400/50">
                    <input
                      type="checkbox"
                      checked={includeReplies}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIncludeReplies(checked);
                        void loadPreviewAndStatus({ replies: checked, retweets: includeRetweets });
                      }}
                      className="mt-0.5 h-3.5 w-3.5 accent-red-500"
                    />
                    <div>
                      <div className="font-medium text-red-100">Hapus juga Replies</div>
                      <div className="text-[11px] text-red-200/70">
                        Termasuk semua balasan ke akun lain.
                      </div>
                    </div>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-red-500/30 bg-black/35 px-3.5 py-2.5 text-xs hover:border-red-400/50">
                    <input
                      type="checkbox"
                      checked={includeRetweets}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIncludeRetweets(checked);
                        void loadPreviewAndStatus({ replies: includeReplies, retweets: checked });
                      }}
                      className="mt-0.5 h-3.5 w-3.5 accent-red-500"
                    />
                    <div>
                      <div className="font-medium text-red-100">Batalkan Repost (Unretweet)</div>
                      <div className="text-[11px] text-red-200/70">
                        Tarik kembali semua repost di timeline.
                      </div>
                    </div>
                  </label>
                </div>
              )}

              {/* Sample Tweets That Will Be Deleted */}
              {!isRunning && preview.sampleTargets.length > 0 && (
                <div className="rounded-xl border border-red-500/30 bg-black/40 p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-red-200">
                    <span>Contoh postingan yang AKAN DIHAPUS ({preview.sampleTargets.length} pertama):</span>
                    <button
                      type="button"
                      disabled={loadingPreview}
                      onClick={() => void loadPreviewAndStatus()}
                      className="inline-flex items-center gap-1 font-mono text-[10px] text-red-300 hover:text-red-100"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingPreview ? 'animate-spin' : ''}`} />
                      Pindai ulang
                    </button>
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {preview.sampleTargets.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-start justify-between gap-2 rounded-lg border border-red-500/20 bg-red-950/25 px-2.5 py-1.5 text-xs text-red-100/90"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="mr-1.5 rounded bg-red-500/25 px-1 py-0.5 font-mono text-[9px] uppercase text-red-200">
                            {item.isRetweet ? 'Repost' : item.isReply ? 'Reply' : 'Tweet'}
                          </span>
                          <span className="break-words">{item.text || `(Tweet #${item.id})`}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Live Progress & Logs */}
              {showProgressPanel && status && (
                <div className="space-y-2.5 rounded-xl border border-red-500/45 bg-black/55 p-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-red-100">
                      {status.state === 'running' ? (
                        <Loader2 className="h-4 w-4 animate-spin text-red-400" />
                      ) : status.state === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-400" />
                      )}
                      <span>
                        {status.state === 'running'
                          ? 'Sedang menghapus postingan X...'
                          : status.state === 'completed'
                            ? 'Pembersihan Selesai'
                            : status.state === 'cancelled'
                              ? 'Pembersihan Dihentikan'
                              : 'Pembersihan Terhenti'}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] uppercase text-red-300/80">
                      Dipindai: {status.scanned}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center font-mono">
                    <div className="rounded-lg border border-red-500/25 bg-red-950/35 px-2 py-1.5">
                      <div className="text-[10px] text-red-300/80">Terhapus</div>
                      <div className="text-sm font-bold tabular-nums text-red-200">{status.deleted}</div>
                    </div>
                    <div className="rounded-lg border border-red-500/25 bg-red-950/35 px-2 py-1.5">
                      <div className="text-[10px] text-red-300/80">Unretweet</div>
                      <div className="text-sm font-bold tabular-nums text-red-200">{status.unretweeted}</div>
                    </div>
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/35 px-2 py-1.5">
                      <div className="text-[10px] text-emerald-300/80">Pin Aman</div>
                      <div className="text-sm font-bold tabular-nums text-emerald-300">{status.skippedPinned}</div>
                    </div>
                    <div className="rounded-lg border border-amber-500/25 bg-amber-950/30 px-2 py-1.5">
                      <div className="text-[10px] text-amber-300/80">Gagal</div>
                      <div className="text-sm font-bold tabular-nums text-amber-200">{status.failed}</div>
                    </div>
                  </div>

                  {status.lastError && (
                    <p className="rounded-lg border border-red-500/40 bg-red-950/60 px-2.5 py-1.5 text-xs text-red-200">
                      {status.lastError}
                    </p>
                  )}

                  {status.recentLogs.length > 0 && (
                    <div className="max-h-32 overflow-y-auto rounded-lg border border-red-500/20 bg-black/70 p-2 font-mono text-[11px] leading-relaxed">
                      {status.recentLogs.slice(-12).map((log, i) => (
                        <div
                          key={`${log.time}-${i}`}
                          className={
                            log.level === 'error'
                              ? 'text-red-400'
                              : log.level === 'warn'
                                ? 'text-amber-300'
                                : 'text-zinc-300'
                          }
                        >
                          {log.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Mandatory Typed Confirmation Guard */}
              {!isRunning && (
                <div className="rounded-xl border border-red-500/60 bg-red-950/50 p-3.5">
                  <label
                    htmlFor="x-delete-confirm-input"
                    className="block text-xs font-medium text-red-100"
                  >
                    Untuk membuka tombol hapus permanen, ketik persis:{' '}
                    <code className="rounded bg-red-500/25 px-1.5 py-0.5 font-mono font-bold text-red-200 select-all">
                      {expectedPhrase}
                    </code>
                  </label>
                  <input
                    id="x-delete-confirm-input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder={expectedPhrase}
                    className="mt-2 w-full rounded-lg border border-red-500/60 bg-black/70 px-3 py-2 font-mono text-xs text-red-50 placeholder:text-red-300/35 focus:border-red-400 focus:ring-2 focus:ring-red-500/40 focus:outline-none"
                  />
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-red-500/35 bg-red-950/50 px-5 py-3.5">
          {isRunning ? (
            <>
              <span className="font-mono text-[11px] text-red-200/80">
                Jeda aman ~1.2 detik/tweet aktif untuk mencegah blokir X.
              </span>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleCancel()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-300/60 bg-red-600 px-4 text-xs font-bold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                {cancelling ? 'Menghentikan...' : 'Hentikan Sekarang'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-9 items-center rounded-lg border border-red-500/35 bg-transparent px-3.5 text-xs font-medium text-red-200 transition-colors hover:bg-red-500/15 hover:text-white"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!isConfirmed || starting || loadingPreview || !preview}
                onClick={() => void handleStartDelete()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-bold text-white shadow-[0_0_20px_rgba(220,38,38,0.45)] transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-red-900/50 disabled:text-red-300/50 disabled:shadow-none"
              >
                {starting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {starting ? 'Memulai...' : 'Hapus Permanen Semua Tweet'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
