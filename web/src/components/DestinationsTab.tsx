import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Copy, Edit3, Link2, Plus, QrCode, Search, Send, Trash2, X } from 'lucide-react';
import type {
  DestinationRecord,
  DestinationType,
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
  whatsappStatus: WhatsAppSessionStatus | null;
  privacyHidden: boolean;
  onOpenQr: () => void;
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const TYPE_FILTERS: Array<{ value: '' | DestinationType; label: string }> = [
  { value: '', label: 'Semua' },
  { value: 'whatsapp-channel', label: 'WhatsApp' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'discord', label: 'Discord' },
];

export function DestinationsTab({
  destinations,
  whatsappStatus,
  privacyHidden,
  onOpenQr,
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

  const counts = useMemo(
    () => ({
      total: destinations.length,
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

  function openCreateDrawer() {
    setEditingDestId(null);
    setType('whatsapp-channel');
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

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
            Destinations
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Kelola Saluran WhatsApp, Telegram Channel, dan Discord Webhook tujuan auto-post.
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
          <button type="button" onClick={openCreateDrawer} className="btn-primary whitespace-nowrap">
            <Plus className="h-3.5 w-3.5 shrink-0" />
            Tambah Tujuan
          </button>
        </div>
      </div>

      {/* Platform Summary Strip */}
      <section className="surface-panel stagger-1 grid grid-cols-2 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-4 sm:divide-x">
        <div className="px-4 py-3.5">
          <span className="block text-xs text-[var(--fg-secondary)]">Total Tujuan</span>
          <span className="mt-1.5 block font-mono text-2xl font-semibold tabular-nums text-[var(--fg-primary)]">
            {counts.total}
          </span>
        </div>
        <div className="border-l border-[var(--border-hairline)] px-4 py-3.5 sm:border-l-0">
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--fg-secondary)]">
            <PlatformIcon platform="whatsapp-channel" size={13} branded />
            Saluran WA
          </span>
          <span className="mt-1.5 block font-mono text-2xl font-semibold tabular-nums text-[var(--fg-primary)]">
            {counts.wa}
          </span>
        </div>
        <div className="border-t border-[var(--border-hairline)] px-4 py-3.5 sm:border-t-0">
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--fg-secondary)]">
            <PlatformIcon platform="telegram" size={13} branded />
            Telegram
          </span>
          <span className="mt-1.5 block font-mono text-2xl font-semibold tabular-nums text-[var(--fg-primary)]">
            {counts.tg}
          </span>
        </div>
        <div className="border-t border-l border-[var(--border-hairline)] px-4 py-3.5 sm:border-t-0 sm:border-l-0">
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--fg-secondary)]">
            <PlatformIcon platform="discord" size={13} branded />
            Discord
          </span>
          <span className="mt-1.5 block font-mono text-2xl font-semibold tabular-nums text-[var(--fg-primary)]">
            {counts.dc}
          </span>
        </div>
      </section>

      {!isWaConnected && whatsappStatus && (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <PlatformIcon platform="whatsapp-channel" size={16} branded />
            <p className="text-xs text-[var(--fg-secondary)]">
              WhatsApp belum terhubung ({whatsappStatus.status}). Tautkan dulu untuk memindai daftar saluran otomatis.
            </p>
          </div>
          <button type="button" onClick={onOpenQr} className="btn-primary !min-h-8 shrink-0 !text-xs">
            <QrCode className="h-3.5 w-3.5" />
            Scan QR
          </button>
        </div>
      )}

      {/* Auto-Discovered Channels */}
      {discoveredChannels.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--fg-primary)]">
                Saluran WA Terdeteksi ({discoveredChannels.length})
              </h2>
              <p className="text-xs text-[var(--fg-secondary)]">
                Otomatis terdeteksi dari akun WhatsApp yang terhubung sebagai Owner/Admin.
              </p>
            </div>
            {unsavedDiscovered.length > 1 && (
              <button
                type="button"
                disabled={addingAllWa}
                onClick={() => void handleAddAllDiscovered()}
                className="btn-secondary !min-h-8 !px-3 !text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                {addingAllWa ? 'Menambahkan...' : `Tambahkan Semua (${unsavedDiscovered.length})`}
              </button>
            )}
          </div>

          <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
            {discoveredChannels.map((ch) => {
              const alreadyAdded = savedChannelJids.has(ch.id);
              return (
                <div
                  key={ch.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                      <PlatformIcon platform="whatsapp-channel" size={16} branded />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-[var(--fg-primary)]">{ch.name}</span>
                        {ch.role && (
                          <span className="rounded-full border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--signal-live)]">
                            {ch.role}
                          </span>
                        )}
                        {typeof ch.subscribersCount === 'number' && (
                          <span className="font-mono text-xs tabular-nums text-[var(--fg-secondary)]">
                            {ch.subscribersCount.toLocaleString('id-ID')} pengikut
                          </span>
                        )}
                      </div>
                      <p className="truncate font-mono text-xs text-[var(--fg-secondary)]">
                        <PrivacyValue value={ch.id} hidden={privacyHidden} label="JID saluran WhatsApp" />
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {alreadyAdded ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-2.5 py-1 text-xs font-medium text-[var(--signal-live)]">
                        <Check className="h-3.5 w-3.5" />
                        Tersimpan
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === ch.id || addingAllWa}
                        onClick={() => void handleQuickAddChannel(ch)}
                        className="btn-primary !min-h-8 !px-3 !text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {busyId === ch.id ? 'Menyimpan...' : 'Tambahkan'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Saved Destinations */}
      <section className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--fg-primary)]">
              Tujuan Tersimpan ({filteredDestinations.length})
            </h2>
            <div className="segmented-track">
              {TYPE_FILTERS.map((f) => (
                <button
                  key={f.value || 'all'}
                  type="button"
                  data-active={filterType === f.value}
                  onClick={() => setFilterType(f.value)}
                  className="segmented-item !min-h-7 !px-2.5 !text-xs"
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {destinations.length > 2 && (
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari tujuan..."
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

        {filteredDestinations.length === 0 ? (
          <div className="surface-panel py-14 text-center">
            <p className="text-sm text-[var(--fg-secondary)]">
              {destinations.length === 0
                ? 'Belum ada tujuan tersimpan. Pilih saluran di atas atau klik "Tambah Tujuan".'
                : 'Tidak ada tujuan yang cocok dengan filter pencarian.'}
            </p>
            {destinations.length === 0 && (
              <button type="button" onClick={openCreateDrawer} className="btn-primary mt-4 !min-h-8 !text-xs">
                <Plus className="h-3.5 w-3.5" />
                Tambah Tujuan Pertama
              </button>
            )}
          </div>
        ) : (
          <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
            {filteredDestinations.map((d) => {
              const targetSummary =
                d.type === 'whatsapp-channel'
                  ? String((d.config as { channelJid?: string }).channelJid ?? '')
                  : d.type === 'telegram'
                    ? String((d.config as { chatId?: string }).chatId ?? '')
                    : 'Discord Webhook';

              const copyableValue =
                d.type === 'whatsapp-channel'
                  ? String((d.config as { channelJid?: string }).channelJid ?? '')
                  : d.type === 'telegram'
                    ? String((d.config as { chatId?: string }).chatId ?? '')
                    : '';

              const typeLabel =
                d.type === 'whatsapp-channel'
                  ? 'WhatsApp'
                  : d.type === 'telegram'
                    ? 'Telegram'
                    : 'Discord';

              return (
                <div
                  key={d.id}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                      <PlatformIcon platform={d.type} size={16} branded />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-[var(--fg-primary)]">{d.name}</span>
                        <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                          {typeLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-xs text-[var(--fg-secondary)]">
                        <span className="truncate">
                          <PrivacyValue value={targetSummary} hidden={privacyHidden} label="ID tujuan" />
                        </span>
                        {copyableValue && !privacyHidden && (
                          <button
                            type="button"
                            onClick={() => void handleCopyId(d.id, copyableValue)}
                            aria-label={`Salin ID ${d.name}`}
                            title="Salin ID"
                            className="shrink-0 rounded p-0.5 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]"
                          >
                            {copiedId === d.id ? (
                              <Check className="h-3 w-3 text-[var(--signal-live)]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => openEditDrawer(d)}
                      className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleTestSend(d)}
                      className="btn-secondary !min-h-8 !px-3 !text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {busyId === d.id ? 'Mengirim...' : 'Kirim Tes'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleDelete(d)}
                      className="btn-danger !min-h-8 !px-2"
                      aria-label={`Hapus ${d.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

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
