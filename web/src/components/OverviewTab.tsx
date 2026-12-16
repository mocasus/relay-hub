import { useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ReducedMotionConfig,
  blur,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Clock,
  Cpu,
  Eye,
  EyeOff,
  GitBranch,
  ListChecks,
  LogOut,
  PauseCircle,
  PlayCircle,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  DeliveryStatus,
  DestinationRecord,
  OverviewResponse,
  RelayMode,
  RouteRecord,
  SourceRecord,
  WhatsAppChannelInfo,
  WhatsAppDriver,
} from '../../../src/shared/types';
import { parseXCookieInput } from '../../../src/shared/x-cookie';
import { api, formatRelativeTime, formatTime } from '../api';
import { AnimatedNumber } from './AnimatedNumber';
import { AnimeTitle } from './AnimeTitle';
import { Drawer } from './Drawer';
import { PlatformIcon } from './PlatformIcon';
import { PrivacyValue } from './PrivacyValue';
import { RefreshButton } from './RefreshButton';
import { SpotlightCard } from './SpotlightCard';
import { TabSkeleton } from './TabSkeleton';

interface OverviewTabProps {
  overview: OverviewResponse | null;
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  routes: RouteRecord[];
  loading: boolean;
  relayMode: RelayMode;
  privacyHidden: boolean;
  onTogglePrivacy: () => void;
  onRefresh: () => Promise<void> | void;
  onOpenQr: () => void;
  onNavigate: (tab: 'sources' | 'destinations' | 'routes' | 'queue' | 'settings') => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const RELAY_MODES: Array<{
  key: RelayMode;
  label: string;
  desc: string;
  icon: typeof PlayCircle;
}> = [
  {
    key: 'autopilot',
    label: 'Autopilot',
    desc: 'Post baru otomatis terbit ke saluran sesuai filter & jeda anti-spam.',
    icon: PlayCircle,
  },
  {
    key: 'review',
    label: 'Kurasi (Draft)',
    desc: 'Semua post masuk ke antrean Draft dulu untuk kamu cek/edit sebelum tayang.',
    icon: ShieldCheck,
  },
  {
    key: 'paused',
    label: 'Standby (Jeda)',
    desc: 'Hentikan sementara polling otomatis & pengiriman tanpa mematikan route.',
    icon: PauseCircle,
  },
];

const QUICK_TEMPLATES: Array<{ id: string; label: string; value: string }> = [
  { id: 'standard', label: 'Ringkas + Link', value: '{{text}}\n\nSumber: {{url}}' },
  { id: 'clean', label: 'Teks Bersih', value: '{{text}}' },
  { id: 'author', label: 'Dengan Akun', value: '@{{authorHandle}}\n\n{{text}}\n\n{{url}}' },
];

export function StatusBadge({ status }: { status: DeliveryStatus }) {
  const isLive = status === 'DELIVERED';
  const isErr = status === 'FAILED';
  const isDraft = status === 'DRAFT';
  return (
    <span
      style={
        isLive
          ? {
              color: 'var(--signal-live)',
              backgroundColor: 'var(--signal-live-bg)',
              borderColor: 'var(--signal-live-border)',
            }
          : isErr
            ? {
                color: 'var(--signal-err)',
                backgroundColor: 'var(--signal-err-bg)',
                borderColor: 'var(--signal-err-border)',
              }
            : isDraft
              ? {
                  color: 'var(--signal-warn)',
                  backgroundColor: 'var(--signal-warn-bg)',
                  borderColor: 'var(--signal-warn-border)',
                }
              : undefined
      }
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
        !isLive && !isErr && !isDraft
          ? 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
          : ''
      }`}
    >
      {status}
    </span>
  );
}

export function OverviewTab({
  overview,
  sources,
  destinations,
  routes,
  loading,
  relayMode,
  privacyHidden,
  onTogglePrivacy,
  onRefresh,
  onOpenQr,
  onNavigate,
  onNotify,
}: OverviewTabProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const [busyAction, setBusyAction] = useState(false);
  const [setupExpanded, setSetupExpanded] = useState<boolean | null>(null);
  const [cookieDrawerOpen, setCookieDrawerOpen] = useState(false);
  const [rawCookiePaste, setRawCookiePaste] = useState('');
  const [savingCookie, setSavingCookie] = useState(false);

  // One-click quick pipeline drawer state
  const [quickDrawerOpen, setQuickDrawerOpen] = useState(false);
  const [quickHandles, setQuickHandles] = useState('');
  const [quickDestId, setQuickDestId] = useState('');
  const [quickChannelChoice, setQuickChannelChoice] = useState('');
  const [quickChannels, setQuickChannels] = useState<WhatsAppChannelInfo[]>([]);
  const [scanningQuickWa, setScanningQuickWa] = useState(false);
  const [quickTemplate, setQuickTemplate] = useState(QUICK_TEMPLATES[0].value);
  const [quickAutoPublish, setQuickAutoPublish] = useState(true);
  const [runningQuickSetup, setRunningQuickSetup] = useState(false);

  const parsedCookie = useMemo(() => parseXCookieInput(rawCookiePaste), [rawCookiePaste]);
  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const destMap = useMemo(() => new Map(destinations.map((d) => [d.id, d])), [destinations]);

  if (!overview) {
    if (loading) return <TabSkeleton variant="overview" />;
    return (
      <div className="py-20 text-center text-sm text-[var(--fg-secondary)]">
        Belum ada data.
      </div>
    );
  }

  const wa = overview.whatsapp;
  const isConnected = wa.status === 'CONNECTED';
  const xConfigured = overview.xAuth.configured;
  const pipelineReady = sources.length > 0 && destinations.length > 0 && routes.length > 0;
  const completedSteps = Number(isConnected) + Number(xConfigured) + Number(pipelineReady);
  const allReady = completedSteps === 3;
  const showSetupBody = setupExpanded ?? !allReady;

  const activeModeInfo = RELAY_MODES.find((m) => m.key === relayMode) ?? RELAY_MODES[0];

  async function handleSwitchDriver(driver: WhatsAppDriver) {
    if (driver === wa.driver) return;
    setBusyAction(true);
    try {
      await api.switchWhatsAppDriver(driver);
      onNotify(`Driver WhatsApp diganti ke ${driver.toUpperCase()}.`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDisconnect(wipeAuth: boolean) {
    const promptText = wipeAuth
      ? 'Hapus sesi WhatsApp dan scan QR ulang? Setelah tersambung kembali, identitas perangkat menjadi "Relayhub mocasus".'
      : 'Putuskan sementara koneksi WhatsApp?';
    if (!window.confirm(promptText)) return;
    setBusyAction(true);
    try {
      await api.disconnectWhatsApp(wipeAuth);
      onNotify(wipeAuth ? 'Sesi dihapus. Silakan scan QR ulang.' : 'WhatsApp diputus.');
      await onRefresh();
      if (wipeAuth) onOpenQr();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleQuickSaveCookie(e: FormEvent) {
    e.preventDefault();
    const raw = rawCookiePaste.trim();
    if (!parsedCookie.authToken && !/^[a-f0-9]{32,64}$/i.test(raw)) {
      onNotify('Belum terdeteksi auth_token. Tempel Export JSON Cookie-Editor, Copy as cURL, atau auth_token.', true);
      return;
    }
    setSavingCookie(true);
    try {
      const res = await api.syncXCookie({
        raw,
        source: 'manual',
        verify: true,
      });
      setRawCookiePaste('');
      setCookieDrawerOpen(false);
      const handle = res.profile ? `@${res.profile.userName}` : 'sesi aktif';
      const note = res.ct0Bootstrapped ? ' (ct0 diambil otomatis)' : '';
      onNotify(`Cookie X tersimpan & aktif (${handle})${note}.`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingCookie(false);
    }
  }

  async function handleQuickClipboardCookie() {
    if (!navigator.clipboard?.readText) {
      onNotify('Browser tidak mendukung baca clipboard langsung. Tempel manual ke kotak di bawah.', true);
      return;
    }
    setSavingCookie(true);
    try {
      const clipText = (await navigator.clipboard.readText()).trim();
      if (!clipText) {
        onNotify('Clipboard kosong. Salin cookie dari x.com dulu lalu klik lagi.', true);
        return;
      }
      const res = await api.syncXCookie({
        raw: clipText,
        source: 'clipboard',
        verify: true,
      });
      setRawCookiePaste('');
      setCookieDrawerOpen(false);
      const handle = res.profile ? `@${res.profile.userName}` : 'sesi aktif';
      const note = res.ct0Bootstrapped ? ' (ct0 otomatis)' : '';
      onNotify(`Cookie X tersinkron dari clipboard (${handle})${note}.`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingCookie(false);
    }
  }

  async function openQuickPipelineDrawer() {
    setQuickDrawerOpen(true);
    if (destinations.length > 0 && !quickDestId) {
      setQuickDestId(destinations[0].id);
    }
    if (isConnected) {
      setScanningQuickWa(true);
      try {
        const res = await api.listWhatsAppChannels();
        setQuickChannels(res.channels);
        if (destinations.length === 0 && res.channels.length > 0) {
          setQuickChannelChoice(res.channels[0].id);
        }
      } catch {
        // User can still choose saved destinations
      } finally {
        setScanningQuickWa(false);
      }
    }
  }

  async function handleOneClickImportChannels() {
    if (!isConnected) {
      onOpenQr();
      return;
    }
    setBusyAction(true);
    try {
      const { channels } = await api.listWhatsAppChannels();
      if (channels.length === 0) {
        onNotify('Belum ditemukan saluran Owner/Admin otomatis. Tambahkan manual lewat tab Destinations.', true);
        return;
      }
      const existingJids = new Set(
        destinations
          .filter((d) => d.type === 'whatsapp-channel')
          .map((d) => String((d.config as { channelJid?: string }).channelJid ?? '').trim())
      );
      let added = 0;
      for (const ch of channels) {
        if (existingJids.has(ch.id)) continue;
        await api.createDestination({
          type: 'whatsapp-channel',
          name: ch.name,
          config: { channelJid: ch.id, channelName: ch.name },
        });
        added += 1;
      }
      if (added === 0) {
        onNotify(`Semua ${channels.length} saluran WA kamu sudah tersimpan.`);
      } else {
        onNotify(`${added} Saluran WhatsApp otomatis diimpor ke Destinations.`);
      }
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRunQuickPipeline(e: FormEvent) {
    e.preventDefault();
    const handles = Array.from(
      new Set(
        quickHandles
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    if (handles.length === 0) {
      onNotify('Masukkan minimal 1 username akun X (misal @kulinersemarang).', true);
      return;
    }

    setRunningQuickSetup(true);
    try {
      let targetDestId = quickDestId;
      if (!targetDestId && quickChannelChoice) {
        const picked = quickChannels.find((c) => c.id === quickChannelChoice);
        const createdDest = await api.createDestination({
          type: 'whatsapp-channel',
          name: picked?.name || 'Saluran WA',
          config: { channelJid: quickChannelChoice, channelName: picked?.name },
        });
        targetDestId = createdDest.destination.id;
      }

      if (!targetDestId) {
        onNotify('Pilih Saluran WhatsApp tujuan terlebih dahulu.', true);
        return;
      }

      const bulk = await api.bulkCreateSources({
        usernames: handles,
        pollIntervalSec: 90,
        destinationId: targetDestId,
        autoPublish: quickAutoPublish,
      });

      if (quickTemplate !== QUICK_TEMPLATES[0].value && bulk.created.length > 0) {
        const latestRoutes = await api.listRoutes();
        const createdIds = new Set(bulk.created.map((s) => s.id));
        const matchingRoutes = latestRoutes.routes.filter(
          (r) => createdIds.has(r.sourceId) && r.destinationId === targetDestId
        );
        for (const r of matchingRoutes) {
          await api.updateRoute(r.id, { template: quickTemplate });
        }
      }

      setQuickHandles('');
      setQuickDrawerOpen(false);
      onNotify(
        `Setup 1-Klik selesai: ${bulk.created.length} sumber X & ${bulk.routesCreated} route langsung aktif.`
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRunningQuickSetup(false);
    }
  }

  const pipelineRunnerColor =
    relayMode === 'autopilot'
      ? 'var(--signal-live)'
      : relayMode === 'review'
        ? 'var(--signal-warn)'
        : 'transparent';

  return (
    <ReducedMotionConfig>
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <AnimeTitle
              text="Overview"
              className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]"
            />
            <span
              style={
                relayMode === 'autopilot'
                  ? {
                      color: 'var(--signal-live)',
                      backgroundColor: 'var(--signal-live-bg)',
                      borderColor: 'var(--signal-live-border)',
                    }
                  : relayMode === 'review'
                    ? {
                        color: 'var(--signal-warn)',
                        backgroundColor: 'var(--signal-warn-bg)',
                        borderColor: 'var(--signal-warn-border)',
                      }
                    : undefined
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                relayMode === 'paused'
                  ? 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]'
                  : ''
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${relayMode === 'autopilot' ? 'live-dot' : ''}`}
                style={{
                  backgroundColor:
                    relayMode === 'autopilot'
                      ? 'var(--signal-live)'
                      : relayMode === 'review'
                        ? 'var(--signal-warn)'
                        : 'var(--fg-secondary)',
                }}
              />
              {activeModeInfo.label}
            </span>
          </div>
          <p className="mt-1.5 max-w-[64ch] text-sm text-[var(--fg-secondary)]">
            {activeModeInfo.desc}
          </p>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:items-center">
          <RefreshButton
            onClick={onRefresh}
            loading={loading}
            label="Segarkan"
            doneLabel="Tersinkron"
            className="btn-secondary whitespace-nowrap"
          />
          <motion.button
            type="button"
            whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
            transition={spring.press}
            onClick={() => void openQuickPipelineDrawer()}
            className="btn-primary whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            Setup 1-Klik
          </motion.button>
        </div>
      </div>

