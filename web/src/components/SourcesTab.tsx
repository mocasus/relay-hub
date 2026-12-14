import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DestinationRecord,
  PreviewPostItem,
  SourceRecord,
  SourceType,
} from '../../../src/shared/types';
import {
  api,
  formatRelativeTime,
  formatTime,
  normalizeTopicQuery,
  type CatalogSearchResponse,
  type DiscoverResult,
} from '../api';
import type { TopicCluster } from '../../../src/shared/catalog';
import { Drawer } from './Drawer';
import { ErrorBoundary } from './ErrorBoundary';
import { PlatformIcon } from './PlatformIcon';
import { SourceRecommendationCard, type SourceRecommendationEntry } from './SourceRecommendationCard';
import { SmartAddModal } from './SmartAddModal';
import { PostPreviewDrawer } from './PostPreviewDrawer';
import { PrivacyValue } from './PrivacyValue';

interface SourcePlatformMeta {
  id: SourceType;
  label: string;
  shortLabel: string;
  caption: string;
  modeTag: string;
  helpNote: string;
  branded: boolean;
}

const SOURCE_PLATFORMS: readonly SourcePlatformMeta[] = [
  {
    id: 'x',
    label: 'X / Twitter',
    shortLabel: 'X',
    caption: 'Timeline & media akun publik',
    modeTag: 'Cookie / Guest',
    helpNote: 'Memantau postingan terbaru akun X lengkap dengan foto dan video.',
    branded: false,
  },
  {
    id: 'youtube',
    label: 'YouTube',
    shortLabel: 'YouTube',
    caption: 'Video & Shorts channel baru',
    modeTag: 'Tanpa API Key',
    helpNote: 'Memakai Atom Feed resmi YouTube lengkap dengan judul, deskripsi ringkas, dan thumbnail.',
    branded: true,
  },
  {
    id: 'telegram-public',
    label: 'Telegram Publik',
    shortLabel: 'Telegram',
    caption: 'Channel t.me/s tanpa bot',
    modeTag: 'Publik t.me',
    helpNote: 'Membaca preview publik t.me/s/... tanpa perlu Bot Token atau API key Telegram.',
    branded: true,
  },
  {
    id: 'bluesky',
    label: 'Bluesky',
    shortLabel: 'Bluesky',
    caption: 'Profil & feed ATProto resmi',
    modeTag: 'API Publik',
    helpNote: 'Menggunakan API publik resmi Bluesky — gratis, cepat, dan tanpa login.',
    branded: true,
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    shortLabel: 'TikTok',
    caption: 'Auto-video MP4 & slideshow profil',
    modeTag: 'Auto Video',
    helpNote: 'Memantau profil TikTok publik dan otomatis mengunduh video MP4 (tanpa watermark) atau slideshow foto saat pengiriman ke WA, Telegram, & Discord.',
    branded: true,
  },
  {
    id: 'threads',
    label: 'Threads',
    shortLabel: 'Threads',
    caption: 'Postingan & media profil publik',
    modeTag: 'Profil Publik',
    helpNote: 'Membaca postingan terbaru akun Threads publik langsung dari halaman profil.',
    branded: false,
  },
  {
    id: 'instagram',
    label: 'Instagram',
    shortLabel: 'Instagram',
    caption: 'Feed & Reels profil publik',
    modeTag: 'Session / Bridge',
    helpNote: 'Instagram membatasi akses anonim. Isi cookie sessionid atau URL RSS Bridge (RSS.app / FetchRSS / RSSHub mandiri) agar stabil.',
    branded: true,
  },
  {
    id: 'github-releases',
    label: 'GitHub Releases',
    shortLabel: 'GitHub',
    caption: 'Rilis versi & changelog repo',
    modeTag: 'API + Atom',
    helpNote: 'Memantau rilis baru repositori GitHub lewat API resmi dengan fallback Atom Feed tanpa batas rate-limit.',
    branded: false,
  },
  {
    id: 'rss',
    label: 'RSS / Atom Feed',
    shortLabel: 'RSS',
    caption: 'Blog, portal berita & bridge',
    modeTag: 'Standar XML',
    helpNote: 'Mendukung feed RSS 2.0 / Atom standar maupun bridge pihak ketiga seperti RSS-Bridge dan FetchRSS.',
    branded: true,
  },
  {
    id: 'webhook',
    label: 'Custom Webhook',
    shortLabel: 'Webhook',
    caption: 'Terima push JSON dari luar',
    modeTag: 'Inbound HTTP',
    helpNote: 'Membuat endpoint URL unik untuk menerima kiriman POST JSON dari n8n, Make, Zapier, atau skrip kustom.',
    branded: true,
  },
];

const SOURCE_PLATFORM_MAP: Record<SourceType, SourcePlatformMeta> = Object.fromEntries(
  SOURCE_PLATFORMS.map((p) => [p.id, p])
) as Record<SourceType, SourcePlatformMeta>;

function normalizeIdentityValue(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/^@/, '');
}

function sourceIdentityKey(source: SourceRecord): string | null {
  const config = source.config as Record<string, unknown>;
  const pick = (value: unknown): string | null =>
    typeof value === 'string' && value.trim()
      ? `${source.type}:${normalizeIdentityValue(value)}`
      : null;
  switch (source.type) {
    case 'x':
    case 'instagram':
    case 'tiktok':
    case 'threads':
      return pick(config.username);
    case 'bluesky':
      return pick(config.handle);
    case 'telegram-public':
      return pick(config.channelUsername);
    case 'youtube':
      return pick(config.channelInput ?? config.channelId);
    case 'rss':
      return pick(config.feedUrl);
    case 'github-releases':
      return pick(config.repo);
    default:
      return null;
  }
}

function recommendationIdentityKey(platform: SourceType, handle: string): string {
  return `${platform}:${normalizeIdentityValue(handle)}`;
}

const INTERVAL_PRESETS = [
  { sec: 60, label: '60d' },
  { sec: 90, label: '90d' },
  { sec: 180, label: '3m' },
  { sec: 300, label: '5m' },
  { sec: 900, label: '15m' },
] as const;

