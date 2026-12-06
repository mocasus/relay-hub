import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Edit3,
  GitBranch,
  Link2,
  Plus,
  QrCode,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  DestinationRecord,
  DestinationType,
  RouteRecord,
  WhatsAppChannelInfo,
  WhatsAppSessionStatus,
} from '../../../src/shared/types';
import { api } from '../api';
import { Drawer } from './Drawer';
import { PlatformIcon } from './PlatformIcon';
import { PrivacyValue } from './PrivacyValue';
import { RefreshButton } from './RefreshButton';

interface DestinationsTabProps {
  destinations: DestinationRecord[];
  routes: RouteRecord[];
  whatsappStatus: WhatsAppSessionStatus | null;
  privacyHidden: boolean;
  onOpenQr: () => void;
  onNavigateRoutes: () => void;
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const PLATFORM_META: Record<
  DestinationType,
  {
    label: string;
    shortLabel: string;
    accent: string;
    tintBg: string;
    tintBorder: string;
    idLabel: string;
  }
> = {
  'whatsapp-channel': {
    label: 'Saluran WhatsApp',
    shortLabel: 'WhatsApp',
    accent: '#25D366',
    tintBg: 'rgba(37, 211, 102, 0.1)',
    tintBorder: 'rgba(37, 211, 102, 0.24)',
    idLabel: 'JID',
  },
  telegram: {
    label: 'Telegram Channel',
    shortLabel: 'Telegram',
    accent: '#229ED9',
    tintBg: 'rgba(34, 158, 217, 0.1)',
    tintBorder: 'rgba(34, 158, 217, 0.24)',
    idLabel: 'Chat',
  },
  discord: {
    label: 'Discord Webhook',
    shortLabel: 'Discord',
    accent: '#5865F2',
    tintBg: 'rgba(88, 101, 242, 0.11)',
    tintBorder: 'rgba(88, 101, 242, 0.26)',
    idLabel: 'Hook',
  },
};

export function DestinationsTab({
  destinations,
  routes,
  whatsappStatus,
  privacyHidden,
  onOpenQr,
  onNavigateRoutes,
  onReload,
  onNotify,
}: DestinationsTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingDestId, setEditingDestId] = useState<string | null>(null);
  const [type, setType] = useState<DestinationType>('whatsapp-channel');
  const [name, setName] = useState('');
  const [channelJid, setChannelJid] = useState('');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  const [filterType, setFilterType] = useState<'' | DestinationType>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSavedDiscovered, setShowSavedDiscovered] = useState(false);

  const [discoveredChannels, setDiscoveredChannels] = useState<WhatsAppChannelInfo[]>([]);
  const [hasDiscovered, setHasDiscovered] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [addingAllWa, setAddingAllWa] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isWaConnected = whatsappStatus?.status === 'CONNECTED';

  const savedChannelJids = useMemo(
    () =>
      new Set(
        destinations
          .filter((d) => d.type === 'whatsapp-channel')
          .map((d) => String((d.config as { channelJid?: string }).channelJid ?? '').trim())
      ),
    [destinations]
  );

  const routeCountByDest = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of routes) {
      map.set(r.destinationId, (map.get(r.destinationId) ?? 0) + 1);
    }
    return map;
  }, [routes]);

  const counts = useMemo(
    () => ({
      total: destinations.length,
      active: destinations.filter((d) => d.enabled).length,
      wa: destinations.filter((d) => d.type === 'whatsapp-channel').length,
      tg: destinations.filter((d) => d.type === 'telegram').length,
      dc: destinations.filter((d) => d.type === 'discord').length,
    }),
    [destinations]
  );

  const unsavedDiscovered = useMemo(
    () => discoveredChannels.filter((ch) => !savedChannelJids.has(ch.id)),
    [discoveredChannels, savedChannelJids]
  );

  const visibleDiscovered = showSavedDiscovered ? discoveredChannels : unsavedDiscovered;

  const filteredDestinations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return destinations.filter((d) => {
      if (filterType && d.type !== filterType) return false;
      if (!q) return true;
      const summary =
        d.type === 'whatsapp-channel'
          ? String((d.config as { channelJid?: string }).channelJid ?? '')
          : d.type === 'telegram'
            ? String((d.config as { chatId?: string }).chatId ?? '')
            : 'discord webhook';
      return d.name.toLowerCase().includes(q) || summary.toLowerCase().includes(q);
    });
  }, [destinations, filterType, searchQuery]);

  const discoverChannels = useCallback(
    async (silentIfEmpty = false) => {
      if (!isWaConnected) {
        if (!silentIfEmpty) {
          onNotify('Hubungkan WhatsApp lewat Scan QR terlebih dahulu.', true);
          onOpenQr();
        }
        return;
      }

      setDiscovering(true);
      try {
        const res = await api.listWhatsAppChannels();
        const list = Array.isArray(res.channels) ? res.channels : [];
        setDiscoveredChannels(list);
        setHasDiscovered(true);
        if (!silentIfEmpty) {
          if (list.length === 0) {
            onNotify(
              'Tidak ditemukan saluran Owner/Admin otomatis. Tempel link saluran lewat "Tambah Tujuan".',
              true
            );
          } else {
            onNotify(`Ditemukan ${list.length} Saluran WhatsApp.`);
          }
        }
      } catch (err) {
        if (!silentIfEmpty) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        setDiscovering(false);
      }
    },
    [isWaConnected, onNotify, onOpenQr]
  );

  useEffect(() => {
    if (isWaConnected && !hasDiscovered) {
      void discoverChannels(true);
    }
  }, [isWaConnected, hasDiscovered, discoverChannels]);

  function openCreateDrawer(defaultType: DestinationType = 'whatsapp-channel') {
    setEditingDestId(null);
    setType(defaultType);
    setName('');
    setChannelJid('');
    setBotToken('');
    setChatId('');
    setWebhookUrl('');
    setDrawerOpen(true);
  }

  function openEditDrawer(dest: DestinationRecord) {
    setEditingDestId(dest.id);
    setType(dest.type);
    setName(dest.name);
    if (dest.type === 'whatsapp-channel') {
      setChannelJid(String((dest.config as { channelJid?: string }).channelJid ?? ''));
      setBotToken('');
      setChatId('');
      setWebhookUrl('');
    } else if (dest.type === 'telegram') {
      setBotToken(String((dest.config as { botToken?: string }).botToken ?? ''));
      setChatId(String((dest.config as { chatId?: string }).chatId ?? ''));
      setChannelJid('');
      setWebhookUrl('');
    } else {
      setWebhookUrl(String((dest.config as { webhookUrl?: string }).webhookUrl ?? ''));
      setChannelJid('');
      setBotToken('');
      setChatId('');
    }
    setDrawerOpen(true);
  }

  async function handleQuickAddChannel(ch: WhatsAppChannelInfo) {
    setBusyId(ch.id);
    try {
      await api.createDestination({
        type: 'whatsapp-channel',
        name: ch.name,
        config: { channelJid: ch.id, channelName: ch.name },
      });
      onNotify(`Saluran "${ch.name}" ditambahkan.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddAllDiscovered() {
    if (unsavedDiscovered.length === 0) return;
    setAddingAllWa(true);
    let added = 0;
    try {
      for (const ch of unsavedDiscovered) {
        await api.createDestination({
          type: 'whatsapp-channel',
          name: ch.name,
          config: { channelJid: ch.id, channelName: ch.name },
        });
        added += 1;
      }
      onNotify(`${added} Saluran WhatsApp berhasil ditambahkan sekaligus.`);
      onReload();
    } catch (err) {
      onNotify(
        `Berhasil ${added} saluran, sebagian gagal: ${err instanceof Error ? err.message : String(err)}`,
        true
      );
      if (added > 0) onReload();
    } finally {
      setAddingAllWa(false);
    }
  }

  async function handleResolveChannelLink() {
    if (!channelJid.trim()) {
      onNotify('Masukkan link undangan saluran atau JID @newsletter dulu.', true);
      return;
    }
    setResolving(true);
    try {
      const { channel } = await api.resolveWhatsAppChannel(channelJid.trim());
      setChannelJid(channel.id);
      if (!name.trim()) setName(channel.name);
      onNotify(`Saluran ditemukan: "${channel.name}" (${channel.id}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setResolving(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const config =
        type === 'whatsapp-channel'
          ? { channelJid: channelJid.trim() }
          : type === 'telegram'
            ? { botToken: botToken.trim(), chatId: chatId.trim() }
            : { webhookUrl: webhookUrl.trim() };

      if (editingDestId) {
        await api.updateDestination(editingDestId, { name: name.trim(), config });
        onNotify(`Tujuan "${name.trim()}" diperbarui.`);
      } else {
        await api.createDestination({ type, name: name.trim(), config });
        onNotify('Tujuan disimpan.');
      }

      setName('');
      setChannelJid('');
      setBotToken('');
      setChatId('');
      setWebhookUrl('');
      setEditingDestId(null);
      setDrawerOpen(false);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleEnabled(dest: DestinationRecord) {
    setBusyId(dest.id);
    try {
      await api.updateDestination(dest.id, { enabled: !dest.enabled });
      onNotify(dest.enabled ? `"${dest.name}" dijeda.` : `"${dest.name}" diaktifkan kembali.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleTestSend(dest: DestinationRecord) {
    setBusyId(dest.id);
    try {
      const res = await api.testDestination(dest.id);
      onNotify(`Pesan tes terkirim ke "${dest.name}" (ID: ${res.externalMessageId}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(dest: DestinationRecord) {
    if (!window.confirm(`Hapus tujuan "${dest.name}"?`)) return;
    setBusyId(dest.id);
    try {
      await api.deleteDestination(dest.id);
      onNotify(`Tujuan ${dest.name} dihapus.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyId(id: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
      onNotify('ID tujuan disalin ke clipboard.');
    } catch {
      onNotify('Gagal menyalin ke clipboard.', true);
    }
  }

  const filterTabs: Array<{
    value: '' | DestinationType;
    label: string;
    count: number;
    platform?: DestinationType;
  }> = [
    { value: '', label: 'Semua', count: counts.total },
    { value: 'whatsapp-channel', label: 'Saluran WA', count: counts.wa, platform: 'whatsapp-channel' },
    { value: 'telegram', label: 'Telegram', count: counts.tg, platform: 'telegram' },
    { value: 'discord', label: 'Discord', count: counts.dc, platform: 'discord' },
  ];

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
              Destinations
            </h1>
            {counts.total > 0 && (
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                {counts.active}/{counts.total} aktif
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Kelola Saluran WhatsApp, Telegram Channel, dan Discord Webhook yang menerima kiriman dari RelayHub.
          </p>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:items-center">
          <RefreshButton
            onClick={() => discoverChannels(false)}
            loading={discovering}
            label={discovering ? 'Memindai...' : 'Pindai WA'}
            doneLabel="Terpindai"
            className="btn-secondary whitespace-nowrap"
          />
          <button
            type="button"
            onClick={() => openCreateDrawer('whatsapp-channel')}
            className="btn-primary whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            Tambah Tujuan
          </button>
        </div>
      </div>

      {/* WhatsApp Offline Callout */}
      {!isWaConnected && whatsappStatus && (
        <div className="surface-panel flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
              style={{
                backgroundColor: PLATFORM_META['whatsapp-channel'].tintBg,
                borderColor: PLATFORM_META['whatsapp-channel'].tintBorder,
              }}
            >
              <PlatformIcon platform="whatsapp-channel" size={16} branded />
            </div>
            <div>
              <p className="text-xs font-medium text-[var(--fg-primary)]">
                WhatsApp belum terhubung ({whatsappStatus.status})
              </p>
              <p className="text-xs text-[var(--fg-secondary)]">
                Tautkan perangkat dulu untuk memindai daftar Saluran WA secara otomatis.
              </p>
            </div>
          </div>
          <button type="button" onClick={onOpenQr} className="btn-primary !min-h-8 shrink-0 !text-xs">
            <QrCode className="h-3.5 w-3.5" />
            Scan QR
          </button>
        </div>
      )}

      {/* Compact Auto-Discovery Shelf (focuses on unsaved channels, never duplicates saved cards) */}
      {discoveredChannels.length > 0 && (unsavedDiscovered.length > 0 || showSavedDiscovered) && (
        <section className="surface-panel stagger-1 space-y-3.5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-[var(--signal-live)] live-dot" />
              <h2 className="text-xs font-semibold text-[var(--fg-primary)]">
                {unsavedDiscovered.length > 0
                  ? `${unsavedDiscovered.length} Saluran WA Baru Siap Ditambahkan`
                  : `Semua ${discoveredChannels.length} Saluran WA Sudah Tersimpan`}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {discoveredChannels.length > unsavedDiscovered.length && (
                <button
                  type="button"
                  onClick={() => setShowSavedDiscovered((v) => !v)}
                  className="font-mono text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:underline"
                >
                  {showSavedDiscovered
                    ? 'Sembunyikan yg tersimpan'
                    : `Lihat semua (${discoveredChannels.length})`}
                </button>
              )}
              {unsavedDiscovered.length > 1 && (
                <button
                  type="button"
                  disabled={addingAllWa}
                  onClick={() => void handleAddAllDiscovered()}
                  className="btn-primary !min-h-7 !px-2.5 !text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  {addingAllWa ? 'Menambahkan...' : `Tambah Semua (${unsavedDiscovered.length})`}
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleDiscovered.map((ch) => {
              const alreadyAdded = savedChannelJids.has(ch.id);
              return (
                <div
                  key={ch.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 transition-colors hover:border-[var(--border-strong)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <PlatformIcon platform="whatsapp-channel" size={13} branded />
                      <span className="truncate text-xs font-medium text-[var(--fg-primary)]">
                        {ch.name}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-[var(--fg-secondary)]">
                      {ch.role && (
                        <span className="rounded bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                          {ch.role}
                        </span>
                      )}
                      {typeof ch.subscribersCount === 'number' && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Users className="h-2.5 w-2.5" />
                          {ch.subscribersCount.toLocaleString('id-ID')}
                        </span>
                      )}
                    </div>
                  </div>

                  {alreadyAdded ? (
                    <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-[var(--signal-live)]">
                      <Check className="h-3 w-3" />
                      Ada
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === ch.id || addingAllWa}
                      onClick={() => void handleQuickAddChannel(ch)}
                      className="btn-secondary !min-h-7 shrink-0 !px-2.5 !text-[11px]"
                    >
                      <Plus className="h-3 w-3" />
                      {busyId === ch.id ? '...' : 'Tambah'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Interactive Platform Filter Tabs + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((tabItem) => {
            const active = filterType === tabItem.value;
            return (
              <button
                key={tabItem.value || 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => setFilterType(tabItem.value)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                }`}
              >
                {tabItem.platform && <PlatformIcon platform={tabItem.platform} size={13} branded />}
                <span>{tabItem.label}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">{tabItem.count}</span>
              </button>
            );
          })}
        </div>

        {destinations.length > 0 && (
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau ID saluran..."
              aria-label="Cari tujuan tersimpan"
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
      </div>

      {/* 2-Column Bento Destination Cards */}
      {filteredDestinations.length === 0 ? (
        <div className="surface-panel py-14 text-center">
          <p className="text-sm font-medium text-[var(--fg-primary)]">
            {destinations.length === 0
              ? 'Belum ada tujuan pengiriman tersimpan'
              : 'Tidak ada tujuan yang cocok dengan filter'}
          </p>
          <p className="mt-1 text-xs text-[var(--fg-secondary)]">
            {destinations.length === 0
              ? 'Tambahkan Saluran WhatsApp, Channel Telegram, atau Discord Webhook untuk mulai menerima auto-post.'
              : 'Coba ubah filter platform atau kata kunci pencarian.'}
          </p>
          {destinations.length === 0 && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => openCreateDrawer('whatsapp-channel')}
                className="btn-primary !min-h-8 !text-xs"
              >
                <PlatformIcon platform="whatsapp-channel" size={13} branded />
                Saluran WA
              </button>
              <button
                type="button"
                onClick={() => openCreateDrawer('telegram')}
                className="btn-secondary !min-h-8 !text-xs"
              >
                <PlatformIcon platform="telegram" size={13} branded />
                Telegram
              </button>
              <button
                type="button"
                onClick={() => openCreateDrawer('discord')}
                className="btn-secondary !min-h-8 !text-xs"
              >
                <PlatformIcon platform="discord" size={13} branded />
                Discord
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredDestinations.map((d) => {
            const meta = PLATFORM_META[d.type];
            const routeCount = routeCountByDest.get(d.id) ?? 0;
            const targetSummary =
              d.type === 'whatsapp-channel'
                ? String((d.config as { channelJid?: string }).channelJid ?? '')
                : d.type === 'telegram'
                  ? String((d.config as { chatId?: string }).chatId ?? '')
                  : 'Discord Webhook (Terenkripsi)';

            const copyableValue =
              d.type === 'whatsapp-channel'
                ? String((d.config as { channelJid?: string }).channelJid ?? '')
                : d.type === 'telegram'
                  ? String((d.config as { chatId?: string }).chatId ?? '')
                  : '';

            return (
              <article
                key={d.id}
                className={`surface-panel relative flex flex-col justify-between overflow-hidden transition-colors hover:border-[var(--border-strong)] ${
                  d.enabled ? '' : 'opacity-65'
                }`}
              >
                {/* Subtle 2px Platform Identity Top Rail */}
                <div
                  aria-hidden="true"
                  className="h-[2px] w-full"
                  style={{
                    backgroundColor: d.enabled ? meta.accent : 'var(--border-hairline)',
                    opacity: d.enabled ? 0.8 : 0.4,
                  }}
                />

                <div className="space-y-3.5 p-4">
                  {/* Card Top: Emblem + Title + Toggle */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                        style={{ backgroundColor: meta.tintBg, borderColor: meta.tintBorder }}
                      >
                        <PlatformIcon platform={d.type} size={18} branded />
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                          {d.name}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
                            {meta.label}
                          </span>
                          <span className="text-[var(--border-strong)]">·</span>
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                              d.enabled ? 'text-[var(--signal-live)]' : 'text-[var(--fg-secondary)]'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                d.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                              }`}
                            />
                            {d.enabled ? 'Aktif' : 'Dijeda'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={d.enabled}
                      data-checked={d.enabled}
                      disabled={busyId === d.id}
                      onClick={() => void handleToggleEnabled(d)}
                      aria-label={d.enabled ? `Jeda ${d.name}` : `Aktifkan ${d.name}`}
                      className="toggle-switch"
                    >
                      <span className="toggle-switch-knob" />
                    </button>
                  </div>

                  {/* Recessed Identifier Strip */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2 font-mono text-xs">
                      <span className="shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--fg-secondary)]">
                        {meta.idLabel}
                      </span>
                      <span className="min-w-0 truncate text-[var(--fg-secondary)]">
                        <PrivacyValue value={targetSummary} hidden={privacyHidden} label="ID tujuan" />
                      </span>
                    </div>

                    {copyableValue && !privacyHidden && (
                      <button
                        type="button"
                        onClick={() => void handleCopyId(d.id, copyableValue)}
                        aria-label={`Salin ID ${d.name}`}
                        title="Salin ID"
                        className="shrink-0 rounded p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]"
                      >
                        {copiedId === d.id ? (
                          <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Card Footer: Route Usage + Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={onNavigateRoutes}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    <span>
                      {routeCount > 0 ? `${routeCount} route terhubung` : 'Belum ada route'}
                    </span>
                    <ArrowUpRight className="h-3 w-3 opacity-65" />
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleTestSend(d)}
                      className="btn-secondary !min-h-7 !px-2.5 !text-xs"
                    >
                      <Send className="h-3 w-3" />
                      {busyId === d.id ? 'Kirim...' : 'Tes'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => openEditDrawer(d)}
                      className="btn-secondary !min-h-7 !px-2.5 !text-xs"
                    >
                      <Edit3 className="h-3 w-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleDelete(d)}
                      className="btn-danger !min-h-7 !px-2"
                      aria-label={`Hapus ${d.name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingDestId ? 'Edit Tujuan Pengiriman' : 'Tambah Tujuan'}
        subtitle="Saluran WhatsApp, Telegram Channel, atau Discord Webhook."
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {!editingDestId && (
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--fg-secondary)]">Platform</p>
              <div className="segmented-track w-full">
                <button
                  type="button"
                  data-active={type === 'whatsapp-channel'}
                  onClick={() => setType('whatsapp-channel')}
                  className="segmented-item flex-1 justify-center"
                >
                  <PlatformIcon platform="whatsapp-channel" size={14} branded />
                  Saluran WA
                </button>
                <button
                  type="button"
                  data-active={type === 'telegram'}
                  onClick={() => setType('telegram')}
                  className="segmented-item flex-1 justify-center"
                >
                  <PlatformIcon platform="telegram" size={14} branded />
                  Telegram
                </button>
                <button
                  type="button"
                  data-active={type === 'discord'}
                  onClick={() => setType('discord')}
                  className="segmented-item flex-1 justify-center"
                >
                  <PlatformIcon platform="discord" size={14} branded />
                  Discord
                </button>
              </div>
            </div>
          )}

          {type === 'whatsapp-channel' && (
            <div className="space-y-2">
              <label htmlFor="dest-wa-jid" className="block text-xs font-medium text-[var(--fg-secondary)]">
                Link Undangan Saluran atau JID <code className="font-mono">@newsletter</code>
              </label>
              <div className="flex gap-2">
                <input
                  id="dest-wa-jid"
                  type="text"
                  required
                  value={channelJid}
                  onChange={(e) => setChannelJid(e.target.value)}
                  placeholder="https://whatsapp.com/channel/..."
                  className="field-input font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={resolving || !channelJid.trim()}
                  onClick={() => void handleResolveChannelLink()}
                  className="btn-secondary shrink-0 !text-xs"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  {resolving ? 'Cek...' : 'Cek Link'}
                </button>
              </div>
              <p className="text-[11px] text-[var(--fg-secondary)]">
                Klik &quot;Cek Link&quot; untuk mengisi JID dan nama saluran secara otomatis.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="dest-name" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Nama Tujuan
            </label>
            <input
              id="dest-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Saluran Info Teknologi"
              className="field-input"
            />
          </div>

          {type === 'telegram' && (
            <>
              <div>
                <label htmlFor="dest-tg-token" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Telegram Bot Token
                </label>
                <input
                  id="dest-tg-token"
                  type="password"
                  required
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder="123456:ABC-DEF..."
                  className="field-input font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="dest-tg-chat" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Channel / Chat ID
                </label>
                <input
                  id="dest-tg-chat"
                  type="text"
                  required
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="@namachannel atau -1001234567"
                  className="field-input font-mono text-xs"
                />
              </div>
            </>
          )}

          {type === 'discord' && (
            <div>
              <label htmlFor="dest-dc-url" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Discord Webhook URL
              </label>
              <input
                id="dest-dc-url"
                type="url"
                required
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/..."
                className="field-input font-mono text-xs"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Menyimpan...' : editingDestId ? 'Simpan Perubahan' : 'Simpan Tujuan'}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
