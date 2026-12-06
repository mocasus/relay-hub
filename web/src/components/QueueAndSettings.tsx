import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  Edit3,
  LogOut,
  PlugZap,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  DeliveryRecord,
  DeliveryStatus,
  WhatsAppDriver,
  WhatsAppSessionStatus,
} from '../../../src/shared/types';
import { parseXCookieInput } from '../../../src/shared/x-cookie';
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
    <div className="space-y-7">
      <div className="flex flex-col gap-4 border-b border-white/[0.09] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-[-0.03em] text-[#F1F3F5] sm:text-3xl">
            Queue & Logs
          </h2>
          <p className="mt-1 text-sm text-[#9EA6B5]">
            Pantau antrean kirim, setujui draft, atau kirim ulang job yang gagal.
          </p>
        </div>

        <button
          type="button"
          onClick={onReload}
          className="btn-secondary self-start sm:self-auto"
        >
          <RefreshCw className="h-4 w-4" />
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
        <div className="rounded-lg border border-dashed border-white/15 bg-[#12161D] px-6 py-12 text-center text-sm text-[#9EA6B5]">
          Belum ada catatan pengiriman untuk filter ini.
        </div>
      ) : (
        <div className="deck-surface divide-y divide-white/[0.07] overflow-hidden">
          {deliveries.map((d) => {
            const isEditing = editingDraftId === d.id;
            const textBody = d.renderedText || d.item?.text || '';

            return (
              <div
                key={d.id}
                className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-white/[0.02] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#9EA6B5]">
                    <StatusBadge status={d.status} />
                    <span className="font-semibold text-[#F1F3F5]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="font-semibold text-[#F1F3F5]">{d.destinationName || 'Destination'}</span>
                    <span className="font-mono tabular-nums">
                      ({d.attempts}/{d.maxAttempts})
                    </span>
                    <span className="font-mono tabular-nums" title={formatTime(d.updatedAt)}>
                      {formatRelativeTime(d.updatedAt)}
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
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#F1F3F5]">
                      {textBody || '(tanpa teks)'}
                    </p>
                  )}

                  {d.item?.url && (
                    <a
                      href={d.item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block break-all font-mono text-xs text-[#9EA6B5] underline underline-offset-2 hover:text-[#F1F3F5]"
                    >
                      {d.item.url}
                    </a>
                  )}
                  {d.lastError && <p className="text-xs text-[#F98383]">Catatan: {d.lastError}</p>}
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
  const [rawCookiePaste, setRawCookiePaste] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingX, setSavingX] = useState(false);
  const [testingX, setTestingX] = useState(false);
  const [testingWaha, setTestingWaha] = useState(false);
  const [wipingWa, setWipingWa] = useState(false);

  useEffect(() => {
    void api.getSettings().then((res) => setForm(res.settings));
  }, []);

  const parsedPaste = useMemo(() => parseXCookieInput(rawCookiePaste), [rawCookiePaste]);
  const hasSavedXCookie = Boolean(form?.xAuthToken.trim() && form?.xCt0.trim());

  async function handleSmartCookieApplyAndTest() {
    if (!parsedPaste.authToken || !parsedPaste.ct0) {
      onNotify(
        'Belum ditemukan auth_token dan ct0 di teks yang ditempel. Pastikan kamu menyalin Cookie-Editor JSON, Copy as cURL, atau header Cookie dari x.com.',
        true
      );
      return;
    }

    setSavingX(true);
    try {
      const updated = await api.updateSettings({
        xAuthToken: parsedPaste.authToken,
        xCt0: parsedPaste.ct0,
      });
      setForm(updated.settings);
      setRawCookiePaste('');

      const test = await api.testXConnection({
        xAuthToken: parsedPaste.authToken,
        xCt0: parsedPaste.ct0,
      });
      onNotify(`Cookie X tersimpan & aktif (${test.mode}): ${test.detail}`);
      onSaved();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingX(false);
    }
  }

  async function handleClearXCookie() {
    if (!window.confirm('Hapus cookie X dan kembali ke Guest Mode?')) return;
    setSavingX(true);
    try {
      const updated = await api.updateSettings({ xAuthToken: '', xCt0: '' });
      setForm(updated.settings);
      setRawCookiePaste('');
      onNotify('Cookie X dihapus.');
      onSaved();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingX(false);
    }
  }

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
      const res = await api.testXConnection({
        xAuthToken: parsedPaste.authToken || form.xAuthToken,
        xCt0: parsedPaste.ct0 || form.xCt0,
      });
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
        'Hapus sesi WhatsApp yang tersimpan dan scan QR ulang? Perangkat akan tersimpan di HP sebagai "Relayhub mocasus".'
      )
    ) {
      return;
    }
    setWipingWa(true);
    try {
      await api.disconnectWhatsApp(true);
      onNotify('Sesi WhatsApp dihapus. Scan QR untuk menautkan ulang.');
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
      <div className="deck-surface px-6 py-12 text-center text-sm text-[#9EA6B5]">
        Memuat pengaturan...
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <div className="border-b border-white/[0.09] pb-5">
        <h2 className="font-display text-2xl font-bold tracking-[-0.03em] text-[#F1F3F5] sm:text-3xl">
          Settings
        </h2>
        <p className="mt-1 text-sm text-[#9EA6B5]">
          Atur koneksi Cookie X (1x paste), driver WhatsApp, dan jeda anti-spam.
        </p>
      </div>

      {/* Simplified 1-Paste X Cookie Section */}
      <section className="deck-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-base font-semibold text-[#F1F3F5]">Cookie Sesi X (1 Langkah)</h3>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${
                  hasSavedXCookie
                    ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
                    : 'border-[#E5A93C]/30 bg-[#E5A93C]/10 text-[#E5A93C]'
                }`}
              >
                {hasSavedXCookie ? 'Cookie Aktif' : 'Belum Dipasang (Guest Mode)'}
              </span>
            </div>
            <p className="mt-1.5 max-w-[64ch] text-xs leading-relaxed text-[#9EA6B5]">
              Tidak perlu cari satu-satu. Cukup tempel salah satu dari browser kamu — RelayHub otomatis mengekstrak{' '}
              <code className="rounded bg-[#0E1116] px-1 font-mono text-[#F1F3F5]">auth_token</code> dan{' '}
              <code className="rounded bg-[#0E1116] px-1 font-mono text-[#F1F3F5]">ct0</code>.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testingX}
              onClick={() => void handleTestX()}
              className="btn-secondary !min-h-9 !text-xs"
            >
              <PlugZap className="h-3.5 w-3.5" />
              {testingX ? 'Menguji...' : 'Tes Koneksi X'}
            </button>
            {hasSavedXCookie && (
              <button
                type="button"
                disabled={savingX}
                onClick={() => void handleClearXCookie()}
                className="btn-danger !min-h-9 !px-2.5"
                aria-label="Hapus Cookie X"
                title="Hapus Cookie X"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 3-Step Compact How-To Strip */}
        <ol className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <li className="rounded-lg border border-white/[0.07] bg-[#0E1116] px-3.5 py-2.5 text-xs">
            <span className="font-mono font-semibold text-[#E5A93C]">1. Buka x.com</span>
            <p className="mt-1 text-[#9EA6B5]">Login memakai akun X sekunder di browser kamu.</p>
          </li>
          <li className="rounded-lg border border-white/[0.07] bg-[#0E1116] px-3.5 py-2.5 text-xs">
            <span className="font-mono font-semibold text-[#E5A93C]">2. Salin Cookie</span>
            <p className="mt-1 text-[#9EA6B5]">
              Pakai ekstensi <strong>Cookie-Editor</strong> (Export JSON), <em>Copy as cURL</em>, atau salin header{' '}
              <code className="font-mono text-[#F1F3F5]">cookie:</code>.
            </p>
          </li>
          <li className="rounded-lg border border-white/[0.07] bg-[#0E1116] px-3.5 py-2.5 text-xs">
            <span className="font-mono font-semibold text-[#E5A93C]">3. Tempel & Simpan</span>
            <p className="mt-1 text-[#9EA6B5]">Tempel di kotak bawah, lalu klik Simpan & Tes Koneksi.</p>
          </li>
        </ol>

        {/* 1-Box Smart Paste */}
        <div className="mt-4">
          <label htmlFor="smart-x-cookie" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
            Tempel Cookie X (JSON / cURL / Header Cookie / Base64 Rettiwt)
          </label>
          <textarea
            id="smart-x-cookie"
            rows={3}
            value={rawCookiePaste}
            onChange={(e) => setRawCookiePaste(e.target.value)}
            placeholder='Tempel hasil Export JSON dari Cookie-Editor, Copy as cURL, atau "auth_token=...; ct0=..." di sini...'
            className="field-input font-mono text-xs"
          />

          <div className="mt-2.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              {rawCookiePaste.trim() ? (
                <>
                  <span
                    className={`rounded px-2 py-0.5 ${
                      parsedPaste.authToken
                        ? 'bg-[#34D399]/15 text-[#34D399]'
                        : 'bg-[#F98383]/15 text-[#F98383]'
                    }`}
                  >
                    auth_token {parsedPaste.authToken ? '✓ terdeteksi' : '✗ belum ditemukan'}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 ${
                      parsedPaste.ct0
                        ? 'bg-[#34D399]/15 text-[#34D399]'
                        : 'bg-[#F98383]/15 text-[#F98383]'
                    }`}
                  >
                    ct0 {parsedPaste.ct0 ? '✓ terdeteksi' : '✗ belum ditemukan'}
                  </span>
                </>
              ) : (
                <span className="text-[#9EA6B5]">
                  {hasSavedXCookie
                    ? 'Cookie sudah tersimpan aman di SQLite lokal. Tempel baru jika ingin mengganti.'
                    : 'Format JSON, cURL, Cookie header, dan Base64 dideteksi otomatis.'}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={savingX || !parsedPaste.authToken || !parsedPaste.ct0}
              onClick={() => void handleSmartCookieApplyAndTest()}
              className="btn-primary !min-h-9 shrink-0 !text-xs"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              {savingX ? 'Menyimpan & Menguji...' : 'Simpan & Tes Cookie X'}
            </button>
          </div>
        </div>

        {/* Collapsible Manual Input for Advanced Users */}
        <details className="mt-4 rounded-lg border border-white/[0.08] bg-[#12161D]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[#9EA6B5] hover:text-[#F1F3F5]">
            <span>Atau isi manual (auth_token & ct0 terpisah)</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </summary>
          <div className="grid gap-4 border-t border-white/[0.08] p-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="set-x-auth" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
                auth_token
              </label>
              <input
                id="set-x-auth"
                type="password"
                value={form.xAuthToken}
                onChange={(e) => setForm({ ...form, xAuthToken: e.target.value })}
                placeholder="Nilai auth_token"
                className="field-input font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="set-x-ct0" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
                ct0
              </label>
              <input
                id="set-x-ct0"
                type="password"
                value={form.xCt0}
                onChange={(e) => setForm({ ...form, xCt0: e.target.value })}
                placeholder="Nilai ct0"
                className="field-input font-mono text-xs"
              />
            </div>
          </div>
        </details>
      </section>

      {/* WhatsApp & Delivery Settings Form */}
      <form onSubmit={handleSave} className="space-y-6">
        <section className="deck-surface p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#F1F3F5]">Driver & Sesi WhatsApp</h3>
              <p className="mt-1 max-w-[64ch] text-xs leading-relaxed text-[#9EA6B5]">
                <strong>Baileys Lokal</strong> jalan langsung tanpa Docker (nama perangkat di HP:{' '}
                <code className="rounded bg-[#0E1116] px-1 font-mono text-[#F1F3F5]">Relayhub mocasus</code>). Pilih{' '}
                <strong>WAHA HTTP</strong> untuk VPS dengan Docker Compose.
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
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
                  Scan QR
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-medium text-[#9EA6B5]">Mode Driver</p>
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
              <label htmlFor="set-delay" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
                  <label htmlFor="set-waha-url" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
                  <label htmlFor="set-waha-key" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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
                  <label htmlFor="set-waha-session" className="mb-1.5 block text-xs font-medium text-[#9EA6B5]">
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

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary">
            <Save className="h-4 w-4" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>
    </div>
  );
}
