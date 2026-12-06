import { useMemo, useState, type FormEvent } from 'react';
import { Check, Copy, Eye, Layers, Pause, Play, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import type {
  DestinationRecord,
  PreviewPostItem,
  SourceRecord,
  SourceType,
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { Drawer } from './Drawer';
import { PlatformIcon } from './PlatformIcon';
import { PostPreviewDrawer } from './PostPreviewDrawer';
import { PrivacyValue } from './PrivacyValue';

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
  const [busyId, setBusyId] = useState<string | null>(null);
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
    setBusyId(source.id);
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
      setBusyId(null);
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

  async function handleSync(source: SourceRecord, forceEnqueueLatest = false) {
    setBusyId(source.id);
    try {
      const { result } = await api.syncSource(source.id, forceEnqueueLatest);
      if (forceEnqueueLatest) {
        onNotify(`${source.name}: postingan terbaru masuk antrean kirim (${result.enqueuedCount} job).`);
      } else if (result.seededNow) {
        onNotify(`${source.name}: baseline ${result.fetchedCount} post lama disimpan.`);
      } else {
        onNotify(
          `${source.name}: ${result.fetchedCount} dicek, ${result.newItemsCount} baru, ${result.enqueuedCount} masuk antrean.`
        );
      }
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleTest(source: SourceRecord) {
    setBusyId(source.id);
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
      setBusyId(null);
    }
  }

  async function handleToggle(source: SourceRecord) {
    setBusyId(source.id);
    try {
      await api.updateSource(source.id, { enabled: !source.enabled });
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(source: SourceRecord) {
    if (!window.confirm(`Hapus source "${source.name}" beserta semua route terkait?`)) return;
    setBusyId(source.id);
    try {
      await api.deleteSource(source.id);
      onNotify(`Source ${source.name} dihapus.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  const hasXSource = sources.some((s) => s.type === 'x');

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Sources</h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Pantau X, YouTube, Telegram Publik, Bluesky, RSS Bridge, dan Custom Webhook.
          </p>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:items-center">
          <button
            type="button"
            onClick={() => {
              if (!bulkDestId && destinations.length > 0) setBulkDestId(destinations[0].id);
              setDrawerMode('bulk');
            }}
            className="btn-secondary whitespace-nowrap"
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            Bulk Akun X
          </button>
          <button
            type="button"
            onClick={() => setDrawerMode('single')}
            className="btn-primary whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            Tambah Sumber
          </button>
        </div>
      </div>

      {/* Quick Platform Shortcuts */}
      <div className="flex flex-wrap items-center gap-2" aria-label="Tambah cepat berdasarkan platform">
        {(
          [
            { id: 'x', label: 'X / Twitter', branded: false },
            { id: 'youtube', label: 'YouTube', branded: true },
            { id: 'telegram-public', label: 'Telegram Publik', branded: true },
            { id: 'bluesky', label: 'Bluesky', branded: true },
            { id: 'rss', label: 'RSS / IG-TikTok Bridge', branded: true },
            { id: 'webhook', label: 'Custom Webhook', branded: true },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setType(item.id);
              setDrawerMode('single');
            }}
            className="inline-flex min-h-8 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
          >
            <PlatformIcon platform={item.id} size={13} branded={item.branded} />
            <span>+ {item.label}</span>
          </button>
        ))}
      </div>

      {hasXSource && !xConfigured && (
        <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--fg-secondary)]">
            Akun X masih berjalan di <span className="text-[var(--fg-primary)]">Guest Mode</span>. Pasang Cookie X 1 langkah di Settings agar pembacaan stabil.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-secondary !min-h-8 shrink-0 !px-3 !text-xs"
          >
            Pasang Cookie X
          </button>
        </div>
      )}

      {sources.length === 0 ? (
        <div className="surface-panel py-14 text-center">
          <p className="text-sm font-medium text-[var(--fg-primary)]">Belum ada sumber pantauan</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[var(--fg-secondary)]">
            Pilih salah satu platform di atas atau pakai tombol "Bulk Akun X" untuk memasukkan banyak akun sekaligus.
          </p>
        </div>
      ) : (
        <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
          {sources.map((s) => (
            <div
              key={s.id}
              className="flex flex-col gap-3.5 px-4 py-4 transition-colors hover:bg-[var(--bg-hover)] xl:flex-row xl:items-center xl:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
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
                    {s.type}
                  </span>
                  {!s.enabled && (
                    <span className="font-mono text-[11px] text-[var(--fg-secondary)]">Dijeda</span>
                  )}
                  {!s.seeded && s.type !== 'webhook' && (
                    <span className="font-mono text-[11px] text-[var(--fg-secondary)]">Seeding...</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[var(--fg-secondary)]">
                  {s.type === 'webhook' ? (
                    <span className="max-w-full truncate sm:max-w-md">
                      <PrivacyValue
                        value={getWebhookUrl(s)}
                        hidden={privacyHidden}
                        label="URL rahasia webhook"
                      />
                    </span>
                  ) : (
                    <span>Tiap {s.pollIntervalSec}d</span>
                  )}
                  <span title={formatTime(s.lastPolledAt)}>
                    {s.type === 'webhook' ? 'Push terakhir: ' : 'Cek: '}
                    {formatRelativeTime(s.lastPolledAt)}
                  </span>
                </div>
                {s.lastError && (
                  <p className="break-words text-xs leading-relaxed text-[var(--signal-err)]">
                    {s.lastError}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {s.type === 'webhook' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCopyWebhook(s)}
                      className="btn-secondary !min-h-8 whitespace-nowrap !px-2.5 !text-xs"
                    >
                      {copiedId === s.id ? (
                        <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === s.id ? 'Disalin' : 'Salin URL'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void handleTestWebhook(s)}
                      className="btn-secondary !min-h-8 whitespace-nowrap !px-2.5 !text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Tes Push
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void handleTest(s)}
                      className="btn-secondary !min-h-8 whitespace-nowrap !px-2.5 !text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Pratinjau
                    </button>
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void handleSync(s, false)}
                      className="btn-secondary !min-h-8 whitespace-nowrap !px-2.5 !text-xs"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busyId === s.id ? 'spin-refresh' : ''}`} />
                      {busyId === s.id ? 'Menyinkron...' : 'Sync'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void handleSync(s, true)}
                      className="btn-secondary !min-h-8 whitespace-nowrap !px-2.5 !text-xs"
                      title="Kirim paksa 1 postingan terbaru ke semua route aktif"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Kirim Terbaru
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => void handleToggle(s)}
                  className="btn-ghost !min-h-8 !px-2"
                  aria-label={s.enabled ? 'Jeda sumber' : 'Aktifkan sumber'}
                >
                  {s.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => void handleDelete(s)}
                  className="btn-danger !min-h-8 !px-2"
                  aria-label={`Hapus ${s.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Single Add Source Drawer */}
      <Drawer
        open={drawerMode === 'single'}
        onClose={() => setDrawerMode(null)}
        title="Tambah Sumber"
        subtitle="Pantau akun X, YouTube Channel, RSS/IG/TikTok Bridge, atau Custom Webhook."
      >
        <form onSubmit={handleAdd} className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-medium text-[var(--fg-secondary)]">Platform Sumber</p>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1.5 sm:grid-cols-3">
              {(
                [
                  { id: 'x', label: 'X / Twitter', branded: false },
                  { id: 'youtube', label: 'YouTube', branded: true },
                  { id: 'telegram-public', label: 'Telegram', branded: true },
                  { id: 'bluesky', label: 'Bluesky', branded: true },
                  { id: 'instagram', label: 'Instagram', branded: true },
                  { id: 'tiktok', label: 'TikTok', branded: true },
                  { id: 'threads', label: 'Threads', branded: false },
                  { id: 'github-releases', label: 'GitHub Rel', branded: false },
                  { id: 'rss', label: 'RSS / Bridge', branded: true },
                  { id: 'webhook', label: 'Webhook', branded: true },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-active={type === item.id}
                  onClick={() => setType(item.id)}
                  className="segmented-item justify-center !px-2 !text-xs"
                >
                  <PlatformIcon platform={item.id} size={13} branded={item.branded} />
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {(type === 'instagram' || type === 'tiktok' || type === 'threads') && (
            <div className="space-y-3">
              <div>
                <label htmlFor="source-social-user" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Username atau URL Profil {type === 'instagram' ? 'Instagram' : type === 'tiktok' ? 'TikTok' : 'Threads'}
                </label>
                <input
                  id="source-social-user"
                  type="text"
                  required
                  value={socialUser}
                  onChange={(e) => setSocialUser(e.target.value)}
                  placeholder={type === 'instagram' ? '@infoteknologi' : type === 'tiktok' ? '@akun_tiktok' : '@zuck'}
                  className="field-input font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="source-social-bridge" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  URL Bridge RSSHub Kustom (Opsional — disarankan agar stabil)
                </label>
                <input
                  id="source-social-bridge"
                  type="url"
                  value={socialBridgeUrl}
                  onChange={(e) => setSocialBridgeUrl(e.target.value)}
                  placeholder={`https://rsshub.example.com/${type}/user/...`}
                  className="field-input font-mono text-xs"
                />
              </div>
              {type === 'instagram' && (
                <div>
                  <label htmlFor="source-ig-session" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                    Cookie sessionid Instagram (Opsional)
                  </label>
                  <input
                    id="source-ig-session"
                    type="password"
                    value={igSessionId}
                    onChange={(e) => setIgSessionId(e.target.value)}
                    placeholder="Isi jika ingin akses langsung profil Instagram tanpa bridge"
                    className="field-input font-mono text-xs"
                  />
                </div>
              )}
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
                  placeholder="mocasus/relay-hub"
                  className="field-input font-mono text-xs"
                />
                <p className="mt-1.5 text-[11px] text-[var(--fg-secondary)]">
                  Menggunakan GitHub Releases API resmi gratis tanpa token — otomatis kirim info versi & ringkasan changelog saat rilis baru keluar.
                </p>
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
              <p className="mt-1.5 text-[11px] text-[var(--fg-secondary)]">
                Membaca preview publik <code className="font-mono">t.me/s/...</code> — tanpa perlu Bot Token atau API key Telegram.
              </p>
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
              <p className="mt-1.5 text-[11px] text-[var(--fg-secondary)]">
                Memakai API publik resmi Bluesky — gratis, stabil, dan tanpa login/cookie.
              </p>
            </div>
          )}

          {type === 'x' && (
            <div>
              <label htmlFor="source-x-user" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Username atau URL profil X
              </label>
              <input
                id="source-x-user"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@kulinersemarang"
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
              <p className="mt-1.5 text-[11px] text-[var(--fg-secondary)]">
                Menggunakan Atom Feed resmi YouTube tanpa perlu API key — lengkap dengan judul, deskripsi ringkas, link, dan thumbnail.
              </p>
            </div>
          )}

          {type === 'rss' && (
            <div>
              <label htmlFor="source-rss-url" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                URL RSS / Atom Feed (termasuk IG/TikTok RSSHub Bridge)
              </label>
              <input
                id="source-rss-url"
                type="url"
                required
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://rsshub.app/instagram/user/kulinersemarang"
                className="field-input font-mono text-xs"
              />
              <p className="mt-1.5 text-[11px] text-[var(--fg-secondary)]">
                Mendukung blog/berita RSS standar maupun bridge Instagram/TikTok (RSSHub, RSS-Bridge, FetchRSS).
              </p>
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

          <div>
            <label htmlFor="source-label" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Label (Opsional)
            </label>
            <input
              id="source-label"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={type === 'webhook' ? 'Contoh: Webhook IG Kuliner' : 'Otomatis dari sumber'}
              className="field-input"
            />
          </div>

          {type !== 'webhook' && (
            <div>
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
                className="field-input font-mono tabular-nums"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setDrawerMode(null)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Menyimpan...' : 'Simpan Sumber'}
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
    </div>
  );
}
