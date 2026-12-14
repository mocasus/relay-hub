import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Bold,
  BookmarkPlus,
  CalendarClock,
  Check,
  Clock,
  Code,
  Copy,
  FileText,
  Film,
  Image as ImageIcon,
  Italic,
  List,
  Play,
  Repeat,
  Send,
  Strikethrough,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DestinationRecord,
  DestinationType,
  MediaUploadRecord,
  ScheduledPostRecord,
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { PlatformIcon } from './PlatformIcon';
import { RefreshButton } from './RefreshButton';

interface ComposeTabProps {
  destinations: DestinationRecord[];
  onReloadAll: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

interface ComposeTemplate {
  id: string;
  name: string;
  text: string;
  custom?: boolean;
}

const COMPOSE_TEMPLATE_STORAGE_KEY = 'relayhub-compose-templates';

const BUILTIN_COMPOSE_TEMPLATES: ComposeTemplate[] = [
  {
    id: 'announcement',
    name: 'Pengumuman',
    text: '[PENGUMUMAN]\n\nHalo semuanya,\n\n[Tulis detail info penting di sini]\n\nTerima kasih sudah mengikuti saluran ini.',
  },
  {
    id: 'promo',
    name: 'Promo & Diskon',
    text: '[INFO PROMO]\n\nPenawaran spesial hari ini:\n- Promo: [Nama produk / layanan]\n- Kode: [KODEPROMO]\n- Berlaku hingga: [Tanggal / Jam]\n\nDetail selengkapnya: [Link]',
  },
  {
    id: 'breaking',
    name: 'Update Terkini',
    text: '[UPDATE TERKINI]\n\n[Ringkasan berita utama 1-2 kalimat]\n\nPoin penting:\n- Fakta 1\n- Fakta 2\n\nSumber: [Link]',
  },
  {
    id: 'reminder',
    name: 'Reminder Jadwal',
    text: '[PENGINGAT JADWAL]\n\nAgenda berikutnya segera dimulai:\n- Acara: [Nama acara / live]\n- Waktu: [Hari, Tanggal · Jam WIB]\n- Tautan: [Link]',
  },
  {
    id: 'digest',
    name: 'Ringkasan Harian',
    text: '[RINGKASAN HARI INI]\n\n3 hal penting yang perlu kamu tahu:\n1. [Poin pertama]\n2. [Poin kedua]\n3. [Poin ketiga]\n\nNyalakan notifikasi saluran agar tidak ketinggalan update berikutnya.',
  },
];

function loadCustomTemplates(): ComposeTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(COMPOSE_TEMPLATE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ComposeTemplate[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.text === 'string'
      )
      .map((item) => ({ ...item, custom: true }));
  } catch {
    return [];
  }
}

const REPEAT_PRESETS: Array<{ hours: number; label: string }> = [
  { hours: 0, label: 'Sekali' },
  { hours: 4, label: 'Tiap 4 jam' },
  { hours: 6, label: 'Tiap 6 jam' },
  { hours: 12, label: 'Tiap 12 jam' },
  { hours: 24, label: 'Harian' },
];

