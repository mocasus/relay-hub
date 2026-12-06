import { useEffect, useState, type FormEvent } from 'react';
import { Check, RefreshCw, RotateCcw, Save } from 'lucide-react';
import type { AppSettings, DeliveryRecord, DeliveryStatus, WhatsAppDriver } from '../../../src/shared/types';
import { api, formatTime } from '../api';
import { StatusBadge } from './OverviewTab';

interface QueueTabProps {
  deliveries: DeliveryRecord[];
  filterStatus: DeliveryStatus | '';
  onFilterChange: (s: DeliveryStatus | '') => void;
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function QueueTab({
  deliveries,
  filterStatus,
  onFilterChange,
  onReload,
  onNotify,
}: QueueTabProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleRetry(id: string) {
    setBusyId(id);
    try {
      await api.retryDelivery(id);
      onNotify('Job dijadwalkan ulang untuk dikirim.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleApprove(id: string) {
    setBusyId(id);
    try {
      await api.approveDelivery(id);
      onNotify('Draft disetujui dan langsung masuk antrean kirim.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="queue-filter" className="text-xs font-medium text-[#57554E]">
            Filter Status:
          </label>
          <select
            id="queue-filter"
            value={filterStatus}
            onChange={(e) => onFilterChange(e.target.value as DeliveryStatus | '')}
            className="field-input !w-auto !min-h-9"
          >
            <option value="">Semua Status</option>
            <option value="DELIVERED">DELIVERED</option>
            <option value="PENDING">PENDING</option>
            <option value="DRAFT">DRAFT</option>
            <option value="FAILED">FAILED</option>
            <option value="SKIPPED">SKIPPED</option>
          </select>
        </div>

        <button type="button" onClick={onReload} className="btn-secondary !min-h-9 !text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          Muat Ulang
        </button>
      </div>

      {deliveries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#DDD9CE] bg-white px-6 py-10 text-center text-sm text-[#57554E]">
          Belum ada catatan pengiriman untuk filter ini.
        </div>
      ) : (
        <div className="divide-y divide-[#DDD9CE] overflow-hidden rounded-xl border border-[#DDD9CE] bg-white">
          {deliveries.map((d) => (
            <div key={d.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#57554E]">
                  <StatusBadge status={d.status} />
                  <span className="font-semibold text-[#171715]">{d.sourceName || 'Source'}</span>
                  <span>→</span>
                  <span className="font-semibold text-[#171715]">{d.destinationName || 'Destination'}</span>
                  <span className="font-mono tabular-nums">· percobaan {d.attempts}/{d.maxAttempts}</span>
                  <span className="font-mono tabular-nums">· {formatTime(d.updatedAt)}</span>
                </div>
                <p className="whitespace-pre-wrap text-sm text-[#171715]">
                  {d.renderedText || d.item?.text || '(tanpa teks)'}
                </p>
                {d.item?.url && (
                  <a
                    href={d.item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block font-mono text-xs text-[#57554E] underline hover:text-[#171715]"
                  >
                    {d.item.url}
                  </a>
                )}
                {d.lastError && <p className="text-xs text-[#B91C1C]">Catatan: {d.lastError}</p>}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {d.status === 'DRAFT' && (
                  <button
                    type="button"
                    disabled={busyId === d.id}
                    onClick={() => handleApprove(d.id)}
                    className="btn-primary !min-h-9 !px-3 !text-xs"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve & Kirim
                  </button>
                )}
                {(d.status === 'FAILED' || d.status === 'SKIPPED') && (
                  <button
                    type="button"
                    disabled={busyId === d.id}
                    onClick={() => handleRetry(d.id)}
                    className="btn-secondary !min-h-9 !px-3 !text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Kirim Ulang
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface SettingsTabProps {
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SettingsTab({ onSaved, onNotify }: SettingsTabProps) {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void api.getSettings().then((res) => setForm(res.settings));
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const res = await api.updateSettings(form);
      setForm(res.settings);
      onNotify('Pengaturan disimpan.');
      onSaved();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  }

  if (!form) {
    return <p className="py-8 text-sm text-[#57554E]">Memuat pengaturan...</p>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <section className="rounded-xl border border-[#DDD9CE] bg-white p-5">
        <h2 className="text-base font-semibold text-[#171715]">Driver WhatsApp</h2>
        <p className="mt-1 max-w-[65ch] text-xs text-[#57554E]">
          Gunakan <strong>WAHA (Docker/VPS)</strong> untuk kestabilan terbaik mengirim teks, foto, dan video ke Saluran WA. Pilih <strong>Baileys Lokal</strong> jika ingin langsung mencoba di laptop tanpa Docker.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="set-wa-driver" className="mb-1 block text-xs font-medium text-[#57554E]">
              Mode Driver WhatsApp
            </label>
            <select
              id="set-wa-driver"
              value={form.waDriver}
              onChange={(e) => setForm({ ...form, waDriver: e.target.value as WhatsAppDriver })}
              className="field-input"
            >
              <option value="waha">WAHA HTTP API (Rekomendasi VPS / Docker)</option>
              <option value="baileys">Baileys Embedded (Lokal Tanpa Docker)</option>
            </select>
          </div>

          <div>
            <label htmlFor="set-delay" className="mb-1 block text-xs font-medium text-[#57554E]">
              Jeda Minimum Anti-Spam (ms)
            </label>
            <input
              id="set-delay"
              type="number"
              min={0}
              max={300000}
              step={1000}
              value={form.minSendDelayMs}
              onChange={(e) => setForm({ ...form, minSendDelayMs: Number(e.target.value) })}
              className="field-input font-mono tabular-nums"
            />
          </div>

          {form.waDriver === 'waha' && (
            <>
              <div>
                <label htmlFor="set-waha-url" className="mb-1 block text-xs font-medium text-[#57554E]">
                  WAHA Base URL
                </label>
                <input
                  id="set-waha-url"
                  type="url"
                  value={form.wahaBaseUrl}
                  onChange={(e) => setForm({ ...form, wahaBaseUrl: e.target.value })}
                  placeholder="http://localhost:3000"
                  className="field-input font-mono"
                />
              </div>
              <div>
                <label htmlFor="set-waha-key" className="mb-1 block text-xs font-medium text-[#57554E]">
                  WAHA API Key
                </label>
                <input
                  id="set-waha-key"
                  type="password"
                  value={form.wahaApiKey}
                  onChange={(e) => setForm({ ...form, wahaApiKey: e.target.value })}
                  className="field-input font-mono"
                />
              </div>
              <div>
                <label htmlFor="set-waha-session" className="mb-1 block text-xs font-medium text-[#57554E]">
                  WAHA Session Name
                </label>
                <input
                  id="set-waha-session"
                  type="text"
                  value={form.wahaSession}
                  onChange={(e) => setForm({ ...form, wahaSession: e.target.value })}
                  className="field-input font-mono"
                />
              </div>
            </>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-[#DDD9CE] bg-white p-5">
        <h2 className="text-base font-semibold text-[#171715]">Cookie Sesi X (Twitter Unofficial)</h2>
        <p className="mt-1 max-w-[65ch] text-xs text-[#57554E]">
          Diperlukan agar pengambilan timeline akun X stabil tanpa batas Guest Mode. Buka{' '}
          <code className="rounded bg-[#ECEAE3] px-1 font-mono">x.com</code> di browser → DevTools (F12) →
          Application → Cookies → salin nilai <code className="rounded bg-[#ECEAE3] px-1 font-mono">auth_token</code>{' '}
          dan <code className="rounded bg-[#ECEAE3] px-1 font-mono">ct0</code> dari akun X sekunder kamu.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="set-x-auth" className="mb-1 block text-xs font-medium text-[#57554E]">
              auth_token
            </label>
            <input
              id="set-x-auth"
              type="password"
              value={form.xAuthToken}
              onChange={(e) => setForm({ ...form, xAuthToken: e.target.value })}
              placeholder="Salin cookie auth_token"
              className="field-input font-mono"
            />
          </div>

          <div>
            <label htmlFor="set-x-ct0" className="mb-1 block text-xs font-medium text-[#57554E]">
              ct0
            </label>
            <input
              id="set-x-ct0"
              type="password"
              value={form.xCt0}
              onChange={(e) => setForm({ ...form, xCt0: e.target.value })}
              placeholder="Salin cookie ct0"
              className="field-input font-mono"
            />
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="btn-primary">
          <Save className="h-4 w-4" />
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
        </button>
      </div>
    </form>
  );
}
