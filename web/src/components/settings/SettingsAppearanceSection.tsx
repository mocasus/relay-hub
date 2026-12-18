import { useState } from 'react';
import { motion } from 'motion/react';
import {
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  Check,
  ChevronDown,
  Droplets,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Moon,
  Palette,
  Shield,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../../api';
import { playSfx, type SfxVolume } from '../../utils/sfx';
import { spawnWaterRipple } from '../WaterRippleLayer';
import { ThemeIconSwap } from '../ThemeIconSwap';
import { ACCENT_CHOICES, type AccentChoiceId } from './shared';

export interface SettingsAppearanceSectionProps {
  theme: 'dark' | 'light';
  privacyHidden: boolean;
  autoPrivacy: boolean;
  density: 'comfortable' | 'compact';
  accent: AccentChoiceId;
  sfxEnabled: boolean;
  sfxVolume: SfxVolume;
  waterRippleEnabled: boolean;
  authEnabled: boolean;
  authSource: 'env' | 'settings' | 'none';
  onAuthChanged: (next: { enabled: boolean; source: 'env' | 'settings' | 'none' }) => void;
  onLockNow: () => void;
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
  onToggleAutoPrivacy: () => void;
  onToggleSfx: () => void;
  onChangeSfxVolume: (v: SfxVolume) => void;
  onToggleWaterRipple: () => void;
  onChangeDensity: (d: 'comfortable' | 'compact') => void;
  onChangeAccent: (a: AccentChoiceId) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SettingsAppearanceSection({
  theme,
  privacyHidden,
  autoPrivacy,
  density,
  accent,
  sfxEnabled,
  sfxVolume,
  waterRippleEnabled,
  authEnabled,
  authSource,
  onAuthChanged,
  onLockNow,
  onToggleTheme,
  onTogglePrivacy,
  onToggleAutoPrivacy,
  onToggleSfx,
  onChangeSfxVolume,
  onToggleWaterRipple,
  onChangeDensity,
  onChangeAccent,
  onNotify,
}: SettingsAppearanceSectionProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [savingAuth, setSavingAuth] = useState(false);

  async function handleSaveDashboardPassword() {
    const trimmed = newPass.trim();
    if (trimmed.length < 4) {
      onNotify('Password dashboard minimal 4 karakter.', true);
      return;
    }
    if (trimmed !== confirmPass.trim()) {
      onNotify('Konfirmasi password tidak sama.', true);
      return;
    }
    if (authSource === 'settings' && !currentPass) {
      onNotify('Masukkan password saat ini terlebih dahulu.', true);
      return;
    }
    setSavingAuth(true);
    try {
      const res = await api.updateDashboardPassword({
        password: trimmed,
        currentPassword: currentPass || undefined,
      });
      setCurrentPass('');
      setNewPass('');
      setConfirmPass('');
      onAuthChanged({ enabled: res.enabled, source: res.source });
      onNotify(
        authEnabled
          ? 'Password dashboard berhasil diperbarui.'
          : 'Password dashboard aktif. Perangkat lain wajib login saat membuka RelayHub.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingAuth(false);
    }
  }

  async function handleDisableDashboardPassword() {
    if (authSource === 'settings' && !currentPass) {
      onNotify('Masukkan password saat ini untuk mematikan kunci dashboard.', true);
      return;
    }
    if (!window.confirm('Matikan proteksi password dashboard?')) return;
    setSavingAuth(true);
    try {
      const res = await api.updateDashboardPassword({
        password: '',
        currentPassword: currentPass || undefined,
      });
      setCurrentPass('');
      setNewPass('');
      setConfirmPass('');
      onAuthChanged({ enabled: res.enabled, source: res.source });
      onNotify('Proteksi password dashboard dimatikan.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingAuth(false);
    }
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-[var(--fg-primary)]">Tampilan, Privasi & Keamanan</h2>
        <p className="mt-1 text-xs text-[var(--fg-secondary)]">
          Kunci dashboard dengan password opsional, lindungi info sensitif saat berbagi layar, serta sesuaikan tema dan warna aksen.
        </p>
      </div>

      {/* Sub-card 0: Keamanan Akses (Password Dashboard Opsional) */}
      <div className="surface-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 py-2">
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-[var(--fg-secondary)]">
            Keamanan Akses
          </span>
          <span
            style={
              authEnabled
                ? {
                    color: 'var(--signal-live)',
                    backgroundColor: 'var(--signal-live-bg)',
                    borderColor: 'var(--signal-live-border)',
                  }
                : undefined
            }
            className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
          >
            {authEnabled
              ? authSource === 'env'
                ? 'Aktif · .env'
                : 'Aktif · Settings'
              : 'Nonaktif'}
          </span>
        </div>

        <div className="space-y-4 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                <Lock className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--fg-primary)]">
                  Password Dashboard (Opsional)
                </p>
                <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                  Kunci panel dan seluruh API dengan sesi login <code className="font-mono text-[var(--fg-primary)]">HttpOnly</code> (disarankan saat dibuka dari HP/LAN atau VPS).
                </p>
              </div>
            </div>

            {authEnabled && (
              <button
                type="button"
                onClick={onLockNow}
                className="btn-secondary !min-h-8 shrink-0 self-start !px-3 !text-xs sm:self-auto"
              >
                <LogOut className="h-3.5 w-3.5" />
                Kunci Sekarang
              </button>
            )}
          </div>

          {authSource === 'env' ? (
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3 text-xs text-[var(--fg-secondary)]">
              Password saat ini dikunci lewat variabel lingkungan{' '}
              <code className="font-mono text-[var(--fg-primary)]">DASHBOARD_PASSWORD</code> di file{' '}
              <code className="font-mono text-[var(--fg-primary)]">.env</code>. Hapus baris tersebut lalu restart server jika ingin mengatur langsung dari Settings.
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className={`grid gap-3 ${authSource === 'settings' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                {authSource === 'settings' && (
                  <div>
                    <label htmlFor="auth-current-pass" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                      Password Saat Ini
                    </label>
                    <input
                      id="auth-current-pass"
                      type="password"
                      autoComplete="current-password"
                      value={currentPass}
                      onChange={(e) => setCurrentPass(e.target.value)}
                      placeholder="Wajib untuk ubah/matikan"
                      className="field-input font-mono text-xs"
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="auth-new-pass" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                    {authSource === 'settings' ? 'Password Baru' : 'Password Baru (min. 4 karakter)'}
                  </label>
                  <input
                    id="auth-new-pass"
                    type="password"
                    autoComplete="new-password"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="Minimal 4 karakter"
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="auth-confirm-pass" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                    Ulangi Password Baru
                  </label>
                  <input
                    id="auth-confirm-pass"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.target.value)}
                    placeholder="Ketik ulang password"
                    className="field-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[var(--fg-secondary)]">
                  Disimpan terenkripsi (<code className="font-mono">scrypt</code>) di SQLite · sesi aktif 7 hari.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {authSource === 'settings' && (
                    <button
                      type="button"
                      disabled={savingAuth || !currentPass}
                      onClick={() => void handleDisableDashboardPassword()}
                      className="btn-danger !min-h-8 !px-3 !text-xs"
                    >
                      Matikan Password
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingAuth || newPass.trim().length < 4 || !confirmPass.trim()}
                    onClick={() => void handleSaveDashboardPassword()}
                    className="btn-primary !min-h-8 !px-3.5 !text-xs"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {savingAuth
                      ? 'Menyimpan...'
                      : authSource === 'settings'
                        ? 'Ubah Password'
                        : 'Aktifkan Password'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <details className="border-t border-[var(--border-hairline)]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]">
            <span className="inline-flex items-center gap-2">
              <HelpCircle className="h-3.5 w-3.5" />
              Tip Keamanan Akses & Cara Reset Jika Lupa
            </span>
            <ChevronDown className="details-chevron h-3.5 w-3.5" />
          </summary>
          <div className="space-y-2 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/40 px-4 py-3 text-xs leading-relaxed text-[var(--fg-secondary)]">
            <p>
              • Untuk pemakaian lokal di laptop sendiri (<code className="font-mono text-[var(--fg-primary)]">localhost:3001</code>), password opsional. Sangat disarankan aktifkan jika dibuka lewat Wi-Fi/Tailscale atau VPS.
            </p>
            <p>
              • Endpoint <code className="font-mono text-[var(--fg-primary)]">/api/health</code> dan Inbound Webhook (<code className="font-mono text-[var(--fg-primary)]">/api/webhooks/in/:id</code>) tetap berjalan normal saat password aktif.
            </p>
            <p>
              • Jika lupa password Settings: isi sementara <code className="font-mono text-[var(--fg-primary)]">DASHBOARD_PASSWORD=passwordbaru</code> di file <code className="font-mono text-[var(--fg-primary)]">.env</code> lalu restart server (nilai <code className="font-mono">.env</code> otomatis mengambil alih).
            </p>
          </div>
        </details>
      </div>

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
                <ThemeIconSwap theme={theme} className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--fg-primary)]">Tema Antarmuka</p>
                <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                  Pilih tampilan True-Black Dark atau Clean Light kontras tinggi sesuai kenyamanan layar.
                </p>
              </div>
            </div>
            <div className="segmented-track shrink-0 self-start sm:self-auto">
              {(['dark', 'light'] as const).map((mode) => {
                const active = theme === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      if (theme !== mode) onToggleTheme();
                    }}
                    className={`segmented-item relative !min-h-7 !px-3 !text-xs ${
                      active ? 'text-[var(--fg-primary)]' : ''
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings-theme-pill"
                        transition={prefersReducedMotion ? transition.instant : spring.selection}
                        aria-hidden="true"
                        className="segmented-thumb-motion"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {mode === 'dark' ? (
                        <Moon className="h-3.5 w-3.5" />
                      ) : (
                        <Sun className="h-3.5 w-3.5" />
                      )}
                      {mode === 'dark' ? 'Gelap' : 'Terang'}
                    </span>
                  </button>
                );
              })}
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
              {(['comfortable', 'compact'] as const).map((dMode) => {
                const active = density === dMode;
                return (
                  <button
                    key={dMode}
                    type="button"
                    onClick={() => onChangeDensity(dMode)}
                    className={`segmented-item relative !min-h-7 !px-3 !text-xs ${
                      active ? 'text-[var(--fg-primary)]' : ''
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings-density-pill"
                        transition={prefersReducedMotion ? transition.instant : spring.selection}
                        aria-hidden="true"
                        className="segmented-thumb-motion"
                      />
                    )}
                    <span className="relative z-10">
                      {dMode === 'comfortable' ? 'Nyaman' : 'Kompak'}
                    </span>
                  </button>
                );
              })}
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
                  Sesuaikan warna indikator aktif, tombol switch, dan batang analitik (tetap kontras tinggi di mode gelap &amp; terang).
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
                    className={`relative flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-transparent text-[var(--fg-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="settings-accent-pill"
                        transition={prefersReducedMotion ? transition.instant : spring.selection}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-lg border border-[var(--fg-primary)] bg-[var(--bg-active)]"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/20"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      {opt.label}
                    </span>
                    {selected && <Check className="relative z-10 h-3.5 w-3.5 shrink-0 text-[var(--fg-primary)]" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 px-4 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                  {sfxEnabled ? <Volume2 className="h-4 w-4 text-[var(--signal-live)]" /> : <VolumeX className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[var(--fg-primary)]">Efek Suara Interaksi (SFX)</p>
                    <span
                      style={
                        sfxEnabled
                          ? {
                              color: 'var(--signal-live)',
                              backgroundColor: 'var(--signal-live-bg)',
                              borderColor: 'var(--signal-live-border)',
                            }
                          : undefined
                      }
                      className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
                    >
                      {sfxEnabled ? 'Aktif' : 'Bisu'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                    Suara taktil ringan (Web Audio sintetis 0 kB) untuk klik, perpindahan tab air, notifikasi, dan status.
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                data-sfx="none"
                aria-checked={sfxEnabled}
                data-checked={sfxEnabled}
                aria-label="Aktifkan efek suara SFX"
                onClick={onToggleSfx}
                className="toggle-switch"
              >
                <span className="toggle-switch-knob" />
              </button>
            </div>

            {sfxEnabled && (
              <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--fg-secondary)]">
                    Tes SFX
                  </span>
                  {(
                    [
                      { id: 'water', label: 'Tetes Air' },
                      { id: 'whooshIn', label: 'Woosh' },
                      { id: 'click', label: 'Klik' },
                      { id: 'pop', label: 'Pop' },
                      { id: 'success', label: 'Sukses' },
                      { id: 'error', label: 'Error' },
                    ] as const
                  ).map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      data-sfx="none"
                      onClick={(e) => {
                        playSfx(sample.id, { force: true });
                        if (sample.id === 'water') {
                          spawnWaterRipple(e.clientX, e.clientY, 'lg');
                        }
                      }}
                      className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg-secondary)] transition-[transform,color,border-color] duration-150 hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)] active:scale-95"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>

                <div className="segmented-track shrink-0 self-start sm:self-auto">
                  {(
                    [
                      { id: 'subtle', label: 'Halus' },
                      { id: 'normal', label: 'Normal' },
                      { id: 'crisp', label: 'Tegas' },
                    ] as const
                  ).map((vol) => {
                    const active = sfxVolume === vol.id;
                    return (
                      <button
                        key={vol.id}
                        type="button"
                        data-sfx="none"
                        onClick={() => onChangeSfxVolume(vol.id)}
                        className={`segmented-item relative !min-h-7 !px-2.5 !text-xs ${
                          active ? 'text-[var(--fg-primary)]' : ''
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="settings-sfx-vol-pill"
                            transition={prefersReducedMotion ? transition.instant : spring.selection}
                            aria-hidden="true"
                            className="segmented-thumb-motion"
                          />
                        )}
                        <span className="relative z-10">{vol.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-4">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                <Droplets className={`h-4 w-4 ${waterRippleEnabled ? 'text-[var(--signal-live)]' : ''}`} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-[var(--fg-primary)]">
                    Efek Genangan &amp; Tetesan Air (Water Ripple)
                  </p>
                  <span
                    style={
                      waterRippleEnabled
                        ? {
                            color: 'var(--signal-live)',
                            backgroundColor: 'var(--signal-live-bg)',
                            borderColor: 'var(--signal-live-border)',
                          }
                        : undefined
                    }
                    className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
                  >
                    {waterRippleEnabled ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                  Riak air 2-lapis + percikan lembut di posisi kursor setiap kali kamu klik di halaman (GPU-only, 0 re-render).
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              data-sfx="none"
              aria-checked={waterRippleEnabled}
              data-checked={waterRippleEnabled}
              aria-label="Aktifkan efek genangan air"
              onClick={onToggleWaterRipple}
              className="toggle-switch"
            >
              <span className="toggle-switch-knob" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
