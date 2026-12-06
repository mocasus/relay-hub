import { useEffect, useRef, useState } from 'react';
import { QrCode, RefreshCw, X } from 'lucide-react';
import type { WhatsAppSessionStatus } from '../../../src/shared/types';
import { api } from '../api';

interface QrModalProps {
  open: boolean;
  onClose: () => void;
  onConnected: () => void;
}

export function QrModal({ open, onClose, onConnected }: QrModalProps) {
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<WhatsAppSessionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onCloseRef = useRef(onClose);
  const onConnectedRef = useRef(onConnected);
  onCloseRef.current = onClose;
  onConnectedRef.current = onConnected;

  useEffect(() => {
    if (!open) return;

    let active = true;

    async function pollQr() {
      try {
        const st = await api.getWhatsAppStatus();
        if (!active) return;
        setStatus(st);
        if (st.status === 'CONNECTED') {
          onConnectedRef.current();
          onCloseRef.current();
          return;
        }
        const qr = await api.getWhatsAppQr();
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
      try {
        const st = await api.connectWhatsApp();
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
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-modal w-full max-w-md rounded-xl border border-white/[0.12] bg-[#0F0F12] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <h2 id="qr-modal-title" className="text-base font-semibold text-[#FAFAFA]">
              Tautkan WhatsApp
            </h2>
            <p className="mt-1 text-xs text-[#A1A1AA]">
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
            <div className="rounded-xl bg-white p-3">
              <img
                src={qrUrl}
                alt="QR Code untuk menautkan WhatsApp"
                width={248}
                height={248}
                className="h-[248px] w-[248px] rounded"
              />
            </div>
          ) : (
            <div className="flex h-64 w-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/[0.14] bg-[#09090B] px-5 text-center">
              {loading ? (
                <RefreshCw className="h-5 w-5 spin-safe text-[#FAFAFA]" />
              ) : (
                <QrCode className="h-7 w-7 text-[#A1A1AA]" />
              )}
              <p className="text-xs leading-relaxed text-[#A1A1AA]">
                {status?.detail || 'Meminta QR Code dari WhatsApp...'}
              </p>
            </div>
          )}

          {error && (
            <p className="mt-4 w-full rounded-lg border border-[#F87171]/30 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]">
              {error}
            </p>
          )}

          <p className="mt-4 text-center text-xs leading-relaxed text-[#A1A1AA]">
            Tersimpan di HP sebagai{' '}
            <span className="font-mono text-[#FAFAFA]">Relayhub mocasus</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
