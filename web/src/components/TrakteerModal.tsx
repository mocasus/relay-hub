import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Copy, X } from 'lucide-react';
import {
  TRAKTEER_AVATAR_URL,
  TRAKTEER_HANDLE,
  TRAKTEER_PROFILE_URL,
  TRAKTEER_TIP_URL,
  TrakteerMark,
  openTrakteerCheckout,
} from './trakteer-shared';

const QUANTITIES = [1, 2, 5, 10] as const;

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
      className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trakteer-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal w-full max-w-sm rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-2xl"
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
                  className={`min-h-8 rounded-lg font-mono text-xs font-medium tabular-nums transition-colors duration-150 ${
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
