import { memo, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RippleButton, RippleButtonRipples } from '@animate-ui/react/primitives/buttons/ripple';
import {
  ReducedMotionConfig,
  blur,
  scale,
  shift,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  Activity,
  BellRing,
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Moon,
  Palette,
  PlugZap,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Terminal,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  DiagnosticsResponse,
  WhatsAppAccountRecord,
  WhatsAppDriver,
  WhatsAppSessionStatus,
  XCookieHealth,
} from '../../../src/shared/types';
import { parseXCookieInput } from '../../../src/shared/x-cookie';
import { api, formatRelativeTime, getActiveWorkspaceId } from '../api';
import { PlatformIcon } from './PlatformIcon';
import { PrivacyValue } from './PrivacyValue';
import { RefreshButton } from './RefreshButton';
import { TabSkeleton } from './TabSkeleton';
import { ThemeIconSwap } from './ThemeIconSwap';
import { TrakteerSupportRow } from './trakteer-shared';
import { XDeleteTweetsModal } from './XDeleteTweetsModal';
import { WatermarkStudio } from './WatermarkStudio';
import { useFinePointer } from '../utils/useFinePointer';

interface SettingsTabProps {
  whatsappStatus: WhatsAppSessionStatus | null;
  waAccounts: WhatsAppAccountRecord[];
  theme: 'dark' | 'light';
  privacyHidden: boolean;
  autoPrivacy: boolean;
  density: 'comfortable' | 'compact';
  accent: 'emerald' | 'blue' | 'amber' | 'violet' | 'mono';
  authEnabled: boolean;
  authSource: 'env' | 'settings' | 'none';
  onAuthChanged: (next: { enabled: boolean; source: 'env' | 'settings' | 'none' }) => void;
  onLockNow: () => void;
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

const PROXY_PRESETS: Array<{ label: string; value: string; hint: string }> = [
  { label: 'Clash / Mihomo (:7890)', value: 'http://127.0.0.1:7890', hint: 'Proxy lokal Clash Verge / Mihomo' },
  { label: 'V2Ray / NekoBox (:10808)', value: 'socks5://127.0.0.1:10808', hint: 'SOCKS5 lokal V2RayN / NekoBox' },
  { label: 'WARP Proxy (:40000)', value: 'socks5://127.0.0.1:40000', hint: 'Cloudflare WARP mode proxy' },
  { label: 'SSH Tunnel (:1080)', value: 'socks5://127.0.0.1:1080', hint: 'Tunnel ssh -N -D 1080 user@vps' },
];

type SettingsSectionId = 'x' | 'delivery' | 'appearance' | 'system';

const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  desc: string;
}> = [
  { id: 'x', label: 'Koneksi X', desc: 'Cookie, Proxy & Pemilah' },
  { id: 'delivery', label: 'WhatsApp & Kirim', desc: 'Driver, Pool & Anti-Spam' },
  { id: 'appearance', label: 'Tampilan & Akses', desc: 'Password, Privasi & Tema' },
  { id: 'system', label: 'Sistem & Backup', desc: 'JSON, Diagnostik & CLI' },
];

const WA_DRIVERS: Array<{
  id: WhatsAppDriver;
  title: string;
  tag: string;
  desc: string;
  specs: string[];
  icon: typeof Cpu;
}> = [
  {
    id: 'baileys',
    title: 'Baileys Lokal',
    tag: 'Direkomendasikan · Bawaan',
    desc: 'Terhubung langsung dari Node.js via WebSocket lokal. Cukup scan QR sekali tanpa server tambahan.',
    specs: ['Multi-Akun', 'QR Instan', 'Tanpa Docker'],
    icon: Cpu,
  },
  {
    id: 'waha',
    title: 'WAHA HTTP Gateway',
    tag: 'Self-Hosted · REST API',
    desc: 'Sambungkan ke instance WAHA terpisah di Docker/VPS untuk isolasi sesi atau skala operasional besar.',
    specs: ['Docker / VPS', 'API Key', 'Session Terpisah'],
    icon: Server,
  },
];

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