interface SourcesTabProps {
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  xConfigured: boolean;
  privacyHidden: boolean;
  onOpenSettings: () => void;
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SourcesTab({
  sources,
  destinations,
  xConfigured,
  privacyHidden,
  onOpenSettings,
  onReload,
  onNotify,
}: SourcesTabProps) {
  const [drawerMode, setDrawerMode] = useState<'single' | 'bulk' | null>(null);
  const [type, setType] = useState<SourceType>('x');
  const [username, setUsername] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [ytChannel, setYtChannel] = useState('');
  const [tgChannel, setTgChannel] = useState('');
  const [bskyHandle, setBskyHandle] = useState('');
  const [socialUser, setSocialUser] = useState('');
  const [socialBridgeUrl, setSocialBridgeUrl] = useState('');
  const [igSessionId, setIgSessionId] = useState('');
  const [ghRepo, setGhRepo] = useState('');
  const [ghPrereleases, setGhPrereleases] = useState(false);
  const [webhookAuthor, setWebhookAuthor] = useState('');
  const [name, setName] = useState('');
  const [pollIntervalSec, setPollIntervalSec] = useState(90);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Bulk X import state
  const [bulkRaw, setBulkRaw] = useState('');
  const [bulkIntervalSec, setBulkIntervalSec] = useState(120);
  const [bulkDestId, setBulkDestId] = useState('');
  const [bulkAutoPublish, setBulkAutoPublish] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [busyAction, setBusyAction] = useState<{
    id: string;
    kind: 'sync' | 'force' | 'preview' | 'toggle' | 'delete' | 'webhook';
  } | null>(null);
  const [syncAllProgress, setSyncAllProgress] = useState<{
    running: boolean;
    total: number;
    completed: number;
    succeeded: number;
    failed: number;
    newItems: number;
    enqueued: number;
    currentName: string | null;
    currentId: string | null;
    cancelled: boolean;
  } | null>(null);
  const [rowSyncBadge, setRowSyncBadge] = useState<
    Record<
      string,
      { ok: boolean; label: string; highlight: 'live' | 'muted' | 'err' }
    >
  >({});
  const cancelSyncAllRef = useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [debouncedCatalogQuery, setDebouncedCatalogQuery] = useState('');
  const [popularTopics, setPopularTopics] = useState<TopicCluster[]>([]);
  const [catalogResult, setCatalogResult] = useState<CatalogSearchResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [liveResults, setLiveResults] = useState<DiscoverResult[]>([]);
  const [addingCatalogKey, setAddingCatalogKey] = useState<string | null>(null);
  const [addedCatalogKeys, setAddedCatalogKeys] = useState<Set<string>>(() => new Set());
  const [smartAddTarget, setSmartAddTarget] = useState<{
    key: string;
    entry: SourceRecommendationEntry;
    payload: Parameters<typeof api.createSourceFromCatalog>[0];
  } | null>(null);
  const [liveXUnavailable, setLiveXUnavailable] = useState(false);
  const [preview, setPreview] = useState<{
    sourceId: string;
    sourceName: string;
    posts: PreviewPostItem[];
  } | null>(null);

  const parsedBulkHandles = useMemo(() => {
    return Array.from(
      new Set(
        bulkRaw
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  }, [bulkRaw]);

  const cleanedQuery = normalizeTopicQuery(debouncedCatalogQuery);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCatalogQuery(catalogQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [catalogQuery]);

  useEffect(() => {
    let cancelled = false;
    api
      .getCatalogTopics()
      .then((res) => {
        if (!cancelled) setPopularTopics(res.topics ?? []);
      })
      .catch(() => {
        if (!cancelled) setPopularTopics([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const q = cleanedQuery;
    if (!q) {
      setCatalogResult(null);
      setLiveResults([]);
      setLiveXUnavailable(false);
      setCatalogLoading(false);
      return;
    }
    let cancelled = false;
    setCatalogLoading(true);
    void (async () => {
      try {
        const res = await api.searchCatalog(q);
        if (!cancelled) setCatalogResult(res);
      } catch {
        if (!cancelled) setCatalogResult({ topic: null, recommendations: [] });
      }
      const live = await Promise.all([
        api
          .discoverBluesky(q)
          .then((res) => res.results ?? [])
          .catch(() => [] as DiscoverResult[]),
        api
          .discoverGithub(q)
          .then((res) => res.results ?? [])
          .catch(() => [] as DiscoverResult[]),
        api
          .discoverX(q)
          .catch(
            () =>
              ({
                results: [] as DiscoverResult[],
                unavailable: undefined as string | undefined,
              }) as { results: DiscoverResult[]; unavailable?: string }
          ),
      ]);
      if (!cancelled) {
        setLiveResults([...live[0], ...live[1], ...(live[2].results ?? [])]);
        setLiveXUnavailable(live[2].unavailable === 'no_x_cookie');
      }
      if (!cancelled) setCatalogLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [cleanedQuery]);

  const existingIdentityKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const source of sources) {
      const key = sourceIdentityKey(source);
      if (key) keys.add(key);
    }
    return keys;
  }, [sources]);

  function openSmartAddModal(
    key: string,
    payload: Parameters<typeof api.createSourceFromCatalog>[0],
    entry: SourceRecommendationEntry
  ) {
    setSmartAddTarget({ key, payload, entry });
  }

  async function handleSmartAddConfirm(destinationIds: string[]) {
    if (!smartAddTarget) return;
    const { key, payload, entry } = smartAddTarget;
    const displayName = entry.displayName;
    setAddingCatalogKey(key);

    let sourceId: string;
    try {
      const res = await api.createSourceFromCatalog(payload);
      sourceId = res.source.id;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      setAddingCatalogKey(null);
      return;
    }

    setAddedCatalogKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });

    if (destinationIds.length === 0) {
      onNotify(`Sumber ${displayName} ditambahkan. Baseline awal diambil otomatis.`);
      setSmartAddTarget(null);
      setAddingCatalogKey(null);
      onReload();
      return;
    }

    try {
      const batch = await api.batchCreateRoutes({
        sourceIds: [sourceId],
        destinationIds,
      });
      onNotify(`Sumber "${displayName}" ditambahkan + ${batch.created.length} route dibuat.`);
    } catch (err) {
      onNotify(
        `Sumber "${displayName}" ditambahkan, tapi pembuatan route gagal: ${
          err instanceof Error ? err.message : String(err)
        }`,
        true
      );
    }
    setSmartAddTarget(null);
    setAddingCatalogKey(null);
    onReload();
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const config =
        type === 'x'
          ? { username: username.trim() }
          : type === 'rss'
            ? { feedUrl: feedUrl.trim() }
            : type === 'youtube'
              ? { channelInput: ytChannel.trim() }
              : type === 'telegram-public'
                ? { channelUsername: tgChannel.trim() }
                : type === 'bluesky'
                  ? { handle: bskyHandle.trim() }
                  : type === 'instagram'
                    ? {
                        username: socialUser.trim(),
                        bridgeUrl: socialBridgeUrl.trim() || undefined,
                        sessionId: igSessionId.trim() || undefined,
                      }
                    : type === 'tiktok' || type === 'threads'
                      ? {
                          username: socialUser.trim(),
                          bridgeUrl: socialBridgeUrl.trim() || undefined,
                        }
                      : type === 'github-releases'
                        ? { repo: ghRepo.trim(), includePrereleases: ghPrereleases }
                        : { defaultAuthor: webhookAuthor.trim() || undefined };
      await api.createSource({
        type,
        name: name.trim() || undefined,
        config,
        pollIntervalSec,
      });
      setUsername('');
      setFeedUrl('');
      setYtChannel('');
      setTgChannel('');
      setBskyHandle('');
      setSocialUser('');
      setSocialBridgeUrl('');
      setIgSessionId('');
      setGhRepo('');
      setGhPrereleases(false);
      setWebhookAuthor('');
      setName('');
      setDrawerMode(null);
      onNotify(
        type === 'webhook'
          ? 'Sumber Custom Webhook dibuat. Salin URL endpoint untuk menerima push eksternal.'
          : 'Sumber ditambahkan. Baseline awal diambil otomatis.'
      );
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  function getWebhookUrl(source: SourceRecord): string {
    const secret = String((source.config as { secret?: string }).secret ?? '');
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001';
    return `${origin}/api/webhooks/in/${source.id}?token=${encodeURIComponent(secret)}`;
  }

  async function handleCopyWebhook(source: SourceRecord) {
    const url = getWebhookUrl(source);
    await navigator.clipboard?.writeText(url);
    setCopiedId(source.id);
    setTimeout(() => setCopiedId(null), 1800);
    onNotify('URL Inbound Webhook disalin ke clipboard.');
  }

  async function handleTestWebhook(source: SourceRecord) {
    const secret = String((source.config as { secret?: string }).secret ?? '');
    setBusyAction({ id: source.id, kind: 'webhook' });
    try {
      const res = await api.triggerInboundWebhook(source.id, secret, {
        title: `Tes Webhook (${source.name})`,
        text: `Payload uji coba berhasil masuk ke RelayHub pada ${new Date().toLocaleTimeString('id-ID')}.`,
        url: 'https://github.com/mocasus/relay-hub',
      });
      onNotify(
        `Payload webhook diterima (${res.enqueuedCount} job masuk antrean sesuai route aktif).`
      );
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleBulkImport(e: FormEvent) {
    e.preventDefault();
    if (parsedBulkHandles.length === 0) {
      onNotify('Masukkan minimal satu username atau URL profil X.', true);
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.bulkCreateSources({
        usernames: parsedBulkHandles,
        pollIntervalSec: bulkIntervalSec,
        destinationId: bulkDestId || undefined,
        autoPublish: bulkAutoPublish,
      });
      setBulkRaw('');
      setDrawerMode(null);
      const skipNote = res.skipped.length > 0 ? `, ${res.skipped.length} dilewati` : '';
      const routeNote = res.routesCreated > 0 ? `, ${res.routesCreated} route otomatis dibuat` : '';
      onNotify(`Bulk import selesai: ${res.created.length} akun X ditambahkan${routeNote}${skipNote}.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  function flashRowBadge(
    sourceId: string,
    badge: { ok: boolean; label: string; highlight: 'live' | 'muted' | 'err' }
  ) {
    setRowSyncBadge((prev) => ({ ...prev, [sourceId]: badge }));
    window.setTimeout(() => {
      setRowSyncBadge((prev) => {
        if (prev[sourceId] !== badge) return prev;
        const next = { ...prev };
        delete next[sourceId];
        return next;
      });
    }, 9000);
  }

  async function handleSync(source: SourceRecord, forceEnqueueLatest = false) {
    setBusyAction({ id: source.id, kind: forceEnqueueLatest ? 'force' : 'sync' });
    try {
      const { result } = await api.syncSource(source.id, forceEnqueueLatest);
      if (forceEnqueueLatest) {
        flashRowBadge(source.id, {
          ok: true,
          label: `Dikirim (${result.enqueuedCount})`,
          highlight: 'live',
        });
        onNotify(`${source.name}: postingan terbaru masuk antrean kirim (${result.enqueuedCount} job).`);
      } else if (result.seededNow) {
        flashRowBadge(source.id, {
          ok: true,
          label: `Baseline ${result.fetchedCount}`,
          highlight: 'muted',
        });
        onNotify(`${source.name}: baseline ${result.fetchedCount} post lama disimpan.`);
      } else {
        flashRowBadge(source.id, {
          ok: true,
          label:
            result.newItemsCount > 0
              ? `+${result.newItemsCount} baru · ${result.enqueuedCount} antrean`
              : `${result.fetchedCount} dicek · 0 baru`,
          highlight: result.newItemsCount > 0 ? 'live' : 'muted',
        });
        onNotify(
          `${source.name}: ${result.fetchedCount} dicek, ${result.newItemsCount} baru, ${result.enqueuedCount} masuk antrean.`
        );
      }
      onReload();
    } catch (err) {
      flashRowBadge(source.id, { ok: false, label: 'Gagal sync', highlight: 'err' });
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncAll() {
    const targets = sources.filter((s) => s.enabled && s.type !== 'webhook');
    if (targets.length === 0) {
      onNotify('Tidak ada sumber aktif yang bisa disinkronkan.', true);
      return;
    }

    cancelSyncAllRef.current = false;
    setRowSyncBadge({});
    let completed = 0;
    let succeeded = 0;
    let failed = 0;
    let newItems = 0;
    let enqueued = 0;

    setSyncAllProgress({
      running: true,
      total: targets.length,
      completed: 0,
      succeeded: 0,
      failed: 0,
      newItems: 0,
      enqueued: 0,
      currentName: targets[0].name,
      currentId: targets[0].id,
      cancelled: false,
    });

    // Sync non-X first, then X sequentially to keep X sockets healthy
    const ordered = [
      ...targets.filter((s) => s.type !== 'x'),
      ...targets.filter((s) => s.type === 'x'),
    ];

    for (let i = 0; i < ordered.length; i += 1) {
      if (cancelSyncAllRef.current) break;
      const src = ordered[i];
      setSyncAllProgress({
        running: true,
        total: ordered.length,
        completed,
        succeeded,
        failed,
        newItems,
        enqueued,
        currentName: src.name,
        currentId: src.id,
        cancelled: false,
      });

      try {
        const { result } = await api.syncSource(src.id, false);
        succeeded += 1;
        newItems += result.newItemsCount;
        enqueued += result.enqueuedCount;
        flashRowBadge(src.id, {
          ok: true,
          label: result.seededNow
            ? `Baseline ${result.fetchedCount}`
            : result.newItemsCount > 0
              ? `+${result.newItemsCount} baru`
              : '0 baru',
          highlight: result.newItemsCount > 0 ? 'live' : 'muted',
        });
      } catch {
        failed += 1;
        flashRowBadge(src.id, { ok: false, label: 'Gagal', highlight: 'err' });
      }
      completed += 1;

      setSyncAllProgress({
        running: true,
        total: ordered.length,
        completed,
        succeeded,
        failed,
        newItems,
        enqueued,
        currentName: ordered[i + 1]?.name ?? null,
        currentId: ordered[i + 1]?.id ?? null,
        cancelled: false,
      });

      if (src.type === 'x' && i < ordered.length - 1 && !cancelSyncAllRef.current) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    const wasCancelled = cancelSyncAllRef.current;
    setSyncAllProgress({
      running: false,
      total: ordered.length,
      completed,
      succeeded,
      failed,
      newItems,
      enqueued,
      currentName: null,
      currentId: null,
      cancelled: wasCancelled,
    });

    const summary = wasCancelled
      ? `Sync Semua dihentikan (${completed}/${ordered.length} selesai, ${newItems} baru).`
      : `Sync Semua selesai: ${succeeded}/${ordered.length} berhasil · ${newItems} post baru · ${enqueued} masuk antrean${failed > 0 ? ` · ${failed} gagal` : ''}.`;
    onNotify(summary, failed > 0 && succeeded === 0);
    onReload();
  }

  async function handleTest(source: SourceRecord) {
    setBusyAction({ id: source.id, kind: 'preview' });
    try {
      const res = await api.testSource(source.id);
      setPreview({ sourceId: source.id, sourceName: source.name, posts: res.posts });
      if (res.totalFetched === 0 && source.type === 'x' && !xConfigured) {
        onNotify('0 post terbaca di Guest Mode. Pasang Cookie X di Settings agar stabil.', true);
      } else {
        onNotify(`Membaca ${res.posts.length} post terbaru dari ${source.name}.`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggle(source: SourceRecord) {
    setBusyAction({ id: source.id, kind: 'toggle' });
    try {
      await api.updateSource(source.id, { enabled: !source.enabled });
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDelete(source: SourceRecord) {
    if (!window.confirm(`Hapus source "${source.name}" beserta semua route terkait?`)) return;
    setBusyAction({ id: source.id, kind: 'delete' });
    try {
      await api.deleteSource(source.id);
      onNotify(`Source ${source.name} dihapus.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(null);
    }
  }

  const hasXSource = sources.some((s) => s.type === 'x');
  const activePlatform = SOURCE_PLATFORM_MAP[type];
  const activeCount = useMemo(() => sources.filter((s) => s.enabled).length, [sources]);
  const pollableActiveCount = useMemo(
    () => sources.filter((s) => s.enabled && s.type !== 'webhook').length,
    [sources]
  );
  const isSyncingAll = Boolean(syncAllProgress?.running);
  const filteredSources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.type.toLowerCase().includes(q) ||
        (SOURCE_PLATFORM_MAP[s.type]?.label.toLowerCase().includes(q) ?? false)
    );
  }, [sources, searchQuery]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Sources</h1>
            {sources.length > 0 && (
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                {activeCount}/{sources.length} aktif
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
            Daftar akun, channel, repositori, RSS, dan webhook yang sedang dipantau pada workspace ini.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {pollableActiveCount > 0 && (
            <button
              type="button"
              disabled={isSyncingAll || busyAction !== null}
              onClick={() => void handleSyncAll()}
              className="btn-secondary !min-h-8 whitespace-nowrap !px-3 !text-xs"
              title={`Sinkronkan semua ${pollableActiveCount} sumber aktif sekarang`}
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isSyncingAll ? 'spin-refresh' : ''}`} />
              {isSyncingAll && syncAllProgress
                ? `Sync ${syncAllProgress.completed}/${syncAllProgress.total}...`
                : 'Sync Semua'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!bulkDestId && destinations.length > 0) setBulkDestId(destinations[0].id);
              setDrawerMode('bulk');
            }}
            className="btn-secondary !min-h-8 whitespace-nowrap !px-3 !text-xs"
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            Bulk X
          </button>
          <button
            type="button"
            onClick={() => setDrawerMode('single')}
            className="btn-primary !min-h-8 whitespace-nowrap !px-3 !text-xs"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            Tambah Sumber
          </button>
        </div>
      </div>

      {syncAllProgress && (
        <div className="surface-panel px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              {syncAllProgress.running ? (
                <RefreshCw className="h-3.5 w-3.5 shrink-0 text-[var(--signal-live)] spin-refresh" />
              ) : (
                <Check
                  className={`h-3.5 w-3.5 shrink-0 ${
                    syncAllProgress.failed > 0 && syncAllProgress.succeeded === 0
                      ? 'text-[var(--signal-err)]'
                      : 'text-[var(--signal-live)]'
                  }`}
                />
              )}
              <span className="truncate font-medium text-[var(--fg-primary)]">
                {syncAllProgress.running
                  ? `Menyinkronkan (${syncAllProgress.completed}/${syncAllProgress.total})${
                      syncAllProgress.currentName ? ` · ${syncAllProgress.currentName}` : ''
                    }`
                  : syncAllProgress.cancelled
                    ? `Sync dihentikan (${syncAllProgress.completed}/${syncAllProgress.total})`
                    : `Sync selesai · ${syncAllProgress.succeeded}/${syncAllProgress.total} ok`}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                {syncAllProgress.newItems} baru · {syncAllProgress.enqueued} antrean
                {syncAllProgress.failed > 0 ? ` · ${syncAllProgress.failed} gagal` : ''}
              </span>
            </div>
            {syncAllProgress.running ? (
              <button
                type="button"
                onClick={() => {
                  cancelSyncAllRef.current = true;
                }}
                className="btn-ghost !min-h-6 !px-2 !text-[11px]"
              >
                Hentikan
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSyncAllProgress(null)}
                aria-label="Tutup ringkasan sync"
                className="btn-ghost !min-h-6 !px-1.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
            <div
              className="h-full w-full rounded-full transition-transform duration-250 ease-[var(--ease-out)]"
              style={{
                transform: `translateX(-${
                  100 -
                  Math.round(
                    (syncAllProgress.completed / Math.max(1, syncAllProgress.total)) * 100
                  )
                }%)`,
                backgroundColor:
                  syncAllProgress.failed > 0 && syncAllProgress.succeeded === 0
                    ? 'var(--signal-err)'
                    : 'var(--signal-live)',
              }}
            />
          </div>
        </div>
      )}

      {hasXSource && !xConfigured && (
        <div className="flex flex-col gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--fg-secondary)]">
            Akun X berjalan di <span className="text-[var(--fg-primary)]">Guest Mode</span>. Pasang Cookie X di Settings agar pembacaan stabil.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-secondary !min-h-7 shrink-0 !px-2.5 !text-xs"
          >
            Pasang Cookie X
          </button>
        </div>
      )}

      <section aria-label="Pencarian sumber rekomendasi" className="surface-panel space-y-2.5 px-3.5 py-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-medium text-[var(--fg-primary)]">Temukan sumber baru</h2>
            <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
              Cari topik atau nama akun, lalu tambahkan dan buat route ke destination sekaligus.
            </p>
          </div>
          <div className="relative w-full shrink-0 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
            <input
              type="text"
              value={catalogQuery}
              onChange={(e) => setCatalogQuery(e.target.value)}
              placeholder="Cari topik… contoh: MLBB, AI, crypto"
              aria-label="Cari topik sumber rekomendasi"
              className="field-input !min-h-8 !py-1 !pr-7 !pl-8 text-xs"
            />
            {catalogQuery && (
              <button
                type="button"
                onClick={() => setCatalogQuery('')}
                aria-label="Hapus pencarian topik"
                className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <ErrorBoundary resetKey={debouncedCatalogQuery} onRetry={() => setCatalogQuery('')}>
        {!catalogQuery && popularTopics.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--fg-secondary)]">Topik populer:</span>
            {popularTopics.map((topic) => (
              <button
                key={topic.id}
                type="button"
                onClick={() => setCatalogQuery(topic.aliases?.[0] ?? topic.label)}
                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
              >
                {topic.label}
              </button>
            ))}
          </div>
        )}

        {cleanedQuery && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-medium text-[var(--fg-primary)]">
                Rekomendasi untuk "{cleanedQuery}"
              </h3>
              {catalogResult?.topic && (
                <span className="rounded-full border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal-live)]">
                  {catalogResult.topic.label}
                </span>
              )}
              {catalogResult && (catalogResult.recommendations ?? []).length > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                  {(catalogResult.recommendations ?? []).length} rekomendasi
                </span>
              )}
              {catalogLoading && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-secondary)]">
                  <RefreshCw className="h-3 w-3 spin-refresh" />
                  Mencari...
                </span>
              )}
            </div>
            {!catalogLoading && catalogResult && (catalogResult.recommendations ?? []).length === 0 && (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-5 text-center">
                <SearchX className="mx-auto h-5 w-5 text-[var(--fg-secondary)]" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-[var(--fg-primary)]">
                  Tidak ditemukan untuk "{cleanedQuery}"
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs text-[var(--fg-secondary)]">
                  {catalogResult.topic?.matched && catalogResult.topic.label
                    ? `Topik "${catalogResult.topic.label}" cocok, tapi belum ada rekomendasi untuk saat ini. Coba kata kunci lain atau tambahkan sumber manual.`
                    : 'Coba kata kunci lain (mis. MLBB, AI, crypto), atau tambahkan sumber manual.'}
                </p>
                {popularTopics.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                    <span className="text-[11px] text-[var(--fg-secondary)]">Topik populer:</span>
                    {popularTopics.map((topic) => (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => setCatalogQuery(topic.aliases?.[0] ?? topic.id)}
                        className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                      >
                        {topic.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDrawerMode('single')}
                    className="btn-primary !min-h-8 !px-3 !text-xs"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    Tambah manual
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogQuery('')}
                    className="btn-ghost !min-h-8 !px-3 !text-xs"
                  >
                    Bersihkan
                  </button>
                </div>
              </div>
            )}
            {catalogResult && (catalogResult.recommendations ?? []).length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(catalogResult.recommendations ?? []).map((rec) => {
                  const identityKey = recommendationIdentityKey(rec.platform, rec.handle);
                  const alreadyAdded =
                    existingIdentityKeys.has(identityKey) ||
                    addedCatalogKeys.has(rec.catalogId) ||
                    addedCatalogKeys.has(identityKey);
                  return (
                    <SourceRecommendationCard
                      key={rec.catalogId}
                      entry={rec}
                      adding={addingCatalogKey === rec.catalogId}
                      alreadyAdded={alreadyAdded}
                      onAdd={() => openSmartAddModal(rec.catalogId, { catalogId: rec.catalogId }, rec)}
                    />
                  );
                })}
              </div>
            )}
            {liveResults.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs font-medium text-[var(--fg-primary)]">Hasil live</h3>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                    {liveResults.length} akun
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {liveResults.map((item) => {
                    const liveKey = `${item.platform}:${item.handle}`;
                    const identityKey = recommendationIdentityKey(item.platform, item.handle);
                    const alreadyAdded =
                      existingIdentityKeys.has(identityKey) || addedCatalogKeys.has(liveKey);
                    const entry: SourceRecommendationEntry = {
                      catalogId: item.catalogId ?? '',
                      platform: item.platform,
                      handle: item.handle,
                      displayName: item.displayName,
                      description: item.description,
                      tags: item.tags ?? [],
                      verified: item.verified ?? false,
                      configPreview: item.configPreview,
                      followersCount: item.followersCount,
                      stars: item.stars,
                      avatar: item.avatar,
                    };
                    return (
                      <SourceRecommendationCard
                        key={liveKey}
                        entry={entry}
                        adding={addingCatalogKey === liveKey}
                        alreadyAdded={alreadyAdded}
                        onAdd={() =>
                          openSmartAddModal(
                            liveKey,
                            {
                              platform: item.platform,
                              handle: item.handle,
                              displayName: item.displayName,
                            },
                            entry
                          )
                        }
                      />
                    );
                  })}
                </div>
              </div>
            )}
            {liveXUnavailable && (
              <p className="text-[11px] text-[var(--fg-secondary)]">
                Pencarian live X tidak aktif —{' '}
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--fg-primary)]"
                >
                  pasang Cookie X
                </button>{' '}
                di Settings agar akun X bisa dicari langsung.
              </p>
            )}
          </div>
        )}
        </ErrorBoundary>
      </section>

      {sources.length > 3 && (
        <div className="relative max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari sumber atau platform..."
            aria-label="Cari sumber pantauan"
            className="field-input !min-h-8 !py-1 !pr-7 !pl-8 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus pencarian"
              className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {sources.length === 0 ? (
        <div className="surface-panel py-12 text-center">
          <p className="text-sm font-medium text-[var(--fg-primary)]">Belum ada sumber pantauan</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[var(--fg-secondary)]">
            Mendukung 10 platform — X, YouTube, Telegram, Bluesky, TikTok, Threads, Instagram, GitHub Releases, RSS, dan Webhook.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerMode('single')}
              className="btn-primary !min-h-8 !px-3.5 !text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Sumber Pertama
            </button>
          </div>
        </div>
      ) : filteredSources.length === 0 ? (
        <div className="surface-panel py-10 text-center">
          <p className="text-xs text-[var(--fg-secondary)]">Tidak ada sumber yang cocok dengan "{searchQuery}".</p>
        </div>
      ) : (
        <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
          {filteredSources.map((s) => {
            const isRowBusy = busyAction?.id === s.id;
            const isRowSyncing =
              (isRowBusy && busyAction.kind === 'sync') ||
              (isSyncingAll && syncAllProgress?.currentId === s.id);
            const isRowForcing = isRowBusy && busyAction.kind === 'force';
            const isRowPreviewing = isRowBusy && busyAction.kind === 'preview';
            const isRowLocked = isRowBusy || isSyncingAll;
            const syncBadge = rowSyncBadge[s.id];
            const inBackoff = Boolean(s.lastError && /auto-backoff/i.test(s.lastError));

            return (
            <div
              key={s.id}
              className={`flex flex-col gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-[var(--bg-hover)] lg:flex-row lg:items-center lg:justify-between ${
                s.enabled ? '' : 'opacity-65'
              } ${isRowSyncing ? 'bg-[var(--bg-elevated)]/60' : ''}`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      s.lastError
                        ? 'bg-[var(--signal-err)]'
                        : s.enabled
                          ? 'bg-[var(--signal-live)]'
                          : 'bg-[var(--fg-secondary)]'
                    }`}
                  />
                  <PlatformIcon
                    platform={s.type}
                    size={14}
                    branded={s.type !== 'x'}
                  />
                  <span className="truncate text-sm font-medium text-[var(--fg-primary)]">{s.name}</span>
                  <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--fg-secondary)]">
                    {SOURCE_PLATFORM_MAP[s.type]?.shortLabel ?? s.type}
                  </span>
                  {!s.enabled && (
                    <span className="font-mono text-[11px] text-[var(--fg-secondary)]">Dijeda</span>
                  )}
                  {!s.seeded && s.type !== 'webhook' && (
                    <span className="font-mono text-[11px] text-[var(--fg-secondary)]">Seeding...</span>
                  )}
                  {inBackoff && (
                    <span className="rounded border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--signal-warn)]">
                      Backoff
                    </span>
                  )}
                  {syncBadge && (
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                        syncBadge.highlight === 'live'
                          ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                          : syncBadge.highlight === 'err'
                            ? 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)]'
                      }`}
                    >
                      {syncBadge.label}
                    </span>
                  )}
                  <span className="hidden text-[var(--border-strong)] sm:inline">·</span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                    {s.type === 'webhook' ? (
                      <PrivacyValue
                        value={getWebhookUrl(s)}
                        hidden={privacyHidden}
                        label="URL rahasia webhook"
                      />
                    ) : (
                      <span title={formatTime(s.lastPolledAt)}>
                        {s.pollIntervalSec}d · Cek {formatRelativeTime(s.lastPolledAt)}
                      </span>
                    )}
                  </span>
                </div>
                {s.lastError && (
                  <p className="mt-1 break-words pl-4 text-xs leading-relaxed text-[var(--signal-err)]">
                    {s.lastError}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1">
                {s.type === 'webhook' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCopyWebhook(s)}
                      className="btn-secondary !min-h-7 whitespace-nowrap !px-2 !text-xs"
                    >
                      {copiedId === s.id ? (
                        <Check className="h-3 w-3 text-[var(--signal-live)]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedId === s.id ? 'Disalin' : 'Salin URL'}
                    </button>
                    <button
                      type="button"
                      disabled={isRowLocked}
                      onClick={() => void handleTestWebhook(s)}
                      className="btn-secondary !min-h-7 whitespace-nowrap !px-2 !text-xs"
                    >
                      <Send className="h-3 w-3" />
                      Tes Push
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isRowLocked}
                      onClick={() => void handleTest(s)}
                      className="btn-secondary !min-h-7 whitespace-nowrap !px-2 !text-xs"
                    >
                      <Eye className="h-3 w-3" />
                      {isRowPreviewing ? 'Memuat...' : 'Pratinjau'}
                    </button>
                    <button
                      type="button"
                      disabled={isRowLocked}
                      onClick={() => void handleSync(s, false)}
                      className="btn-secondary !min-h-7 whitespace-nowrap !px-2 !text-xs"
                    >
                      <RefreshCw className={`h-3 w-3 ${isRowSyncing ? 'spin-refresh' : ''}`} />
                      {isRowSyncing ? 'Sync...' : 'Sync'}
                    </button>
                    <button
                      type="button"
                      disabled={isRowLocked}
                      onClick={() => void handleSync(s, true)}
                      className="btn-secondary !min-h-7 whitespace-nowrap !px-2 !text-xs"
                      title="Kirim paksa 1 postingan terbaru ke semua route aktif"
                    >
                      <Send className="h-3 w-3" />
                      {isRowForcing ? 'Mengirim...' : 'Kirim'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={isRowLocked}
                  onClick={() => void handleToggle(s)}
                  className="btn-ghost !min-h-7 !px-1.5"
                  aria-label={s.enabled ? 'Jeda sumber' : 'Aktifkan sumber'}
                  title={s.enabled ? 'Jeda sumber' : 'Aktifkan sumber'}
                >
                  {s.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  disabled={isRowLocked}
                  onClick={() => void handleDelete(s)}
                  className="btn-danger !min-h-7 !px-1.5"
                  aria-label={`Hapus ${s.name}`}
                  title={`Hapus ${s.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Single Add Source Drawer */}
      <Drawer
        open={drawerMode === 'single'}
        onClose={() => setDrawerMode(null)}
        title="Tambah Sumber"
        subtitle="Pilih salah satu dari 10 platform sumber lalu masukkan identitas akun, repo, atau URL feed."
        wide
      >
        <form onSubmit={handleAdd} className="space-y-6">
          <div>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[var(--fg-secondary)]">Platform Sumber</p>
              <span className="font-mono text-[11px] text-[var(--fg-secondary)]">10 platform tersedia</span>
            </div>
            <div
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
              role="radiogroup"
              aria-label="Pilih platform sumber"
            >
              {SOURCE_PLATFORMS.map((item) => {
                const selected = type === item.id;
                const modeLabel =
                  item.id === 'x' ? (xConfigured ? 'Cookie Aktif' : 'Guest Mode') : item.modeTag;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setType(item.id)}
                    className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[var(--signal-live-border)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    <span className="mt-0.5 shrink-0">
                      <PlatformIcon platform={item.id} size={16} branded={item.branded} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--fg-primary)]">
                          {item.label}
                        </span>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            selected
                              ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]'
                          }`}
                        >
                          {modeLabel}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-[var(--fg-secondary)]">
                        {item.caption}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PlatformIcon platform={activePlatform.id} size={15} branded={activePlatform.branded} />
                <span className="text-xs font-semibold text-[var(--fg-primary)]">
                  Konfigurasi {activePlatform.label}
                </span>
              </div>
              {type === 'x' && !xConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerMode(null);
                    onOpenSettings();
                  }}
                  className="font-mono text-[11px] text-[var(--signal-live)] underline underline-offset-2 hover:opacity-80"
                >
                  Pasang Cookie X
                </button>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--fg-secondary)]">
              {activePlatform.helpNote}
            </p>
          </div>

          {type === 'instagram' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="source-ig-user" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Username atau URL Profil Instagram
                </label>
                <input
                  id="source-ig-user"
                  type="text"
                  required
                  value={socialUser}
                  onChange={(e) => setSocialUser(e.target.value)}
                  placeholder="@infoteknologi atau https://instagram.com/infoteknologi"
                  className="field-input font-mono text-xs"
                />
              </div>

              <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3.5">
                <p className="text-xs font-medium text-[var(--fg-primary)]">
                  Akses Feed Instagram (pilih salah satu agar tidak terkena limit 429)
                </p>
                <div>
                  <label htmlFor="source-ig-session" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                    Cookie sessionid Instagram
                  </label>
                  <input
                    id="source-ig-session"
                    type="password"
                    value={igSessionId}
                    onChange={(e) => setIgSessionId(e.target.value)}
                    placeholder="Tempel nilai cookie sessionid dari browser"
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="source-ig-bridge" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                    Atau URL RSS Bridge (RSS.app / FetchRSS / RSSHub mandiri)
                  </label>
                  <input
                    id="source-ig-bridge"
                    type="url"
                    value={socialBridgeUrl}
                    onChange={(e) => setSocialBridgeUrl(e.target.value)}
                    placeholder="https://rss.app/feeds/xxxx.xml"
                    className="field-input font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {(type === 'tiktok' || type === 'threads') && (
            <div className="space-y-3.5">
              <div>
                <label htmlFor="source-social-user" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Username atau URL Profil {type === 'tiktok' ? 'TikTok' : 'Threads'}
                </label>
                <input
                  id="source-social-user"
                  type="text"
                  required
                  value={socialUser}
                  onChange={(e) => setSocialUser(e.target.value)}
                  placeholder={
                    type === 'tiktok'
                      ? '@akun_tiktok atau https://www.tiktok.com/@akun_tiktok'
                      : '@zuck atau https://www.threads.com/@zuck'
                  }
                  className="field-input font-mono text-xs"
                />
              </div>

              <details className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
                <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]">
                  <span>Opsi lanjutan: URL Bridge RSSHub kustom (opsional)</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                </summary>
                <div className="mt-3">
                  <label htmlFor="source-social-bridge" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                    URL Feed Bridge
                  </label>
                  <input
                    id="source-social-bridge"
                    type="url"
                    value={socialBridgeUrl}
                    onChange={(e) => setSocialBridgeUrl(e.target.value)}
                    placeholder={`https://rsshub.example.com/${type}/user/...`}
                    className="field-input font-mono text-xs"
                  />
                  <p className="mt-1.5 text-[11px] text-[var(--fg-secondary)]">
                    Kosongkan untuk membaca profil publik langsung tanpa server bridge tambahan.
                  </p>
                </div>
              </details>
            </div>
          )}

          {type === 'github-releases' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="source-gh-repo" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Repositori GitHub (owner/repo atau URL)
                </label>
                <input
                  id="source-gh-repo"
                  type="text"
                  required
                  value={ghRepo}
                  onChange={(e) => setGhRepo(e.target.value)}
                  placeholder="mocasus/relay-hub atau https://github.com/owner/repo"
                  className="field-input font-mono text-xs"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--fg-primary)]">
                <input
                  type="checkbox"
                  checked={ghPrereleases}
                  onChange={(e) => setGhPrereleases(e.target.checked)}
                  className="h-4 w-4 accent-[var(--fg-primary)]"
                />
                Sertakan pre-release (alpha / beta / rc)
              </label>
            </div>
          )}

