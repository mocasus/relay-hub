import { useState } from 'react';
import { ArrowUpRight, Check, Copy, Heart } from 'lucide-react';

export const TRAKTEER_HANDLE = 'mocasus';
export const TRAKTEER_PROFILE_URL = `https://trakteer.id/${TRAKTEER_HANDLE}`;
export const TRAKTEER_TIP_URL = `https://trakteer.id/${TRAKTEER_HANDLE}/tip`;

export const TRAKTEER_ICON_URL = '/trakteer-icon.png';
export const TRAKTEER_AVATAR_URL =
  'https://mirror-uploads.trakteer.id/images/avatar/ava-ZcMdGaBVZCU4K6odngsphlidWcX3rx5O1743174051.png';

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
