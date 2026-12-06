import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Link2, Plus, QrCode, Send, Trash2 } from 'lucide-react';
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

export function DestinationsTab({
  destinations,
  whatsappStatus,
  privacyHidden,
  onOpenQr,
  onReload,
  onNotify,
}: DestinationsTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [type, setType] = useState<DestinationType>('whatsapp-channel');
  const [name, setName] = useState('');
  const [channelJid, setChannelJid] = useState('');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  const [discoveredChannels, setDiscoveredChannels] = useState<WhatsAppChannelInfo[]>([]);
  const [hasDiscovered, setHasDiscovered] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const isWaConnected = whatsappStatus?.status === 'CONNECTED';

  const savedChannelJids = new Set(
    destinations
      .filter((d) => d.type === 'whatsapp-channel')
      .map((d) => String((d.config as { channelJid?: string }).channelJid ?? '').trim())
  );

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

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const config =
        type === 'whatsapp-channel'
          ? { channelJid: channelJid.trim() }
          : type === 'telegram'
            ? { botToken: botToken.trim(), chatId: chatId.trim() }
            : { webhookUrl: webhookUrl.trim() };

      await api.createDestination({ type, name: name.trim(), config });
      setName('');
      setChannelJid('');
      setBotToken('');
      setChatId('');
      setWebhookUrl('');
      setDrawerOpen(false);
      onNotify('Tujuan disimpan.');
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

  return (
    <div className="space-y-9">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Destinations</h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Saluran WhatsApp, Telegram Channel, dan Discord Webhook tujuan.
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
          <button type="button" onClick={() => setDrawerOpen(true)} className="btn-primary whitespace-nowrap">
            <Plus className="h-3.5 w-3.5 shrink-0" />
            Tambah Tujuan
          </button>
        </div>
      </div>

      {!isWaConnected && whatsappStatus && (
        <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--fg-secondary)]">
            WhatsApp belum terhubung ({whatsappStatus.status}). Tautkan dulu untuk memindai daftar saluran otomatis.
          </p>
          <button type="button" onClick={onOpenQr} className="btn-primary !min-h-8 shrink-0 !text-xs">
            <QrCode className="h-3.5 w-3.5" />
            Scan QR
          </button>
        </div>
      )}

      {/* Auto-Discovered Channels */}
      {discoveredChannels.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium text-[var(--fg-primary)]">
              Saluran WA Terdeteksi ({discoveredChannels.length})
            </h2>
            <span className="text-xs text-[var(--fg-secondary)]">1 klik untuk menambahkan</span>
          </div>

          <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {discoveredChannels.map((ch) => {
              const alreadyAdded = savedChannelJids.has(ch.id);
              return (
                <div
                  key={ch.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <PlatformIcon platform="whatsapp-channel" size={15} branded />
                      <span className="text-sm font-medium text-[var(--fg-primary)]">{ch.name}</span>
                      {ch.role && (
                        <span className="rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--signal-live)]">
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

                  <div className="shrink-0">
                    {alreadyAdded ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--signal-live)]">
                        <Check className="h-3.5 w-3.5" />
                        Tersimpan
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === ch.id}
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
      <section>
        <h2 className="mb-3 text-sm font-medium text-[var(--fg-primary)]">
          Tujuan Tersimpan ({destinations.length})
        </h2>

        {destinations.length === 0 ? (
          <div className="surface-panel py-12 text-center">
            <p className="text-sm text-[var(--fg-secondary)]">
              Belum ada tujuan tersimpan. Pilih saluran di atas atau klik "Tambah Tujuan".
            </p>
          </div>
        ) : (
          <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
            {destinations.map((d) => {
              const targetSummary =
                d.type === 'whatsapp-channel'
                  ? String((d.config as { channelJid?: string }).channelJid ?? '')
                  : d.type === 'telegram'
                    ? String((d.config as { chatId?: string }).chatId ?? '')
                    : 'Discord Webhook';

              const typeLabel =
                d.type === 'whatsapp-channel'
                  ? 'WhatsApp'
                  : d.type === 'telegram'
                    ? 'Telegram'
                    : 'Discord';

              return (
                <div
                  key={d.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <PlatformIcon platform={d.type} size={15} branded />
                      <span className="text-sm font-medium text-[var(--fg-primary)]">{d.name}</span>
                      <span className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                        {typeLabel}
                      </span>
                    </div>
                    <p className="truncate font-mono text-xs text-[var(--fg-secondary)]">
                      <PrivacyValue value={targetSummary} hidden={privacyHidden} label="ID tujuan" />
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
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
        title="Tambah Tujuan"
        subtitle="Saluran WhatsApp, Telegram Channel, atau Discord Webhook."
      >
        <form onSubmit={handleAdd} className="space-y-5">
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
                Klik "Cek Link" untuk mengisi JID dan nama saluran secara otomatis.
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
              placeholder="Contoh: eatery around gunpat"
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
              {submitting ? 'Menyimpan...' : 'Simpan Tujuan'}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
