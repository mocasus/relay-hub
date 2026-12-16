import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Globe,
  HelpCircle,
  PlugZap,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import type { AppSettings, XCookieHealth } from '../../../../src/shared/types';
import { parseXCookieInput } from '../../../../src/shared/x-cookie';
import { api, formatRelativeTime } from '../../api';
import { PlatformIcon } from '../PlatformIcon';
import { PrivacyValue } from '../PrivacyValue';
import { PROXY_PRESETS } from './shared';

export interface SettingsXSectionProps {
  form: AppSettings;
  onFormChange: (next: AppSettings) => void;
  xHealth: XCookieHealth | null;
  onXHealthChange: (next: XCookieHealth | null) => void;
  privacyHidden: boolean;
  hasSavedXCookie: boolean;
  onOpenCleaner: () => void;
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onRefreshDiagnostics: () => Promise<void>;
}

export function SettingsXSection({
  form,
  onFormChange,
  xHealth,
  onXHealthChange,
  privacyHidden,
  hasSavedXCookie,
  onOpenCleaner,
  onSaved,
  onNotify,
  onRefreshDiagnostics,
}: SettingsXSectionProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring } = useMotionTokens();
  const [xAvatarFailed, setXAvatarFailed] = useState(false);
  const [rawCookiePaste, setRawCookiePaste] = useState('');
  const [savingX, setSavingX] = useState(false);
  const [healingX, setHealingX] = useState(false);
  const [rateLimitSecLeft, setRateLimitSecLeft] = useState(0);
  const [savingProxy, setSavingProxy] = useState(false);
  const [testingX, setTestingX] = useState(false);

  const parsedPaste = useMemo(() => parseXCookieInput(rawCookiePaste), [rawCookiePaste]);
  const hasPasteAuthToken = Boolean(
    parsedPaste.authToken || /^[a-f0-9]{32,64}$/i.test(rawCookiePaste.trim())
  );

  useEffect(() => {
    setXAvatarFailed(false);
  }, [xHealth?.profile?.profileImage]);

  useEffect(() => {
    const resetIso = xHealth?.rateLimitResetAt;
    if (!resetIso) {
      setRateLimitSecLeft(0);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.ceil((new Date(resetIso).getTime() - Date.now()) / 1000));
      setRateLimitSecLeft(diff);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [xHealth?.rateLimitResetAt]);

  async function handleSmartCookieApplyAndTest() {
    const raw = rawCookiePaste.trim();
    if (!hasPasteAuthToken) {
      onNotify(
        'Belum ditemukan auth_token. Tempel Export JSON Cookie-Editor, Copy as cURL, header Cookie, atau nilai auth_token.',
        true
      );
      return;
    }

    setSavingX(true);
    try {
      if (form.xProxyUrl.trim()) {
        await api.updateSettings({ xProxyUrl: form.xProxyUrl.trim() });
      }
      const synced = await api.syncXCookie({
        raw,
        source: 'manual',
        verify: true,
      });
      onFormChange(synced.settings);
      setRawCookiePaste('');
      onXHealthChange(synced.health);
      setXAvatarFailed(false);
      const handle = synced.profile ? `@${synced.profile.userName}` : 'sesi X';
      const ct0Note = synced.ct0Bootstrapped ? ' (ct0 otomatis diambil dari x.com)' : '';
      onNotify(`Cookie X tersimpan & aktif untuk ${handle}${ct0Note}.`);
      onSaved();
      void onRefreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingX(false);
    }
  }

  async function handleClipboardCookieSync() {
    if (!navigator.clipboard?.readText) {
      onNotify('Browser tidak mengizinkan baca clipboard langsung. Tempel manual ke kotak di bawah.', true);
      return;
    }
    setSavingX(true);
    try {
      const clipText = (await navigator.clipboard.readText()).trim();
      if (!clipText) {
        onNotify('Clipboard kosong. Salin Export JSON Cookie-Editor / cURL / auth_token dulu.', true);
        return;
      }
      const synced = await api.syncXCookie({
        raw: clipText,
        source: 'clipboard',
        verify: true,
      });
      onFormChange(synced.settings);
      setRawCookiePaste('');
      onXHealthChange(synced.health);
      setXAvatarFailed(false);
      const handle = synced.profile ? `@${synced.profile.userName}` : 'sesi X';
      const ct0Note = synced.ct0Bootstrapped ? ' (ct0 otomatis)' : '';
      onNotify(`1-Klik Clipboard berhasil: ${handle} terhubung${ct0Note}.`);
      onSaved();
      void onRefreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingX(false);
    }
  }

  async function handleHealXSession(opts?: {
    resetFuse?: boolean;
    refreshCt0?: boolean;
    discoverGraphql?: boolean;
  }) {
    setHealingX(true);
    try {
      const res = await api.healXSession({
        resetFuse: opts?.resetFuse ?? true,
        refreshCt0: opts?.refreshCt0 ?? true,
        discoverGraphql: opts?.discoverGraphql ?? false,
        verify: true,
      });
      onXHealthChange(res.health);
      setXAvatarFailed(false);
      const updated = await api.getSettings();
      onFormChange(updated.settings);
      const parts: string[] = [];
      if (res.ct0Result?.ok) {
        parts.push(res.ct0Result.changed ? 'ct0 baru tersimpan' : 'ct0 terverifikasi');
      }
      if (res.graphqlOpsCount > 0 && opts?.discoverGraphql) {
        parts.push(`${res.graphqlOpsCount} GraphQL ID diperbarui`);
      }
      if (res.profile?.userName) {
        parts.push(`@${res.profile.userName} sehat`);
      }
      onNotify(
        parts.length > 0
          ? `Self-Heal X selesai: ${parts.join(' · ')}.`
          : res.ct0Result?.detail || 'Self-Heal sesi X selesai.'
      );
      onSaved();
      void onRefreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setHealingX(false);
    }
  }

  async function handleSaveProxyOnly(overrideUrl?: string) {
    const nextUrl = (overrideUrl !== undefined ? overrideUrl : form.xProxyUrl).trim();
    setSavingProxy(true);
    try {
      const updated = await api.updateSettings({ xProxyUrl: nextUrl });
      onFormChange(updated.settings);
      onNotify(
        updated.settings.xProxyUrl
          ? 'Proxy X tersimpan. Klik Tes Proxy untuk memastikan koneksi lancar.'
          : 'Proxy X dihapus — kembali ke koneksi langsung.'
      );
      onSaved();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingProxy(false);
    }
  }

  async function handleClearXCookie() {
    if (!window.confirm('Hapus cookie X dan kembali ke Guest Mode?')) return;
    setSavingX(true);
    try {
      const updated = await api.updateSettings({ xAuthToken: '', xCt0: '', xTwid: '' });
      onFormChange(updated.settings);
      if (updated.xHealth) onXHealthChange(updated.xHealth);
      setXAvatarFailed(false);
      setRawCookiePaste('');
      onNotify('Cookie X dihapus.');
      onSaved();
      void onRefreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingX(false);
    }
  }

  async function handleTestX() {
    setTestingX(true);
    try {
      const res = await api.testXConnection({
        xAuthToken: parsedPaste.authToken || form.xAuthToken,
        xCt0: parsedPaste.ct0 || form.xCt0,
        xTwid: parsedPaste.twid || form.xTwid,
        xProxyUrl: form.xProxyUrl.trim(),
      });
      if (res.health) {
        onXHealthChange(res.health);
        setXAvatarFailed(false);
      }
      onNotify(`[${res.mode}] ${res.detail}`);
      onSaved();
      void onRefreshDiagnostics();
    } catch (err) {
      void api.getXHealth().then((r) => onXHealthChange(r.health)).catch(() => {});
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTestingX(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <PlatformIcon platform="x" size={16} />
            <h2 className="text-base font-medium text-[var(--fg-primary)]">Cookie & Koneksi X</h2>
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

      {hasSavedXCookie && (
        <div className="surface-panel p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              {xHealth?.profile?.profileImage && !xAvatarFailed && !privacyHidden ? (
                <img
                  src={`/api/media-proxy?url=${encodeURIComponent(xHealth.profile.profileImage)}`}
                  alt={xHealth.profile.fullName}
                  loading="lazy"
                  decoding="async"
                  onError={() => setXAvatarFailed(true)}
                  className="h-10 w-10 shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] object-cover"
                />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-sm font-semibold text-[var(--fg-primary)]">
                  {privacyHidden
                    ? '•'
                    : (xHealth?.profile?.userName?.slice(0, 1) || 'X').toUpperCase()}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                    {xHealth?.profile ? (
                      <PrivacyValue
                        value={xHealth.profile.fullName}
                        hidden={privacyHidden}
                        label="nama akun X"
                      />
                    ) : (
                      'Akun Cookie X Tersimpan'
                    )}
                  </span>
                  {xHealth?.profile?.isVerified && (
                    <span
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--signal-live-bg)] text-[var(--signal-live)]"
                      title="Akun X terverifikasi"
                    >
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                      xHealth?.status === 'healthy'
                        ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                        : xHealth?.status === 'rate_limited'
                          ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn)]'
                          : xHealth?.status === 'locked' ||
                              xHealth?.status === 'expired' ||
                              xHealth?.status === 'error'
                            ? 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)]'
                    }`}
                  >
                    {xHealth?.status === 'healthy'
                      ? '● Sehat'
                      : xHealth?.status === 'locked'
                        ? '● Safety Fuse'
                        : xHealth?.status === 'rate_limited'
                          ? '● Rate-Limit'
                          : xHealth?.status === 'expired'
                            ? '● Cookie Expired'
                            : xHealth?.status === 'error'
                              ? '● Error'
                              : '○ Belum Diverifikasi'}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-xs text-[var(--fg-secondary)]">
                  {xHealth?.profile ? (
                    <>
                      <span className="text-[var(--fg-primary)]">
                        <PrivacyValue
                          value={`@${xHealth.profile.userName}`}
                          hidden={privacyHidden}
                          label="username X"
                        />
                      </span>
                      {typeof xHealth.profile.followersCount === 'number' && (
                        <span className="tabular-nums">
                          {xHealth.profile.followersCount.toLocaleString('id-ID')} pengikut
                        </span>
                      )}
                    </>
                  ) : (
                    <span>Klik Tes Koneksi X untuk membaca @username & profil aktif.</span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-3 gap-3 border-t border-[var(--border-hairline)] pt-2.5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wide text-[var(--fg-secondary)]">
                  Verifikasi
                </div>
                <div className="mt-0.5 font-mono text-xs tabular-nums text-[var(--fg-primary)]">
                  {xHealth?.lastVerifiedAt ? formatRelativeTime(xHealth.lastVerifiedAt) : 'Belum'}
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wide text-[var(--fg-secondary)]">
                  Poll 24j
                </div>
                <div className="mt-0.5 font-mono text-xs tabular-nums">
                  <span className="text-[var(--signal-live)]">{xHealth?.pollsOk24h ?? 0} ok</span>
                  <span className="mx-1 text-[var(--fg-secondary)]">/</span>
                  <span
                    className={
                      (xHealth?.pollsFailed24h ?? 0) > 0
                        ? 'text-[var(--signal-err)]'
                        : 'text-[var(--fg-secondary)]'
                    }
                  >
                    {xHealth?.pollsFailed24h ?? 0} fail
                  </span>
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wide text-[var(--fg-secondary)]">
                  Poll Akhir
                </div>
                <div className="mt-0.5 font-mono text-xs tabular-nums text-[var(--fg-primary)]">
                  {xHealth?.lastSuccessAt ? formatRelativeTime(xHealth.lastSuccessAt) : '-'}
                </div>
              </div>
            </div>
          </div>

          {xHealth?.safetyFuseActive && (
            <div className="mt-3 flex flex-col gap-2.5 rounded-lg border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--signal-err)]">
                  Safety Fuse Aktif · Polling X Dijeda Otomatis
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">
                  {xHealth.safetyFuseReason || 'Akun X terdeteksi terkunci atau meminta challenge verifikasi.'}{' '}
                  Buka x.com di browser untuk menyelesaikan verifikasi, lalu klik tombol di samping.
                </p>
              </div>
              <button
                type="button"
                disabled={healingX}
                onClick={() => void handleHealXSession({ resetFuse: true, refreshCt0: true })}
                className="btn-primary !min-h-8 shrink-0 !px-3 !text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${healingX ? 'spin-refresh' : ''}`} />
                {healingX ? 'Memulihkan...' : 'Reset Fuse & Uji'}
              </button>
            </div>
          )}

          {rateLimitSecLeft > 0 && !xHealth?.safetyFuseActive && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-3 py-2 text-xs">
              <span className="text-[var(--signal-warn)]">
                Cooldown Rate-Limit X aktif — polling otomatis lanjut dalam{' '}
                <strong className="font-mono tabular-nums">
                  {String(Math.floor(rateLimitSecLeft / 60)).padStart(2, '0')}:
                  {String(rateLimitSecLeft % 60).padStart(2, '0')}
                </strong>
              </span>
              <button
                type="button"
                disabled={healingX}
                onClick={() => void handleHealXSession({ resetFuse: true, refreshCt0: false })}
                className="font-mono text-[11px] text-[var(--fg-primary)] underline underline-offset-4 hover:opacity-80"
              >
                Lewati cooldown
              </button>
            </div>
          )}

          {/* Self-Healing Session Telemetry Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--fg-secondary)]">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal-live)]">
                <Zap className="h-2.5 w-2.5" />
                Auto-Heal ct0 Aktif
              </span>
              <span className="font-mono tabular-nums">
                {xHealth?.ct0RefreshCount ?? 0}× refresh ct0
              </span>
              {(xHealth?.selfHealCount ?? 0) > 0 && (
                <span className="font-mono tabular-nums text-[var(--signal-live)]">
                  · {xHealth?.selfHealCount}× sembuh 403 otomatis
                </span>
              )}
              {xHealth?.lastSyncSource && (
                <span className="font-mono">
                  · via{' '}
                  {xHealth.lastSyncSource === 'extension'
                    ? 'Ekstensi'
                    : xHealth.lastSyncSource === 'clipboard'
                      ? 'Clipboard'
                      : xHealth.lastSyncSource === 'auto_heal'
                        ? 'Auto-Heal'
                        : 'Manual'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={healingX}
                onClick={() =>
                  void handleHealXSession({ resetFuse: true, refreshCt0: true, discoverGraphql: true })
                }
                className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                title="Tarik ct0 terbaru dari x.com & perbarui cache GraphQL"
              >
                <RefreshCw className={`h-3 w-3 ${healingX ? 'spin-refresh' : ''}`} />
                {healingX ? 'Memulihkan...' : 'Self-Heal & Refresh ct0'}
              </button>
            </div>
          </div>

          {xHealth?.lastError && (
            <p className="mt-2.5 border-t border-[var(--border-hairline)] pt-2 text-xs text-[var(--signal-err)]">
              Error terakhir: {xHealth.lastError}
            </p>
          )}

          {xHealth?.recentEvents && xHealth.recentEvents.length > 0 && (
            <details className="mt-2.5 border-t border-[var(--border-hairline)] pt-2">
              <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]">
                <span>Riwayat Self-Healing Sesi X ({xHealth.recentEvents.length} kejadian)</span>
                <ChevronDown className="details-chevron h-3.5 w-3.5" />
              </summary>
              <ul className="mt-2 space-y-1.5">
                {xHealth.recentEvents.slice(0, 6).map((evt) => (
                  <li
                    key={evt.id}
                    className="flex items-start justify-between gap-2 rounded-md bg-[var(--bg-canvas)]/70 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="min-w-0 text-[var(--fg-primary)]">{evt.detail}</span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                      {formatRelativeTime(evt.at)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <div className="surface-panel p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="smart-x-cookie" className="text-xs font-medium text-[var(--fg-secondary)]">
            Tempel Cookie-Editor JSON, Copy as cURL, Header Cookie, Base64, atau cukup <code className="font-mono text-[var(--fg-primary)]">auth_token</code>
          </label>
          <motion.button
            type="button"
            whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
            transition={spring.press}
            disabled={savingX}
            onClick={() => void handleClipboardCookieSync()}
            className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
          >
            <ClipboardPaste className="h-3 w-3" />
            {savingX ? 'Menyinkronkan...' : 'Tempel 1-Klik dari Clipboard'}
          </motion.button>
        </div>
        <textarea
          id="smart-x-cookie"
          rows={3}
          value={rawCookiePaste}
          onChange={(e) => setRawCookiePaste(e.target.value)}
          placeholder='Contoh: [{"name":"auth_token","value":"..."},{"name":"ct0","value":"..."}] atau cukup tempel auth_token (ct0 diambil otomatis)'
          className="field-input font-mono text-xs"
        />

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            {rawCookiePaste.trim() ? (
              <>
                <span className={hasPasteAuthToken ? 'text-[var(--signal-live)]' : 'text-[var(--signal-err)]'}>
                  auth_token {hasPasteAuthToken ? '✓' : '✗'}
                </span>
                <span className={parsedPaste.ct0 ? 'text-[var(--signal-live)]' : 'text-[var(--fg-secondary)]'}>
                  ct0 {parsedPaste.ct0 ? '✓' : 'otomatis'}
                </span>
                {parsedPaste.twid && (
                  <span className="text-[var(--signal-live)]">twid ✓</span>
                )}
              </>
            ) : (
              <span className="text-[var(--fg-secondary)]">
                {hasSavedXCookie
                  ? 'Cookie tersimpan lokal di SQLite · token ct0 dirawat & di-refresh otomatis.'
                  : 'Cukup tempel auth_token atau export JSON — ct0 otomatis ditarik dari x.com bila kosong.'}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={savingX || !hasPasteAuthToken}
            onClick={() => void handleSmartCookieApplyAndTest()}
            className="btn-primary !min-h-8 shrink-0 !px-3.5 !text-xs"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            {savingX ? 'Menyimpan...' : 'Simpan & Tes Cookie'}
          </button>
        </div>
      </div>

      {/* Local Browser Auto-Sync Extension Card */}
      <div className="surface-panel flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--signal-live)]">
            <Zap className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--fg-primary)]">
                Ekstensi Auto-Sync Browser (Chrome / Edge)
              </span>
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                extensions/x-cookie-sync
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--fg-secondary)]">
              Muat folder ekstensi lokal lewat <code className="font-mono text-[var(--fg-primary)]">chrome://extensions</code> (Load unpacked) agar setiap perubahan <code className="font-mono">auth_token</code> / <code className="font-mono">ct0</code> di tab x.com langsung tersinkron otomatis ke RelayHub tanpa copy-paste lagi.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(`${window.location.origin}/api/settings/x-cookie-sync`)
              .then(() => onNotify('URL endpoint Auto-Sync disalin ke clipboard.'))
              .catch(() => onNotify('Salin manual: /api/settings/x-cookie-sync'));
          }}
          className="btn-secondary !min-h-8 shrink-0 !px-3 !text-xs"
        >
          <Copy className="h-3.5 w-3.5" />
          Salin Endpoint
        </button>
      </div>

      {/* Optional HTTP / SOCKS5 Proxy for X */}
      <div className="surface-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Globe className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-[var(--fg-secondary)]">
              Proxy X (Opsional)
            </span>
          </div>
          <span
            style={
              form.xProxyUrl.trim()
                ? {
                    color: 'var(--signal-live)',
                    backgroundColor: 'var(--signal-live-bg)',
                    borderColor: 'var(--signal-live-border)',
                  }
                : undefined
            }
            className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
          >
            {form.xProxyUrl.trim() ? 'Proxy Aktif' : 'Koneksi Langsung'}
          </span>
        </div>

        <div className="space-y-3 p-4">
          <div className="space-y-1">
            <label htmlFor="set-x-proxy" className="block text-xs font-medium text-[var(--fg-primary)]">
              URL Proxy (HTTP / HTTPS / SOCKS5)
            </label>
            <p className="text-xs text-[var(--fg-secondary)]">
              Pakai jika koneksi ke <code className="font-mono text-[var(--fg-primary)]">x.com</code> sering putus (<code className="font-mono">ECONNRESET</code> / <code className="font-mono">ETIMEDOUT</code>) atau diblokir ISP.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="set-x-proxy"
              type="text"
              value={form.xProxyUrl}
              onChange={(e) => onFormChange({ ...form, xProxyUrl: e.target.value })}
              placeholder="http://127.0.0.1:7890 atau socks5://127.0.0.1:1080"
              className="field-input flex-1 font-mono text-xs"
            />
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={savingProxy}
                onClick={() => void handleSaveProxyOnly()}
                className="btn-primary !min-h-9 !px-3 !text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {savingProxy ? 'Menyimpan...' : 'Simpan Proxy'}
              </button>
              <button
                type="button"
                disabled={testingX}
                onClick={() => void handleTestX()}
                className="btn-secondary !min-h-9 !px-3 !text-xs"
              >
                <PlugZap className="h-3.5 w-3.5" />
                {testingX ? 'Menguji...' : 'Tes Proxy'}
              </button>
              {form.xProxyUrl.trim() && (
                <button
                  type="button"
                  disabled={savingProxy}
                  onClick={() => void handleSaveProxyOnly('')}
                  className="btn-danger !min-h-9 !px-2.5"
                  aria-label="Hapus Proxy X"
                  title="Kosongkan Proxy (kembali langsung)"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Quick Local Proxy Presets */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] text-[var(--fg-secondary)]">Preset cepat:</span>
            {PROXY_PRESETS.map((preset) => {
              const isSelected = form.xProxyUrl.trim() === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  title={preset.hint}
                  onClick={() => onFormChange({ ...form, xProxyUrl: preset.value })}
                  className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                    isSelected
                      ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {form.xProxyUrl.trim() && (
            <p className="font-mono text-[11px] text-[var(--fg-secondary)]">
              Aktif:{' '}
              <PrivacyValue
                value={form.xProxyUrl.trim()}
                hidden={privacyHidden}
                label="URL Proxy X"
                className="text-[var(--fg-primary)]"
              />
            </p>
          )}
        </div>

        {/* Collapsible Proxy Tip & Tutorial */}
        <details className="border-t border-[var(--border-hairline)]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]">
            <span className="inline-flex items-center gap-2">
              <HelpCircle className="h-3.5 w-3.5" />
              Tip & Tutorial: Cara Pakai Proxy X
            </span>
            <ChevronDown className="details-chevron h-3.5 w-3.5" />
          </summary>
          <div className="space-y-3 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/40 px-4 py-3.5 text-xs leading-relaxed text-[var(--fg-secondary)]">
            <div>
              <p className="font-medium text-[var(--fg-primary)]">1. Kapan perlu memakai proxy?</p>
              <p className="mt-0.5">
                Kalau browser biasa bisa buka <code className="font-mono text-[var(--fg-primary)]">x.com</code> (karena pakai VPN/DoH browser) tapi RelayHub kena <code className="font-mono text-[var(--fg-primary)]">ECONNRESET</code> atau <code className="font-mono text-[var(--fg-primary)]">ETIMEDOUT</code>, Node.js tidak otomatis ikut ekstensi VPN browser. Isi alamat proxy lokal di atas agar polling X lewat jalur yang stabil.
              </p>
            </div>

            <div>
              <p className="font-medium text-[var(--fg-primary)]">2. Tiga cara paling praktis di Windows</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                <li>
                  <strong className="text-[var(--fg-primary)]">Clash Verge / Mihomo / V2RayN:</strong> nyalakan proxy lokal aplikasi, lalu klik preset <code className="font-mono text-[var(--fg-primary)]">:7890</code> (HTTP) atau <code className="font-mono text-[var(--fg-primary)]">:10808</code> (SOCKS5).
                </li>
                <li>
                  <strong className="text-[var(--fg-primary)]">Cloudflare WARP (Mode Proxy):</strong> jalankan <code className="font-mono text-[var(--fg-primary)]">warp-cli mode proxy</code> lalu pilih preset <code className="font-mono text-[var(--fg-primary)]">socks5://127.0.0.1:40000</code>.
                </li>
                <li>
                  <strong className="text-[var(--fg-primary)]">SSH Tunnel dari VPS sendiri:</strong> jalankan <code className="font-mono text-[var(--fg-primary)]">ssh -N -D 1080 user@ip-vps</code> di terminal lalu pilih <code className="font-mono text-[var(--fg-primary)]">socks5://127.0.0.1:1080</code>.
                </li>
              </ul>
            </div>

            <div>
              <p className="font-medium text-[var(--fg-primary)]">3. Format proxy ber-password & cara verifikasi</p>
              <p className="mt-0.5">
                Jika proxy memakai login, gunakan format <code className="font-mono text-[var(--fg-primary)]">http://user:pass@host:port</code> atau <code className="font-mono text-[var(--fg-primary)]">socks5://user:pass@host:port</code>. Setelah itu klik <strong className="text-[var(--fg-primary)]">Simpan Proxy</strong> lalu <strong className="text-[var(--fg-primary)]">Tes Proxy</strong> hingga muncul konfirmasi hijau.
              </p>
            </div>
          </div>
        </details>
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
              onChange={(e) => onFormChange({ ...form, xAuthToken: e.target.value })}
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
              onChange={(e) => onFormChange({ ...form, xCt0: e.target.value })}
              placeholder="Nilai ct0"
              className="field-input font-mono text-xs"
            />
          </div>
        </div>
      </details>

      {hasSavedXCookie && (
        <div className="surface-panel overflow-hidden border-l-2 border-l-[var(--signal-err)]">
          <div className="flex flex-col gap-3.5 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--signal-err)]">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-[var(--fg-primary)]">
                    Bersihkan Postingan Akun X
                  </span>
                  <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                    Pin terlindungi
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--fg-secondary)]">
                  Buka ruang kurasi dua kolom untuk memilah tweet asli, melindungi Replies/Repost, memfilter umur &amp; likes, atau memilih satu per satu sebelum dihapus permanen.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenCleaner}
              className="btn-danger !min-h-9 shrink-0 !px-3.5 !text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Buka Pemilah Tweet X
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
