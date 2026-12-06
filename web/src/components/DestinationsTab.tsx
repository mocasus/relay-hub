import { useState, type FormEvent } from 'react';
import { Check, Link2, Plus, QrCode, RefreshCw, Send, Trash2 } from 'lucide-react';
import type {
  DestinationRecord,
  DestinationType,
  WhatsAppChannelInfo,
  WhatsAppSessionStatus,
} from '../../../src/shared/types';
import { api } from '../api';
import { Drawer } from './Drawer';

interface DestinationsTabProps {
  destinations: DestinationRecord[];
  whatsappStatus: WhatsAppSessionStatus | null;
  onOpenQr: () => void;
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function DestinationsTab({
  destinations,
  whatsappStatus,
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

  const savedChannelJids = new Set(
    destinations
      .filter((d) => d.type === 'whatsapp-channel')
      .map((d) => String((d.config as { channelJid?: string }).channelJid ?? '').trim())
  );

  async function handleDiscoverChannels() {
    if (whatsappStatus && whatsappStatus.status !== 'CONNECTED') {
      onNotify('WhatsApp belum terhubung. Scan QR terlebih dahulu agar daftar saluran bisa diambil.', true);
      onOpenQr();
      return;
    }

    setDiscovering(true);
    try {
      const res = await api.listWhatsAppChannels();
      setDiscoveredChannels(res.channels);
      setHasDiscovered(true);
      if (res.channels.length === 0) {
        onNotify(
          'Tidak ditemukan saluran berstatus Owner/Admin di akun ini. Kamu tetap bisa tempel link undangan saluran lewat tombol "Tambah Tujuan".',
          true
        );
      } else {
        onNotify(`Ditemukan ${res.channels.length} Saluran WhatsApp yang kamu kelola.`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDiscovering(false);
    }
  }

  async function handleQuickAddChannel(ch: WhatsAppChannelInfo) {
    setBusyId(ch.id);
    try {
      await api.createDestination({
        type: 'whatsapp-channel',
        name: ch.name,
        config: { channelJid: ch.id, channelName: ch.name },
      });
      onNotify(`Saluran "${ch.name}" ditambahkan ke daftar tujuan.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolveChannelLink() {
    if (!channelJid.trim()) {
      onNotify('Masukkan link undangan saluran atau JID @newsletter terlebih dahulu.', true);
      return;
    }
    setResolving(true);
    try {
      const { channel } = await api.resolveWhatsAppChannel(channelJid.trim());
      setChannelJid(channel.id);
      if (!name.trim()) setName(channel.name);
      onNotify(`Saluran terverifikasi: "${channel.name}" (${channel.id}).`);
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
      onNotify('Tujuan publikasi berhasil disimpan.');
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
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#525048]">
            Publikasi
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#161614]">Destinations</h2>
          <p className="mt-1 text-sm text-[#525048]">
            Saluran WhatsApp (<code className="font-mono text-xs">@newsletter</code>), Telegram Channel, dan Discord Webhook.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDiscoverChannels()}
            disabled={discovering}
            className="btn-secondary"
          >
            <RefreshCw className={`h-4 w-4 ${discovering ? 'spin-safe' : ''}`} />
            {discovering ? 'Memindai Saluran...' : 'Ambil Saluran WA Saya'}
          </button>
          <button type="button" onClick={() => setDrawerOpen(true)} className="btn-primary">
            <Plus className="h-4 w-4" />
            Tambah Tujuan
          </button>
        </div>
      </div>

      {/* WhatsApp Not Connected Hint */}
      {whatsappStatus && whatsappStatus.status !== 'CONNECTED' && (
        <div className="flex flex-col gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[#92400E]">
            WhatsApp belum terhubung ({whatsappStatus.status}). Tautkan dulu agar bisa ambil daftar Saluran WA otomatis atau mengirim pesan.
          </p>
          <button type="button" onClick={onOpenQr} className="btn-secondary !min-h-8 shrink-0 !text-xs">
            <QrCode className="h-3.5 w-3.5" />
            Scan QR Sekarang
          </button>
        </div>
      )}

      {/* Auto-Discovered WhatsApp Channels Panel */}
      {hasDiscovered && discoveredChannels.length > 0 && (
        <section className="panel-surface overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#DCD7CA] bg-[#FAF9F5] px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-[#161614]">
                Saluran WhatsApp yang Kamu Kelola ({discoveredChannels.length})
              </h3>
              <p className="text-xs text-[#525048]">
                Klik Tambahkan untuk langsung menyimpan ke daftar tujuan tanpa salin JID manual.
              </p>
            </div>
          </div>
          <div className="divide-y divide-[#DCD7CA]">
            {discoveredChannels.map((ch) => {
              const alreadyAdded = savedChannelJids.has(ch.id);
              return (
                <div
                  key={ch.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#161614]">{ch.name}</span>
                      {ch.role && (
                        <span className="rounded-md border border-[#BBF7D0] bg-[#DCFCE7] px-2 py-0.5 font-mono text-[11px] font-medium text-[#166534]">
                          {ch.role}
                        </span>
                      )}
                      {typeof ch.subscribersCount === 'number' && (
                        <span className="font-mono text-xs tabular-nums text-[#525048]">
                          {ch.subscribersCount.toLocaleString('id-ID')} pengikut
                        </span>
                      )}
                    </div>
                    <p className="truncate font-mono text-xs text-[#525048]">{ch.id}</p>
                  </div>

                  <div className="shrink-0">
                    {alreadyAdded ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD7CA] bg-[#F7F5F0] px-3 py-1.5 text-xs font-medium text-[#525048]">
                        <Check className="h-3.5 w-3.5 text-[#15803D]" />
                        Sudah Ditambahkan
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === ch.id}
                        onClick={() => void handleQuickAddChannel(ch)}
                        className="btn-primary !min-h-9 !px-3 !text-xs"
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

      {/* Saved Destinations List */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#161614]">
            Daftar Tujuan Tersimpan ({destinations.length})
          </h3>
        </div>

        {destinations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DCD7CA] bg-white px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#161614]">Belum ada tujuan publikasi</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#525048]">
              Klik "Ambil Saluran WA Saya" untuk mendeteksi otomatis saluran tempat kamu jadi Owner/Admin, atau tambah manual lewat tombol "Tambah Tujuan".
            </p>
          </div>
        ) : (
          <div className="panel-surface divide-y divide-[#DCD7CA] overflow-hidden">
            {destinations.map((d) => {
              const targetSummary =
                d.type === 'whatsapp-channel'
                  ? String((d.config as { channelJid?: string }).channelJid ?? '')
                  : d.type === 'telegram'
                    ? String((d.config as { chatId?: string }).chatId ?? '')
                    : 'Discord Webhook';

              const typeLabel =
                d.type === 'whatsapp-channel'
                  ? 'WhatsApp Channel'
                  : d.type === 'telegram'
                    ? 'Telegram'
                    : 'Discord';

              return (
                <div
                  key={d.id}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[#FAF9F5] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md border border-[#DCD7CA] bg-[#F7F5F0] px-2 py-0.5 font-mono text-[11px] font-medium text-[#525048]">
                        {typeLabel}
                      </span>
                      <span className="font-semibold text-[#161614]">{d.name}</span>
                    </div>
                    <p className="truncate font-mono text-xs text-[#525048]">{targetSummary}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleTestSend(d)}
                      className="btn-secondary !min-h-9 !px-3 !text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {busyId === d.id ? 'Mengirim...' : 'Kirim Tes'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleDelete(d)}
                      className="btn-danger !min-h-9 !px-2.5"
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

      {/* Slide-Over Add Destination Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Tambah Tujuan Publikasi"
        subtitle="Pilih platform lalu isi target saluran atau webhook."
      >
        <form onSubmit={handleAdd} className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-medium text-[#525048]">Platform Tujuan</p>
            <div className="segmented-track w-full">
              <button
                type="button"
                data-active={type === 'whatsapp-channel'}
                onClick={() => setType('whatsapp-channel')}
                className="segmented-item flex-1 justify-center"
              >
                Saluran WA
              </button>
              <button
                type="button"
                data-active={type === 'telegram'}
                onClick={() => setType('telegram')}
                className="segmented-item flex-1 justify-center"
              >
                Telegram
              </button>
              <button
                type="button"
                data-active={type === 'discord'}
                onClick={() => setType('discord')}
                className="segmented-item flex-1 justify-center"
              >
                Discord
              </button>
            </div>
          </div>

          {type === 'whatsapp-channel' && (
            <div className="space-y-2">
              <label htmlFor="dest-wa-jid" className="block text-xs font-medium text-[#525048]">
                Link Undangan Saluran atau JID <code className="font-mono">@newsletter</code>
              </label>
              <div className="flex gap-2">
                <input
                  id="dest-wa-jid"
                  type="text"
                  required
                  value={channelJid}
                  onChange={(e) => setChannelJid(e.target.value)}
                  placeholder="https://whatsapp.com/channel/... atau 120363...@newsletter"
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
              <p className="text-[11px] text-[#525048]">
                Klik "Cek Link" untuk otomatis mengubah link undangan menjadi JID <code className="font-mono">@newsletter</code> dan mengisi nama saluran.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="dest-name" className="mb-1.5 block text-xs font-medium text-[#525048]">
              Nama Tujuan
            </label>
            <input
              id="dest-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Kuliner Gunpat"
              className="field-input"
            />
          </div>

          {type === 'telegram' && (
            <>
              <div>
                <label htmlFor="dest-tg-token" className="mb-1.5 block text-xs font-medium text-[#525048]">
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
                <label htmlFor="dest-tg-chat" className="mb-1.5 block text-xs font-medium text-[#525048]">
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
              <label htmlFor="dest-dc-url" className="mb-1.5 block text-xs font-medium text-[#525048]">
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

          <div className="flex justify-end gap-2 border-t border-[#DCD7CA] pt-4">
            <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              <Plus className="h-4 w-4" />
              {submitting ? 'Menyimpan...' : 'Simpan Tujuan'}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
