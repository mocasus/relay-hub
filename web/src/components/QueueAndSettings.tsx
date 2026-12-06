import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ClipboardPaste,
  Edit3,
  LogOut,
  PlugZap,
  QrCode,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  DeliveryRecord,
  DeliveryStatus,
  DiagnosticsResponse,
  WhatsAppDriver,
  WhatsAppSessionStatus,
} from '../../../src/shared/types';
import { parseXCookieInput } from '../../../src/shared/x-cookie';
import { api, formatRelativeTime, formatTime } from '../api';
import { StatusBadge } from './OverviewTab';
import { PlatformIcon } from './PlatformIcon';
import { PrivacyValue } from './PrivacyValue';
import { RefreshButton } from './RefreshButton';

interface QueueTabProps {
  deliveries: DeliveryRecord[];
  filterStatus: DeliveryStatus | '';
  loading?: boolean;
  onFilterChange: (s: DeliveryStatus | '') => void;
  onReload: () => Promise<void> | void;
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
  loading = false,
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
      onNotify('Job dijadwalkan ulang.');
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
      onNotify('Draft disetujui dan masuk antrean kirim.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Queue</h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Antrean kirim, draft menunggu persetujuan, dan riwayat pengiriman.
          </p>
        </div>

        <RefreshButton
          onClick={onReload}
          loading={loading}
          label="Segarkan"
          doneLabel="Tersinkron"
          className="btn-secondary self-start sm:self-auto"
        />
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
        <div className="border-t border-[var(--border-hairline)] py-14 text-center text-sm text-[var(--fg-secondary)]">
          Belum ada catatan pengiriman untuk filter ini.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
          {deliveries.map((d) => {
            const isEditing = editingDraftId === d.id;
            const textBody = d.renderedText || d.item?.text || '';

            return (
              <div
                key={d.id}
                className="flex flex-col gap-3 py-4 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fg-secondary)]">
                    <StatusBadge status={d.status} />
                    <span className="font-medium text-[var(--fg-primary)]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="font-medium text-[var(--fg-primary)]">{d.destinationName || 'Destination'}</span>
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
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--fg-primary)]">
                      {textBody || '(tanpa teks)'}
                    </p>
                  )}

                  {d.item?.url && (
                    <a
                      href={d.item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block break-all font-mono text-xs text-[var(--fg-secondary)] underline underline-offset-2 hover:text-[var(--fg-primary)]"
                    >
                      {d.item.url}
                    </a>
                  )}
                  {d.lastError && <p className="text-xs text-[var(--signal-err)]">{d.lastError}</p>}
                </div>

                {!isEditing && (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {d.status === 'DRAFT' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => {
                            setEditingDraftId(d.id);
                            setDraftText(textBody);
                          }}
                          className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleApprove(d.id)}
                          className="btn-primary !min-h-8 !px-3 !text-xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                      </>
                    )}
                    {(d.status === 'FAILED' || d.status === 'SKIPPED') && (
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleRetry(d.id)}
                        className="btn-secondary !min-h-8 !px-3 !text-xs"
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
  privacyHidden: boolean;
  onOpenQr: () => void;
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SettingsTab({
  whatsappStatus,
  privacyHidden,
  onOpenQr,
  onSaved,
  onNotify,
}: SettingsTabProps) {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [rawCookiePaste, setRawCookiePaste] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingX, setSavingX] = useState(false);
  const [testingX, setTestingX] = useState(false);
  const [testingWaha, setTestingWaha] = useState(false);
  const [wipingWa, setWipingWa] = useState(false);

  async function refreshDiagnostics() {
    setLoadingDiag(true);
    try {
      const res = await api.getDiagnostics();
      setDiag(res);
    } catch {
      // Keep previous diagnostics snapshot
    } finally {
      setLoadingDiag(false);
    }
  }

  useEffect(() => {
    void api.getSettings().then((res) => setForm(res.settings));
    void refreshDiagnostics();
  }, []);

  const parsedPaste = useMemo(() => parseXCookieInput(rawCookiePaste), [rawCookiePaste]);
  const hasSavedXCookie = Boolean(form?.xAuthToken.trim() && form?.xCt0.trim());

  async function handleSmartCookieApplyAndTest() {
    if (!parsedPaste.authToken || !parsedPaste.ct0) {
      onNotify(
        'Belum ditemukan auth_token dan ct0. Tempel Export JSON Cookie-Editor, Copy as cURL, atau header Cookie dari x.com.',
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
      void refreshDiagnostics();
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
      void refreshDiagnostics();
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
      void refreshDiagnostics();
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
      void refreshDiagnostics();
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
        'Hapus sesi WhatsApp yang tersimpan dan scan QR ulang? Perangkat akan tersimpan sebagai "Relayhub mocasus".'
      )
    ) {
      return;
    }
    setWipingWa(true);
    try {
      await api.disconnectWhatsApp(true);
      onNotify('Sesi dihapus. Silakan scan QR ulang.');
      onSaved();
      onOpenQr();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setWipingWa(false);
    }
  }

  if (!form) {
    return <div className="py-16 text-center text-sm text-[var(--fg-secondary)]">Memuat pengaturan...</div>;
  }

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Settings</h1>
        <p className="mt-1 text-sm text-[var(--fg-secondary)]">
          Cookie sesi X, driver WhatsApp, jeda anti-spam, dan diagnostik sistem.
        </p>
      </div>

      {/* Section 1: 1-Paste X Cookie */}
      <section className="space-y-4 border-t border-[var(--border-hairline)] pt-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <PlatformIcon platform="x" size={16} />
              <h2 className="text-base font-medium text-[var(--fg-primary)]">Cookie X (1x Paste)</h2>
              <span
                className={`inline-flex items-center gap-1.5 font-mono text-xs ${
                  hasSavedXCookie ? 'text-[var(--signal-live)]' : 'text-[var(--fg-secondary)]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    hasSavedXCookie ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                  }`}
                />
                {hasSavedXCookie ? 'Aktif' : 'Guest Mode'}
              </span>
            </div>
            <p className="mt-1 max-w-[64ch] text-xs leading-relaxed text-[var(--fg-secondary)]">
              Login <code className="font-mono text-[var(--fg-primary)]">x.com</code> pakai akun sekunder, lalu salin cookie lewat ekstensi{' '}
              <strong className="text-[var(--fg-primary)]">Cookie-Editor (Export JSON)</strong> atau DevTools{' '}
              <em className="text-[var(--fg-primary)]">Copy as cURL</em>. Tempel langsung ke kotak di bawah.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={testingX}
              onClick={() => void handleTestX()}
              className="btn-secondary !min-h-8 !px-3 !text-xs"
            >
              <PlugZap className="h-3.5 w-3.5" />
              {testingX ? 'Menguji...' : 'Tes Koneksi X'}
            </button>
            {hasSavedXCookie && (
              <button
                type="button"
                disabled={savingX}
                onClick={() => void handleClearXCookie()}
                className="btn-danger !min-h-8 !px-2"
                aria-label="Hapus Cookie X"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <label htmlFor="smart-x-cookie" className="mb-2 block text-xs font-medium text-[var(--fg-secondary)]">
            Tempel Cookie-Editor JSON, Copy as cURL, Header Cookie, atau Base64
          </label>
          <textarea
            id="smart-x-cookie"
            rows={3}
            value={rawCookiePaste}
            onChange={(e) => setRawCookiePaste(e.target.value)}
            placeholder='Contoh: [{"name":"auth_token","value":"..."},{"name":"ct0","value":"..."}] atau curl ...'
            className="field-input font-mono text-xs"
          />

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              {rawCookiePaste.trim() ? (
                <>
                  <span className={parsedPaste.authToken ? 'text-[var(--signal-live)]' : 'text-[var(--signal-err)]'}>
                    auth_token {parsedPaste.authToken ? '✓' : '✗'}
                  </span>
                  <span className={parsedPaste.ct0 ? 'text-[var(--signal-live)]' : 'text-[var(--signal-err)]'}>
                    ct0 {parsedPaste.ct0 ? '✓' : '✗'}
                  </span>
                </>
              ) : (
                <span className="text-[var(--fg-secondary)]">
                  {hasSavedXCookie
                    ? 'Cookie tersimpan lokal di SQLite. Tempel baru untuk mengganti.'
                    : 'RelayHub otomatis mengambil auth_token & ct0 dari teks yang ditempel.'}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={savingX || !parsedPaste.authToken || !parsedPaste.ct0}
              onClick={() => void handleSmartCookieApplyAndTest()}
              className="btn-primary !min-h-8 shrink-0 !px-3.5 !text-xs"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              {savingX ? 'Menyimpan...' : 'Simpan & Tes Cookie'}
            </button>
          </div>
        </div>

        <details className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]">
            <span>Input manual (auth_token & ct0)</span>
            <ChevronDown className="details-chevron h-3.5 w-3.5" />
          </summary>
          <div className="grid gap-4 border-t border-[var(--border-hairline)] p-4 sm:grid-cols-2">
            <div>
              <label htmlFor="set-x-auth" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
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
              <label htmlFor="set-x-ct0" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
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

      {/* Section 2: WhatsApp & Anti-Spam */}
      <form onSubmit={handleSave} className="space-y-6 border-t border-[var(--border-hairline)] pt-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <PlatformIcon platform="whatsapp-channel" size={16} branded />
              <h2 className="text-base font-medium text-[var(--fg-primary)]">WhatsApp & Pengiriman</h2>
            </div>
            <p className="mt-1 text-xs text-[var(--fg-secondary)]">
              Identitas perangkat Desktop otomatis:{' '}
              <span className="font-mono text-[var(--fg-primary)]">Relayhub mocasus</span>
              {whatsappStatus?.phone ? (
                <>
                  {' · '}
                  <PrivacyValue
                    value={`+${whatsappStatus.phone}`}
                    hidden={privacyHidden}
                    label="nomor WhatsApp"
                    className="font-mono text-[var(--fg-primary)]"
                  />
                </>
              ) : null}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {whatsappStatus?.status === 'CONNECTED' ? (
              <button
                type="button"
                disabled={wipingWa}
                onClick={() => void handleWipeWaSession()}
                className="btn-danger !min-h-8 !px-3 !text-xs"
              >
                <LogOut className="h-3.5 w-3.5" />
                Hapus Sesi & Scan Ulang
              </button>
            ) : (
              <button type="button" onClick={onOpenQr} className="btn-secondary !min-h-8 !px-3 !text-xs">
                <QrCode className="h-3.5 w-3.5" />
                Scan QR
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-medium text-[var(--fg-secondary)]">Driver WhatsApp</p>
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
            <label htmlFor="set-delay" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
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
                <label htmlFor="set-waha-url" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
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
                <label htmlFor="set-waha-key" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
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
                <label htmlFor="set-waha-session" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  WAHA Session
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
                  <PlugZap className="h-3.5 w-3.5" />
                  {testingWaha ? 'Menguji WAHA...' : 'Tes Koneksi WAHA'}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary">
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>

      {/* Section 3: Live System Diagnostics */}
      <section className="space-y-4 border-t border-[var(--border-hairline)] pt-7">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--fg-secondary)]" />
            <h2 className="text-base font-medium text-[var(--fg-primary)]">Diagnostik Sistem</h2>
          </div>
          <RefreshButton
            onClick={refreshDiagnostics}
            loading={loadingDiag}
            label="Cek Ulang"
            doneLabel="Diperiksa"
            className="btn-secondary !min-h-8 !px-3 !text-xs"
          />
        </div>

        {diag && (
          <div className="surface-panel hairline-divider overflow-hidden text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="text-[var(--fg-secondary)]">Runtime & Uptime</span>
              <span className="font-mono tabular-nums text-[var(--fg-primary)]">
                Node {diag.nodeVersion} · uptime {diag.uptimeSec}d · mode {diag.relayMode}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="text-[var(--fg-secondary)]">Format Cookie X</span>
              <span
                className={`font-mono tabular-nums ${
                  diag.xCookie.looksValid ? 'text-[var(--signal-live)]' : 'text-[var(--fg-secondary)]'
                }`}
              >
                auth_token ({diag.xCookie.authTokenLength}c) · ct0 ({diag.xCookie.ct0Length}c)
              </span>
            </div>
            <div className="px-4 py-3 text-[var(--fg-secondary)]">{diag.xCookie.hint}</div>
            {diag.sourceErrors.length > 0 && (
              <div className="space-y-1 px-4 py-3">
                <p className="font-medium text-[var(--signal-err)]">Error Sumber Aktif:</p>
                {diag.sourceErrors.map((se) => (
                  <p key={se.id} className="font-mono text-[11px] text-[var(--signal-err)]">
                    {se.name}: {se.lastError}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