function getPlatformCharLimit(type?: DestinationType, hasMedia?: boolean): number {
  if (type === 'telegram') return hasMedia ? 1024 : 4096;
  if (type === 'discord') return 2000;
  return 4096;
}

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
  const [previewDestId, setPreviewDestId] = useState<string>('');
  const [mode, setMode] = useState<'now' | 'schedule'>('now');
  const [repeatHours, setRepeatHours] = useState(0);
  const [scheduledAt, setScheduledAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [customTemplates, setCustomTemplates] = useState<ComposeTemplate[]>(() => loadCustomTemplates());
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [uploads, setUploads] = useState<MediaUploadRecord[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaFileRef = useRef<HTMLInputElement | null>(null);

  const loadUploads = useCallback(async () => {
    try {
      const res = await api.listUploads('media');
      setUploads(res.uploads);
    } catch {
      // Non-critical
    }
  }, []);

  useEffect(() => {
    void loadUploads();
  }, [loadUploads]);

  async function handleUploadMediaFile(file: File) {
    setUploadingMedia(true);
    try {
      const { upload } = await api.uploadFile(file, 'media');
      setMediaUrl(upload.url);
      setMediaType(upload.mimeType.startsWith('video/') ? 'video' : 'image');
      await loadUploads();
      onNotify(`File "${upload.originalName}" berhasil diunggah dan dilampirkan.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleDeleteUpload(item: MediaUploadRecord) {
    try {
      await api.deleteUpload(item.id);
      if (mediaUrl === item.url) setMediaUrl('');
      await loadUploads();
      onNotify('File dihapus dari pustaka media.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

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

  useEffect(() => {
    if (selectedDestIds.length > 0 && !selectedDestIds.includes(previewDestId)) {
      setPreviewDestId(selectedDestIds[0]);
    }
  }, [selectedDestIds, previewDestId]);

  const destMap = new Map(destinations.map((d) => [d.id, d]));
  const activePreviewDest = destMap.get(previewDestId) ?? destMap.get(selectedDestIds[0]);
  const charLimit = getPlatformCharLimit(activePreviewDest?.type, Boolean(mediaUrl.trim()));
  const charRatio = Math.min(1, text.length / charLimit);
  const overLimit = text.length > charLimit;

  function toggleDest(id: string) {
    setSelectedDestIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function applyFormat(prefix: string, suffix = prefix, placeholder = 'teks') {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => `${prev}${prev ? ' ' : ''}${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = text.slice(start, end) || placeholder;
    const next = `${text.slice(0, start)}${prefix}${selected}${suffix}${text.slice(end)}`;
    setText(next);
    setActiveTemplateId(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  }

  function applyComposeTemplate(tpl: ComposeTemplate) {
    setText(tpl.text);
    if (!title.trim()) {
      setTitle(tpl.name);
    }
    setActiveTemplateId(tpl.id);
  }

  function handleSaveCustomTemplate() {
    const cleanText = text.trim();
    if (!cleanText) {
      onNotify('Tulis isi pesan terlebih dahulu sebelum menyimpan template.', true);
      return;
    }
    const defaultName = title.trim() || cleanText.split('\n')[0].slice(0, 28) || 'Template Kustom';
    const nextItem: ComposeTemplate = {
      id: `custom-${Date.now()}`,
      name: defaultName,
      text: cleanText,
      custom: true,
    };
    const nextList = [nextItem, ...customTemplates].slice(0, 12);
    setCustomTemplates(nextList);
    setActiveTemplateId(nextItem.id);
    window.localStorage.setItem(COMPOSE_TEMPLATE_STORAGE_KEY, JSON.stringify(nextList));
    onNotify(`Template "${defaultName}" tersimpan.`);
  }

  function handleDeleteCustomTemplate(id: string) {
    const nextList = customTemplates.filter((t) => t.id !== id);
    setCustomTemplates(nextList);
    if (activeTemplateId === id) setActiveTemplateId(null);
    window.localStorage.setItem(COMPOSE_TEMPLATE_STORAGE_KEY, JSON.stringify(nextList));
    onNotify('Template kustom dihapus.');
  }

  function handleReuseBroadcast(item: ScheduledPostRecord) {
    setTitle(item.title);
    setText(item.text);
    setMediaUrl(item.mediaUrl ?? '');
    if (item.mediaType === 'image' || item.mediaType === 'video') {
      setMediaType(item.mediaType);
    }
    const validIds = item.destinationIds.filter((id) => destMap.has(id));
    if (validIds.length > 0) setSelectedDestIds(validIds);
    setActiveTemplateId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    onNotify(`Isi "${item.title}" dimuat ke editor Compose.`);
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
      setActiveTemplateId(null);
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

      {/* Composer + Live Multi-Channel Preview */}
      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleSubmit} className="surface-panel space-y-5 p-5 lg:col-span-7">
          {/* Destination Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[var(--fg-secondary)]">
                Tujuan Pengiriman{' '}
                <span className="font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                  ({selectedDestIds.length}/{destinations.length})
                </span>
              </p>
              {destinations.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedDestIds(
                      selectedDestIds.length === destinations.length ? [] : destinations.map((d) => d.id)
                    )
                  }
                  className="font-mono text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:underline"
                >
                  {selectedDestIds.length === destinations.length ? 'Kosongkan' : 'Pilih semua'}
                </button>
              )}
            </div>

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
                      {checked && <Check className="h-3 w-3 shrink-0 text-[var(--signal-live)]" />}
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
              placeholder="Contoh: Promo Akhir Pekan Saluran"
              className="field-input"
            />
          </div>

          {/* Template Broadcast Panel */}
          <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-primary)]">
                <FileText className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                Template Broadcast
              </span>
              <button
                type="button"
                disabled={!text.trim()}
                onClick={handleSaveCustomTemplate}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-active)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <BookmarkPlus className="h-3 w-3" />
                Simpan sbg Template
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {BUILTIN_COMPOSE_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyComposeTemplate(tpl)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    activeTemplateId === tpl.id
                      ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {tpl.name}
                </button>
              ))}
              {customTemplates.map((tpl) => (
                <span
                  key={tpl.id}
                  className={`inline-flex items-center overflow-hidden rounded-md border text-[11px] font-medium transition-colors ${
                    activeTemplateId === tpl.id
                      ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => applyComposeTemplate(tpl)}
                    className="px-2 py-1 hover:underline"
                  >
                    {tpl.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomTemplate(tpl.id)}
                    aria-label={`Hapus template ${tpl.name}`}
                    className="border-l border-[var(--border-hairline)] px-1.5 py-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--signal-err)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Caption Editor + Quick Formatting Toolbar */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="compose-text" className="text-xs font-medium text-[var(--fg-secondary)]">
                Isi Pesan / Caption
              </label>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => applyFormat('*', '*', 'tebal')}
                  title="Tebal (*teks*)"
                  aria-label="Format tebal"
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1 text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                >
                  <Bold className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => applyFormat('_', '_', 'miring')}
                  title="Miring (_teks_)"
                  aria-label="Format miring"
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1 text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                >
                  <Italic className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => applyFormat('~', '~', 'coret')}
                  title="Coret (~teks~)"
                  aria-label="Format coret"
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1 text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                >
                  <Strikethrough className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => applyFormat('`', '`', 'kode')}
                  title="Monospace (`kode`)"
                  aria-label="Format monospace"
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1 text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                >
                  <Code className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => applyFormat('\n- ', '', 'Poin baru')}
                  title="Tambah poin daftar"
                  aria-label="Tambah poin daftar"
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1 text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                >
                  <List className="h-3 w-3" />
                </button>
                {text.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setText('');
                      setActiveTemplateId(null);
                    }}
                    className="ml-1 inline-flex items-center gap-1 rounded border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--signal-err)] transition-opacity hover:opacity-85"
                  >
                    <Trash2 className="h-3 w-3" />
                    Bersihkan
                  </button>
                )}
              </div>
            </div>

            <textarea
              ref={textareaRef}
              id="compose-text"
              rows={5}
              required
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (activeTemplateId) setActiveTemplateId(null);
              }}
              placeholder="Tulis pengumuman, info promo, atau pilih Template Broadcast di atas..."
              className="field-input text-sm leading-relaxed"
            />
          </div>

          {/* Drag-and-Drop Local Upload + Media URL + Library */}
          <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--fg-primary)]">
                Lampiran Media (Opsional)
              </span>
              <div className="flex items-center gap-2">
                {uploads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowLibrary((v) => !v)}
                    className="font-mono text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:underline"
                  >
                    {showLibrary ? 'Tutup Pustaka' : `Pustaka Media (${uploads.length})`}
                  </button>
                )}
                <input
                  ref={mediaFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleUploadMediaFile(f);
                  }}
                  className="hidden"
                  aria-label="Unggah foto atau video lokal"
                />
                <button
                  type="button"
                  disabled={uploadingMedia}
                  onClick={() => mediaFileRef.current?.click()}
                  className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                >
                  <Upload className="h-3 w-3" />
                  {uploadingMedia ? 'Mengunggah...' : 'Upload Lokal'}
                </button>
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleUploadMediaFile(f);
              }}
              className={`rounded-lg border border-dashed px-3 py-2.5 text-center text-xs transition-colors ${
                dragActive
                  ? 'border-[var(--signal-live)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]'
              }`}
            >
              {uploadingMedia
                ? 'Mengunggah file lokal ke server RelayHub...'
                : 'Drag & drop foto (JPG/PNG/WebP, maks 15 MB) atau video MP4 (maks 50 MB) ke sini, atau tempel URL di bawah.'}
            </div>

            {showLibrary && uploads.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {uploads.map((u) => {
                  const isVid = u.mimeType.startsWith('video/');
                  const selected = mediaUrl === u.url;
                  return (
                    <div
                      key={u.id}
                      className={`group relative overflow-hidden rounded-lg border transition-colors ${
                        selected
                          ? 'border-[var(--fg-primary)] bg-[var(--bg-active)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMediaUrl(u.url);
                          setMediaType(isVid ? 'video' : 'image');
                        }}
                        className="block w-full text-left"
                      >
                        {isVid ? (
                          <div className="flex aspect-video items-center justify-center bg-[var(--bg-elevated)] text-[var(--fg-secondary)]">
                            <Film className="h-5 w-5" />
                          </div>
                        ) : (
                          <img
                            src={u.url}
                            alt={u.originalName}
                            loading="lazy"
                            decoding="async"
                            className="aspect-video w-full object-cover"
                          />
                        )}
                        <p className="truncate px-2 py-1 font-mono text-[10px] text-[var(--fg-primary)]">
                          {u.originalName}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteUpload(u)}
                        aria-label={`Hapus ${u.originalName}`}
                        className="absolute top-1 right-1 rounded bg-black/70 p-1 text-white/80 hover:text-[var(--signal-err)]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-8">
                <label htmlFor="compose-media" className="mb-1 block text-[11px] text-[var(--fg-secondary)]">
                  URL Media / File Terunggah
                </label>
                <div className="relative">
                  <input
                    id="compose-media"
                    type="text"
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    placeholder="https://example.com/banner.jpg atau upload di atas"
                    className="field-input !bg-[var(--bg-surface)] !pr-8 font-mono text-xs"
                  />
                  {mediaUrl && (
                    <button
                      type="button"
                      onClick={() => setMediaUrl('')}
                      aria-label="Hapus URL media"
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="sm:col-span-4">
                <span className="mb-1 block text-[11px] text-[var(--fg-secondary)]">Jenis Media</span>
                <div className="segmented-track w-full">
                  <button
                    type="button"
                    data-active={mediaType === 'image'}
                    onClick={() => setMediaType('image')}
                    className="segmented-item flex-1 justify-center !min-h-[30px] !text-xs"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    Foto
                  </button>
                  <button
                    type="button"
                    data-active={mediaType === 'video'}
                    onClick={() => setMediaType('video')}
                    className="segmented-item flex-1 justify-center !min-h-[30px] !text-xs"
                  >
                    <Film className="h-3.5 w-3.5" />
                    Video
                  </button>
                </div>
              </div>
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
              disabled={submitting || destinations.length === 0 || selectedDestIds.length === 0}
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

        {/* Live Multi-Channel Preview Panel */}
        <div className="surface-panel flex flex-col justify-between p-5 lg:col-span-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--fg-primary)]">Pratinjau Pesan</p>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  overLimit ? 'text-[var(--signal-err)]' : 'text-[var(--fg-secondary)]'
                }`}
              >
                {text.length} / {charLimit} karakter
              </span>
            </div>

            {/* Platform Preview Switcher Tabs */}
            {selectedDestIds.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedDestIds.map((id) => {
                  const d = destMap.get(id);
                  if (!d) return null;
                  const active = activePreviewDest?.id === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPreviewDestId(id)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      <PlatformIcon platform={d.type} size={11} branded />
                      <span className="max-w-[110px] truncate">{d.name}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Character Limit Progress Meter */}
            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                style={{
                  width: `${Math.round(charRatio * 100)}%`,
                  backgroundColor: overLimit
                    ? 'var(--signal-err)'
                    : charRatio > 0.85
                      ? 'var(--signal-warn)'
                      : 'var(--signal-live)',
                }}
                className="h-full rounded-full transition-[width] duration-150"
              />
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="mb-2.5 flex items-center justify-between text-xs text-[var(--fg-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                  <PlatformIcon
                    platform={activePreviewDest?.type ?? 'whatsapp-channel'}
                    size={14}
                    branded
                  />
                  {activePreviewDest?.name || 'Saluran Tujuan'}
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

              {mediaUrl.trim() && mediaType === 'video' && (
                <div className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2.5 font-mono text-xs text-[var(--fg-secondary)]">
                  <Film className="h-4 w-4 shrink-0 text-[var(--fg-primary)]" />
                  <span className="truncate">Lampiran Video MP4 terpasang</span>
                </div>
              )}

              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--fg-primary)]">
                {text.trim() || 'Ketik caption atau pilih Template Broadcast di sebelah kiri untuk melihat pratinjau.'}
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-1.5 border-t border-[var(--border-hairline)] pt-3 text-[11px] leading-relaxed text-[var(--fg-secondary)]">
            <p>
              Broadcast terjadwal otomatis mengikuti Mode Operasi RelayHub dan pengaturan{' '}
              <strong>Auto Watermark Foto</strong> jika aktif di Settings.
            </p>
            {overLimit && (
              <p className="font-medium text-[var(--signal-err)]">
                Teks melebihi batas {charLimit} karakter untuk platform ini dan akan dipotong saat terkirim.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Scheduled & Recurring Broadcasts List */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--fg-primary)]">
            Riwayat & Jadwal Broadcast ({broadcasts.length})
          </h2>
        </div>

        {broadcasts.length === 0 ? (
          <div className="surface-panel py-12 text-center text-sm text-[var(--fg-secondary)]">
            Belum ada broadcast terjadwal atau berkala.
          </div>
        ) : (
          <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
            {broadcasts.map((b) => {
              const targetDests = b.destinationIds
                .map((id) => destMap.get(id))
                .filter((item): item is DestinationRecord => Boolean(item));

              return (
                <div
                  key={b.id}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[var(--bg-hover)] lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-2">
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

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      {targetDests.slice(0, 3).map((td) => (
                        <span
                          key={td.id}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--fg-primary)]"
                        >
                          <PlatformIcon platform={td.type} size={11} branded />
                          <span className="max-w-[120px] truncate">{td.name}</span>
                        </span>
                      ))}
                      {targetDests.length > 3 && (
                        <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
                          +{targetDests.length - 3} lainnya
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--fg-secondary)]">
                        <Clock className="h-3 w-3" />
                        {b.enabled ? formatTime(b.nextRunAt) : 'Selesai / Jeda'}
                      </span>
                      {b.lastRunAt && (
                        <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
                          Terakhir: {formatRelativeTime(b.lastRunAt)}
                        </span>
                      )}
                    </div>
                    {b.lastError && <p className="text-xs text-[var(--signal-err)]">{b.lastError}</p>}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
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
                      onClick={() => handleReuseBroadcast(b)}
                      title="Muat ke editor Compose"
                      className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Salin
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
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
