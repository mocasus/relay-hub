import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  BellRing,
  Check,
  CheckCheck,
  ChevronDown,
  ClipboardPaste,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  LayoutGrid,
  LogOut,
  Moon,
  Palette,
  PlugZap,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Shield,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppSettings,
  DeliveryRecord,
  DeliveryStatus,
  DiagnosticsResponse,
  WhatsAppAccountRecord,
  WhatsAppDriver,
  WhatsAppSessionStatus,
} from '../../../src/shared/types';
import { parseXCookieInput } from '../../../src/shared/x-cookie';
import { api, formatRelativeTime, formatTime } from '../api';
import { StatusBadge } from './OverviewTab';
import { PlatformIcon } from './PlatformIcon';
import { PrivacyValue } from './PrivacyValue';
import { RefreshButton } from './RefreshButton';
import { WatermarkStudio } from './WatermarkStudio';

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
  const [batchBusy, setBatchBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');

  const counts = useMemo(() => {
    let delivered = 0;
    let pending = 0;
    let draft = 0;
    let failed = 0;
    let skipped = 0;
    for (const d of deliveries) {
      if (d.status === 'DELIVERED') delivered += 1;
      else if (d.status === 'PENDING' || d.status === 'SENDING') pending += 1;
      else if (d.status === 'DRAFT') draft += 1;
      else if (d.status === 'FAILED') failed += 1;
      else if (d.status === 'SKIPPED') skipped += 1;
    }
    return { delivered, pending, draft, failed, skipped };
  }, [deliveries]);

  const visibleDeliveries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return deliveries;
    return deliveries.filter((d) => {
      const hay = `${d.sourceName ?? ''} ${d.destinationName ?? ''} ${d.renderedText ?? ''} ${d.item?.text ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [deliveries, search]);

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

  async function handleApproveAllDrafts() {
    setBatchBusy(true);
    try {
      const res = await api.approveAllDrafts();
      onNotify(`${res.count} draft disetujui dan masuk antrean kirim.`);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleRetryAllFailed() {
    setBatchBusy(true);
    try {
      const res = await api.retryAllFailed();
      onNotify(`${res.count} job gagal dijadwalkan kirim ulang.`);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Queue</h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Antrean kirim, kurasi draft, dan riwayat pengiriman lintas saluran.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {counts.draft > 0 && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleApproveAllDrafts()}
              className="btn-primary whitespace-nowrap !text-xs"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Setujui Semua Draft ({counts.draft})
            </button>
          )}
          {counts.failed > 0 && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleRetryAllFailed()}
              className="btn-secondary whitespace-nowrap !text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Ulangi Gagal ({counts.failed})
            </button>
          )}
          <RefreshButton
            onClick={onReload}
            loading={loading}
            label="Segarkan"
            doneLabel="Tersinkron"
            className="btn-secondary whitespace-nowrap"
          />
        </div>
      </div>

      {/* Queue Summary Strip */}
      <div className="surface-panel grid grid-cols-2 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-5 sm:divide-x">
        {(
          [
            { key: 'DELIVERED' as const, label: 'Terkirim', count: counts.delivered, color: 'var(--signal-live)' },
            { key: 'PENDING' as const, label: 'Antrean', count: counts.pending, color: 'var(--fg-primary)' },
            { key: 'DRAFT' as const, label: 'Draft', count: counts.draft, color: 'var(--signal-warn)' },
            { key: 'FAILED' as const, label: 'Gagal', count: counts.failed, color: counts.failed > 0 ? 'var(--signal-err)' : 'var(--fg-secondary)' },
            { key: 'SKIPPED' as const, label: 'Skipped', count: counts.skipped, color: 'var(--fg-secondary)' },
          ]
        ).map((item, idx) => {
          const active = filterStatus === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onFilterChange(active ? '' : item.key)}
              className={`px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)] ${
                idx >= 2 ? 'border-t border-[var(--border-hairline)] sm:border-t-0' : ''
              } ${idx % 2 === 1 ? 'border-l border-[var(--border-hairline)] sm:border-l-0' : ''} ${
                active ? 'bg-[var(--bg-active)]' : ''
              }`}
            >
              <span className="block text-[11px] text-[var(--fg-secondary)]">{item.label}</span>
              <span
                style={{ color: item.color }}
                className="mt-1 block font-mono text-xl font-semibold tabular-nums"
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="overflow-x-auto pb-1 sm:pb-0">
          <div className="segmented-track" role="tablist" aria-label="Filter status pengiriman">
            {QUEUE_FILTERS.map((f) => (
              <button
                key={f.value || 'ALL'}
                type="button"
                role="tab"
                aria-selected={filterStatus === f.value}
                data-active={filterStatus === f.value}
                onClick={() => onFilterChange(f.value)}
                className="segmented-item whitespace-nowrap !text-xs"
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor="queue-search" className="sr-only">
            Cari antrean pengiriman
          </label>
          <input
            id="queue-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari teks, sumber, tujuan..."
            className="field-input !min-h-9 text-xs"
          />
        </div>
      </div>

      {visibleDeliveries.length === 0 ? (
        <div className="surface-panel py-14 text-center text-sm text-[var(--fg-secondary)]">
          Belum ada catatan pengiriman untuk filter ini.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleDeliveries.map((d) => {
            const isEditing = editingDraftId === d.id;
            const textBody = d.renderedText || d.item?.text || '';
            const images = (d.item?.media ?? []).filter((m) => m.type === 'image');
            const videos = (d.item?.media ?? []).filter((m) => m.type === 'video' || m.type === 'gif');
            const accentBorder =
              d.status === 'DELIVERED'
                ? 'var(--signal-live)'
                : d.status === 'FAILED'
                  ? 'var(--signal-err)'
                  : d.status === 'DRAFT' || d.status === 'PENDING'
                    ? 'var(--signal-warn)'
                    : 'var(--border-strong)';

            return (
              <article
                key={d.id}
                style={{ borderLeftColor: accentBorder, borderLeftWidth: '3px' }}
                className="surface-panel flex flex-col gap-3 px-4 py-4 transition-colors hover:border-[var(--border-strong)] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fg-secondary)]">
                    <StatusBadge status={d.status} />
                    <span className="font-medium text-[var(--fg-primary)]">{d.sourceName || 'Source'}</span>
                    <span aria-hidden="true">→</span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                      {d.destinationType && (
                        <PlatformIcon platform={d.destinationType} size={13} branded />
                      )}
                      {d.destinationName || 'Destination'}
                    </span>
                    <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                      {d.attempts}/{d.maxAttempts}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums" title={formatTime(d.updatedAt)}>
                      {formatRelativeTime(d.updatedAt)}
                    </span>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <label htmlFor={`draft-${d.id}`} className="sr-only">
                        Edit isi draft
                      </label>
                      <textarea
                        id={`draft-${d.id}`}
                        rows={4}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        className="field-input text-sm"
                      />
                      <div className="flex flex-wrap items-center gap-2">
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
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--fg-primary)]">
                      {textBody || '(tanpa teks)'}
                    </p>
                  )}

                  {/* Compact Media Preview Strip */}
                  {(images.length > 0 || videos.length > 0) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {images.slice(0, 4).map((img, i) => (
                        <a
                          key={`${img.url}-${i}`}
                          href={img.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block h-14 w-20 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
                        >
                          <img
                            src={
                              img.url.startsWith('https://')
                                ? `/api/media-proxy?url=${encodeURIComponent(img.url)}`
                                : img.url
                            }
                            alt={`Media ${i + 1}`}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </a>
                      ))}
                      {videos.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--fg-secondary)]">
                          <Film className="h-3.5 w-3.5" />
                          {videos.length} video
                        </span>
                      )}
                    </div>
                  )}

                  {d.item?.url && (
                    <a
                      href={d.item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex max-w-full items-center gap-1 truncate font-mono text-xs text-[var(--fg-secondary)] underline underline-offset-2 hover:text-[var(--fg-primary)]"
                    >
                      <span className="truncate">{d.item.url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  )}
                  {d.lastError && (
                    <p className="break-words text-xs text-[var(--signal-err)]">{d.lastError}</p>
                  )}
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
                          className="btn-secondary !min-h-8 whitespace-nowrap !px-2.5 !text-xs"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleApprove(d.id)}
                          className="btn-primary !min-h-8 whitespace-nowrap !px-3 !text-xs"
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
                        className="btn-secondary !min-h-8 whitespace-nowrap !px-3 !text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Kirim Ulang
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface SettingsTabProps {
  whatsappStatus: WhatsAppSessionStatus | null;
  waAccounts: WhatsAppAccountRecord[];
  theme: 'dark' | 'light';
  privacyHidden: boolean;
  autoPrivacy: boolean;
  density: 'comfortable' | 'compact';
  accent: 'emerald' | 'blue' | 'amber' | 'violet' | 'mono';
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
  onToggleAutoPrivacy: () => void;
  onChangeDensity: (d: 'comfortable' | 'compact') => void;
  onChangeAccent: (a: 'emerald' | 'blue' | 'amber' | 'violet' | 'mono') => void;
  onOpenQr: (accountId?: string) => void;
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const ACCENT_CHOICES: Array<{
  id: 'emerald' | 'blue' | 'amber' | 'violet' | 'mono';
  label: string;
  swatch: string;
}> = [
  { id: 'emerald', label: 'Emerald', swatch: '#34D399' },
  { id: 'blue', label: 'Biru', swatch: '#60A5FA' },
  { id: 'amber', label: 'Amber', swatch: '#FBBF24' },
  { id: 'violet', label: 'Violet', swatch: '#C084FC' },
  { id: 'mono', label: 'Monokrom', swatch: '#A1A1AA' },
];

export function SettingsTab({
  whatsappStatus,
  waAccounts,
  theme,
  privacyHidden,
  autoPrivacy,
  density,
  accent,
  onToggleTheme,
  onTogglePrivacy,
  onToggleAutoPrivacy,
  onChangeDensity,
  onChangeAccent,
  onOpenQr,
  onSaved,
  onNotify,
}: SettingsTabProps) {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [newWaLabel, setNewWaLabel] = useState('');
  const [addingWaAcc, setAddingWaAcc] = useState(false);
  const [busyWaId, setBusyWaId] = useState<string | null>(null);
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [rawCookiePaste, setRawCookiePaste] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingX, setSavingX] = useState(false);
  const [testingX, setTestingX] = useState(false);
  const [testingWaha, setTestingWaha] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [wipingWa, setWipingWa] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
      onNotify('Semua pengaturan tersimpan.');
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

  async function handleTestAlert() {
    if (!form) return;
    setTestingAlert(true);
    try {
      const res = await api.testAlertWebhook(form.alertWebhookUrl);
      onNotify(res.detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTestingAlert(false);
    }
  }

  async function handleCleanup(includeFailed: boolean) {
    if (!form) return;
    const msg = includeFailed
      ? 'Bersihkan semua riwayat pengiriman lama termasuk job FAILED?'
      : `Bersihkan riwayat pengiriman selesai yang lebih tua dari ${form.retentionDays} hari?`;
    if (!window.confirm(msg)) return;
    setCleaning(true);
    try {
      const res = await api.cleanupMaintenance({
        olderThanDays: includeFailed ? 0 : form.retentionDays,
        includeFailed,
      });
      onNotify(`Pembersihan selesai: ${res.deletedDeliveries} log pengiriman & ${res.deletedItems} item lama dihapus.`);
      onSaved();
      void refreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCleaning(false);
    }
  }

  async function handleExportConfig() {
    setExporting(true);
    try {
      const data = await api.exportConfig();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `relayhub-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Backup konfigurasi JSON berhasil diunduh (cookie & token otomatis disensor).');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setExporting(false);
    }
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const res = await api.importConfig(parsed);
      onNotify(
        `Restore selesai: +${res.importedSources} sumber, +${res.importedDestinations} tujuan, +${res.importedRoutes} route.`
      );
      onSaved();
      void refreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'File JSON backup tidak valid.', true);
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleWipeWaSession() {
    if (
      !window.confirm(
        'Hapus sesi WhatsApp yang tersimpan dan scan QR ulang? Perangkat akan dikenali sebagai "Relayhub mocasus".'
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
          Cookie sesi X, driver WhatsApp, kontrol anti-spam & retry, alert kesehatan, backup JSON, privasi, dan diagnostik.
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

        <div className="surface-panel p-4">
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

        <details className="surface-panel">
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

      {/* Section 2: WhatsApp, Anti-Spam, Retry & Alert Webhook */}
      <form onSubmit={handleSave} className="space-y-6 border-t border-[var(--border-hairline)] pt-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <PlatformIcon platform="whatsapp-channel" size={16} branded />
              <h2 className="text-base font-medium text-[var(--fg-primary)]">WhatsApp, Anti-Spam & Pengiriman</h2>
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
              <button type="button" onClick={() => onOpenQr(waAccounts[0]?.id)} className="btn-secondary !min-h-8 !px-3 !text-xs">
                <QrCode className="h-3.5 w-3.5" />
                Scan QR
              </button>
            )}
          </div>
        </div>

        {/* Multi-Account WhatsApp Pool */}
        <div className="surface-panel space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-medium text-[var(--fg-primary)]">
                Pool Akun WhatsApp ({waAccounts.length || 1} akun)
              </h3>
              <p className="text-xs text-[var(--fg-secondary)]">
                Tautkan beberapa nomor WhatsApp berbeda dan pilih akun pengirimnya di tiap Saluran atau Grup WA.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                maxLength={50}
                value={newWaLabel}
                onChange={(e) => setNewWaLabel(e.target.value)}
                placeholder="Nama akun baru (mis. WA Promo)"
                aria-label="Nama akun WhatsApp baru"
                className="field-input !min-h-8 w-44 !px-2.5 text-xs"
              />
              <button
                type="button"
                disabled={addingWaAcc || !newWaLabel.trim()}
                onClick={async () => {
                  if (!newWaLabel.trim()) return;
                  setAddingWaAcc(true);
                  try {
                    const res = await api.createWaAccount({ label: newWaLabel.trim() });
                    setNewWaLabel('');
                    onNotify(`Akun "${res.account.label}" ditambahkan. Klik Scan QR untuk menautkan.`);
                    onSaved();
                    onOpenQr(res.account.id);
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : String(err), true);
                  } finally {
                    setAddingWaAcc(false);
                  }
                }}
                className="btn-primary !min-h-8 shrink-0 !px-2.5 !text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah WA
              </button>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
            {waAccounts.map((acc, idx) => {
              const connected = acc.status === 'CONNECTED';
              const isWorkspacePrimary = idx === 0 || acc.id === 'primary';
              return (
                <div
                  key={acc.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        connected ? 'live-dot bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[var(--fg-primary)]">{acc.label}</span>
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                          {acc.status}
                        </span>
                      </div>
                      {acc.phone && (
                        <p className="font-mono text-[11px] text-[var(--fg-secondary)]">
                          <PrivacyValue value={`+${acc.phone}`} hidden={privacyHidden} label={`nomor ${acc.label}`} />
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {connected ? (
                      <button
                        type="button"
                        disabled={busyWaId === acc.id}
                        onClick={async () => {
                          if (!window.confirm(`Putuskan dan hapus sesi "${acc.label}"?`)) return;
                          setBusyWaId(acc.id);
                          try {
                            await api.disconnectWaAccount(acc.id, true);
                            onNotify(`Sesi "${acc.label}" diputus.`);
                            onSaved();
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : String(err), true);
                          } finally {
                            setBusyWaId(null);
                          }
                        }}
                        className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                      >
                        <LogOut className="h-3 w-3" />
                        Putuskan
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenQr(acc.id)}
                        className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                      >
                        <QrCode className="h-3 w-3" />
                        Scan QR
                      </button>
                    )}
                    {!isWorkspacePrimary && (
                      <button
                        type="button"
                        disabled={busyWaId === acc.id}
                        onClick={async () => {
                          if (!window.confirm(`Hapus akun "${acc.label}" dari pool?`)) return;
                          setBusyWaId(acc.id);
                          try {
                            await api.deleteWaAccount(acc.id);
                            onNotify(`Akun "${acc.label}" dihapus.`);
                            onSaved();
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : String(err), true);
                          } finally {
                            setBusyWaId(null);
                          }
                        }}
                        aria-label={`Hapus akun ${acc.label}`}
                        className="btn-danger !min-h-7 !px-2"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="surface-panel grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-1">
            <p className="mb-1.5 text-xs font-medium text-[var(--fg-secondary)]">Driver WhatsApp</p>
            <div className="segmented-track w-full">
              <button
                type="button"
                data-active={form.waDriver === 'baileys'}
                onClick={() => setForm({ ...form, waDriver: 'baileys' as WhatsAppDriver })}
                className="segmented-item flex-1 justify-center !text-xs"
              >
                Baileys Lokal
              </button>
              <button
                type="button"
                data-active={form.waDriver === 'waha'}
                onClick={() => setForm({ ...form, waDriver: 'waha' as WhatsAppDriver })}
                className="segmented-item flex-1 justify-center !text-xs"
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

          <div>
            <label htmlFor="set-jitter" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Jitter Acak Maksimal (ms)
            </label>
            <input
              id="set-jitter"
              type="number"
              min={0}
              max={60000}
              step={500}
              value={form.maxSendJitterMs}
              onChange={(e) => setForm({ ...form, maxSendJitterMs: Number(e.target.value) })}
              className="field-input font-mono tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="set-retries" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Maks Percobaan Ulang (Retry)
            </label>
            <input
              id="set-retries"
              type="number"
              min={1}
              max={10}
              value={form.maxDeliveryAttempts}
              onChange={(e) => setForm({ ...form, maxDeliveryAttempts: Number(e.target.value) })}
              className="field-input font-mono tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="set-poll-default" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Interval Cek Default (detik)
            </label>
            <input
              id="set-poll-default"
              type="number"
              min={30}
              max={86400}
              value={form.defaultPollIntervalSec}
              onChange={(e) => setForm({ ...form, defaultPollIntervalSec: Number(e.target.value) })}
              className="field-input font-mono tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="set-retention" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Retensi Riwayat Log (hari)
            </label>
            <input
              id="set-retention"
              type="number"
              min={1}
              max={365}
              value={form.retentionDays}
              onChange={(e) => setForm({ ...form, retentionDays: Number(e.target.value) })}
              className="field-input font-mono tabular-nums"
            />
          </div>

          <div className="sm:col-span-2">
            <p className="mb-1.5 text-xs font-medium text-[var(--fg-secondary)]">
              Auto-Detect Anti Double Post (Lintas Sumber)
            </p>
            <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={form.dedupEnabled}
                onChange={(e) => setForm({ ...form, dedupEnabled: e.target.checked })}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Aktifkan deteksi otomatis konten/URL duplikat agar tidak double post ke saluran yang sama
            </label>
          </div>

          <div>
            <label htmlFor="set-dedup-hours" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Jendela Anti-Duplikat (jam)
            </label>
            <input
              id="set-dedup-hours"
              type="number"
              min={1}
              max={168}
              disabled={!form.dedupEnabled}
              value={form.dedupWindowHours}
              onChange={(e) => setForm({ ...form, dedupWindowHours: Number(e.target.value) })}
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
              <div className="flex items-end gap-2">
                <div className="flex-1">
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
                <button
                  type="button"
                  disabled={testingWaha}
                  onClick={() => void handleTestWaha()}
                  className="btn-secondary shrink-0 !text-xs"
                >
                  <PlugZap className="h-3.5 w-3.5" />
                  {testingWaha ? 'Cek...' : 'Tes'}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Auto Watermark Foto Studio */}
        <WatermarkStudio
          value={form.watermark}
          onChange={(watermark) => setForm({ ...form, watermark })}
          onNotify={onNotify}
        />

        {/* Health Alert Webhook */}
        <div className="surface-panel space-y-3 p-4">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-[var(--fg-secondary)]" />
            <h3 className="text-sm font-medium text-[var(--fg-primary)]">Notifikasi Alert Error (Webhook)</h3>
          </div>
          <p className="text-xs text-[var(--fg-secondary)]">
            Kirim peringatan otomatis ke Discord Webhook atau endpoint kustom saat ada pengiriman gagal permanen.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="flex-1">
              <label htmlFor="set-alert-url" className="sr-only">
                URL Webhook Alert
              </label>
              <input
                id="set-alert-url"
                type="url"
                value={form.alertWebhookUrl}
                onChange={(e) => setForm({ ...form, alertWebhookUrl: e.target.value })}
                placeholder="https://discord.com/api/webhooks/..."
                className="field-input font-mono text-xs"
              />
            </div>
            <button
              type="button"
              disabled={testingAlert || !form.alertWebhookUrl.trim()}
              onClick={() => void handleTestAlert()}
              className="btn-secondary shrink-0 !text-xs"
            >
              <BellRing className="h-3.5 w-3.5" />
              {testingAlert ? 'Mengirim...' : 'Kirim Alert Tes'}
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary">
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>

      {/* Section 3: Tampilan & Privasi */}
      <section className="space-y-4 border-t border-[var(--border-hairline)] pt-7">
        <div>
          <h2 className="text-base font-semibold text-[var(--fg-primary)]">Tampilan & Privasi</h2>
          <p className="mt-1 text-xs text-[var(--fg-secondary)]">
            Lindungi info sensitif saat berbagi layar serta sesuaikan tema, kerapatan, dan warna aksen dashboard.
          </p>
        </div>

        {/* Sub-card A: Privasi & Keamanan Layar */}
        <div className="surface-panel overflow-hidden">
          <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 py-2">
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-[var(--fg-secondary)]">
              Privasi Layar
            </span>
          </div>
          <div className="hairline-divider">
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                  {privacyHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[var(--fg-primary)]">
                      Mode Privasi (Blur Info Sensitif)
                    </p>
                    <span
                      style={
                        privacyHidden
                          ? {
                              color: 'var(--signal-live)',
                              backgroundColor: 'var(--signal-live-bg)',
                              borderColor: 'var(--signal-live-border)',
                            }
                          : undefined
                      }
                      className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
                    >
                      {privacyHidden ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                    Menyamarkan nomor WhatsApp, JID saluran, dan URL token webhook dengan efek spoiler ala Telegram.
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={privacyHidden}
                data-checked={privacyHidden}
                aria-label="Aktifkan Blur Privasi"
                onClick={onTogglePrivacy}
                className="toggle-switch"
              >
                <span className="toggle-switch-knob" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                  <Shield className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[var(--fg-primary)]">
                      Auto-Blur Saat Pindah Tab
                    </p>
                    <span
                      style={
                        autoPrivacy
                          ? {
                              color: 'var(--signal-live)',
                              backgroundColor: 'var(--signal-live-bg)',
                              borderColor: 'var(--signal-live-border)',
                            }
                          : undefined
                      }
                      className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
                    >
                      {autoPrivacy ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                    Otomatis menyalakan Mode Privasi saat kamu pindah tab atau minimize browser (aman saat screen-share).
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoPrivacy}
                data-checked={autoPrivacy}
                aria-label="Aktifkan Auto-Blur saat pindah tab"
                onClick={onToggleAutoPrivacy}
                className="toggle-switch"
              >
                <span className="toggle-switch-knob" />
              </button>
            </div>
          </div>
        </div>

        {/* Sub-card B: Personalisasi Antarmuka */}
        <div className="surface-panel overflow-hidden">
          <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 py-2">
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-[var(--fg-secondary)]">
              Personalisasi Antarmuka
            </span>
          </div>
          <div className="hairline-divider">
            <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                  {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--fg-primary)]">Tema Antarmuka</p>
                  <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                    Pilih tampilan True-Black Dark atau Clean Light kontras tinggi sesuai kenyamanan layar.
                  </p>
                </div>
              </div>
              <div className="segmented-track shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  data-active={theme === 'dark'}
                  onClick={() => {
                    if (theme !== 'dark') onToggleTheme();
                  }}
                  className="segmented-item !min-h-7 !px-3 !text-xs"
                >
                  <Moon className="h-3.5 w-3.5" />
                  Gelap
                </button>
                <button
                  type="button"
                  data-active={theme === 'light'}
                  onClick={() => {
                    if (theme !== 'light') onToggleTheme();
                  }}
                  className="segmented-item !min-h-7 !px-3 !text-xs"
                >
                  <Sun className="h-3.5 w-3.5" />
                  Terang
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                  <LayoutGrid className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--fg-primary)]">Kerapatan Tampilan</p>
                  <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                    Gunakan mode Kompak agar lebih banyak daftar sumber, route, dan antrean muat di satu layar.
                  </p>
                </div>
              </div>
              <div className="segmented-track shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  data-active={density === 'comfortable'}
                  onClick={() => onChangeDensity('comfortable')}
                  className="segmented-item !min-h-7 !px-3 !text-xs"
                >
                  Nyaman
                </button>
                <button
                  type="button"
                  data-active={density === 'compact'}
                  onClick={() => onChangeDensity('compact')}
                  className="segmented-item !min-h-7 !px-3 !text-xs"
                >
                  Kompak
                </button>
              </div>
            </div>

            <div className="space-y-3 px-4 py-4">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                  <Palette className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--fg-primary)]">Warna Aksen Dashboard</p>
                  <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                    Sesuaikan warna indikator aktif, tombol switch, dan batang analitik (tetap kontras tinggi di mode gelap & terang).
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {ACCENT_CHOICES.map((opt) => {
                  const selected = accent === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeAccent(opt.id)}
                      aria-pressed={selected}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/20"
                          style={{ backgroundColor: opt.swatch }}
                        />
                        {opt.label}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fg-primary)]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Backup & Restore JSON */}
      <section className="space-y-4 border-t border-[var(--border-hairline)] pt-7">
        <div>
          <h2 className="text-base font-medium text-[var(--fg-primary)]">Backup & Restore Konfigurasi</h2>
          <p className="mt-1 text-xs text-[var(--fg-secondary)]">
            Ekspor seluruh daftar Sources, Destinations, dan Routes ke JSON (cookie & token rahasia otomatis disensor) untuk migrasi cepat.
          </p>
        </div>

        <div className="surface-panel flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportConfig()}
              className="btn-secondary !min-h-8 !px-3 !text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? 'Menyiapkan...' : 'Unduh Backup JSON'}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
              aria-label="Pilih file backup JSON"
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary !min-h-8 !px-3 !text-xs"
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? 'Mengimpor...' : 'Impor JSON Backup'}
            </button>
          </div>

          <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
            Format skema v1.3 · aman tanpa cookie
          </span>
        </div>
      </section>

      {/* Section 5: Pemeliharaan Database & Diagnostik Sistem */}
      <section className="space-y-4 border-t border-[var(--border-hairline)] pt-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--fg-secondary)]" />
            <h2 className="text-base font-medium text-[var(--fg-primary)]">Database & Diagnostik Sistem</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={cleaning}
              onClick={() => void handleCleanup(false)}
              className="btn-secondary !min-h-8 !px-3 !text-xs"
            >
              <Database className="h-3.5 w-3.5" />
              Bersihkan Log Lama
            </button>
            <button
              type="button"
              disabled={cleaning}
              onClick={() => void handleCleanup(true)}
              className="btn-danger !min-h-8 !px-3 !text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Semua Log
            </button>
            <RefreshButton
              onClick={refreshDiagnostics}
              loading={loadingDiag}
              label="Cek Ulang"
              doneLabel="Diperiksa"
              className="btn-secondary !min-h-8 !px-3 !text-xs"
            />
          </div>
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
              <span className="text-[var(--fg-secondary)]">Penyimpanan SQLite</span>
              <span className="font-mono tabular-nums text-[var(--fg-primary)]">
                {diag.storage.dbSizeKb} KB · {diag.storage.totalItems} item · {diag.storage.totalDeliveries} pengiriman
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="text-[var(--fg-secondary)]">Sesi WhatsApp</span>
              <span className="font-mono text-[var(--fg-primary)]">
                {diag.whatsapp.status}
                {diag.whatsapp.phone ? (
                  <>
                    {' · '}
                    <PrivacyValue
                      value={`+${diag.whatsapp.phone}`}
                      hidden={privacyHidden}
                      label="nomor WhatsApp"
                    />
                  </>
                ) : null}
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
