import { useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import type {
  DestinationRecord,
  DestinationType,
  WhatsAppChannelInfo,
} from '../../../src/shared/types';
import { api } from '../api';

interface DestinationsTabProps {
  destinations: DestinationRecord[];
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function DestinationsTab({ destinations, onReload, onNotify }: DestinationsTabProps) {
  const [type, setType] = useState<DestinationType>('whatsapp-channel');
  const [name, setName] = useState('');
  const [channelJid, setChannelJid] = useState('');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  const [discoveredChannels, setDiscoveredChannels] = useState<WhatsAppChannelInfo[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleDiscoverChannels() {
    setDiscovering(true);
    try {
      const res = await api.listWhatsAppChannels();
      setDiscoveredChannels(res.channels);
      if (res.channels.length === 0) {
        onNotify(
          'Tidak ditemukan saluran otomatis (pastikan WAHA terhubung dan nomor WA adalah Owner/Admin, atau masukkan JID @newsletter manual).',
          true
        );
      } else {
        onNotify(`Ditemukan ${res.channels.length} Saluran WA yang kamu kelola.`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDiscovering(false);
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
      onNotify('Tujuan berhasil disimpan.');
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
    <div className="space-y-8">
      <form onSubmit={handleAdd} className="rounded-xl border border-[#DDD9CE] bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#171715]">Tambah Tujuan Publikasi</h2>
            <p className="mt-1 text-xs text-[#57554E]">
              Dukung Saluran WhatsApp (@newsletter), Telegram Channel, dan Discord Webhook.
            </p>
          </div>
          {type === 'whatsapp-channel' && (
            <button
              type="button"
              onClick={handleDiscoverChannels}
              disabled={discovering}
              className="btn-secondary !text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${discovering ? 'spin-safe' : ''}`} />
              Ambil Daftar Saluran WA Saya
            </button>
          )}
        </div>

        {type === 'whatsapp-channel' && discoveredChannels.length > 0 && (
          <div className="mt-4 rounded-lg border border-[#DDD9CE] bg-[#F6F5F1] p-3">
            <p className="text-xs font-medium text-[#57554E]">Klik saluran untuk mengisi form otomatis:</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {discoveredChannels.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    setChannelJid(ch.id);
                    if (!name) setName(ch.name);
                  }}
                  className="btn-secondary !min-h-8 !px-3 !text-xs"
                >
                  {ch.name} <span className="font-mono text-[11px] text-[#57554E]">({ch.role})</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="dest-type" className="mb-1 block text-xs font-medium text-[#57554E]">
              Jenis Tujuan
            </label>
            <select
              id="dest-type"
              value={type}
              onChange={(e) => setType(e.target.value as DestinationType)}
              className="field-input"
            >
              <option value="whatsapp-channel">Saluran WhatsApp (@newsletter)</option>
              <option value="telegram">Telegram Channel / Group</option>
              <option value="discord">Discord Webhook</option>
            </select>
          </div>

          <div>
            <label htmlFor="dest-name" className="mb-1 block text-xs font-medium text-[#57554E]">
              Nama Tujuan
            </label>
            <input
              id="dest-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Saluran Info Tech"
              className="field-input"
            />
          </div>

          {type === 'whatsapp-channel' && (
            <div>
              <label htmlFor="dest-wa-jid" className="mb-1 block text-xs font-medium text-[#57554E]">
                ID Saluran (@newsletter) atau Link Undangan
              </label>
              <input
                id="dest-wa-jid"
                type="text"
                required
                value={channelJid}
                onChange={(e) => setChannelJid(e.target.value)}
                placeholder="1203632xxxxxxxx@newsletter"
                className="field-input font-mono"
              />
            </div>
          )}

          {type === 'telegram' && (
            <>
              <div>
                <label htmlFor="dest-tg-token" className="mb-1 block text-xs font-medium text-[#57554E]">
                  Telegram Bot Token
                </label>
                <input
                  id="dest-tg-token"
                  type="password"
                  required
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder="123456:ABC-DEF..."
                  className="field-input font-mono"
                />
              </div>
              <div>
                <label htmlFor="dest-tg-chat" className="mb-1 block text-xs font-medium text-[#57554E]">
                  Channel / Chat ID
                </label>
                <input
                  id="dest-tg-chat"
                  type="text"
                  required
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="@namachannel atau -1001234567"
                  className="field-input font-mono"
                />
              </div>
            </>
          )}

          {type === 'discord' && (
            <div>
              <label htmlFor="dest-dc-url" className="mb-1 block text-xs font-medium text-[#57554E]">
                Discord Webhook URL
              </label>
              <input
                id="dest-dc-url"
                type="url"
                required
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/..."
                className="field-input font-mono"
              />
            </div>
          )}
        </div>

        <div className="mt-4 flex justify-end">
          <button type="submit" disabled={submitting} className="btn-primary">
            <Plus className="h-4 w-4" />
            {submitting ? 'Menyimpan...' : 'Simpan Tujuan'}
          </button>
        </div>
      </form>

      <section>
        <h3 className="mb-3 text-sm font-semibold text-[#171715]">
          Daftar Tujuan ({destinations.length})
        </h3>
        {destinations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DDD9CE] bg-white px-6 py-10 text-center text-sm text-[#57554E]">
            Belum ada tujuan publikasi. Tambahkan Saluran WA kamu di atas.
          </div>
        ) : (
          <div className="divide-y divide-[#DDD9CE] overflow-hidden rounded-xl border border-[#DDD9CE] bg-white">
            {destinations.map((d) => {
              const targetSummary =
                d.type === 'whatsapp-channel'
                  ? String((d.config as { channelJid?: string }).channelJid ?? '')
                  : d.type === 'telegram'
                    ? String((d.config as { chatId?: string }).chatId ?? '')
                    : 'Discord Webhook';

              return (
                <div key={d.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-[#DDD9CE] bg-[#F6F5F1] px-2 py-0.5 font-mono text-xs text-[#57554E]">
                        {d.type}
                      </span>
                      <span className="font-semibold text-[#171715]">{d.name}</span>
                    </div>
                    <p className="truncate font-mono text-xs text-[#57554E]">{targetSummary}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => handleTestSend(d)}
                      className="btn-secondary !min-h-9 !px-3 !text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Kirim Tes
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => handleDelete(d)}
                      className="btn-secondary !min-h-9 !px-2.5 text-[#B91C1C]"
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
    </div>
  );
}
