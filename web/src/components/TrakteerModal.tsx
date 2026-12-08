import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Copy, Heart, X } from 'lucide-react';

export const TRAKTEER_HANDLE = 'mocasus';
export const TRAKTEER_PROFILE_URL = `https://trakteer.id/${TRAKTEER_HANDLE}`;
export const TRAKTEER_TIP_URL = `https://trakteer.id/${TRAKTEER_HANDLE}/tip`;

export const TRAKTEER_ICON_URL = '/trakteer-icon.png';
export const TRAKTEER_AVATAR_URL =
  'https://mirror-uploads.trakteer.id/images/avatar/ava-ZcMdGaBVZCU4K6odngsphlidWcX3rx5O1743174051.png';

const QUANTITIES = [1, 2, 5, 10] as const;

export function TrakteerMark({ size = 'sm' }: { size?: 'xs' | 'sm' | 'md' }) {
  const [failed, setFailed] = useState(false);
  const boxCls =
    size === 'xs'
      ? 'h-4 w-4 rounded'
      : size === 'md'
        ? 'h-5 w-5 rounded-md'
        : 'h-[18px] w-[18px] rounded-full';
  const imgCls = size === 'xs' ? 'h-2.5 w-2.5' : size === 'md' ? 'h-3.5 w-3.5' : 'h-3 w-3';

  return (
    <span
      className={`inline-flex ${boxCls} shrink-0 items-center justify-center bg-[#be1e2d] text-white`}
      aria-hidden="true"
    >
      {failed ? (
        <Heart className={`${imgCls} fill-current`} />
      ) : (
        <img
          src={TRAKTEER_ICON_URL}
          alt=""
          decoding="async"
          onError={() => setFailed(true)}
          className={`${imgCls} object-contain`}
        />
      )}
    </span>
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

interface TrakteerSupportRowProps {
  onNotify?: (msg: string) => void;
}

export function TrakteerSupportRow({ onNotify }: TrakteerSupportRowProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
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
    <div className="surface-panel flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        {!avatarFailed ? (
          <img
            src={TRAKTEER_AVATAR_URL}
            alt="MOCA (@mocasus)"
            loading="lazy"
            decoding="async"
            onError={() => setAvatarFailed(true)}
            className="h-9 w-9 shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] object-cover"
          />
        ) : (
          <TrakteerMark size="md" />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-[var(--fg-primary)]">MOCA</span>
            <span className="font-mono text-xs text-[var(--fg-secondary)]">@{TRAKTEER_HANDLE}</span>
          </div>
          <p className="truncate text-xs text-[var(--fg-secondary)]">
            QRIS · GoPay · OVO · DANA · ShopeePay · Transfer Bank via Trakteer.id
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="btn-secondary !min-h-8 !px-2.5 !text-xs"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          {copied ? 'Disalin' : 'Salin Link'}
        </button>
        <button
          type="button"
          onClick={() => openTrakteerCheckout(2)}
          className="btn-primary !min-h-8 !px-3 !text-xs"
        >
          <TrakteerMark size="xs" />
          Buka Trakteer
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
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
  const [quantity, setQuantity] = useState<number>(2);
  const [avatarFailed, setAvatarFailed] = useState(false);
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

  async function handleCopy() {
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
        className="w-full max-w-sm rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            {!avatarFailed ? (
              <img
                src={TRAKTEER_AVATAR_URL}
                alt="MOCA (@mocasus)"
                loading="lazy"
                decoding="async"
                onError={() => setAvatarFailed(true)}
                className="h-10 w-10 shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] object-cover"
              />
            ) : (
              <TrakteerMark size="md" />
            )}
            <div>
              <h2
                id="trakteer-modal-title"
                className="text-sm font-semibold tracking-tight text-[var(--fg-primary)]"
              >
                Dukung RelayHub
              </h2>
              <a
                href={TRAKTEER_PROFILE_URL}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-xs text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
              >
                trakteer.id/{TRAKTEER_HANDLE}
              </a>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost !min-h-7 !px-1.5"
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-[var(--fg-secondary)]">
          Gratis & open-source (MIT). Traktiranmu membantu pemeliharaan adapter X/WhatsApp dan rilis fitur baru.
        </p>

        <div className="mt-4">
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1">
            {QUANTITIES.map((qty) => {
              const active = quantity === qty;
              return (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setQuantity(qty)}
                  className={`min-h-8 rounded-lg font-mono text-xs font-medium tabular-nums transition-all ${
                    active
                      ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-xs'
                      : 'border border-transparent text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {qty}x
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => openTrakteerCheckout(quantity)}
            className="btn-primary !min-h-9 flex-1 !text-xs"
          >
            <TrakteerMark size="xs" />
            Lanjut ke Trakteer ({quantity}x)
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="btn-secondary !min-h-9 !px-3"
            aria-label="Salin link Trakteer"
            title={copied ? 'Disalin!' : 'Salin link Trakteer'}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <p className="mt-3 text-center font-mono text-[10px] text-[var(--fg-secondary)]">
          QRIS · GoPay · OVO · DANA · ShopeePay · Transfer Bank
        </p>
      </div>
    </div>,
    document.body
  );
}