          {type === 'telegram-public' && (
            <div>
              <label htmlFor="source-tg-channel" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Username atau URL Channel Telegram Publik
              </label>
              <input
                id="source-tg-channel"
                type="text"
                required
                value={tgChannel}
                onChange={(e) => setTgChannel(e.target.value)}
                placeholder="@infosemarang atau https://t.me/infosemarang"
                className="field-input font-mono text-xs"
              />
            </div>
          )}

          {type === 'bluesky' && (
            <div>
              <label htmlFor="source-bsky-handle" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Handle atau URL Profil Bluesky
              </label>
              <input
                id="source-bsky-handle"
                type="text"
                required
                value={bskyHandle}
                onChange={(e) => setBskyHandle(e.target.value)}
                placeholder="bsky.app atau akun.bsky.social"
                className="field-input font-mono text-xs"
              />
            </div>
          )}

          {type === 'x' && (
            <div>
              <label htmlFor="source-x-user" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Username atau URL Profil X
              </label>
              <input
                id="source-x-user"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@kulinersemarang atau https://x.com/kulinersemarang"
                className="field-input font-mono text-xs"
              />
            </div>
          )}

          {type === 'youtube' && (
            <div>
              <label htmlFor="source-yt-channel" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Handle YouTube, URL Channel, atau ID (UC...)
              </label>
              <input
                id="source-yt-channel"
                type="text"
                required
                value={ytChannel}
                onChange={(e) => setYtChannel(e.target.value)}
                placeholder="@nexcarlos atau https://www.youtube.com/@namachannel"
                className="field-input font-mono text-xs"
              />
            </div>
          )}

