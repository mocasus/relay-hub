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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#161B23] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.09] pb-4">
          <div>
            <h2 id="qr-modal-title" className="text-lg font-semibold text-[#F1F3F5]">
              Tautkan WhatsApp
            </h2>
            <p className="mt-1 text-xs text-[#9EA6B5]">
              Buka WhatsApp di HP → Perangkat Tertaut → Tautkan Perangkat.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary !min-h-9 !px-2.5"
            aria-label="Tutup dialog QR"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center">
          {qrUrl ? (
            <div className="rounded-xl bg-white p-3 shadow-lg">
              <img
                src={qrUrl}
                alt="QR Code untuk menautkan WhatsApp"
                width={248}
                height={248}
                className="h-[248px] w-[248px] rounded-md"
              />
            </div>
          ) : (
            <div className="flex h-64 w-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/15 bg-[#0E1116] px-5 text-center">
              {loading ? (
                <RefreshCw className="h-6 w-6 spin-safe text-[#E5A93C]" />
              ) : (
                <QrCode className="h-8 w-8 text-[#9EA6B5]" />
              )}
              <p className="text-xs leading-relaxed text-[#9EA6B5]">
                {status?.detail || 'Meminta QR Code dari WhatsApp...'}
              </p>
            </div>
          )}

          {error && (
            <p className="mt-4 w-full rounded-lg border border-[#F98383]/30 bg-[#F98383]/10 px-3 py-2 text-xs text-[#F98383]">
              {error}
            </p>
          )}

          <p className="mt-4 text-center text-xs leading-relaxed text-[#9EA6B5]">
            Tersimpan di HP sebagai{' '}
            <strong className="font-mono text-[#F1F3F5]">Relayhub mocasus</strong>. Gunakan nomor yang menjadi{' '}
            <strong className="text-[#F1F3F5]">Owner atau Admin</strong> Saluran WA tujuan.
          </p>
        </div>
      </div>
    </div>
  );
}
