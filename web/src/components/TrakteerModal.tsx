import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Heart, X } from 'lucide-react';

export const TRAKTEER_HANDLE = 'mocasus';
export const TRAKTEER_PROFILE_URL = `https://trakteer.id/${TRAKTEER_HANDLE}`;
export const TRAKTEER_TIP_URL = `https://trakteer.id/${TRAKTEER_HANDLE}/tip`;

const QUANTITY_PRESETS = [
  { qty: 1, label: '1x', caption: 'Kopi' },
  { qty: 2, label: '2x', caption: 'Santai' },
  { qty: 5, label: '5x', caption: 'Semangat' },
  { qty: 10, label: '10x', caption: 'Super' },
] as const;

interface TrakteerModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export function TrakteerModal({ open, onClose, onNotify }: TrakteerModalProps) {
  const [quantity, setQuantity] = useState<number>(2);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const checkoutUrl = `${TRAKTEER_TIP_URL}?quantity=${quantity}`;

  function handleOpenCheckout() {
    const width = 520;
    const height = 760;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const popup = window.open(
      checkoutUrl,
      'relayhub-trakteer',
      `width=${width},height=${height},left=${left},top=${top},noopener,noreferrer`
    );
    if (!popup) {
      window.open(checkoutUrl, '_blank', 'noopener,noreferrer');
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard?.writeText(TRAKTEER_TIP_URL);
      setCopied(true);
      onNotify?.('Link Trakteer disalin ke clipboard.');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify?.(`Salin manual: ${TRAKTEER_TIP_URL}`);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trakteer-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#be1e2d]/35 bg-[#be1e2d]/15 text-[#ef4444]">
              <Heart className="h-4 w-4 fill-current" />
            </span>
            <div>
              <h2
                id="trakteer-modal-title"
                className="text-sm font-semibold text-[var(--fg-primary)]"
              >
                Dukung RelayHub di Trakteer
              </h2>
              <p className="font-mono text-[11px] text-[var(--fg-secondary)]">
                MOCA (@{TRAKTEER_HANDLE}) · trakteer.id/{TRAKTEER_HANDLE}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost !min-h-7 !px-1.5"
            aria-label="Tutup jendela Trakteer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
            RelayHub gratis dan open-source (MIT). Traktiranmu membantu pemeliharaan adapter X/WhatsApp,
            perbaikan bug, dan rilis fitur baru secara rutin.
          </p>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--fg-primary)]">Pilih Jumlah Traktiran</span>
              <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
                Nominal bebas di halaman Trakteer
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {QUANTITY_PRESETS.map((preset) => {
                const active = quantity === preset.qty;
                return (
                  <button
                    key={preset.qty}
                    type="button"
                    onClick={() => setQuantity(preset.qty)}
                    className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-colors ${
                      active
                        ? 'border-[#be1e2d] bg-[#be1e2d]/15 text-[var(--fg-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    <span className="font-mono text-sm font-semibold tabular-nums">{preset.label}</span>
                    <span className="mt-0.5 text-[10px] opacity-80">{preset.caption}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wide text-[var(--fg-secondary)]">
              Metode Pembayaran Trakteer
            </div>
            <p className="mt-1 text-xs text-[var(--fg-primary)]">
              QRIS · GoPay · OVO · DANA · ShopeePay · LinkAja · Transfer Bank
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={handleOpenCheckout}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-[#be1e2d] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90"
            >
              <Heart className="h-3.5 w-3.5 fill-current" />
              Traktir {quantity}x di Trakteer.id
              <ExternalLink className="h-3.5 w-3.5 opacity-85" />
            </button>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="btn-secondary !min-h-9 !px-3 !text-xs"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? 'Disalin' : 'Salin Link'}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-5 py-2.5 text-[11px] text-[var(--fg-secondary)]">
          <span>Checkout terbuka aman di jendela Trakteer</span>
          <a
            href={TRAKTEER_PROFILE_URL}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-[var(--fg-primary)] underline-offset-2 hover:underline"
          >
            Halaman Kreator
          </a>
        </div>
      </div>
    </div>,
    document.body
  );
}
