import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { api } from '../api';
import { RelayHubLogo } from './RelayHubLogo';

interface LoginGateProps {
  onUnlocked: () => void;
}

export function LoginGate({ onUnlocked }: LoginGateProps) {
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password.trim()) {
      setError('Masukkan password dashboard terlebih dahulu.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.login(password);
      setPassword('');
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke dashboard.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] px-4 py-10 text-[var(--fg-primary)]">
      <div className="surface-panel w-full max-w-sm p-6">
        <div className="flex items-center justify-between gap-3">
          <RelayHubLogo size={24} mode="autopilot" />
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[10px] text-[var(--fg-secondary)]">
            <Lock className="h-3 w-3" />
            TERKUNCI
          </span>
        </div>

        <h1 className="mt-5 text-lg font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
          Masuk ke RelayHub
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[var(--fg-secondary)]">
          Dashboard ini dilindungi oleh <code className="font-mono text-[var(--fg-primary)]">DASHBOARD_PASSWORD</code>.
          Masukkan password untuk melanjutkan.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label htmlFor="dashboard-password" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Password Dashboard
            </label>
            <input
              id="dashboard-password"
              type="password"
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan password..."
              className="field-input font-mono text-sm"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-[var(--signal-err)]">
              {error}
            </p>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full">
            {submitting ? 'Memverifikasi...' : 'Buka Dashboard'}
          </button>
        </form>
      </div>
    </div>
  );
}
