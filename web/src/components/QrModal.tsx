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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#DDD9CE] bg-white p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#DDD9CE] pb-4">
          <div>
            <h2 id="qr-modal-title" className="text-lg font-semibold text-[#171715]">
              Hubungkan WhatsApp
            </h2>
            <p className="mt-1 text-sm text-[#57554E]">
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
            <img
              src={qrUrl}
              alt="QR Code untuk menautkan WhatsApp"
              width={256}
              height={256}
              className="h-64 w-64 rounded-lg border border-[#DDD9CE] bg-white p-2"
            />
          ) : (
            <div className="flex h-64 w-64 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[#DDD9CE] bg-[#F6F5F1] px-4 text-center">
              {loading ? (
                <RefreshCw className="h-6 w-6 spin-safe text-[#57554E]" />
              ) : (
                <QrCode className="h-8 w-8 text-[#57554E]" />
              )}
              <p className="text-sm text-[#57554E]">
                {status?.detail || 'Meminta QR Code dari driver WhatsApp...'}
              </p>
            </div>
          )}

          {error && (
            <p className="mt-4 w-full rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
              {error}
            </p>
          )}

          <p className="mt-4 text-center text-xs leading-relaxed text-[#525048]">
            Perangkat akan tersimpan di HP sebagai{' '}
            <strong className="font-mono text-[#161614]">Relayhub mocasus</strong>. Pastikan nomor WA adalah{' '}
            <strong>Owner atau Admin</strong> Saluran WA tujuan.
          </p>
        </div>
      </div>
    </div>
  );
}
