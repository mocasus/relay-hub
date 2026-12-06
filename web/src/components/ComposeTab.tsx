import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, Clock, Play, Repeat, Send, Trash2 } from 'lucide-react';
import type { DestinationRecord, ScheduledPostRecord } from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { PlatformIcon } from './PlatformIcon';
import { RefreshButton } from './RefreshButton';

interface ComposeTabProps {
  destinations: DestinationRecord[];
  onReloadAll: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const REPEAT_PRESETS: Array<{ hours: number; label: string }> = [
  { hours: 0, label: 'Sekali' },
  { hours: 4, label: 'Tiap 4 jam' },
  { hours: 6, label: 'Tiap 6 jam' },
  { hours: 12, label: 'Tiap 12 jam' },
  { hours: 24, label: 'Harian' },
];

export function ComposeTab({ destinations, onReloadAll, onNotify }: ComposeTabProps) {
  const [broadcasts, setBroadcasts] = useState<ScheduledPostRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [selectedDestIds, setSelectedDestIds] = useState<string[]>(() =>
    destinations.length > 0 ? [destinations[0].id] : []
  );
  const [mode, setMode] = useState<'now' | 'schedule'>('now');
  const [repeatHours, setRepeatHours] = useState(0);
  const [scheduledAt, setScheduledAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadBroadcasts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listBroadcasts();
      setBroadcasts(res.broadcasts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadBroadcasts();
  }, [loadBroadcasts]);

  useEffect(() => {
    if (selectedDestIds.length === 0 && destinations.length > 0) {
      setSelectedDestIds([destinations[0].id]);
    }
  }, [destinations, selectedDestIds.length]);

  const destMap = new Map(destinations.map((d) => [d.id, d]));

  function toggleDest(id: string) {
    setSelectedDestIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) {
      onNotify('Isi pesan terlebih dahulu.', true);
      return;
    }
    if (selectedDestIds.length === 0) {
      onNotify('Pilih minimal 1 tujuan pengiriman.', true);
      return;
    }

    setSubmitting(true);
    try {
      const sendNow = mode === 'now';
      const nextRunAt =
        !sendNow && scheduledAt
          ? new Date(scheduledAt).toISOString()
          : new Date().toISOString();

      const res = await api.createBroadcast({
        title: title.trim() || undefined,
        text: text.trim(),
        mediaUrl: mediaUrl.trim() || undefined,
        mediaType: mediaUrl.trim() ? mediaType : undefined,
        destinationIds: selectedDestIds,
        repeatEveryHours: sendNow ? 0 : repeatHours,
        nextRunAt,
        sendNow,
      });

      if (sendNow && res.runResult) {
        if (res.runResult.errors.length > 0) {
          onNotify(
            `Terkirim ke ${res.runResult.sentCount} tujuan, gagal: ${res.runResult.errors.join(', ')}`,
            res.runResult.sentCount === 0
          );
        } else {
          onNotify(`Broadcast terkirim langsung ke ${res.runResult.sentCount} tujuan.`);
        }
      } else {
        onNotify(
          repeatHours > 0
            ? `Broadcast berkala (tiap ${repeatHours} jam) dijadwalkan.`
            : 'Broadcast terjadwal disimpan.'
        );
      }

      setTitle('');
      setText('');
      setMediaUrl('');
      await loadBroadcasts();
      onReloadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(item: ScheduledPostRecord) {
    setBusyId(item.id);
    try {
      await api.updateBroadcast(item.id, { enabled: !item.enabled });
      await loadBroadcasts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRunNow(item: ScheduledPostRecord) {
    setBusyId(item.id);
    try {
      const res = await api.runBroadcastNow(item.id);
      if (res.errors.length > 0) {
        onNotify(`Terkirim ${res.sentCount}, error: ${res.errors.join(', ')}`, res.sentCount === 0);
      } else {
        onNotify(`"${item.title}" terkirim ke ${res.sentCount} tujuan.`);
      }
      await loadBroadcasts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: ScheduledPostRecord) {
    if (!window.confirm(`Hapus broadcast "${item.title}"?`)) return;
    setBusyId(item.id);
    try {
      await api.deleteBroadcast(item.id);
      onNotify('Broadcast dihapus.');
      await loadBroadcasts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
            Compose
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Tulis pengumuman atau promo manual, kirim ke banyak saluran sekaligus, atau jadwalkan berulang otomatis.
          </p>
        </div>

        <RefreshButton
          onClick={loadBroadcasts}
          loading={loading}
          label="Segarkan"
          doneLabel="Tersinkron"
          className="btn-secondary self-start sm:self-auto"
        />
      </div>

      {/* Composer + Live Preview Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleSubmit} className="surface-panel space-y-5 p-5 lg:col-span-7">
          <div>
            <p className="mb-2 text-xs font-medium text-[var(--fg-secondary)]">
              Pilih Tujuan ({selectedDestIds.length} dipilih)
            </p>
            {destinations.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--border-strong)] p-3 text-xs text-[var(--fg-secondary)]">
                Belum ada Tujuan tersimpan. Tambahkan Saluran WA, Telegram, atau Discord di tab Destinations dulu.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {destinations.map((d) => {
                  const checked = selectedDestIds.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDest(d.id)}
                      aria-pressed={checked}
                      className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors ${
                        checked
                          ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      <PlatformIcon platform={d.type} size={13} branded />
                      <span className="max-w-[160px] truncate">{d.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="compose-title" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Judul Internal (Opsional)
            </label>
            <input
              id="compose-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Promo Saluran Kuliner Gunpat"
              className="field-input"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="compose-text" className="text-xs font-medium text-[var(--fg-secondary)]">
                Isi Pesan / Caption
              </label>
              <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                {text.length} karakter
              </span>
            </div>
            <textarea
              id="compose-text"
              rows={5}
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Tulis pengumuman, info promo, atau ajakan join saluran di sini..."
              className="field-input text-sm leading-relaxed"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="compose-media" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                URL Media Lampiran (Opsional)
              </label>
              <input
                id="compose-media"
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="https://example.com/banner.jpg"
                className="field-input font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="compose-media-type" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Jenis Media
              </label>
              <select
                id="compose-media-type"
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as 'image' | 'video')}
                className="field-input text-xs"
              >
                <option value="image">Gambar (Foto)</option>
                <option value="video">Video (MP4)</option>
              </select>
            </div>
          </div>

          {/* Send Now vs Schedule */}
          <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
            <div className="segmented-track w-full">
              <button
                type="button"
                data-active={mode === 'now'}
                onClick={() => setMode('now')}
                className="segmented-item flex-1 justify-center !text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                Kirim Sekarang
              </button>
              <button
                type="button"
                data-active={mode === 'schedule'}
                onClick={() => setMode('schedule')}
                className="segmented-item flex-1 justify-center !text-xs"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Jadwalkan / Berkala
              </button>
            </div>

            {mode === 'schedule' && (
              <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
                <div>
                  <p className="mb-1.5 text-xs font-medium text-[var(--fg-secondary)]">Pengulangan Otomatis</p>
                  <div className="flex flex-wrap gap-1.5">
                    {REPEAT_PRESETS.map((preset) => (
                      <button
                        key={preset.hours}
                        type="button"
                        onClick={() => setRepeatHours(preset.hours)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          repeatHours === preset.hours
                            ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="compose-time" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                      Waktu Mulai (kosong = segera)
                    </label>
                    <input
                      id="compose-time"
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="field-input font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="compose-repeat-custom" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                      Ulangi Tiap (jam, 0 = sekali)
                    </label>
                    <input
                      id="compose-repeat-custom"
                      type="number"
                      min={0}
                      max={720}
                      value={repeatHours}
                      onChange={(e) => setRepeatHours(Math.max(0, Number(e.target.value)))}
                      className="field-input font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || destinations.length === 0}
              className="btn-primary w-full sm:w-auto"
            >
              {mode === 'now' ? <Send className="h-3.5 w-3.5" /> : <CalendarClock className="h-3.5 w-3.5" />}
              {submitting
                ? 'Memproses...'
                : mode === 'now'
                  ? `Kirim ke ${selectedDestIds.length} Tujuan`
                  : repeatHours > 0
                    ? `Aktifkan Jadwal Tiap ${repeatHours} Jam`
                    : 'Simpan Jadwal'}
            </button>
          </div>
        </form>

        {/* Live Preview Panel */}
        <div className="surface-panel flex flex-col justify-between p-5 lg:col-span-5">
          <div>
            <p className="text-xs font-medium text-[var(--fg-secondary)]">Pratinjau Pesan</p>
            <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="mb-2.5 flex items-center justify-between text-xs text-[var(--fg-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                  <PlatformIcon
                    platform={destMap.get(selectedDestIds[0])?.type ?? 'whatsapp-channel'}
                    size={14}
                    branded
                  />
                  {destMap.get(selectedDestIds[0])?.name || 'Saluran Tujuan'}
                </span>
                <span className="font-mono text-[10px] tabular-nums">Sekarang</span>
              </div>

              {mediaUrl.trim() && mediaType === 'image' && (
                <div className="mb-3 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
                  <img
                    src={mediaUrl.trim()}
                    alt="Pratinjau lampiran"
                    referrerPolicy="no-referrer"
                    className="aspect-video w-full object-cover"
                  />
                </div>
              )}

              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--fg-primary)]">
                {text.trim() || 'Ketik caption di sebelah kiri untuk melihat pratinjau pesan secara langsung.'}
              </p>
            </div>
          </div>

          <p className="mt-4 text-[11px] leading-relaxed text-[var(--fg-secondary)]">
            Broadcast terjadwal otomatis mengikuti Mode Operasi RelayHub. Saat mode <strong>Standby</strong> aktif, jadwal ditahan sementara.
          </p>
        </div>
      </div>

      {/* Scheduled & Recurring Broadcasts List */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-[var(--fg-primary)]">
            Riwayat & Jadwal Broadcast ({broadcasts.length})
          </h2>
        </div>

        {broadcasts.length === 0 ? (
          <div className="surface-panel py-12 text-center text-sm text-[var(--fg-secondary)]">
            Belum ada broadcast terjadwal atau berkala.
          </div>
        ) : (
          <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
            {broadcasts.map((b) => (
              <div
                key={b.id}
                className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[var(--bg-hover)] lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[var(--fg-primary)]">{b.title}</span>
                    {b.repeatEveryHours > 0 ? (
                      <span
                        style={{
                          color: 'var(--signal-live)',
                          backgroundColor: 'var(--signal-live-bg)',
                          borderColor: 'var(--signal-live-border)',
                        }}
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium"
                      >
                        <Repeat className="h-3 w-3" />
                        Tiap {b.repeatEveryHours} jam
                      </span>
                    ) : (
                      <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                        Sekali kirim
                      </span>
                    )}
                    <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                      {b.runCount}x terkirim
                    </span>
                  </div>

                  <p className="line-clamp-2 text-xs text-[var(--fg-secondary)]">{b.text}</p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-[var(--fg-secondary)]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Berikutnya: {b.enabled ? formatTime(b.nextRunAt) : 'Selesai / Jeda'}
                    </span>
                    {b.lastRunAt && <span>Terakhir: {formatRelativeTime(b.lastRunAt)}</span>}
                    <span>{b.destinationIds.length} tujuan</span>
                  </div>
                  {b.lastError && <p className="text-xs text-[var(--signal-err)]">{b.lastError}</p>}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={b.enabled}
                    disabled={busyId === b.id}
                    data-checked={b.enabled}
                    onClick={() => void handleToggle(b)}
                    aria-label={b.enabled ? 'Jeda broadcast' : 'Aktifkan broadcast'}
                    className="toggle-switch"
                  >
                    <span className="toggle-switch-knob" />
                  </button>
                  <button
                    type="button"
                    disabled={busyId === b.id}
                    onClick={() => void handleRunNow(b)}
                    className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Kirim
                  </button>
                  <button
                    type="button"
                    disabled={busyId === b.id}
                    onClick={() => void handleDelete(b)}
                    className="btn-danger !min-h-8 !px-2"
                    aria-label={`Hapus ${b.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
