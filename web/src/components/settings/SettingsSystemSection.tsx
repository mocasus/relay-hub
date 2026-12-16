import { memo, useCallback, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  Check,
  Copy,
  Database,
  Download,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DiagnosticsResponse } from '../../../../src/shared/types';
import { api, getActiveWorkspaceId } from '../../api';
import { PrivacyValue } from '../PrivacyValue';
import { RefreshButton } from '../RefreshButton';
import { TrakteerSupportRow } from '../trakteer-shared';

const DiagnosticsPanel = memo(function DiagnosticsPanel({
  diag,
  privacyHidden,
  cleaning,
  loadingDiag,
  onCleanup,
  onRefresh,
}: {
  diag: DiagnosticsResponse | null;
  privacyHidden: boolean;
  cleaning: boolean;
  loadingDiag: boolean;
  onCleanup: (includeFailed: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  return (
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
            onClick={() => void onCleanup(false)}
            className="btn-secondary !min-h-8 !px-3 !text-xs"
          >
            <Database className="h-3.5 w-3.5" />
            Bersihkan Log Lama
          </button>
          <button
            type="button"
            disabled={cleaning}
            onClick={() => void onCleanup(true)}
            className="btn-danger !min-h-8 !px-3 !text-xs"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus Semua Log
          </button>
          <RefreshButton
            onClick={onRefresh}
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
  );
});

const CliCommandsPanel = memo(function CliCommandsPanel({
  authEnabled,
  onNotify,
}: {
  authEnabled: boolean;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [copiedCliKey, setCopiedCliKey] = useState<string | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001';
  const wsId = getActiveWorkspaceId();
  const wsFlag = wsId && wsId !== 'default' ? ` -w ${wsId}` : '';
  const tokenFlag = authEnabled ? ' --token <password>' : '';
  const commands = [
    {
      key: 'tui',
      label: 'Buka Split Ops TUI (attach ke server ini)',
      cmd: `npm run cli -- --url ${origin}${wsFlag}${tokenFlag}`,
      alt: `relayhub --url ${origin}${wsFlag}${tokenFlag}`,
    },
    {
      key: 'headless',
      label: 'Jalankan mode headless (API + engine tanpa Web GUI)',
      cmd: 'npm run cli -- server --no-gui',
      alt: 'relayhub server --no-gui',
    },
    {
      key: 'status',
      label: 'Cek status & stream log live di terminal',
      cmd: `npm run cli -- status --url ${origin}${wsFlag}${tokenFlag}`,
      alt: `relayhub logs --url ${origin}${wsFlag}${tokenFlag}`,
    },
  ];

  async function copyCommand(key: string, cmd: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cmd);
      } else {
        const ta = document.createElement('textarea');
        ta.value = cmd;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('copy-failed');
      }
      setCopiedCliKey(key);
      setTimeout(() => setCopiedCliKey(null), 1800);
      onNotify('Perintah CLI disalin ke clipboard.');
    } catch {
      onNotify('Gagal menyalin otomatis. Salin perintah secara manual.', true);
    }
  }

  return (
    <section className="space-y-4 border-t border-[var(--border-hairline)] pt-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-[var(--fg-secondary)]" />
          <h2 className="text-base font-medium text-[var(--fg-primary)]">CLI & Terminal (Split Ops TUI)</h2>
        </div>
        <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
          Attach ke server ini atau jalankan headless
        </span>
      </div>

      <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
        Kendalikan RelayHub langsung dari terminal lokal maupun SSH menggunakan antarmuka Split Ops Console TUI atau subcommand cepat. Setelah menjalankan <code className="font-mono text-[var(--fg-primary)]">npm link</code> di folder repo, perintah <code className="font-mono text-[var(--fg-primary)]">relayhub</code> bisa dipanggil dari direktori mana saja.
      </p>

      <div className="surface-panel hairline-divider overflow-hidden text-xs">
        {commands.map((item) => (
          <div
            key={item.key}
            className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <p className="text-[11px] font-medium text-[var(--fg-secondary)]">{item.label}</p>
              <code className="block truncate font-mono text-xs text-[var(--fg-primary)]">
                {item.cmd}
              </code>
              <p className="truncate font-mono text-[10px] text-[var(--fg-secondary)]">
                Global: {item.alt}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyCommand(item.key, item.cmd)}
              className="btn-secondary shrink-0 !min-h-8 !px-2.5 !text-xs"
            >
              {copiedCliKey === item.key ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                  Disalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Salin
                </>
              )}
            </button>
          </div>
        ))}
        {authEnabled && (
          <div className="px-4 py-2.5 text-[11px] text-[var(--signal-warn)]">
            Dashboard Password aktif: ganti <code className="font-mono">&lt;password&gt;</code> atau set environment variable <code className="font-mono">RELAYHUB_TOKEN</code>.
          </div>
        )}
      </div>
    </section>
  );
});

export interface SettingsSystemSectionProps {
  retentionDays: number;
  diag: DiagnosticsResponse | null;
  loadingDiag: boolean;
  privacyHidden: boolean;
  authEnabled: boolean;
  onRefreshDiagnostics: () => Promise<void>;
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SettingsSystemSection({
  retentionDays,
  diag,
  loadingDiag,
  privacyHidden,
  authEnabled,
  onRefreshDiagnostics,
  onSaved,
  onNotify,
}: SettingsSystemSectionProps) {
  const [cleaning, setCleaning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCleanup = useCallback(
    async (includeFailed: boolean) => {
      const msg = includeFailed
        ? 'Bersihkan semua riwayat pengiriman lama termasuk job FAILED?'
        : `Bersihkan riwayat pengiriman selesai yang lebih tua dari ${retentionDays} hari?`;
      if (!window.confirm(msg)) return;
      setCleaning(true);
      try {
        const res = await api.cleanupMaintenance({
          olderThanDays: includeFailed ? 0 : retentionDays,
          includeFailed,
        });
        onNotify(`Pembersihan selesai: ${res.deletedDeliveries} log pengiriman & ${res.deletedItems} item lama dihapus.`);
        onSaved();
        void onRefreshDiagnostics();
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setCleaning(false);
      }
    },
    [retentionDays, onNotify, onSaved, onRefreshDiagnostics]
  );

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
      void onRefreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'File JSON backup tidak valid.', true);
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return (
    <>
      {/* Section 4: Backup & Restore JSON */}
      <section className="space-y-4">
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
      <DiagnosticsPanel
        diag={diag}
        privacyHidden={privacyHidden}
        cleaning={cleaning}
        loadingDiag={loadingDiag}
        onCleanup={handleCleanup}
        onRefresh={onRefreshDiagnostics}
      />

      {/* Section 6: CLI & Terminal (Dual Interface) */}
      <CliCommandsPanel authEnabled={authEnabled} onNotify={onNotify} />

      {/* Support / Trakteer */}
      <section className="space-y-3 border-t border-[var(--border-hairline)] pt-7">
        <div>
          <h2 className="text-base font-medium text-[var(--fg-primary)]">Dukung RelayHub</h2>
          <p className="mt-1 text-xs text-[var(--fg-secondary)]">
            RelayHub gratis dan open-source. Traktiranmu membantu pemeliharaan rutin.
          </p>
        </div>
        <TrakteerSupportRow onNotify={(msg) => onNotify(msg)} />
      </section>
    </>
  );
}