export function SettingsTab({
  whatsappStatus,
  waAccounts,
  theme,
  privacyHidden,
  autoPrivacy,
  density,
  accent,
  authEnabled,
  authSource,
  onAuthChanged,
  onLockNow,
  onToggleTheme,
  onTogglePrivacy,
  onToggleAutoPrivacy,
  onChangeDensity,
  onChangeAccent,
  onOpenQr,
  onSaved,
  onNotify,
}: SettingsTabProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const hasFinePointer = useFinePointer();
  const { spring, transition } = useMotionTokens();
  const [[activeSection, sectionDir], setSectionState] = useState<[SettingsSectionId, number]>(['x', 0]);
  const [hoveredSection, setHoveredSection] = useState<SettingsSectionId | null>(null);
  const sectionTabRefs = useRef<Partial<Record<SettingsSectionId, HTMLButtonElement | null>>>({});
  const [form, setForm] = useState<AppSettings | null>(null);
  const [newWaLabel, setNewWaLabel] = useState('');
  const [addingWaAcc, setAddingWaAcc] = useState(false);
  const [busyWaId, setBusyWaId] = useState<string | null>(null);
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [xHealth, setXHealth] = useState<XCookieHealth | null>(null);
  const [xAvatarFailed, setXAvatarFailed] = useState(false);
  const [xCleanerModalOpen, setXCleanerModalOpen] = useState(false);
  const [rawCookiePaste, setRawCookiePaste] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingX, setSavingX] = useState(false);
  const [healingX, setHealingX] = useState(false);
  const [rateLimitSecLeft, setRateLimitSecLeft] = useState(0);
  const [savingProxy, setSavingProxy] = useState(false);
  const [testingX, setTestingX] = useState(false);
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [savingAuth, setSavingAuth] = useState(false);
  const [testingWaha, setTestingWaha] = useState(false);
  const [applyingDriver, setApplyingDriver] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [wipingWa, setWipingWa] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshDiagnostics = useCallback(async () => {
    setLoadingDiag(true);
    try {
      const [res, healthRes] = await Promise.all([
        api.getDiagnostics(),
        api.getXHealth().catch(() => null),
      ]);
      setDiag(res);
      if (healthRes?.health) setXHealth(healthRes.health);
    } catch {
      // Keep previous diagnostics snapshot
    } finally {
      setLoadingDiag(false);
    }
  }, []);

  useEffect(() => {
    void api.getSettings().then((res) => setForm(res.settings));
    void api.getXHealth().then((res) => {
      setXHealth(res.health);
      if (res.health.configured && !res.health.profile) {
        void api
          .getXHealth(true)
          .then((fresh) => {
            setXHealth(fresh.health);
            setXAvatarFailed(false);
          })
          .catch(() => {});
      }
    }).catch(() => {});
    void refreshDiagnostics();
  }, []);

  const parsedPaste = useMemo(() => parseXCookieInput(rawCookiePaste), [rawCookiePaste]);
  const hasPasteAuthToken = Boolean(
    parsedPaste.authToken || /^[a-f0-9]{32,64}$/i.test(rawCookiePaste.trim())
  );
  const hasSavedXCookie = Boolean(form?.xAuthToken.trim() && form?.xCt0.trim());
  const waConnected = whatsappStatus?.status === 'CONNECTED';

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

  const selectSection = useCallback((nextId: SettingsSectionId) => {
    setSectionState(([currId]) => {
      if (currId === nextId) return [currId, 0];
      const currIdx = SETTINGS_SECTIONS.findIndex((s) => s.id === currId);
      const nextIdx = SETTINGS_SECTIONS.findIndex((s) => s.id === nextId);
      return [nextId, nextIdx >= currIdx ? 1 : -1];
    });
  }, []);

  const handleSectionTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % SETTINGS_SECTIONS.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = SETTINGS_SECTIONS.length - 1;
      }
      if (nextIndex === null) return;
      event.preventDefault();
      const target = SETTINGS_SECTIONS[nextIndex];
      selectSection(target.id);
      sectionTabRefs.current[target.id]?.focus();
    },
    [selectSection]
  );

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
      if (form && form.xProxyUrl.trim()) {
        await api.updateSettings({ xProxyUrl: form.xProxyUrl.trim() });
      }
      const synced = await api.syncXCookie({
        raw,
        source: 'manual',
        verify: true,
      });
      setForm(synced.settings);
      setRawCookiePaste('');
      setXHealth(synced.health);
      setXAvatarFailed(false);
      const handle = synced.profile ? `@${synced.profile.userName}` : 'sesi X';
      const ct0Note = synced.ct0Bootstrapped ? ' (ct0 otomatis diambil dari x.com)' : '';
      onNotify(`Cookie X tersimpan & aktif untuk ${handle}${ct0Note}.`);
      onSaved();
      void refreshDiagnostics();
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
      setForm(synced.settings);
      setRawCookiePaste('');
      setXHealth(synced.health);
      setXAvatarFailed(false);
      const handle = synced.profile ? `@${synced.profile.userName}` : 'sesi X';
      const ct0Note = synced.ct0Bootstrapped ? ' (ct0 otomatis)' : '';
      onNotify(`1-Klik Clipboard berhasil: ${handle} terhubung${ct0Note}.`);
      onSaved();
      void refreshDiagnostics();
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
      setXHealth(res.health);
      setXAvatarFailed(false);
      const updated = await api.getSettings();
      setForm(updated.settings);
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
      void refreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setHealingX(false);
    }
  }

  async function handleSaveProxyOnly(overrideUrl?: string) {
    if (!form) return;
    const nextUrl = (overrideUrl !== undefined ? overrideUrl : form.xProxyUrl).trim();
    setSavingProxy(true);
    try {
      const updated = await api.updateSettings({ xProxyUrl: nextUrl });
      setForm(updated.settings);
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

  async function handleClearXCookie() {
    if (!window.confirm('Hapus cookie X dan kembali ke Guest Mode?')) return;
    setSavingX(true);
    try {
      const updated = await api.updateSettings({ xAuthToken: '', xCt0: '', xTwid: '' });
      setForm(updated.settings);
      if (updated.xHealth) setXHealth(updated.xHealth);
      setXAvatarFailed(false);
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
        xTwid: parsedPaste.twid || form.xTwid,
        xProxyUrl: form.xProxyUrl.trim(),
      });
      if (res.health) {
        setXHealth(res.health);
        setXAvatarFailed(false);
      }
      onNotify(`[${res.mode}] ${res.detail}`);
      onSaved();
      void refreshDiagnostics();
    } catch (err) {
      void api.getXHealth().then((r) => setXHealth(r.health)).catch(() => {});
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTestingX(false);
    }
  }

  async function handleApplyDriverNow() {
    if (!form) return;
    setApplyingDriver(true);
    try {
      const updated = await api.updateSettings({
        waDriver: form.waDriver,
        wahaBaseUrl: form.wahaBaseUrl.trim(),
        wahaApiKey: form.wahaApiKey,
        wahaSession: form.wahaSession.trim() || 'default',
      });
      setForm(updated.settings);
      onNotify(`Driver WhatsApp aktif diganti ke ${updated.settings.waDriver.toUpperCase()}.`);
      onSaved();
      void refreshDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setApplyingDriver(false);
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

  const handleCleanup = useCallback(async (includeFailed: boolean) => {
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
  }, [form, onNotify, onSaved, refreshDiagnostics]);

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
    return <TabSkeleton variant="settings" />;
  }

  const sectionVariants = {
    initial: (dir: number) =>
      prefersReducedMotion
        ? { opacity: 0, filter: blur.disclosure }
        : {
            opacity: 0,
            x: dir * shift.step,
            y: 4,
            scale: 0.992,
            filter: blur.panel,
          },
    animate: {
      opacity: 1,
      x: 0,
      y: 0,
      scale: 1,
      filter: 'blur(0px)',
      transition: transition.panelIn,
    },
    exit: (dir: number) =>
      prefersReducedMotion
        ? { opacity: 0, filter: blur.disclosure, transition: transition.panelOut }
        : {
            opacity: 0,
            x: dir * -shift.step,
            y: -2,
            scale: 0.992,
            filter: blur.panel,
            transition: transition.panelOut,
          },
  };

  return (
    <ReducedMotionConfig>
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Settings</h1>
        <p className="mt-1 text-sm text-[var(--fg-secondary)]">
          Atur koneksi X, driver &amp; pool WhatsApp, kontrol anti-spam, tampilan, serta backup sistem dalam kategori terpisah.
        </p>
      </div>

      {/* Liquid Glass Category Switcher with Water Ripple & Meniscus Indicator */}
      <div
        role="tablist"
        aria-label="Kategori pengaturan"
        onMouseLeave={() => setHoveredSection(null)}
        className="liquid-nav-track grid grid-cols-2 gap-1.5 p-1.5 sm:grid-cols-4"
      >
        {SETTINGS_SECTIONS.map((sec, idx) => {
          const active = activeSection === sec.id;
          const hovered = hasFinePointer && hoveredSection === sec.id && !active;
          const isLive =
            sec.id === 'x'
              ? hasSavedXCookie
              : sec.id === 'delivery'
                ? waConnected
                : sec.id === 'appearance'
                  ? authEnabled
                  : false;
          const showDot = sec.id === 'x' || sec.id === 'delivery' || (sec.id === 'appearance' && authEnabled);
          const dotColor = isLive ? 'var(--signal-live)' : 'var(--fg-secondary)';

          return (
            <div
              key={sec.id}
              className="relative"
              onMouseEnter={hasFinePointer ? () => setHoveredSection(sec.id) : undefined}
            >
              {hovered && (
                <motion.span
                  layoutId="settings-nav-hover"
                  transition={prefersReducedMotion ? transition.instant : spring.highlight}
                  aria-hidden="true"
                  className="liquid-pill-hover"
                />
              )}

              {active && (
                <>
                  <motion.span
                    layoutId="settings-section-pill"
                    transition={prefersReducedMotion ? transition.instant : spring.thumb}
                    aria-hidden="true"
                    className="liquid-pill-active"
                  />
                  <motion.span
                    layoutId="settings-meniscus"
                    transition={prefersReducedMotion ? transition.instant : spring.thumb}
                    aria-hidden="true"
                    className="liquid-meniscus"
                  />
                </>
              )}

              <RippleButton
                ref={(el) => {
                  sectionTabRefs.current[sec.id] = el;
                }}
                id={`settings-tab-${sec.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`settings-panel-${sec.id}`}
                tabIndex={active ? 0 : -1}
                tapScale={scale.choice}
                transition={spring.press}
                onClick={() => selectSection(sec.id)}
                onKeyDown={(e) => handleSectionTabKeyDown(e, idx)}
                className={`group relative z-10 flex min-h-[62px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                  active
                    ? 'text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <RippleButtonRipples scale={12} className="liquid-ripple-wave" />

                <motion.span
                  aria-hidden="true"
                  data-active={active ? 'true' : 'false'}
                  animate={{
                    transform: active && !prefersReducedMotion ? 'scale(1.06)' : 'scale(1)',
                  }}
                  transition={prefersReducedMotion ? transition.instant : spring.checkPop}
                  className="liquid-icon-well relative z-10 shrink-0"
                >
                  {sec.id === 'x' && <PlatformIcon platform="x" size={14} />}
                  {sec.id === 'delivery' && (
                    <Zap className="h-3.5 w-3.5" strokeWidth={active ? 2.1 : 1.75} />
                  )}
                  {sec.id === 'appearance' && (
                    <Palette className="h-3.5 w-3.5" strokeWidth={active ? 2.1 : 1.75} />
                  )}
                  {sec.id === 'system' && (
                    <Database className="h-3.5 w-3.5" strokeWidth={active ? 2.1 : 1.75} />
                  )}
                </motion.span>

                <span className="relative z-10 min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-[13px] font-semibold tracking-[-0.01em]">
                      {sec.label}
                    </span>
                    {showDot && (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: dotColor,
                          boxShadow: isLive
                            ? '0 0 8px color-mix(in srgb, var(--signal-live) 75%, transparent)'
                            : undefined,
                        }}
                      />
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] leading-tight text-[var(--fg-secondary)]">
                    {sec.desc}
                  </span>
                </span>
              </RippleButton>
            </div>
          );
        })}
      </div>

      {/* Direction-Aware Fluid Water-Wave Settings Panel */}
      <div className="relative overflow-x-clip">
        <AnimatePresence mode="popLayout" initial={false} custom={sectionDir}>
          {activeSection === 'x' && (
            <motion.div
              key="settings-sec-x"
              id="settings-panel-x"
              aria-labelledby="settings-tab-x"
              role="tabpanel"
              custom={sectionDir}
              variants={sectionVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="space-y-4"
            >
      {/* Section 1: 1-Paste X Cookie & Optional Proxy */}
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
                onChange={(e) => setForm({ ...form, xProxyUrl: e.target.value })}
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
                    onClick={() => setForm({ ...form, xProxyUrl: preset.value })}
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
                onClick={() => setXCleanerModalOpen(true)}
                className="btn-danger !min-h-9 shrink-0 !px-3.5 !text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Buka Pemilah Tweet X
              </button>
            </div>
          </div>
        )}

      </section>
            </motion.div>
          )}

          {activeSection === 'delivery' && (
            <motion.div
              key="settings-sec-delivery"
              id="settings-panel-delivery"
              aria-labelledby="settings-tab-delivery"
              role="tabpanel"
              custom={sectionDir}
              variants={sectionVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="space-y-6"
            >
      {/* Section 2: WhatsApp, Anti-Spam, Retry & Alert Webhook */}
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
                    onClick={() => setForm({ ...form, waDriver: drv.id })}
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
                          onChange={(e) => setForm({ ...form, wahaSession: e.target.value })}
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
                    onChange={(e) => setForm({ ...form, minSendDelayMs: Number(e.target.value) })}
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
                    onChange={(e) => setForm({ ...form, maxSendJitterMs: Number(e.target.value) })}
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
                    onChange={(e) => setForm({ ...form, maxDeliveryAttempts: Number(e.target.value) })}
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
                    onChange={(e) => setForm({ ...form, defaultPollIntervalSec: Number(e.target.value) })}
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
                    onChange={(e) => setForm({ ...form, retentionDays: Number(e.target.value) })}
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
                      onChange={(e) => setForm({ ...form, dedupWindowHours: Number(e.target.value) })}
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
                  onClick={() => setForm({ ...form, dedupEnabled: !form.dedupEnabled })}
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
            </motion.div>
          )}

          {activeSection === 'appearance' && (
            <motion.div
              key="settings-sec-appearance"
              id="settings-panel-appearance"
              aria-labelledby="settings-tab-appearance"
              role="tabpanel"
              custom={sectionDir}
              variants={sectionVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="space-y-4"
            >
      {/* Section 3: Tampilan, Privasi & Keamanan Akses */}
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
          </div>
        </div>
      </section>
            </motion.div>
          )}

          {activeSection === 'system' && (
            <motion.div
              key="settings-sec-system"
              id="settings-panel-system"
              aria-labelledby="settings-tab-system"
              role="tabpanel"
              custom={sectionDir}
              variants={sectionVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="space-y-8"
            >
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
        onRefresh={refreshDiagnostics}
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
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Mounted outside tab AnimatePresence so modal state is never interrupted */}
      <XDeleteTweetsModal
        open={xCleanerModalOpen}
        onClose={() => setXCleanerModalOpen(false)}
        onNotify={onNotify}
      />
    </div>
    </ReducedMotionConfig>
  );
}
