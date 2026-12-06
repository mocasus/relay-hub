import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Edit3,
  LogOut,
  PlugZap,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
} from 'lucide-react';
import type {
  AppSettings,
  DeliveryRecord,
  DeliveryStatus,
  WhatsAppDriver,
  WhatsAppSessionStatus,
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { StatusBadge } from './OverviewTab';

interface QueueTabProps {
  deliveries: DeliveryRecord[];
  filterStatus: DeliveryStatus | '';
  onFilterChange: (s: DeliveryStatus | '') => void;
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const QUEUE_FILTERS: Array<{ value: DeliveryStatus | ''; label: string }> = [
  { value: '', label: 'Semua' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'SKIPPED', label: 'Skipped' },
];

export function QueueTab({
  deliveries,
  filterStatus,
  onFilterChange,
  onReload,
  onNotify,
}: QueueTabProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');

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

  async function handleApprove(id: string, customText?: string) {
    setBusyId(id);
    try {
      await api.approveDelivery(id, customText);
      setEditingDraftId(null);
      onNotify('Draft disetujui dan langsung masuk antrean kirim.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#525048]">
            Antrean & Riwayat
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#161614]">Queue & Logs</h2>
        </div>

        <button type="button" onClick={onReload} className="btn-secondary !min-h-9 self-start !text-xs sm:self-auto">
          <RefreshCw className="h-3.5 w-3.5" />
          Muat Ulang
        </button>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="segmented-track" role="tablist" aria-label="Filter status pengiriman">
          {QUEUE_FILTERS.map((f) => (
            <button
              key={f.value || 'ALL'}
              type="button"
              role="tab"
              aria-selected={filterStatus === f.value}
              data-active={filterStatus === f.value}
              onClick={() => onFilterChange(f.value)}
              className="segmented-item whitespace-nowrap"
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {deliveries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#DCD7CA] bg-white px-6 py-12 text-center text-sm text-[#525048]">
          Belum ada catatan pengiriman untuk filter ini.
        </div>
      ) : (
        <div className="panel-surface divide-y divide-[#DCD7CA] overflow-hidden">
          {deliveries.map((d) => {
            const isEditing = editingDraftId === d.id;
            const textBody = d.renderedText || d.item?.text || '';

            return (
              <div
                key={d.id}
                className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[#FAF9F5] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#525048]">
                    <StatusBadge status={d.status} />
                    <span className="font-semibold text-[#161614]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="font-semibold text-[#161614]">{d.destinationName || 'Destination'}</span>
                    <span className="font-mono tabular-nums">· percobaan {d.attempts}/{d.maxAttempts}</span>
                    <span className="font-mono tabular-nums" title={formatTime(d.updatedAt)}>
                      · {formatRelativeTime(d.updatedAt)}
                    </span>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        rows={4}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        className="field-input text-sm"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleApprove(d.id, draftText)}
                          className="btn-primary !min-h-8 !px-3 !text-xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Simpan & Kirim
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDraftId(null)}
                          className="btn-secondary !min-h-8 !px-3 !text-xs"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#161614]">
                      {textBody || '(tanpa teks)'}
                    </p>
                  )}

                  {d.item?.url && (
                    <a
                      href={d.item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block break-all font-mono text-xs text-[#525048] underline hover:text-[#161614]"
                    >
                      {d.item.url}
                    </a>
                  )}
                  {d.lastError && <p className="text-xs text-[#B91C1C]">Catatan: {d.lastError}</p>}
                </div>

                {!isEditing && (
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {d.status === 'DRAFT' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => {
                            setEditingDraftId(d.id);
                            setDraftText(textBody);
                          }}
                          className="btn-secondary !min-h-9 !px-3 !text-xs"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleApprove(d.id)}
                          className="btn-primary !min-h-9 !px-3 !text-xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve & Kirim
                        </button>
                      </>
                    )}
                    {(d.status === 'FAILED' || d.status === 'SKIPPED') && (
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleRetry(d.id)}
                        className="btn-secondary !min-h-9 !px-3 !text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Kirim Ulang
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface SettingsTabProps {
  whatsappStatus: WhatsAppSessionStatus | null;
  onOpenQr: () => void;
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SettingsTab({ whatsappStatus, onOpenQr, onSaved, onNotify }: SettingsTabProps) {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingX, setTestingX] = useState(false);
  const [testingWaha, setTestingWaha] = useState(false);
  const [wipingWa, setWipingWa] = useState(false);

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

  async function handleTestX() {
    if (!form) return;
    setTestingX(true);
    try {
      const res = await api.testXConnection({ xAuthToken: form.xAuthToken, xCt0: form.xCt0 });
      onNotify(`[${res.mode}] ${res.detail}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTestingX(false);
    }
  }

  async function handleTestWaha() {
    if (!form) return;
    setTestingWaha(true);
    try {
      const res = await api.testWahaConnection({
        wahaBaseUrl: form.wahaBaseUrl,
        wahaApiKey: form.wahaApiKey,
        wahaSession: form.wahaSession,
      });
      onNotify(`WAHA terhubung (${res.status.status}): ${res.status.detail || 'OK'}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTestingWaha(false);
    }
  }

  async function handleWipeWaSession() {
    if (
      !window.confirm(
        'Hapus sesi WhatsApp yang tersimpan dan tautkan ulang? Saat scan QR ulang, perangkat akan tersimpan sebagai "Relayhub mocasus".'
      )
    ) {
      return;
    }
    setWipingWa(true);
    try {
      await api.disconnectWhatsApp(true);
      onNotify('Sesi WhatsApp dihapus. Silakan scan QR untuk menautkan ulang.');
      onSaved();
      onOpenQr();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setWipingWa(false);
    }
  }

  if (!form) {
    return (
      <div className="panel-surface px-6 py-12 text-center text-sm text-[#525048]">
        Memuat pengaturan...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div>
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#525048]">
          Konfigurasi
        </p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#161614]">Settings</h2>
      </div>

      <section className="panel-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[#161614]">Driver & Sesi WhatsApp</h3>
            <p className="mt-1 max-w-[65ch] text-xs leading-relaxed text-[#525048]">
              Pilih <strong>Baileys Lokal</strong> untuk langsung jalan di laptop tanpa Docker (nama perangkat otomatis:{' '}
              <code className="rounded bg-[#E8E4DA] px-1 font-mono text-[#161614]">Relayhub mocasus</code>), atau{' '}
              <strong>WAHA Docker</strong> untuk produksi di VPS.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {whatsappStatus?.status === 'CONNECTED' ? (
              <button
                type="button"
                disabled={wipingWa}
                onClick={() => void handleWipeWaSession()}
                className="btn-danger !min-h-9 !text-xs"
              >
                <LogOut className="h-3.5 w-3.5" />
                Hapus Sesi & Scan Ulang
              </button>
            ) : (
              <button type="button" onClick={onOpenQr} className="btn-secondary !min-h-9 !text-xs">
                <QrCode className="h-3.5 w-3.5" />
                Hubungkan QR
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-medium text-[#525048]">Mode Driver</p>
            <div className="segmented-track w-full">
              <button
                type="button"
                data-active={form.waDriver === 'baileys'}
                onClick={() => setForm({ ...form, waDriver: 'baileys' as WhatsAppDriver })}
                className="segmented-item flex-1 justify-center"
              >
                Baileys Lokal
              </button>
              <button
                type="button"
                data-active={form.waDriver === 'waha'}
                onClick={() => setForm({ ...form, waDriver: 'waha' as WhatsAppDriver })}
                className="segmented-item flex-1 justify-center"
              >
                WAHA HTTP
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="set-delay" className="mb-1.5 block text-xs font-medium text-[#525048]">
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
                <label htmlFor="set-waha-url" className="mb-1.5 block text-xs font-medium text-[#525048]">
                  WAHA Base URL
                </label>
                <input
                  id="set-waha-url"
                  type="url"
                  value={form.wahaBaseUrl}
                  onChange={(e) => setForm({ ...form, wahaBaseUrl: e.target.value })}
                  placeholder="http://localhost:3000"
                  className="field-input font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="set-waha-key" className="mb-1.5 block text-xs font-medium text-[#525048]">
                  WAHA API Key
                </label>
                <input
                  id="set-waha-key"
                  type="password"
                  value={form.wahaApiKey}
                  onChange={(e) => setForm({ ...form, wahaApiKey: e.target.value })}
                  className="field-input font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="set-waha-session" className="mb-1.5 block text-xs font-medium text-[#525048]">
                  WAHA Session Name
                </label>
                <input
                  id="set-waha-session"
                  type="text"
                  value={form.wahaSession}
                  onChange={(e) => setForm({ ...form, wahaSession: e.target.value })}
                  className="field-input font-mono text-xs"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={testingWaha}
                  onClick={() => void handleTestWaha()}
                  className="btn-secondary w-full"
                >
                  <PlugZap className="h-4 w-4" />
                  {testingWaha ? 'Menguji WAHA...' : 'Tes Koneksi WAHA'}
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="panel-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[#161614]">Cookie Sesi X (Twitter)</h3>
            <p className="mt-1 max-w-[65ch] text-xs leading-relaxed text-[#525048]">
              Buka <code className="rounded bg-[#E8E4DA] px-1 font-mono">x.com</code> → DevTools (F12) →
              Application → Cookies → salin <code className="rounded bg-[#E8E4DA] px-1 font-mono">auth_token</code>{' '}
              dan <code className="rounded bg-[#E8E4DA] px-1 font-mono">ct0</code> dari akun X sekunder agar pembacaan timeline stabil.
            </p>
          </div>
          <button
            type="button"
            disabled={testingX}
            onClick={() => void handleTestX()}
            className="btn-secondary !min-h-9 shrink-0 !text-xs"
          >
            <PlugZap className="h-3.5 w-3.5" />
            {testingX ? 'Menguji X...' : 'Tes Koneksi X'}
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="set-x-auth" className="mb-1.5 block text-xs font-medium text-[#525048]">
              auth_token
            </label>
            <input
              id="set-x-auth"
              type="password"
              value={form.xAuthToken}
              onChange={(e) => setForm({ ...form, xAuthToken: e.target.value })}
              placeholder="Salin cookie auth_token"
              className="field-input font-mono text-xs"
            />
          </div>

          <div>
            <label htmlFor="set-x-ct0" className="mb-1.5 block text-xs font-medium text-[#525048]">
              ct0
            </label>
            <input
              id="set-x-ct0"
              type="password"
              value={form.xCt0}
              onChange={(e) => setForm({ ...form, xCt0: e.target.value })}
              placeholder="Salin cookie ct0"
              className="field-input font-mono text-xs"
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
