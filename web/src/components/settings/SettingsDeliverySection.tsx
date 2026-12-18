import { memo, useCallback, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  blur,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  BellRing,
  Check,
  Cpu,
  LogOut,
  PlugZap,
  Plus,
  QrCode,
  Save,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  WhatsAppAccountRecord,
  WhatsAppSessionStatus,
} from '../../../../src/shared/types';
import { api } from '../../api';
import { PlatformIcon } from '../PlatformIcon';
import { PrivacyValue } from '../PrivacyValue';
import { WatermarkStudio } from '../WatermarkStudio';
import { SettingsWaBotCard } from './SettingsWaBotCard';
import { WA_DRIVERS } from './shared';

const WaAccountRow = memo(function WaAccountRow({
  acc,
  isPrimary,
  busy,
  privacyHidden,
  onQr,
  onDisconnect,
  onDelete,
}: {
  acc: WhatsAppAccountRecord;
  isPrimary: boolean;
  busy: boolean;
  privacyHidden: boolean;
  onQr: (accountId: string) => void;
  onDisconnect: (acc: WhatsAppAccountRecord) => Promise<void>;
  onDelete: (acc: WhatsAppAccountRecord) => Promise<void>;
}) {
  const connected = acc.status === 'CONNECTED';
  return (
    <div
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
            <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--fg-secondary)]">
              {acc.driver}
            </span>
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
            disabled={busy}
            onClick={() => void onDisconnect(acc)}
            className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
          >
            <LogOut className="h-3 w-3" />
            Putuskan
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onQr(acc.id)}
            className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
          >
            <QrCode className="h-3 w-3" />
            Scan QR
          </button>
        )}
        {!isPrimary && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onDelete(acc)}
            aria-label={`Hapus akun ${acc.label}`}
            className="btn-danger !min-h-7 !px-2"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
});

export interface SettingsDeliverySectionProps {
  form: AppSettings;
  onFormChange: (next: AppSettings) => void;
  whatsappStatus: WhatsAppSessionStatus | null;
  waAccounts: WhatsAppAccountRecord[];
  privacyHidden: boolean;
  onOpenQr: (accountId?: string) => void;
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onRefreshDiagnostics: () => Promise<void>;
}

