import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api';
import type { ThemeMode } from '../App';
import { playSfx } from '../utils/sfx';
import { RelayHubLogo } from './RelayHubLogo';
import { SpotlightCard } from './SpotlightCard';
import { ThemeIconSwap } from './ThemeIconSwap';

interface LoginGateProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onUnlocked: () => void;
}

export function LoginGate({ theme, onToggleTheme, onUnlocked }: LoginGateProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shakeTick, setShakeTick] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isNumericPin = password.length > 0 && /^\d+$/.test(password);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function handleKeyUp(e: KeyboardEvent<HTMLInputElement>) {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password.trim()) {
      playSfx('error');
      setError('Masukkan password atau PIN dashboard terlebih dahulu.');
      setShakeTick((t) => t + 1);
      inputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.login(password);
      playSfx('success');
      setUnlocked(true);
      setPassword('');
      window.setTimeout(() => {
        onUnlocked();
      }, 240);
    } catch (err) {
      playSfx('error');
      setError(err instanceof Error ? err.message : 'Password atau PIN tidak cocok.');
      setShakeTick((t) => t + 1);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="vault-canvas flex min-h-dvh flex-col justify-between px-4 py-6 text-[var(--fg-primary)] sm:px-8">
      {/* Minimal Top Rail */}
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <RelayHubLogo size={22} mode="autopilot" />
          <span className="hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)] sm:inline-block">
            v2.3
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="btn-secondary !min-h-8 !px-2.5 !text-xs"
          aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
        >
          <ThemeIconSwap theme={theme} className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{theme === 'dark' ? 'Terang' : 'Gelap'}</span>
        </button>
      </header>

      {/* Center Vault Card */}
      <main className="relative z-10 mx-auto flex w-full max-w-[400px] flex-1 items-center justify-center py-8">
        <div key={shakeTick} className={`w-full ${shakeTick > 0 ? 'vault-shake' : 'animate-modal'}`}>
          <SpotlightCard className="overflow-hidden shadow-2xl">
            {/* Vault Header Band */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <span
                  style={
                    unlocked
                      ? {
                          color: 'var(--signal-live)',
                          backgroundColor: 'var(--signal-live-bg)',
                          borderColor: 'var(--signal-live-border)',
                        }
                      : error
                        ? {
                            color: 'var(--signal-err)',
                            backgroundColor: 'var(--signal-err-bg)',
                            borderColor: 'var(--signal-err-border)',
                          }
                        : undefined
                  }
                  className="icon-morph flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]"
                >
                  {unlocked ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <Lock className="h-4 w-4" />
                  )}
                </span>
                <div>
                  <p className="font-mono text-[10px] font-medium uppercase tracking-[0.09em] text-[var(--fg-secondary)]">
                    Akses Panel
                  </p>
                  <h1 className="text-base font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
                    {unlocked ? 'Akses Dibuka' : 'Buka Kunci RelayHub'}
                  </h1>
                </div>
              </div>

              <span
                style={
                  unlocked
                    ? {
                        color: 'var(--signal-live)',
                        backgroundColor: 'var(--signal-live-bg)',
                        borderColor: 'var(--signal-live-border)',
                      }
                    : error
                      ? {
                          color: 'var(--signal-err)',
                          backgroundColor: 'var(--signal-err-bg)',
                          borderColor: 'var(--signal-err-border)',
                        }
                      : undefined
                }
                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-secondary)]"
              >
                {unlocked ? 'TERBUKA' : error ? 'DITOLAK' : 'TERKUNCI'}
              </span>
            </div>

            {/* Form Body */}
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-6">
              <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                Masukkan password atau PIN akses untuk mengelola sumber, saluran WhatsApp, dan antrean RelayHub.
              </p>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="dashboard-password"
                    className="text-xs font-medium text-[var(--fg-secondary)]"
                  >
                    Password / PIN Dashboard
                  </label>
                  {isNumericPin && (
                    <span className="font-mono text-[10px] text-[var(--fg-secondary)] tabular-nums">
                      PIN · {password.length} digit
                    </span>
                  )}
                </div>

                <div className="relative">
                  <input
                    ref={inputRef}
                    id="dashboard-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'login-gate-error' : undefined}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    onKeyUp={handleKeyUp}
                    placeholder="Masukkan password atau PIN..."
                    className={`field-input pr-11 font-mono text-sm ${
                      isNumericPin && !showPassword ? 'tracking-[0.28em]' : ''
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {capsLockOn && !isNumericPin && (
                  <p className="mt-1.5 font-mono text-[11px] text-[var(--signal-warn)]">
                    Caps Lock sedang aktif.
                  </p>
                )}
              </div>

              {error && (
                <div
                  id="login-gate-error"
                  role="alert"
                  style={{
                    borderColor: 'var(--signal-err-border)',
                    backgroundColor: 'var(--signal-err-bg)',
                    color: 'var(--signal-err)',
                  }}
                  className="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || unlocked}
                className="btn-primary group w-full"
              >
                <span>
                  {unlocked ? 'Membuka Dashboard...' : submitting ? 'Memverifikasi...' : 'Buka Dashboard'}
                </span>
                {!submitting && !unlocked && (
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                )}
              </button>
            </form>

            {/* Vault Security Metadata Footer */}
            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-6 py-3 font-mono text-[10px] text-[var(--fg-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3 w-3 text-[var(--signal-live)]" />
                scrypt · HttpOnly 7h
              </span>
              <span>Local SQLite</span>
            </div>
          </SpotlightCard>
        </div>
      </main>

      {/* Bottom Balance Spacer */}
      <footer className="relative z-10 mx-auto w-full max-w-5xl text-center font-mono text-[11px] text-[var(--fg-secondary)]">
        Webhook masuk &amp; health check tetap berjalan di latar belakang saat terkunci.
      </footer>
    </div>
  );
}
