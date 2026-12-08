import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Copy, ExternalLink, Heart, X } from 'lucide-react';

export const TRAKTEER_HANDLE = 'mocasus';
export const TRAKTEER_PROFILE_URL = `https://trakteer.id/${TRAKTEER_HANDLE}`;
export const TRAKTEER_TIP_URL = `https://trakteer.id/${TRAKTEER_HANDLE}/tip`;

export const TRAKTEER_ICON_URL = 'https://cdn.trakteer.id/images/embed/trbtn-icon.png';
export const TRAKTEER_AVATAR_URL =
  'https://mirror-uploads.trakteer.id/images/avatar/ava-ZcMdGaBVZCU4K6odngsphlidWcX3rx5O1743174051.png';
export const TRAKTEER_UNIT_ICON_URL =
  'https://mirror-uploads.trakteer.id/images/units/uic-RPoLkbomF4LktuLK6RXYaaEni4Z60u5F1743174870.png';

const QUANTITY_PRESETS = [
  { qty: 1, label: '1x' },
  { qty: 2, label: '2x' },
  { qty: 5, label: '5x' },
  { qty: 10, label: '10x' },
] as const;

export function TrakteerBrandIcon({ className = 'h-4 w-4' }: { className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <Heart className={`${className} fill-current`} />;
  }
  return (
    <img
      src={TRAKTEER_ICON_URL}
      alt=""
      aria-hidden="true"
      onError={() => setFailed(true)}
      className={`${className} shrink-0 object-contain`}
    />
  );
}

export function openTrakteerCheckout(quantity: number): void {
  const checkoutUrl = `${TRAKTEER_TIP_URL}?quantity=${quantity}`;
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

interface TrakteerSupportCardProps {
  onNotify?: (msg: string) => void;
  compact?: boolean;
}

export function TrakteerSupportCard({ onNotify, compact = false }: TrakteerSupportCardProps) {
  const [quantity, setQuantity] = useState<number>(2);
  const [copied, setCopied] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [unitFailed, setUnitFailed] = useState(false);

  const checkoutUrl = `${TRAKTEER_TIP_URL}?quantity=${quantity}`;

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

  return (
    <div className={compact ? 'space-y-4' : 'surface-panel overflow-hidden'}>
      {!compact && <div className="h-0.5 w-full bg-[#be1e2d]" />}
      <div className={compact ? 'space-y-4' : 'space-y-4 p-4 sm:p-5'}>
        {!compact && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              {!avatarFailed ? (
                <img
                  src={TRAKTEER_AVATAR_URL}
                  alt="MOCA (@mocasus)"
                  onError={() => setAvatarFailed(true)}
                  className="h-10 w-10 shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] object-cover"
                />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#be1e2d] text-white">
                  <TrakteerBrandIcon className="h-5 w-5" />
                </span>
              )}
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[var(--fg-primary)]">
                    MOCA (@{TRAKTEER_HANDLE})
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#be1e2d] px-2 py-0.5 font-mono text-[10px] font-medium text-white">
                    <TrakteerBrandIcon className="h-3 w-3" />
                    Trakteer.id
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                  RelayHub gratis & open-source (MIT). Traktiranmu mendukung pemeliharaan adapter X/WA dan rilis fitur baru.
                </p>
              </div>
            </div>
            <a
              href={TRAKTEER_PROFILE_URL}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary shrink-0 !min-h-8 !px-2.5 !text-xs"
            >
              Halaman Kreator
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--fg-primary)]">Pilih Jumlah Traktiran</span>
            <span className="truncate font-mono text-[11px] text-[var(--fg-secondary)]">
              trakteer.id/{TRAKTEER_HANDLE}/tip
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
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 transition-all ${
                    active
                      ? 'border-[#be1e2d] bg-[#be1e2d]/20 text-[var(--fg-primary)] shadow-xs'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {!unitFailed ? (
                    <img
                      src={TRAKTEER_UNIT_ICON_URL}
                      alt=""
                      aria-hidden="true"
                      onError={() => setUnitFailed(true)}
                      className="h-4 w-4 shrink-0 object-contain"
                    />
                  ) : (
                    <TrakteerBrandIcon className="h-3.5 w-3.5" />
                  )}
                  <span className="font-mono text-sm font-semibold tabular-nums">{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs">
          <span className="font-mono text-[10px] uppercase tracking-wide text-[var(--fg-secondary)]">
            Pembayaran
          </span>
          <span className="text-[var(--fg-primary)]">
            QRIS · GoPay · OVO · DANA · ShopeePay · Bank
          </span>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => openTrakteerCheckout(quantity)}
            title={checkoutUrl}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg bg-[#be1e2d] px-4 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#d62233] active:scale-[0.99]"
          >
            <TrakteerBrandIcon className="h-4 w-4" />
            Traktir {quantity}x di Trakteer.id
            <ExternalLink className="h-3.5 w-3.5 opacity-90" />
          </button>
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="btn-secondary !min-h-9 !px-3.5 !text-xs"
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
    </div>
  );
}

interface TrakteerModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export function TrakteerModal({ open, onClose, onNotify }: TrakteerModalProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trakteer-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-0.5 w-full bg-[#be1e2d]" />
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex items-center gap-3">
            {!avatarFailed ? (
              <img
                src={TRAKTEER_AVATAR_URL}
                alt="MOCA (@mocasus)"
                onError={() => setAvatarFailed(true)}
                className="h-10 w-10 shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] object-cover"
              />
            ) : (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#be1e2d] text-white">
                <TrakteerBrandIcon className="h-5 w-5" />
              </span>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="trakteer-modal-title"
                  className="text-sm font-semibold text-[var(--fg-primary)]"
                >
                  Dukung MOCA
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#be1e2d] px-2 py-0.5 font-mono text-[10px] font-medium text-white">
                  <TrakteerBrandIcon className="h-2.5 w-2.5" />
                  Trakteer
                </span>
              </div>
              <p className="mt-0.5 font-mono text-[11px] text-[var(--fg-secondary)]">
                @{TRAKTEER_HANDLE} · trakteer.id/{TRAKTEER_HANDLE}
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
          <TrakteerSupportCard compact onNotify={onNotify} />
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-5 py-2.5 text-[11px] text-[var(--fg-secondary)]">
          <span>Checkout resmi Trakteer.id</span>
          <a
            href={TRAKTEER_PROFILE_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-mono text-[var(--fg-primary)] underline-offset-2 hover:underline"
          >
            Profil Kreator
            <ArrowUpRight className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>,
    document.body
  );
}