      {/* Structured KPI Metrics Strip with Cursor Specular Spotlight & Rolling Numbers */}
      <SpotlightCard
        asSection
        aria-label="Metrik pengiriman"
        className="grid grid-cols-2 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-4 sm:divide-x"
      >
        <motion.button
          type="button"
          whileTap={prefersReducedMotion ? undefined : { scale: scale.choice }}
          transition={spring.press}
          onClick={() => onNavigate('queue')}
          className="kpi-cell group relative px-5 py-5 text-left transition-colors hover:bg-[var(--bg-hover)]"
        >
          <span className="flex items-center justify-between text-xs text-[var(--fg-secondary)]">
            <span className="inline-flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]">
                <Send className="h-3 w-3" />
              </span>
              <span className="font-medium">Terkirim 24j</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-[transform,opacity] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
          </span>
          <span className="mt-3 block font-mono text-[2.1rem] leading-none font-semibold tracking-[-0.03em] tabular-nums text-[var(--fg-primary)]">
            <AnimatedNumber value={overview.counts.delivered24h} />
          </span>
          <span className="mt-2 block text-[11px] text-[var(--fg-secondary)]">
            pengiriman berhasil
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={prefersReducedMotion ? undefined : { scale: scale.choice }}
          transition={spring.press}
          onClick={() => onNavigate('sources')}
          className="kpi-cell group relative border-l border-[var(--border-hairline)] px-5 py-5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:border-l-0"
        >
          <span className="flex items-center justify-between text-xs text-[var(--fg-secondary)]">
            <span className="inline-flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                <Radio className="h-3 w-3" />
              </span>
              <span className="font-medium">Sources aktif</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-[transform,opacity] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
          </span>
          <span className="mt-3 block font-mono text-[2.1rem] leading-none font-semibold tracking-[-0.03em] tabular-nums text-[var(--fg-primary)]">
            <AnimatedNumber value={overview.counts.activeSources} />
            <span className="text-base font-normal text-[var(--fg-secondary)]">
              /{overview.counts.sources}
            </span>
          </span>
          <span className="mt-2 block text-[11px] text-[var(--fg-secondary)]">
            akun dipantau otomatis
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={prefersReducedMotion ? undefined : { scale: scale.choice }}
          transition={spring.press}
          onClick={() => onNavigate('routes')}
          className="kpi-cell group relative border-t border-[var(--border-hairline)] px-5 py-5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:border-t-0"
        >
          <span className="flex items-center justify-between text-xs text-[var(--fg-secondary)]">
            <span className="inline-flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                <GitBranch className="h-3 w-3" />
              </span>
              <span className="font-medium">Routes aktif</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-[transform,opacity] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
          </span>
          <span className="mt-3 block font-mono text-[2.1rem] leading-none font-semibold tracking-[-0.03em] tabular-nums text-[var(--fg-primary)]">
            <AnimatedNumber value={overview.counts.routes} />
          </span>
          <span className="mt-2 block text-[11px] text-[var(--fg-secondary)]">
            jalur distribusi tersambung
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={prefersReducedMotion ? undefined : { scale: scale.choice }}
          transition={spring.press}
          onClick={() => onNavigate('queue')}
          className="kpi-cell group relative border-t border-l border-[var(--border-hairline)] px-5 py-5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:border-t-0 sm:border-l-0"
        >
          <span className="flex items-center justify-between text-xs text-[var(--fg-secondary)]">
            <span className="inline-flex items-center gap-2">
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-md border ${
                  overview.counts.failed > 0
                    ? 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]'
                }`}
              >
                <ListChecks className="h-3 w-3" />
              </span>
              <span className="font-medium">Antrean / Gagal</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-[transform,opacity] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
          </span>
          <span className="mt-3 block font-mono text-[2.1rem] leading-none font-semibold tracking-[-0.03em] tabular-nums text-[var(--fg-primary)]">
            <AnimatedNumber value={overview.counts.pending + overview.counts.drafts} />
            <span className="mx-1.5 text-base font-normal text-[var(--fg-secondary)]">/</span>
            <span
              className={
                overview.counts.failed > 0
                  ? 'text-[var(--signal-err)]'
                  : 'text-[var(--fg-secondary)]'
              }
            >
              <AnimatedNumber value={overview.counts.failed} />
            </span>
          </span>
          <span className="mt-2 block text-[11px] text-[var(--fg-secondary)]">
            {overview.counts.failed > 0 ? 'perlu dicek di antrean' : 'antrean berjalan bersih'}
          </span>
        </motion.button>
      </SpotlightCard>

      {/* One-Click Settings / Persiapan Cepat */}
      <section aria-label="Persiapan cepat satu klik">
        <div className="surface-panel overflow-hidden">
          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-sm font-medium text-[var(--fg-primary)]">Persiapan 1-Klik</h2>
                <span
                  style={
                    allReady
                      ? {
                          color: 'var(--signal-live)',
                          backgroundColor: 'var(--signal-live-bg)',
                          borderColor: 'var(--signal-live-border)',
                        }
                      : undefined
                  }
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums ${
                    !allReady
                      ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                      : ''
                  }`}
                >
                  {completedSteps}/3 siap
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                {allReady
                  ? 'WhatsApp, Cookie X, dan Route sudah siap. Kamu bisa tambah jalur baru kapan saja dalam 1 klik.'
                  : 'Ikuti 3 langkah ringkas di bawah — semua bisa langsung diatur dari sini tanpa bolak-balik menu.'}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="hidden w-24 overflow-hidden rounded-full bg-[var(--bg-elevated)] sm:block">
                <motion.div
                  initial={false}
                  animate={{ scaleX: completedSteps / 3 }}
                  transition={prefersReducedMotion ? transition.instant : spring.progress}
                  style={{
                    backgroundColor: allReady ? 'var(--signal-live)' : 'var(--fg-primary)',
                  }}
                  className="h-1.5 origin-left"
                />
              </div>
              <button
                type="button"
                onClick={() => setSetupExpanded(!showSetupBody)}
                aria-expanded={showSetupBody}
                className="btn-ghost !min-h-8 !px-2.5 !text-xs"
              >
                <span>{showSetupBody ? 'Ringkas' : 'Buka Checklist'}</span>
                <motion.span
                  animate={{ rotate: showSetupBody ? 180 : 0 }}
                  transition={prefersReducedMotion ? transition.instant : spring.selection}
                  className="inline-flex"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </motion.span>
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {showSetupBody && (
              <motion.div
                key="setup-checklist-body"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { height: 0, opacity: 0, filter: blur.disclosure }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { height: 'auto', opacity: 1, filter: 'blur(0px)' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { height: 0, opacity: 0, filter: blur.disclosure }
                }
                transition={prefersReducedMotion ? transition.fade : transition.disclosure}
                className="overflow-hidden"
              >
                <div className="grid divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] md:grid-cols-3 md:divide-x md:divide-y-0">
                  {/* Step 1: WhatsApp */}
                  <div className="flex flex-col justify-between gap-3 p-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--fg-primary)]">
                          <span className="font-mono text-[11px] text-[var(--fg-secondary)]">01</span>
                          <PlatformIcon platform="whatsapp-channel" size={14} branded />
                          WhatsApp
                        </span>
                        {isConnected ? (
                          <CheckCircle2 className="h-4 w-4 text-[var(--signal-live)]" />
                        ) : (
                          <span className="font-mono text-[10px] text-[var(--fg-secondary)]">Belum</span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                        {isConnected
                          ? 'WhatsApp terhubung. Kamu bisa impor semua saluran Owner/Admin sekaligus.'
                          : 'Scan QR dari HP agar RelayHub bisa mengirim ke Saluran WhatsApp kamu.'}
                      </p>
                    </div>

                    {!isConnected ? (
                      <button type="button" onClick={onOpenQr} className="btn-primary !min-h-8 w-full !text-xs">
                        <QrCode className="h-3.5 w-3.5" />
                        Hubungkan via QR
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleOneClickImportChannels()}
                        className="btn-secondary !min-h-8 w-full !text-xs"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${busyAction ? 'spin-refresh' : ''}`} />
                        Auto-Impor Saluran WA
                      </button>
                    )}
                  </div>

                  {/* Step 2: Cookie X */}
                  <div className="flex flex-col justify-between gap-3 p-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--fg-primary)]">
                          <span className="font-mono text-[11px] text-[var(--fg-secondary)]">02</span>
                          <PlatformIcon platform="x" size={13} />
                          Cookie X
                        </span>
                        {xConfigured ? (
                          <CheckCircle2 className="h-4 w-4 text-[var(--signal-live)]" />
                        ) : (
                          <span className="font-mono text-[10px] text-[var(--fg-secondary)]">Guest</span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                        {xConfigured
                          ? 'Sesi Cookie X aktif. Timeline, foto, dan video MP4 siap diambil stabil.'
                          : 'Tempel Export JSON Cookie-Editor atau Copy as cURL sekali saja agar stabil.'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setCookieDrawerOpen(true)}
                      className={`!min-h-8 w-full !text-xs ${xConfigured ? 'btn-secondary' : 'btn-primary'}`}
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      {xConfigured ? 'Ganti Cookie X' : 'Tempel Cookie X (1-Klik)'}
                    </button>
                  </div>

                  {/* Step 3: Pipeline */}
                  <div className="flex flex-col justify-between gap-3 p-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--fg-primary)]">
                          <span className="font-mono text-[11px] text-[var(--fg-secondary)]">03</span>
                          Jalur Auto-Post
                        </span>
                        {pipelineReady ? (
                          <CheckCircle2 className="h-4 w-4 text-[var(--signal-live)]" />
                        ) : (
                          <span className="font-mono text-[10px] text-[var(--fg-secondary)]">Perlu</span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                        {pipelineReady
                          ? `${routes.length} route aktif menghubungkan ${sources.length} sumber ke ${destinations.length} tujuan.`
                          : 'Isi username X + pilih Saluran WA — otomatis buat Source, Tujuan, dan Route sekaligus.'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void openQuickPipelineDrawer()}
                      className={`!min-h-8 w-full !text-xs ${pipelineReady ? 'btn-secondary' : 'btn-primary'}`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {pipelineReady ? 'Tambah Jalur Cepat' : 'Buat Jalur 1-Klik'}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* Unified Pipeline Strip with Live Flow Signal */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-medium text-[var(--fg-primary)]">Alur Relay</h2>
            <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
              {relayMode === 'autopilot'
                ? 'Live Autopilot'
                : relayMode === 'review'
                  ? 'Mode Kurasi'
                  : 'Standby'}
            </span>
          </div>

          <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
            Sources → Routes → Destinations
          </span>
        </div>

        <SpotlightCard className="overflow-hidden">
          <div className="pipeline-beam" aria-hidden="true">
            {relayMode !== 'paused' && (
              <div
                className="pipeline-beam-runner"
                style={{
                  background: `linear-gradient(90deg, transparent, ${pipelineRunnerColor}, transparent)`,
                }}
              />
            )}
          </div>

          <div className="grid divide-y divide-[var(--border-hairline)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="flex flex-col p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)]">
                  <span>Sources</span>
                  <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-primary)]">
                    {sources.length}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('sources')}
                  className="inline-flex items-center gap-1 text-xs text-[var(--fg-primary)] hover:underline"
                >
                  Kelola
                  <ArrowUpRight className="h-3 w-3 text-[var(--fg-secondary)]" />
                </button>
              </div>
              {sources.length === 0 ? (
                <p className="mt-4 text-xs text-[var(--fg-secondary)]">
                  Belum ada sumber (X, YouTube, Telegram, Bluesky, RSS, Webhook).
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-[var(--border-hairline)]">
                  {sources.slice(0, 4).map((s) => (
                    <li
                      key={s.id}
                      className="-mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <PlatformIcon
                          platform={s.type}
                          size={13}
                          branded={s.type !== 'x'}
                        />
                        <span className="truncate font-medium text-[var(--fg-primary)]">{s.name}</span>
                      </span>
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          s.lastError
                            ? 'bg-[var(--signal-err)]'
                            : s.enabled
                              ? 'bg-[var(--signal-live)]'
                              : 'bg-[var(--fg-secondary)]'
                        }`}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-col p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)]">
                  <span>Routes</span>
                  <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-primary)]">
                    {routes.length}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('routes')}
                  className="inline-flex items-center gap-1 text-xs text-[var(--fg-primary)] hover:underline"
                >
                  Kelola
                  <ArrowUpRight className="h-3 w-3 text-[var(--fg-secondary)]" />
                </button>
              </div>
              {routes.length === 0 ? (
                <p className="mt-4 text-xs text-[var(--fg-secondary)]">Belum ada jalur terhubung.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[var(--border-hairline)]">
                  {routes.slice(0, 4).map((r) => (
                    <li
                      key={r.id}
                      className="-mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-2 font-mono text-[11px] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span className="truncate">
                        {sourceMap.get(r.sourceId)?.name ?? 'Source'} →{' '}
                        {destMap.get(r.destinationId)?.name ?? 'Dest'}
                      </span>
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          r.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                        }`}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-col p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)]">
                  <span>Destinations</span>
                  <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-primary)]">
                    {destinations.length}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('destinations')}
                  className="inline-flex items-center gap-1 text-xs text-[var(--fg-primary)] hover:underline"
                >
                  Kelola
                  <ArrowUpRight className="h-3 w-3 text-[var(--fg-secondary)]" />
                </button>
              </div>
              {destinations.length === 0 ? (
                <p className="mt-4 text-xs text-[var(--fg-secondary)]">Belum ada Saluran WA tujuan.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[var(--border-hairline)]">
                  {destinations.slice(0, 4).map((d) => (
                    <li
                      key={d.id}
                      className="-mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <PlatformIcon platform={d.type} size={13} branded />
                        <span className="truncate font-medium text-[var(--fg-primary)]">{d.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--fg-secondary)]">
                        {d.type === 'whatsapp-channel'
                          ? 'WA'
                          : d.type === 'whatsapp-group'
                            ? 'GRUP'
                            : d.type === 'telegram'
                              ? 'TG'
                              : d.type === 'webhook-out'
                                ? 'WH'
                                : 'DC'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </SpotlightCard>
      </section>

      {/* Connections — Spacious 2-Card Architecture with Dedicated Driver Switcher */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium text-[var(--fg-primary)]">Koneksi &amp; Driver Aktif</h2>
          </div>
          <button
            type="button"
            onClick={onTogglePrivacy}
            aria-pressed={privacyHidden}
            className="btn-ghost !min-h-7 !px-2.5 !text-xs"
          >
            {privacyHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{privacyHidden ? 'Info sensitif diblur (klik teks untuk intip)' : 'Sembunyikan info sensitif'}</span>
          </button>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {/* WhatsApp Connection & Driver Card */}
          <div className="surface-panel flex flex-col justify-between gap-4 p-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                    <PlatformIcon platform="whatsapp-channel" size={18} branded />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--fg-primary)]">WhatsApp</span>
                      <span
                        style={
                          isConnected
                            ? {
                                color: 'var(--signal-live)',
                                backgroundColor: 'var(--signal-live-bg)',
                                borderColor: 'var(--signal-live-border)',
                              }
                            : wa.status === 'ERROR'
                              ? {
                                  color: 'var(--signal-err)',
                                  backgroundColor: 'var(--signal-err-bg)',
                                  borderColor: 'var(--signal-err-border)',
                                }
                              : undefined
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                          !isConnected && wa.status !== 'ERROR'
                            ? 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                            : ''
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isConnected
                              ? 'live-dot bg-[var(--signal-live)]'
                              : wa.status === 'ERROR'
                                ? 'bg-[var(--signal-err)]'
                                : 'bg-[var(--fg-secondary)]'
                          }`}
                        />
                        {isConnected ? 'Terhubung' : wa.status}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-[var(--fg-secondary)]">
                      {isConnected && wa.phone ? (
                        <PrivacyValue
                          value={`+${wa.phone}`}
                          hidden={privacyHidden}
                          label="nomor WhatsApp"
                        />
                      ) : (
                        wa.detail || 'Siap mengirim ke Saluran & Grup WA.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {!isConnected ? (
                    <motion.button
                      type="button"
                      whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                      transition={spring.press}
                      onClick={onOpenQr}
                      className="btn-primary !min-h-8 !px-3 !text-xs"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Scan QR
                    </motion.button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleDisconnect(true)}
                        className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                      >
                        Tautkan Ulang
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleDisconnect(false)}
                        className="btn-danger !min-h-8 !px-2"
                        aria-label="Putuskan WhatsApp"
                        title="Putuskan sesi WhatsApp"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {isConnected && wa.detail && (
                <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                  <PrivacyValue
                    value={wa.detail}
                    hidden={privacyHidden}
                    label="detail sesi WhatsApp"
                  />
                </p>
              )}
            </div>

            {/* Dedicated Driver Selector Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-hairline)] pt-3">
              <div className="min-w-0">
                <span className="block text-[11px] font-medium text-[var(--fg-primary)]">
                  Driver Mesin WA
                </span>
                <span className="block text-[11px] text-[var(--fg-secondary)]">
                  {wa.driver === 'baileys'
                    ? 'Baileys Lokal · WebSocket langsung'
                    : 'WAHA HTTP · Gateway REST API'}
                </span>
              </div>
              <div className="segmented-track" role="group" aria-label="Pilih driver WhatsApp">
                {(['baileys', 'waha'] as const).map((drv) => {
                  const active = wa.driver === drv;
                  return (
                    <button
                      key={drv}
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleSwitchDriver(drv)}
                      className={`segmented-item relative !min-h-7 !px-3 !text-xs ${
                        active ? 'text-[var(--fg-primary)]' : ''
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="overview-wa-driver"
                          transition={prefersReducedMotion ? transition.instant : spring.selection}
                          aria-hidden="true"
                          className="segmented-thumb-motion"
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        {drv === 'baileys' ? (
                          <Cpu className="h-3 w-3" />
                        ) : (
                          <Server className="h-3 w-3" />
                        )}
                        {drv === 'baileys' ? 'Baileys' : 'WAHA'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* X (Twitter) Session Card */}
          <div className="surface-panel flex flex-col justify-between gap-4 p-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
                    <PlatformIcon platform="x" size={16} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--fg-primary)]">X (Twitter)</span>
                      <span
                        style={
                          xConfigured &&
                          overview.xAuth.health?.status !== 'expired' &&
                          overview.xAuth.health?.status !== 'locked' &&
                          overview.xAuth.health?.status !== 'error' &&
                          overview.xAuth.health?.status !== 'rate_limited'
                            ? {
                                color: 'var(--signal-live)',
                                backgroundColor: 'var(--signal-live-bg)',
                                borderColor: 'var(--signal-live-border)',
                              }
                            : overview.xAuth.health?.status === 'rate_limited'
                              ? {
                                  color: 'var(--signal-warn)',
                                  backgroundColor: 'var(--signal-warn-bg)',
                                  borderColor: 'var(--signal-warn-border)',
                                }
                              : overview.xAuth.health?.status === 'expired' ||
                                  overview.xAuth.health?.status === 'locked' ||
                                  overview.xAuth.health?.status === 'error'
                                ? {
                                    color: 'var(--signal-err)',
                                    backgroundColor: 'var(--signal-err-bg)',
                                    borderColor: 'var(--signal-err-border)',
                                  }
                                : undefined
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                          !xConfigured
                            ? 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                            : ''
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            !xConfigured
                              ? 'bg-[var(--fg-secondary)]'
                              : overview.xAuth.health?.status === 'expired' ||
                                  overview.xAuth.health?.status === 'locked' ||
                                  overview.xAuth.health?.status === 'error'
                                ? 'bg-[var(--signal-err)]'
                                : overview.xAuth.health?.status === 'rate_limited'
                                  ? 'bg-[var(--signal-warn)]'
                                  : 'bg-[var(--signal-live)]'
                          }`}
                        />
                        {!xConfigured
                          ? 'Guest Mode'
                          : overview.xAuth.health?.status === 'locked'
                            ? 'Safety Fuse'
                            : overview.xAuth.health?.status === 'expired'
                              ? 'Expired'
                              : overview.xAuth.health?.status === 'rate_limited'
                                ? 'Rate-Limit'
                                : overview.xAuth.health?.status === 'error'
                                  ? 'Error'
                                  : 'Auto-Heal Aktif'}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-[var(--fg-secondary)]">
                      {xConfigured ? (
                        <PrivacyValue
                          value={
                            overview.xAuth.profile
                              ? `@${overview.xAuth.profile.userName} (${overview.xAuth.profile.fullName})`
                              : 'Sesi tersimpan lokal di SQLite'
                          }
                          hidden={privacyHidden}
                          label="akun cookie X"
                        />
                      ) : (
                        'Tanpa sesi login'
                      )}
                    </p>
                  </div>
                </div>

                <motion.button
                  type="button"
                  whileTap={prefersReducedMotion ? undefined : { scale: scale.press }}
                  transition={spring.press}
                  onClick={() => setCookieDrawerOpen(true)}
                  className={`shrink-0 !min-h-8 !px-3 !text-xs ${xConfigured ? 'btn-secondary' : 'btn-primary'}`}
                >
                  {xConfigured ? 'Kelola Cookie' : 'Pasang Cookie'}
                </motion.button>
              </div>

              <p className="text-xs leading-relaxed text-[var(--fg-secondary)]">
                {xConfigured
                  ? 'Timeline, foto HD, dan video MP4 diambil stabil menggunakan sesi cookie akun X aktif.'
                  : 'X membatasi timeline pada Guest Mode. Tempel Export JSON Cookie-Editor atau cURL 1 langkah dari sini.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11px]">
              <span className="text-[var(--fg-secondary)]">
                Pengaturan proxy &amp; pemilah tweet tersedia di Settings.
              </span>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center gap-1 font-medium text-[var(--fg-primary)] hover:underline"
              >
                Buka Settings X
                <ArrowUpRight className="h-3 w-3 text-[var(--fg-secondary)]" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Activity Feed */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-[var(--fg-primary)]">Aktivitas Terbaru</h2>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="text-xs text-[var(--fg-secondary)] underline underline-offset-4 hover:text-[var(--fg-primary)]"
          >
            Semua antrean
          </button>
        </div>

        {overview.recentDeliveries.length === 0 ? (
          <div className="surface-panel py-10 text-center">
            <p className="text-sm text-[var(--fg-secondary)]">Belum ada postingan terkirim.</p>
          </div>
        ) : (
          <div className="surface-panel hairline-divider overflow-hidden">
            {overview.recentDeliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fg-secondary)]">
                    <StatusBadge status={d.status} />
                    <span className="font-medium text-[var(--fg-primary)]">
                      {d.sourceName || 'Source'}
                    </span>
                    <span aria-hidden="true">→</span>
                    <span className="font-medium text-[var(--fg-primary)]">
                      {d.destinationName || 'Destination'}
                    </span>
                    {d.item && d.item.media.length > 0 && (
                      <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
                        ({d.item.media.length} media)
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 text-sm text-[var(--fg-primary)]">
                    {d.renderedText || d.item?.text || '(tanpa teks)'}
                  </p>
                  {d.lastError && (
                    <p className="flex items-center gap-1.5 text-xs text-[var(--signal-err)]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {d.lastError}
                    </p>
                  )}
                </div>

                <div
                  className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums text-[var(--fg-secondary)]"
                  title={formatTime(d.updatedAt)}
                >
                  {d.status === 'DELIVERED' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )}
                  {formatRelativeTime(d.updatedAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Quick Cookie X Drawer */}
      <Drawer
        open={cookieDrawerOpen}
        onClose={() => setCookieDrawerOpen(false)}
        title="Pasang Cookie X (1-Klik)"
        subtitle="Tempel Export JSON Cookie-Editor atau Copy as cURL dari x.com. Otomatis diekstrak, disimpan, dan dites."
      >
        <form onSubmit={handleQuickSaveCookie} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5">
            <span className="text-xs text-[var(--fg-secondary)]">
              Sudah salin cookie atau <code className="font-mono text-[var(--fg-primary)]">auth_token</code>?
            </span>
            <button
              type="button"
              disabled={savingCookie}
              onClick={() => void handleQuickClipboardCookie()}
              className="btn-secondary !min-h-8 !px-3 !text-xs"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              {savingCookie ? 'Menyinkronkan...' : 'Tempel 1-Klik dari Clipboard'}
            </button>
          </div>

          <div>
            <label htmlFor="overview-x-cookie" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Atau tempel manual (JSON / cURL / Header Cookie / auth_token saja)
            </label>
            <textarea
              id="overview-x-cookie"
              rows={5}
              value={rawCookiePaste}
              onChange={(e) => setRawCookiePaste(e.target.value)}
              placeholder='[{"name":"auth_token","value":"..."},{"name":"ct0","value":"..."}] atau cukup auth_token'
              className="field-input font-mono text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            <span
              className={
                parsedCookie.authToken || /^[a-f0-9]{32,64}$/i.test(rawCookiePaste.trim())
                  ? 'text-[var(--signal-live)]'
                  : 'text-[var(--fg-secondary)]'
              }
            >
              auth_token{' '}
              {parsedCookie.authToken || /^[a-f0-9]{32,64}$/i.test(rawCookiePaste.trim())
                ? 'terdeteksi'
                : 'menunggu'}
            </span>
            <span className={parsedCookie.ct0 ? 'text-[var(--signal-live)]' : 'text-[var(--fg-secondary)]'}>
              ct0 {parsedCookie.ct0 ? 'terdeteksi' : 'otomatis jika kosong'}
            </span>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setCookieDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button
              type="submit"
              disabled={
                savingCookie ||
                (!parsedCookie.authToken && !/^[a-f0-9]{32,64}$/i.test(rawCookiePaste.trim()))
              }
              className="btn-primary"
            >
              <Check className="h-3.5 w-3.5" />
              {savingCookie ? 'Menyimpan & Menguji...' : 'Simpan & Tes Cookie'}
            </button>
          </div>
        </form>
      </Drawer>

      {/* One-Click Pipeline Setup Drawer */}
      <Drawer
        open={quickDrawerOpen}
        onClose={() => setQuickDrawerOpen(false)}
        title="Setup Jalur Auto-Post (1-Klik)"
        subtitle="Buat Sumber X, Tujuan Saluran WA, dan Route sekaligus dalam satu langkah."
      >
        <form onSubmit={handleRunQuickPipeline} className="space-y-5">
          <div>
            <label htmlFor="quick-handles" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Akun X yang Dipantau (1 per baris atau pisahkan koma)
            </label>
            <textarea
              id="quick-handles"
              rows={3}
              required
              value={quickHandles}
              onChange={(e) => setQuickHandles(e.target.value)}
              placeholder={'@kulinersemarang\n@jajanangunpat'}
              className="field-input font-mono text-xs"
            />
          </div>

          {destinations.length > 0 ? (
            <div>
              <label htmlFor="quick-dest-select" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Tujuan Pengiriman
              </label>
              <select
                id="quick-dest-select"
                value={quickDestId}
                onChange={(e) => setQuickDestId(e.target.value)}
                className="field-input"
              >
                {destinations.map((d) => (
                  <option key={d.id} value={d.id}>
                    [{d.type}] {d.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="quick-wa-channel" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Saluran WhatsApp Terdeteksi
              </label>
              {scanningQuickWa ? (
                <p className="text-xs text-[var(--fg-secondary)]">Memindai saluran WA dari HP...</p>
              ) : quickChannels.length > 0 ? (
                <select
                  id="quick-wa-channel"
                  value={quickChannelChoice}
                  onChange={(e) => setQuickChannelChoice(e.target.value)}
                  className="field-input"
                >
                  {quickChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.role || 'ADMIN'})
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs text-[var(--fg-secondary)]">
                  Belum ada tujuan tersimpan. Hubungkan WhatsApp via QR atau tambahkan tujuan di tab Destinations dulu.
                </p>
              )}
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-medium text-[var(--fg-secondary)]">Preset Format Caption</p>
            <div className="segmented-track w-full">
              {QUICK_TEMPLATES.map((tpl) => {
                const active = quickTemplate === tpl.value;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setQuickTemplate(tpl.value)}
                    className={`segmented-item relative flex-1 justify-center !text-xs ${
                      active ? 'text-[var(--fg-primary)]' : ''
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="quick-tpl-pill"
                        transition={prefersReducedMotion ? transition.instant : spring.selection}
                        aria-hidden="true"
                        className="segmented-thumb-motion"
                      />
                    )}
                    <span className="relative z-10">{tpl.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
            <input
              type="checkbox"
              checked={quickAutoPublish}
              onChange={(e) => setQuickAutoPublish(e.target.checked)}
              className="h-4 w-4 accent-[var(--fg-primary)]"
            />
            Langsung auto-publish (matikan untuk masuk antrean Draft Review)
          </label>

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setQuickDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={runningQuickSetup} className="btn-primary">
              <Check className="h-3.5 w-3.5" />
              {runningQuickSetup ? 'Menyiapkan...' : 'Aktifkan Auto-Post'}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
    </ReducedMotionConfig>
  );
}
