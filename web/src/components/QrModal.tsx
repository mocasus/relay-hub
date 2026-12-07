import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, QrCode, RefreshCw, X } from 'lucide-react';
import type { WhatsAppSessionStatus } from '../../../src/shared/types';
import { api } from '../api';

interface QrModalProps {
  open: boolean;
  accountId?: string;
  accountLabel?: string;
  onClose: () => void;
  onConnected: () => void;
}

const DEVICE_NAME = 'Relayhub mocasus';

export function QrModal({
  open,
  accountId = 'primary',
  accountLabel = 'WhatsApp Utama',
  onClose,
  onConnected,
}: QrModalProps) {
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<WhatsAppSessionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedName, setCopiedName] = useState(false);

  const onCloseRef = useRef(onClose);
  const onConnectedRef = useRef(onConnected);
  const modalRef = useRef<HTMLDivElement | null>(null);
  onCloseRef.current = onClose;
  onConnectedRef.current = onConnected;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    modalRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    let active = true;

    async function pollQr() {
      try {
        const st = await api.getWhatsAppStatus(accountId);
        if (!active) return;
        setStatus(st);
        if (st.status === 'CONNECTED') {
          onConnectedRef.current();
          onCloseRef.current();
          return;
        }
        const qr = await api.getWhatsAppQr(accountId);
        if (active && qr.qrDataUrl) {
          setQrUrl(qr.qrDataUrl);
          setError(null);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      }
    }

    async function initAndPoll() {
      setLoading(true);
      setError(null);
      setQrUrl(null);
      try {
        const st = await api.connectWhatsApp(accountId);
        if (!active) return;
        setStatus(st);
        if (st.status === 'CONNECTED') {
          onConnectedRef.current();
          onCloseRef.current();
          return;
        }
        await pollQr();
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoading(false);
      }
    }

    void initAndPoll();

    const timer = setInterval(() => {
      void pollQr();
    }, 1500);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [open, accountId]);

  if (!open) return null;

  return createPortal(
    <div
      className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="animate-modal w-full max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <h2 id="qr-modal-title" className="text-base font-semibold text-[var(--fg-primary)]">
              Tautkan {accountLabel}
            </h2>
            <p className="mt-1 text-xs text-[var(--fg-secondary)]">
              WhatsApp di HP → Perangkat Tertaut → Tautkan Perangkat.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost !min-h-8 !px-2"
            aria-label="Tutup dialog QR"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center">
          {qrUrl ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-white p-3">
              <img
                src={qrUrl}
                alt="QR Code untuk menautkan WhatsApp"
                width={248}
                height={248}
                className="h-[248px] w-[248px] rounded"
              />
            </div>
          ) : (
            <div className="flex h-64 w-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-5 text-center">
              {loading ? (
                <RefreshCw className="h-5 w-5 spin-safe text-[var(--fg-primary)]" />
              ) : (
                <QrCode className="h-7 w-7 text-[var(--fg-secondary)]" />
              )}
              <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                {status?.detail || 'Meminta QR Code dari WhatsApp...'}
              </p>
            </div>
          )}

          {error && (
            <p
              style={{
                borderColor: 'var(--signal-err-border)',
                backgroundColor: 'var(--signal-err-bg)',
                color: 'var(--signal-err)',
              }}
              className="mt-4 w-full rounded-lg border px-3 py-2 text-xs"
            >
              {error}
            </p>
          )}

          <div className="mt-4 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3 text-left">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] text-[var(--fg-secondary)]">Identitas perangkat otomatis</p>
                <p className="font-mono text-xs font-medium text-[var(--fg-primary)]">{DEVICE_NAME}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(DEVICE_NAME).then(() => {
                    setCopiedName(true);
                    setTimeout(() => setCopiedName(false), 1800);
                  });
                }}
                className="btn-secondary !min-h-7 shrink-0 !px-2.5 !text-[11px]"
              >
                {copiedName ? <Check className="h-3 w-3 text-[var(--signal-live)]" /> : <Copy className="h-3 w-3" />}
                {copiedName ? 'Disalin' : 'Salin'}
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--fg-secondary)]">
              WhatsApp otomatis menampilkan label <span className="font-mono text-[var(--fg-primary)]">Google Chrome (Relayhub mocasus)</span>. Khusus <strong>WhatsApp Business</strong>, kolom "Beri nama perangkat" adalah fitur lokal di HP yang dibatasi Meta agar tidak bisa diisi otomatis via QR — klik <strong>Salin</strong> di atas lalu tempel sekali saja saat ditanya di HP.
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