export function SettingsDeliverySection({
  form,
  onFormChange,
  whatsappStatus,
  waAccounts,
  privacyHidden,
  onOpenQr,
  onSaved,
  onNotify,
  onRefreshDiagnostics,
}: SettingsDeliverySectionProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const [newWaLabel, setNewWaLabel] = useState('');
  const [addingWaAcc, setAddingWaAcc] = useState(false);
  const [busyWaId, setBusyWaId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingWaha, setTestingWaha] = useState(false);
  const [applyingDriver, setApplyingDriver] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [wipingWa, setWipingWa] = useState(false);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateSettings(form);
      onFormChange(res.settings);
      onNotify('Semua pengaturan tersimpan.');
      onSaved();
      void onRefreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  }

  async function handleApplyDriverNow() {
    setApplyingDriver(true);
    try {
      const updated = await api.updateSettings({
        waDriver: form.waDriver,
        wahaBaseUrl: form.wahaBaseUrl.trim(),
        wahaApiKey: form.wahaApiKey,
        wahaSession: form.wahaSession.trim() || 'default',
      });
      onFormChange(updated.settings);
      onNotify(`Driver WhatsApp aktif diganti ke ${updated.settings.waDriver.toUpperCase()}.`);
      onSaved();
      void onRefreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setApplyingDriver(false);
    }
  }

  async function handleTestWaha() {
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

  const handleDisconnectWaAccount = useCallback(
    async (acc: WhatsAppAccountRecord) => {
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
    },
    [onNotify, onSaved]
  );

  const handleDeleteWaAccount = useCallback(
    async (acc: WhatsAppAccountRecord) => {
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
    },
    [onNotify, onSaved]
  );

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

  return (
    <form onSubmit={handleSave} className="space-y-6">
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
          <AnimatePresence mode="popLayout" initial={false}>
            {waAccounts.map((acc, idx) => (
              <motion.div
                key={acc.id}
                layout={!prefersReducedMotion}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
                transition={prefersReducedMotion ? transition.fade : spring.reflow}
              >
                <WaAccountRow
                  acc={acc}
                  isPrimary={idx === 0 || acc.id === 'primary'}
                  busy={busyWaId === acc.id}
                  privacyHidden={privacyHidden}
                  onQr={onOpenQr}
                  onDisconnect={handleDisconnectWaAccount}
                  onDelete={handleDeleteWaAccount}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>

      {/* Dedicated Driver & Mesin WhatsApp Architecture Card */}
      <div className="surface-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
              {form.waDriver === 'baileys' ? (
                <Cpu className="h-3.5 w-3.5" />
              ) : (
                <Server className="h-3.5 w-3.5" />
              )}
            </span>
            <div>
              <h3 className="text-sm font-medium text-[var(--fg-primary)]">Driver &amp; Mesin WhatsApp</h3>
              <p className="text-[11px] text-[var(--fg-secondary)]">
                Pilih arsitektur pengiriman pesan yang paling sesuai dengan perangkat kamu.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              style={{
                color: 'var(--signal-live)',
                backgroundColor: 'var(--signal-live-bg)',
                borderColor: 'var(--signal-live-border)',
              }}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--signal-live)]" />
              Aktif: {(whatsappStatus?.driver ?? form.waDriver).toUpperCase()}
            </span>
          </div>
        </div>

        <div className="space-y-4 p-4">
          <div className="grid gap-3 md:grid-cols-2" role="radiogroup" aria-label="Pilih driver WhatsApp">
            {WA_DRIVERS.map((drv) => {
              const Icon = drv.icon;
              const selected = form.waDriver === drv.id;
              return (
                <motion.button
                  key={drv.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  whileTap={prefersReducedMotion ? undefined : { scale: scale.choice }}
                  transition={spring.press}
                  onClick={() => onFormChange({ ...form, waDriver: drv.id })}
                  className={`relative flex flex-col justify-between gap-3 rounded-xl border p-4 text-left transition-colors ${
                    selected
                      ? 'border-transparent bg-[var(--bg-elevated)]/65'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="settings-wa-driver-card"
                      transition={prefersReducedMotion ? transition.instant : spring.selection}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-xl border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)]/45 shadow-xs"
                    />
                  )}

                  <div className="relative z-10 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                            selected
                              ? 'border-[var(--signal-live-border)] bg-[var(--bg-surface)] text-[var(--signal-live)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div>
                          <span className="block text-sm font-semibold text-[var(--fg-primary)]">
                            {drv.title}
                          </span>
                          <span className="block font-mono text-[10px] text-[var(--fg-secondary)]">
                            {drv.tag}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[var(--signal-live)] bg-[var(--signal-live)] text-[var(--bg-canvas)]'
                            : 'border-[var(--border-strong)] bg-transparent'
                        }`}
                      >
                        {selected && (
                          <motion.span
                            initial={prefersReducedMotion ? false : { scale: 0.5, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={spring.checkPop}
                            className="inline-flex"
                          >
                            <Check className="h-3 w-3" strokeWidth={2.8} />
                          </motion.span>
                        )}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                      {drv.desc}
                    </p>
                  </div>

                  <div className="relative z-10 flex flex-wrap gap-1.5 pt-1">
                    {drv.specs.map((spec) => (
                      <span
                        key={spec}
                        className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
                      >
                        {spec}
                      </span>
                    ))}
                  </div>
                </motion.button>
              );
            })}
          </div>

          <AnimatePresence initial={false}>
            {whatsappStatus && form.waDriver !== whatsappStatus.driver && (
              <motion.div
                key="driver-unsaved-banner"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, height: 0, filter: blur.disclosure }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, height: 'auto', filter: 'blur(0px)' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, height: 0, filter: blur.disclosure }
                }
                transition={prefersReducedMotion ? transition.fade : transition.disclosure}
                className="overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--signal-warn)]">
                      Perubahan driver belum diterapkan (sedang aktif: {whatsappStatus.driver.toUpperCase()})
                    </p>
                    <p className="text-[11px] text-[var(--fg-secondary)]">
                      Klik Terapkan untuk langsung beralih ke {form.waDriver === 'baileys' ? 'Baileys Lokal' : 'WAHA HTTP'} tanpa menunggu tombol Simpan di bawah.
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                    transition={spring.press}
                    disabled={applyingDriver}
                    onClick={() => void handleApplyDriverNow()}
                    className="btn-primary !min-h-8 shrink-0 !px-3 !text-xs"
                  >
                    {applyingDriver ? 'Menerapkan...' : 'Terapkan Driver'}
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence initial={false}>
            {form.waDriver === 'waha' && (
              <motion.div
                key="waha-config-fields"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, height: 0, filter: blur.disclosure }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, height: 'auto', filter: 'blur(0px)' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, height: 0, filter: blur.disclosure }
                }
                transition={prefersReducedMotion ? transition.fade : transition.disclosure}
                className="overflow-hidden"
              >
                <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/75 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[var(--fg-primary)]">
                        Konfigurasi Server WAHA HTTP
                      </p>
                      <p className="text-[11px] text-[var(--fg-secondary)]">
                        Masukkan alamat endpoint WAHA, API Key, dan nama session aktif.
                      </p>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                      transition={spring.press}
                      disabled={testingWaha}
                      onClick={() => void handleTestWaha()}
                      className="btn-secondary !min-h-8 shrink-0 !px-3 !text-xs"
                    >
                      <PlugZap className="h-3.5 w-3.5" />
                      {testingWaha ? 'Menguji WAHA...' : 'Tes Koneksi WAHA'}
                    </motion.button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="set-waha-url" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                        WAHA Base URL
                      </label>
                      <input
                        id="set-waha-url"
                        type="text"
                        inputMode="url"
                        value={form.wahaBaseUrl}
                        onChange={(e) => onFormChange({ ...form, wahaBaseUrl: e.target.value })}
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
                        onChange={(e) => onFormChange({ ...form, wahaApiKey: e.target.value })}
                        placeholder="Opsional jika WAHA tanpa key"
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
                        onChange={(e) => onFormChange({ ...form, wahaSession: e.target.value })}
                        placeholder="default"
                        className="field-input font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Dedicated Anti-Spam, Retry & Anti-Duplicate Controls */}
      <div className="surface-panel overflow-hidden">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50 px-4 py-3">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </span>
          <div>
            <h3 className="text-sm font-medium text-[var(--fg-primary)]">
              Kontrol Anti-Spam, Retry &amp; Anti-Duplikat
            </h3>
            <p className="text-[11px] text-[var(--fg-secondary)]">
              Atur jeda pengiriman natural, percobaan ulang otomatis, retensi log, dan pencegahan double post.
            </p>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-hairline)]">
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="set-delay" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Jeda Minimum
              </label>
              <div className="relative">
                <input
                  id="set-delay"
                  type="number"
                  min={0}
                  max={300000}
                  step={1000}
                  value={form.minSendDelayMs}
                  onChange={(e) => onFormChange({ ...form, minSendDelayMs: Number(e.target.value) })}
                  className="field-input pr-10 font-mono text-xs tabular-nums"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[10px] text-[var(--fg-secondary)]">
                  ms
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="set-jitter" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Jitter Acak
              </label>
              <div className="relative">
                <input
                  id="set-jitter"
                  type="number"
                  min={0}
                  max={60000}
                  step={500}
                  value={form.maxSendJitterMs}
                  onChange={(e) => onFormChange({ ...form, maxSendJitterMs: Number(e.target.value) })}
                  className="field-input pr-10 font-mono text-xs tabular-nums"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[10px] text-[var(--fg-secondary)]">
                  ms
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="set-retries" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Maks Retry
              </label>
              <div className="relative">
                <input
                  id="set-retries"
                  type="number"
                  min={1}
                  max={10}
                  value={form.maxDeliveryAttempts}
                  onChange={(e) => onFormChange({ ...form, maxDeliveryAttempts: Number(e.target.value) })}
                  className="field-input pr-10 font-mono text-xs tabular-nums"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[10px] text-[var(--fg-secondary)]">
                  kali
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="set-poll-default" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Cek Default
              </label>
              <div className="relative">
                <input
                  id="set-poll-default"
                  type="number"
                  min={30}
                  max={86400}
                  value={form.defaultPollIntervalSec}
                  onChange={(e) => onFormChange({ ...form, defaultPollIntervalSec: Number(e.target.value) })}
                  className="field-input pr-10 font-mono text-xs tabular-nums"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[10px] text-[var(--fg-secondary)]">
                  dtk
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="set-retention" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Retensi Log
              </label>
              <div className="relative">
                <input
                  id="set-retention"
                  type="number"
                  min={1}
                  max={365}
                  value={form.retentionDays}
                  onChange={(e) => onFormChange({ ...form, retentionDays: Number(e.target.value) })}
                  className="field-input pr-11 font-mono text-xs tabular-nums"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[10px] text-[var(--fg-secondary)]">
                  hari
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--fg-primary)]">
                  Auto-Detect Anti Double Post (Lintas Sumber)
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">
                  Otomatis menahan konten atau tautan identik agar tidak terkirim dua kali ke tujuan yang sama.
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3 self-end sm:self-center">
              <div className="flex items-center gap-2">
                <label htmlFor="set-dedup-hours" className="text-[11px] text-[var(--fg-secondary)]">
                  Jendela
                </label>
                <div className="relative w-24">
                  <input
                    id="set-dedup-hours"
                    type="number"
                    min={1}
                    max={168}
                    disabled={!form.dedupEnabled}
                    value={form.dedupWindowHours}
                    onChange={(e) => onFormChange({ ...form, dedupWindowHours: Number(e.target.value) })}
                    className="field-input !min-h-8 pr-9 font-mono text-xs tabular-nums disabled:opacity-45"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-mono text-[10px] text-[var(--fg-secondary)]">
                    jam
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={form.dedupEnabled}
                data-checked={form.dedupEnabled}
                aria-label="Aktifkan Anti Double Post"
                onClick={() => onFormChange({ ...form, dedupEnabled: !form.dedupEnabled })}
                className="toggle-switch"
              >
                <span className="toggle-switch-knob" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Auto Watermark Foto Studio */}
      <WatermarkStudio
        value={form.watermark}
        onChange={(watermark) => onFormChange({ ...form, watermark })}
        onNotify={onNotify}
      />

      {/* WhatsApp Command Bot (.menu) */}
      <SettingsWaBotCard
        waAccounts={waAccounts}
        privacyHidden={privacyHidden}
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
              onChange={(e) => onFormChange({ ...form, alertWebhookUrl: e.target.value })}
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
  );
}