          {type === 'rss' && (
            <div>
              <label htmlFor="source-rss-url" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                URL RSS / Atom Feed
              </label>
              <input
                id="source-rss-url"
                type="url"
                required
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://github.blog/feed/"
                className="field-input font-mono text-xs"
              />
            </div>
          )}

          {type === 'webhook' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="source-wh-author" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Nama Pengirim Default (Opsional)
                </label>
                <input
                  id="source-wh-author"
                  type="text"
                  value={webhookAuthor}
                  onChange={(e) => setWebhookAuthor(e.target.value)}
                  placeholder="Contoh: Bot n8n / Scraper IG"
                  className="field-input text-xs"
                />
              </div>
              <p className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--fg-secondary)]">
                POST JSON: {'{"title":"...", "text":"...", "url":"...", "media":[{"type":"image","url":"..."}]}'}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 items-start gap-4 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-2">
            <div className={type === 'webhook' ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
              <label htmlFor="source-label" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Label Sumber (Opsional)
              </label>
              <input
                id="source-label"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === 'webhook' ? 'Contoh: Webhook Berita n8n' : 'Otomatis dari nama akun / feed'}
                className="field-input text-xs"
              />
            </div>

            {type !== 'webhook' && (
              <div className="min-w-0">
                <label htmlFor="source-interval" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Interval Cek (detik)
                </label>
                <input
                  id="source-interval"
                  type="number"
                  min={30}
                  max={86400}
                  value={pollIntervalSec}
                  onChange={(e) => setPollIntervalSec(Number(e.target.value))}
                  className="field-input font-mono text-xs tabular-nums"
                />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {INTERVAL_PRESETS.map((preset) => (
                    <button
                      key={preset.sec}
                      type="button"
                      onClick={() => setPollIntervalSec(preset.sec)}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] tabular-nums transition-colors ${
                        pollIntervalSec === preset.sec
                          ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setDrawerMode(null)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Menyimpan...' : `Simpan ${activePlatform.label}`}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Bulk X Accounts Drawer */}
      <Drawer
        open={drawerMode === 'bulk'}
        onClose={() => setDrawerMode(null)}
        title="Bulk Import Akun X"
        subtitle="Tambahkan banyak akun X sekaligus dan hubungkan otomatis ke saluran tujuan."
      >
        <form onSubmit={handleBulkImport} className="space-y-5">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="bulk-x-list" className="text-xs font-medium text-[var(--fg-secondary)]">
                Daftar Username / URL X (1 per baris atau pisahkan koma)
              </label>
              <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                {parsedBulkHandles.length} akun
              </span>
            </div>
            <textarea
              id="bulk-x-list"
              rows={6}
              required
              value={bulkRaw}
              onChange={(e) => setBulkRaw(e.target.value)}
              placeholder={'@infokuliner_smg\n@jajanangunpat\nhttps://x.com/makansemarang'}
              className="field-input font-mono text-xs"
            />
          </div>

          <div>
            <label htmlFor="bulk-interval" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Interval Cek (detik)
            </label>
            <input
              id="bulk-interval"
              type="number"
              min={30}
              max={86400}
              value={bulkIntervalSec}
              onChange={(e) => setBulkIntervalSec(Number(e.target.value))}
              className="field-input font-mono tabular-nums"
            />
            <p className="mt-1 text-[11px] text-[var(--fg-secondary)]">
              Baseline seed otomatis diberi jeda 2.5 detik antar akun agar aman dari rate-limit X.
            </p>
          </div>

          <div>
            <label htmlFor="bulk-dest" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Langsung Buat Route ke Tujuan (Opsional)
            </label>
            <select
              id="bulk-dest"
              value={bulkDestId}
              onChange={(e) => setBulkDestId(e.target.value)}
              className="field-input"
            >
              <option value="">-- Tidak usah buat route dulu --</option>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  [{d.type}] {d.name}
                </option>
              ))}
            </select>
          </div>

          {bulkDestId && (
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={bulkAutoPublish}
                onChange={(e) => setBulkAutoPublish(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Auto-publish langsung (matikan jika ingin masuk Draft Review)
            </label>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setDrawerMode(null)} className="btn-secondary">
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || parsedBulkHandles.length === 0}
              className="btn-primary"
            >
              {submitting ? 'Mengimpor...' : `Impor ${parsedBulkHandles.length || ''} Akun X`}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Rich Media & Selective Post Preview Drawer */}
      <PostPreviewDrawer
        open={Boolean(preview)}
        sourceId={preview?.sourceId ?? null}
        sourceName={preview?.sourceName ?? ''}
        posts={preview?.posts ?? []}
        destinations={destinations}
        xConfigured={xConfigured}
        onClose={() => setPreview(null)}
        onOpenSettings={onOpenSettings}
        onPublished={onReload}
        onNotify={onNotify}
      />

      <SmartAddModal
        entry={smartAddTarget?.entry ?? null}
        destinations={destinations}
        adding={smartAddTarget !== null && addingCatalogKey === smartAddTarget.key}
        onClose={() => setSmartAddTarget(null)}
        onConfirm={(destinationIds) => void handleSmartAddConfirm(destinationIds)}
      />
    </div>
  );
}
