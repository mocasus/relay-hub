import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ReducedMotionConfig,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  AlertTriangle,
  Bold,
  BookmarkPlus,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  Code,
  Copy,
  Eye,
  FileText,
  Film,
  FolderOpen,
  Heading,
  Image as ImageIcon,
  ImagePlus,
  Italic,
  Link2,
  List,
  PenSquare,
  Play,
  Repeat,
  Search,
  Send,
  Strikethrough,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DestinationRecord,
  DestinationType,
  MediaUploadRecord,
  ScheduledPostRecord,
  WatermarkCapabilities,
  WatermarkConfig,
} from '../../../src/shared/types';
import { api, formatRelativeTime, formatTime } from '../api';
import { PlatformIcon } from './PlatformIcon';
import { RefreshButton } from './RefreshButton';
import { WatermarkOverlay } from './WatermarkOverlay';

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

type ComposeView = 'editor' | 'history';
type HistoryFilter = 'all' | 'active' | 'recurring' | 'completed';
type ActiveTray = 'none' | 'templates' | 'url' | 'library';

const COMPOSE_TEMPLATE_STORAGE_KEY = 'relayhub-compose-templates';

const BUILTIN_COMPOSE_TEMPLATES: ComposeTemplate[] = [
  {
    id: 'announcement',
    name: 'Pengumuman',
    text: '*[PENGUMUMAN]*\n\nHalo semuanya,\n\n[Tulis detail info penting di sini]\n\nTerima kasih sudah mengikuti saluran ini.',
  },
  {
    id: 'promo',
    name: 'Promo & Diskon',
    text: '*[INFO PROMO]*\n\nPenawaran spesial hari ini:\n- Promo: [Nama produk / layanan]\n- Kode: `KODEPROMO`\n- Berlaku hingga: [Tanggal / Jam]\n\nDetail selengkapnya: https://example.com',
  },
  {
    id: 'breaking',
    name: 'Update Terkini',
    text: '*[UPDATE TERKINI]*\n\n[Ringkasan berita utama 1-2 kalimat]\n\nPoin penting:\n- Fakta 1\n- Fakta 2\n\nSumber: https://example.com',
  },
  {
    id: 'reminder',
    name: 'Reminder Jadwal',
    text: '*[PENGINGAT JADWAL]*\n\nAgenda berikutnya segera dimulai:\n- Acara: [Nama acara / live]\n- Waktu: [Hari, Tanggal · Jam WIB]\n- Tautan: https://example.com',
  },
  {
    id: 'digest',
    name: 'Ringkasan Harian',
    text: '*[RINGKASAN HARI INI]*\n\n3 hal penting yang perlu kamu tahu:\n1. [Poin pertama]\n2. [Poin kedua]\n3. [Poin ketiga]',
  },
];

const REPEAT_PRESETS: Array<{ hours: number; label: string }> = [
  { hours: 0, label: 'Sekali' },
  { hours: 4, label: '4 jam' },
  { hours: 6, label: '6 jam' },
  { hours: 12, label: '12 jam' },
  { hours: 24, label: 'Harian' },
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
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.text === 'string'
      )
      .map((item) => ({ ...item, custom: true }));
  } catch {
    return [];
  }
}

function getPlatformCharLimit(type?: DestinationType, hasMedia?: boolean): number {
  if (type === 'telegram') return hasMedia ? 1024 : 4096;
  if (type === 'discord') return 2000;
  return 4096;
}

function getPlatformSubtitle(type?: DestinationType): string {
  switch (type) {
    case 'whatsapp-channel':
      return 'Saluran WhatsApp';
    case 'whatsapp-group':
      return 'Grup WhatsApp';
    case 'telegram':
      return 'Telegram Channel';
    case 'discord':
      return 'Discord Webhook';
    case 'webhook-out':
      return 'Outbound Webhook';
    default:
      return 'Saluran Tujuan';
  }
}

function resolveEffectiveDestinationWatermark(
  dest: DestinationRecord | undefined,
  workspaceWm: WatermarkConfig | null
): { config: WatermarkConfig | null; source: 'custom' | 'workspace' | 'off' } {
  if (!dest) {
    return workspaceWm?.enabled
      ? { config: workspaceWm, source: 'workspace' }
      : { config: null, source: 'off' };
  }
  if (dest.watermarkMode === 'off') {
    return { config: null, source: 'off' };
  }
  if (dest.watermarkMode === 'custom' && dest.watermarkConfig) {
    return { config: { ...dest.watermarkConfig, enabled: true }, source: 'custom' };
  }
  if (workspaceWm?.enabled) {
    return { config: workspaceWm, source: 'workspace' };
  }
  return { config: null, source: 'off' };
}

function renderFormattedLine(line: string): ReactNode[] {
  const tokenRegex = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`|https?:\/\/[^\s]+)/g;
  const parts: ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      parts.push(line.slice(lastIdx, match.index));
    }
    const token = match[0];
    const key = `${match.index}-${token.slice(0, 8)}`;
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      parts.push(
        <strong key={key} className="font-semibold">
          {token.slice(1, -1)}
        </strong>
      );
    } else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
      parts.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('~') && token.endsWith('~') && token.length > 2) {
      parts.push(
        <del key={key} className="line-through opacity-75">
          {token.slice(1, -1)}
        </del>
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      parts.push(
        <code
          key={key}
          className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 font-mono text-[0.86em]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (/^https?:\/\//i.test(token)) {
      parts.push(
        <span key={key} className="text-[#53BDEB] underline underline-offset-2">
          {token}
        </span>
      );
    } else {
      parts.push(token);
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < line.length) {
    parts.push(line.slice(lastIdx));
  }
  return parts;
}

function FormattedPreviewText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-0.5 break-words text-[13.5px] leading-[1.52]">
      {lines.map((line, i) => (
        <Fragment key={i}>
          {line === '' ? <div className="h-2.5" /> : <p>{renderFormattedLine(line)}</p>}
        </Fragment>
      ))}
    </div>
  );
}

export function ComposeTab({ destinations, onReloadAll, onNotify }: ComposeTabProps) {
  const shouldReduceMotion = useShouldReduceMotion();

  const [activeView, setActiveView] = useState<ComposeView>('editor');
  const [broadcasts, setBroadcasts] = useState<ScheduledPostRecord[]>([]);
  const [loading, setLoading] = useState(false);

  // Composer state
  const [title, setTitle] = useState('');
  const [showTitleInput, setShowTitleInput] = useState(false);
  const [text, setText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [mediaLabel, setMediaLabel] = useState('');
  const [selectedDestIds, setSelectedDestIds] = useState<string[]>(() =>
    destinations.length > 0 ? [destinations[0].id] : []
  );
  const [previewDestId, setPreviewDestId] = useState<string>('');
  const [mode, setMode] = useState<'now' | 'schedule'>('now');
  const [repeatHours, setRepeatHours] = useState(0);
  const [scheduledAt, setScheduledAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Auxiliary UI state
  const [customTemplates, setCustomTemplates] = useState<ComposeTemplate[]>(() => loadCustomTemplates());
  const [activeTray, setActiveTray] = useState<ActiveTray>('none');
  const [uploads, setUploads] = useState<MediaUploadRecord[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [workspaceWm, setWorkspaceWm] = useState<WatermarkConfig | null>(null);
  const [wmCaps, setWmCaps] = useState<WatermarkCapabilities | null>(null);

  // History filter
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [historyQuery, setHistoryQuery] = useState('');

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
    void loadUploads();
    void loadBroadcasts();
    void api
      .getSettings()
      .then((res) => setWorkspaceWm(res.settings.watermark))
      .catch(() => {});
    void api
      .getWatermarkCapabilities()
      .then((res) => setWmCaps(res.capabilities))
      .catch(() => {});
  }, [loadUploads, loadBroadcasts]);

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

  const destMap = useMemo(() => new Map(destinations.map((d) => [d.id, d])), [destinations]);
  const activePreviewDest = destMap.get(previewDestId) ?? destMap.get(selectedDestIds[0]);
  const hasMedia = Boolean(mediaUrl.trim());
  const charLimit = getPlatformCharLimit(activePreviewDest?.type, hasMedia);
  const charRatio = Math.min(1, text.length / charLimit);
  const overLimit = text.length > charLimit;

  const effectivePreviewWm = useMemo(
    () => resolveEffectiveDestinationWatermark(activePreviewDest, workspaceWm),
    [activePreviewDest, workspaceWm]
  );

  const willStampPreviewMedia = useMemo(() => {
    if (!hasMedia || !effectivePreviewWm.config?.enabled) return false;
    if (mediaType === 'video') {
      return effectivePreviewWm.config.applyToVideo !== false;
    }
    return true;
  }, [hasMedia, mediaType, effectivePreviewWm]);

  const activeScheduleCount = useMemo(
    () => broadcasts.filter((b) => b.enabled).length,
    [broadcasts]
  );

  const filteredBroadcasts = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return broadcasts.filter((b) => {
      if (historyFilter === 'active' && !b.enabled) return false;
      if (historyFilter === 'recurring' && b.repeatEveryHours <= 0) return false;
      if (historyFilter === 'completed' && b.enabled) return false;
      if (!q) return true;
      return b.title.toLowerCase().includes(q) || b.text.toLowerCase().includes(q);
    });
  }, [broadcasts, historyFilter, historyQuery]);

  const resolvedMediaSrc = useMemo(() => {
    const raw = mediaUrl.trim();
    if (!raw) return '';
    if (raw.startsWith('/api/uploads/file/')) return raw;
    if (/^https:\/\//i.test(raw)) return `/api/media-proxy?url=${encodeURIComponent(raw)}`;
    return raw;
  }, [mediaUrl]);

  const nowClock = useMemo(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }, []);

  function toggleDest(id: string) {
    setSelectedDestIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleTray(next: Exclude<ActiveTray, 'none'>) {
    setActiveTray((cur) => (cur === next ? 'none' : next));
  }

  async function handleUploadMediaFile(file: File) {
    setUploadingMedia(true);
    try {
      const { upload } = await api.uploadFile(file, 'media');
      setMediaUrl(upload.url);
      setMediaType(upload.mimeType.startsWith('video/') ? 'video' : 'image');
      setMediaLabel(upload.originalName);
      setActiveTray('none');
      await loadUploads();
      onNotify(`"${upload.originalName}" dilampirkan.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleDeleteUpload(item: MediaUploadRecord) {
    try {
      await api.deleteUpload(item.id);
      if (mediaUrl === item.url) {
        setMediaUrl('');
        setMediaLabel('');
      }
      await loadUploads();
      onNotify('Media dihapus.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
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
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  }

  function applyComposeTemplate(tpl: ComposeTemplate) {
    setText(tpl.text);
    setActiveTray('none');
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function handleSaveCustomTemplate() {
    const cleanText = text.trim();
    if (!cleanText) {
      onNotify('Tulis isi pesan dulu sebelum menyimpan template.', true);
      return;
    }
    const defaultName = title.trim() || cleanText.split('\n')[0].replace(/[*_~`]/g, '').slice(0, 26) || 'Template';
    const nextItem: ComposeTemplate = {
      id: `custom-${Date.now()}`,
      name: defaultName,
      text: cleanText,
      custom: true,
    };
    const nextList = [nextItem, ...customTemplates].slice(0, 12);
    setCustomTemplates(nextList);
    window.localStorage.setItem(COMPOSE_TEMPLATE_STORAGE_KEY, JSON.stringify(nextList));
    onNotify(`Template "${defaultName}" tersimpan.`);
  }

  function handleDeleteCustomTemplate(id: string) {
    const nextList = customTemplates.filter((t) => t.id !== id);
    setCustomTemplates(nextList);
    window.localStorage.setItem(COMPOSE_TEMPLATE_STORAGE_KEY, JSON.stringify(nextList));
    onNotify('Template dihapus.');
  }

  function handleReuseBroadcast(item: ScheduledPostRecord) {
    setTitle(item.title);
    setShowTitleInput(Boolean(item.title));
    setText(item.text);
    setMediaUrl(item.mediaUrl ?? '');
    setMediaLabel(item.mediaUrl ? item.mediaUrl.split('/').pop() || 'Lampiran' : '');
    if (item.mediaType === 'image' || item.mediaType === 'video') {
      setMediaType(item.mediaType);
    }
    const validIds = item.destinationIds.filter((id) => destMap.has(id));
    if (validIds.length > 0) setSelectedDestIds(validIds);
    setActiveView('editor');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    onNotify(`"${item.title}" dimuat ke editor.`);
  }

  async function submitBroadcast() {
    if (!text.trim()) {
      onNotify('Isi pesan terlebih dahulu.', true);
      return;
    }
    if (selectedDestIds.length === 0) {
      onNotify('Pilih minimal 1 tujuan.', true);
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
          onNotify(`Terkirim ke ${res.runResult.sentCount} tujuan.`);
        }
      } else {
        onNotify(
          repeatHours > 0
            ? `Dijadwalkan berulang tiap ${repeatHours} jam.`
            : 'Jadwal broadcast disimpan.'
        );
      }

      setTitle('');
      setShowTitleInput(false);
      setText('');
      setMediaUrl('');
      setMediaLabel('');
      setActiveTray('none');
      await loadBroadcasts();
      onReloadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await submitBroadcast();
  }

  function handleEditorKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !submitting) {
      e.preventDefault();
      void submitBroadcast();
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

  const previewMediaSlot = hasMedia ? (
    <div className="relative overflow-hidden bg-black">
      {mediaType === 'video' ? (
        <video
          key={resolvedMediaSrc}
          src={resolvedMediaSrc}
          controls
          muted
          playsInline
          className="aspect-video w-full bg-black object-contain"
        />
      ) : (
        <img
          src={resolvedMediaSrc}
          alt="Pratinjau lampiran"
          referrerPolicy="no-referrer"
          className="aspect-[16/10] w-full object-cover"
        />
      )}
      {willStampPreviewMedia && effectivePreviewWm.config && (
        <WatermarkOverlay
          config={effectivePreviewWm.config}
          scaleFactor={0.76}
          previewChannelName={activePreviewDest?.name}
        />
      )}
    </div>
  ) : null;

  return (
    <ReducedMotionConfig>
      <div className="space-y-6">
        {/* Clean Minimal Workspace Header + Underline Tabs */}
        <div className="border-b border-[var(--border-hairline)]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
                Compose
              </h1>
              <p className="mt-0.5 text-sm text-[var(--fg-secondary)]">
                Tulis dan kirim broadcast manual ke saluran tujuan, atau atur jadwal berkala.
              </p>
            </div>
            <RefreshButton
              onClick={loadBroadcasts}
              loading={loading}
              label="Segarkan"
              doneLabel="Tersinkron"
              className="btn-secondary !min-h-8 !text-xs"
            />
          </div>

          <div role="tablist" aria-label="Mode Compose" className="flex items-center gap-6">
            {(
              [
                { id: 'editor' as const, label: 'Tulis Broadcast' },
                { id: 'history' as const, label: 'Jadwal & Riwayat', count: broadcasts.length },
              ] as const
            ).map((tab) => {
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveView(tab.id)}
                  className={`relative flex items-center gap-2 pb-3 text-sm font-medium transition-colors ${
                    active
                      ? 'text-[var(--fg-primary)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {'count' in tab && tab.count > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${
                        activeScheduleCount > 0
                          ? 'bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                          : 'bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                  {active && (
                    <motion.span
                      layoutId="compose-tab-underline"
                      transition={shouldReduceMotion ? { duration: 0.08 } : { duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                      className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[var(--fg-primary)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {activeView === 'editor' ? (
          /* Airy Open-Canvas Split: Writing Sheet (7) + Floating Channel Mockup (5) */
          <div className="grid items-start gap-8 lg:grid-cols-12">
            {/* LEFT: Clean Composing Sheet */}
            <form
              onSubmit={handleSubmit}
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
              className={`surface-panel relative overflow-hidden transition-colors lg:col-span-7 ${
                dragActive ? '!border-[var(--signal-live)]' : ''
              }`}
            >
              {/* Drag Overlay Feedback */}
              {dragActive && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[var(--bg-surface)]/90 backdrop-blur-xs">
                  <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-[var(--signal-live)] bg-[var(--signal-live-bg)] px-5 py-3 text-sm font-medium text-[var(--signal-live)]">
                    <ImagePlus className="h-4 w-4" />
                    Lepaskan foto atau video MP4 untuk melampirkan
                  </div>
                </div>
              )}

              {/* 1. Compact Audience Bar */}
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-hairline)] px-5 py-3.5">
                <span className="mr-1 text-xs font-medium text-[var(--fg-secondary)]">Ke:</span>

                {destinations.length === 0 ? (
                  <span className="text-xs text-[var(--fg-secondary)]">
                    Belum ada tujuan. Tambahkan di tab Destinations dulu.
                  </span>
                ) : (
                  <>
                    <div className="flex flex-1 flex-wrap items-center gap-1.5">
                      {destinations.map((d) => {
                        const checked = selectedDestIds.includes(d.id);
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => toggleDest(d.id)}
                            aria-pressed={checked}
                            className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors ${
                              checked
                                ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                                : 'border-[var(--border-hairline)] bg-transparent text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                            }`}
                          >
                            <PlatformIcon platform={d.type} size={12} branded />
                            <span className="max-w-[140px] truncate">{d.name}</span>
                            {checked && <Check className="h-3 w-3 shrink-0 text-[var(--signal-live)]" />}
                          </button>
                        );
                      })}
                    </div>

                    {destinations.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedDestIds(
                            selectedDestIds.length === destinations.length
                              ? []
                              : destinations.map((d) => d.id)
                          )
                        }
                        className="shrink-0 text-[11px] font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                      >
                        {selectedDestIds.length === destinations.length ? 'Reset' : 'Semua'}
                      </button>
                    )}
                  </>
                )}
              </div>

              {/* 2. Writing Canvas */}
              <div className="space-y-4 px-5 pt-4 pb-3">
                {showTitleInput && (
                  <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-2.5">
                    <input
                      id="compose-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Judul internal broadcast (opsional)..."
                      aria-label="Judul internal broadcast"
                      className="flex-1 bg-transparent text-sm font-medium text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/60 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setTitle('');
                        setShowTitleInput(false);
                      }}
                      aria-label="Tutup judul internal"
                      className="rounded p-1 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <textarea
                  ref={textareaRef}
                  id="compose-text"
                  rows={7}
                  required
                  value={text}
                  onKeyDown={handleEditorKeyDown}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Apa yang ingin kamu bagikan ke saluran hari ini?"
                  className="min-h-[190px] w-full resize-y bg-transparent text-[15px] leading-[1.6] text-[var(--fg-primary)] placeholder:text-[var(--fg-secondary)]/55 focus:outline-none"
                />

                {/* Inline Attached Media Preview (X / Buffer style) */}
                {hasMedia && (
                  <div className="relative overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black">
                          {mediaType === 'video' ? (
                            <Film className="h-4 w-4 text-white/80" />
                          ) : (
                            <img
                              src={resolvedMediaSrc}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-medium text-[var(--fg-primary)]">
                              {mediaLabel || mediaUrl.split('/').pop() || 'Lampiran'}
                            </span>
                            {willStampPreviewMedia && (
                              <span className="rounded-full bg-[var(--signal-live-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal-live)]">
                                Auto WM {mediaType === 'video' ? 'Video' : 'Foto'}
                              </span>
                            )}
                          </div>
                          <p className="truncate font-mono text-[11px] text-[var(--fg-secondary)]">
                            {mediaType === 'video' ? 'Video MP4/WebM' : 'Gambar'} · {mediaUrl}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setMediaType((t) => (t === 'image' ? 'video' : 'image'))}
                          title="Tukar deteksi tipe Foto / Video"
                          className="btn-ghost !min-h-7 !px-2 !text-[11px]"
                        >
                          {mediaType === 'video' ? 'Foto' : 'Video'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMediaUrl('');
                            setMediaLabel('');
                          }}
                          aria-label="Hapus lampiran"
                          className="rounded-md p-1.5 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--signal-err-bg)] hover:text-[var(--signal-err)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Collapsible Utility Tray (Templates / URL / Media Library) */}
                <AnimatePresence initial={false}>
                  {activeTray !== 'none' && (
                    <motion.div
                      key={activeTray}
                      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                        {activeTray === 'templates' && (
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-[var(--fg-primary)]">
                                Pilih Template
                              </span>
                              <button
                                type="button"
                                disabled={!text.trim()}
                                onClick={handleSaveCustomTemplate}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] disabled:opacity-40"
                              >
                                <BookmarkPlus className="h-3.5 w-3.5" />
                                Simpan teks ini
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {BUILTIN_COMPOSE_TEMPLATES.map((tpl) => (
                                <button
                                  key={tpl.id}
                                  type="button"
                                  onClick={() => applyComposeTemplate(tpl)}
                                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                                >
                                  {tpl.name}
                                </button>
                              ))}
                              {customTemplates.map((tpl) => (
                                <span
                                  key={tpl.id}
                                  className="inline-flex items-center overflow-hidden rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--fg-primary)]"
                                >
                                  <button
                                    type="button"
                                    onClick={() => applyComposeTemplate(tpl)}
                                    className="px-2.5 py-1 hover:underline"
                                  >
                                    {tpl.name}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCustomTemplate(tpl.id)}
                                    aria-label={`Hapus ${tpl.name}`}
                                    className="border-l border-[var(--border-hairline)] px-1.5 py-1 text-[var(--fg-secondary)] hover:text-[var(--signal-err)]"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {activeTray === 'url' && (
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                              id="compose-media"
                              type="text"
                              value={mediaUrl}
                              onChange={(e) => {
                                const nextUrl = e.target.value;
                                setMediaUrl(nextUrl);
                                setMediaLabel('');
                                if (/\.(mp4|webm|mov)(\?|$)/i.test(nextUrl)) {
                                  setMediaType('video');
                                } else if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(nextUrl)) {
                                  setMediaType('image');
                                }
                              }}
                              placeholder="Tempel URL gambar atau video MP4 (https://...)"
                              className="field-input flex-1 font-mono text-xs"
                            />
                            <div className="segmented-track shrink-0">
                              <button
                                type="button"
                                data-active={mediaType === 'image'}
                                onClick={() => setMediaType('image')}
                                className="segmented-item !min-h-[30px] !px-2.5 !text-xs"
                              >
                                Foto
                              </button>
                              <button
                                type="button"
                                data-active={mediaType === 'video'}
                                onClick={() => setMediaType('video')}
                                className="segmented-item !min-h-[30px] !px-2.5 !text-xs"
                              >
                                Video
                              </button>
                            </div>
                          </div>
                        )}

                        {activeTray === 'library' && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-[var(--fg-primary)]">
                                Pustaka Media ({uploads.length})
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTray('none')}
                                className="text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                              >
                                Tutup
                              </button>
                            </div>
                            {uploads.length === 0 ? (
                              <p className="py-3 text-center text-xs text-[var(--fg-secondary)]">
                                Belum ada file terunggah.
                              </p>
                            ) : (
                              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                                {uploads.map((u) => {
                                  const isVid = u.mimeType.startsWith('video/');
                                  return (
                                    <div
                                      key={u.id}
                                      className="group relative overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setMediaUrl(u.url);
                                          setMediaType(isVid ? 'video' : 'image');
                                          setMediaLabel(u.originalName);
                                          setActiveTray('none');
                                        }}
                                        className="block w-full text-left"
                                      >
                                        {isVid ? (
                                          <div className="flex aspect-video items-center justify-center bg-black/60 text-white/75">
                                            <Film className="h-4 w-4" />
                                          </div>
                                        ) : (
                                          <img
                                            src={u.url}
                                            alt={u.originalName}
                                            loading="lazy"
                                            className="aspect-video w-full object-cover"
                                          />
                                        )}
                                        <p className="truncate px-1.5 py-1 font-mono text-[10px] text-[var(--fg-secondary)]">
                                          {u.originalName}
                                        </p>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteUpload(u)}
                                        aria-label={`Hapus ${u.originalName}`}
                                        className="absolute top-1 right-1 rounded bg-black/75 p-1 text-white/80 opacity-0 transition-opacity group-hover:opacity-100 hover:text-[var(--signal-err)]"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Integrated Composer Action Dock */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5">
                  <div className="flex flex-wrap items-center gap-0.5">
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
                      aria-label="Unggah foto atau video"
                    />

                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => mediaFileRef.current?.click()}
                      title="Unggah Foto atau Video (JPG/PNG/MP4)"
                      aria-label="Unggah foto atau video"
                      className="rounded-md p-1.5 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-40"
                    >
                      <ImagePlus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleTray('url')}
                      title="Tempel URL media"
                      aria-label="Tempel URL media"
                      className={`rounded-md p-1.5 transition-colors ${
                        activeTray === 'url'
                          ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      <Link2 className="h-4 w-4" />
                    </button>
                    {uploads.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleTray('library')}
                        title={`Pustaka media (${uploads.length})`}
                        aria-label="Buka pustaka media"
                        className={`rounded-md p-1.5 transition-colors ${
                          activeTray === 'library'
                            ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                            : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        <FolderOpen className="h-4 w-4" />
                      </button>
                    )}

                    <span aria-hidden="true" className="mx-1.5 h-4 w-px bg-[var(--border-hairline)]" />

                    {(
                      [
                        { icon: Bold, label: 'Tebal (*teks*)', fn: () => applyFormat('*', '*', 'tebal') },
                        { icon: Italic, label: 'Miring (_teks_)', fn: () => applyFormat('_', '_', 'miring') },
                        { icon: Strikethrough, label: 'Coret (~teks~)', fn: () => applyFormat('~', '~', 'coret') },
                        { icon: Code, label: 'Monospace (`kode`)', fn: () => applyFormat('`', '`', 'kode') },
                        { icon: List, label: 'Daftar poin', fn: () => applyFormat('\n- ', '', 'Poin baru') },
                      ] as const
                    ).map((tool) => {
                      const Icon = tool.icon;
                      return (
                        <button
                          key={tool.label}
                          type="button"
                          onClick={tool.fn}
                          title={tool.label}
                          aria-label={tool.label}
                          className="rounded-md p-1.5 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </button>
                      );
                    })}

                    <span aria-hidden="true" className="mx-1.5 h-4 w-px bg-[var(--border-hairline)]" />

                    <button
                      type="button"
                      onClick={() => toggleTray('templates')}
                      title="Template cepat"
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                        activeTray === 'templates'
                          ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Template
                    </button>

                    {!showTitleInput && (
                      <button
                        type="button"
                        onClick={() => setShowTitleInput(true)}
                        title="Tambah judul internal (hanya terlihat di riwayat)"
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                      >
                        <Heading className="h-3.5 w-3.5" />
                        Judul
                      </button>
                    )}
                  </div>

                  {/* Quiet Character Counter + Clear */}
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        overLimit
                          ? 'font-semibold text-[var(--signal-err)]'
                          : charRatio > 0.85
                            ? 'text-[var(--signal-warn)]'
                            : 'text-[var(--fg-secondary)]'
                      }`}
                    >
                      {text.length}/{charLimit}
                    </span>
                    {text.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setText('')}
                        title="Bersihkan pesan"
                        aria-label="Bersihkan pesan"
                        className="rounded-md p-1 text-[var(--fg-secondary)] hover:bg-[var(--signal-err-bg)] hover:text-[var(--signal-err)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 3. Publishing Footer */}
              <div className="space-y-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="segmented-track">
                    <button
                      type="button"
                      data-active={mode === 'now'}
                      onClick={() => setMode('now')}
                      className="segmented-item !min-h-7 !px-3 !text-xs"
                    >
                      Kirim Sekarang
                    </button>
                    <button
                      type="button"
                      data-active={mode === 'schedule'}
                      onClick={() => setMode('schedule')}
                      className="segmented-item !min-h-7 !px-3 !text-xs"
                    >
                      Jadwalkan
                    </button>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span className="hidden font-mono text-[10px] text-[var(--fg-secondary)] sm:inline">
                      Ctrl+↵
                    </span>
                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        !text.trim() ||
                        destinations.length === 0 ||
                        selectedDestIds.length === 0
                      }
                      className="btn-primary"
                    >
                      {mode === 'now' ? (
                        <Send className="h-3.5 w-3.5" />
                      ) : (
                        <CalendarClock className="h-3.5 w-3.5" />
                      )}
                      {submitting
                        ? 'Memproses...'
                        : mode === 'now'
                          ? `Kirim (${selectedDestIds.length})`
                          : repeatHours > 0
                            ? `Jadwalkan · ${repeatHours}j`
                            : 'Simpan Jadwal'}
                    </button>
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {mode === 'schedule' && (
                    <motion.div
                      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="space-y-3 border-t border-[var(--border-hairline)] pt-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-1 text-xs text-[var(--fg-secondary)]">Ulangi:</span>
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

                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label htmlFor="compose-time" className="mb-1 block text-[11px] text-[var(--fg-secondary)]">
                              Mulai Kirim (kosong = segera)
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
                            <label htmlFor="compose-repeat-custom" className="mb-1 block text-[11px] text-[var(--fg-secondary)]">
                              Interval kustom (jam, 0 = sekali)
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
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </form>

            {/* RIGHT: Floating Authentic Platform Preview (No Heavy Outer Box!) */}
            <aside className="space-y-3 lg:sticky lg:top-16 lg:col-span-5">
              {/* Preview Target Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--fg-secondary)]">
                  Pratinjau Langsung
                </span>
                {selectedDestIds.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {selectedDestIds.map((id) => {
                      const d = destMap.get(id);
                      if (!d) return null;
                      const active = activePreviewDest?.id === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setPreviewDestId(id)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                              : 'border-[var(--border-hairline)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                          }`}
                        >
                          <PlatformIcon platform={d.type} size={11} branded />
                          <span className="max-w-[96px] truncate">{d.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Authentic Platform Mockup Card */}
              {activePreviewDest?.type === 'webhook-out' ? (
                <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5 text-xs">
                    <span className="inline-flex items-center gap-2 font-medium text-[var(--fg-primary)]">
                      <PlatformIcon platform="webhook-out" size={14} branded />
                      {activePreviewDest.name}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fg-secondary)]">POST JSON</span>
                  </div>
                  <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[var(--fg-primary)]">
                    {JSON.stringify(
                      {
                        title: title.trim() || undefined,
                        text: text.trim() || 'Isi pesan...',
                        media: hasMedia ? [{ type: mediaType, url: mediaUrl.trim() }] : [],
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              ) : activePreviewDest?.type === 'discord' ? (
                <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5865F2]/15">
                      <PlatformIcon platform="discord" size={16} branded />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                          {activePreviewDest.name}
                        </span>
                        <span className="rounded bg-[#5865F2] px-1.5 py-0.2 font-mono text-[9px] font-semibold text-white">
                          APP
                        </span>
                        <span className="font-mono text-[10px] text-[var(--fg-secondary)]">
                          Hari ini pukul {nowClock}
                        </span>
                      </div>
                      <div className="text-[var(--fg-primary)]">
                        {text.trim() ? (
                          <FormattedPreviewText text={text} />
                        ) : (
                          <p className="text-sm text-[var(--fg-secondary)]/65">
                            Pratinjau pesan Discord muncul otomatis saat kamu mengetik.
                          </p>
                        )}
                      </div>
                      {hasMedia && (
                        <div className="overflow-hidden rounded-lg border-l-4 border-[#5865F2] bg-[var(--bg-canvas)]">
                          {previewMediaSlot}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : activePreviewDest?.type === 'telegram' ? (
                <div className="tg-chat-surface overflow-hidden rounded-2xl border border-[var(--border-hairline)] shadow-lg">
                  <div className="tg-header-surface flex items-center gap-2.5 px-4 py-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2AABEE]/20">
                      <PlatformIcon platform="telegram" size={15} branded />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                        {activePreviewDest.name}
                      </p>
                      <p className="text-[10px] text-[var(--fg-secondary)]">Telegram Channel</p>
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="tg-bubble-surface overflow-hidden rounded-xl shadow-sm">
                      {previewMediaSlot}
                      <div className="space-y-2 p-3.5 text-[var(--fg-primary)]">
                        {text.trim() ? (
                          <FormattedPreviewText text={text} />
                        ) : (
                          <p className="text-xs leading-relaxed text-[var(--fg-secondary)]/70">
                            Tulis pesan di sebelah kiri untuk melihat pratinjau Telegram.
                          </p>
                        )}
                        <div className="flex items-center justify-end gap-1.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                          <Eye className="h-3 w-3" />
                          <span>1</span>
                          <span>·</span>
                          <span>{nowClock}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* WhatsApp Channel / Group Authentic Preview */
                <div className="wa-chat-surface overflow-hidden rounded-2xl border border-[var(--border-hairline)] shadow-lg">
                  <div className="wa-header-surface flex items-center gap-2.5 px-4 py-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15">
                      <PlatformIcon
                        platform={activePreviewDest?.type ?? 'whatsapp-channel'}
                        size={15}
                        branded
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                        {activePreviewDest?.name || 'Saluran WhatsApp'}
                      </p>
                      <p className="text-[10px] text-[var(--fg-secondary)]">
                        {getPlatformSubtitle(activePreviewDest?.type)}
                      </p>
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="wa-bubble-surface overflow-hidden rounded-xl rounded-tl-xs shadow-sm">
                      {previewMediaSlot}
                      <div className="space-y-1.5 p-3.5 text-[var(--fg-primary)]">
                        {text.trim() ? (
                          <FormattedPreviewText text={text} />
                        ) : (
                          <p className="text-xs leading-relaxed text-[var(--fg-secondary)]/70">
                            Tulis pesan di sebelah kiri untuk melihat pratinjau format asli (*tebal*, _miring_, ~coret~, `kode`).
                          </p>
                        )}
                        <div className="flex items-center justify-end gap-1 font-mono text-[10px] text-[var(--fg-secondary)]">
                          <span>{nowClock}</span>
                          <CheckCheck className="h-3.5 w-3.5 text-[#53BDEB]" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Quiet Single-Line Context Status */}
              <div className="space-y-1.5 px-1 text-xs text-[var(--fg-secondary)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        effectivePreviewWm.config?.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]/50'
                      }`}
                    />
                    {effectivePreviewWm.config?.enabled
                      ? `Auto WM ${effectivePreviewWm.source === 'custom' ? 'Custom' : 'Aktif'} (${
                          effectivePreviewWm.config.applyToVideo !== false ? 'Foto & Video' : 'Foto'
                        })`
                      : 'Auto Watermark nonaktif'}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums">
                    {selectedDestIds.length} tujuan
                  </span>
                </div>

                {hasMedia && mediaType === 'video' && willStampPreviewMedia && wmCaps && !wmCaps.ffmpeg && (
                  <p className="flex items-center gap-1.5 text-[11px] text-[var(--signal-warn)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    FFmpeg tidak terdeteksi — video terkirim tanpa watermark.
                  </p>
                )}

                {overLimit && (
                  <p className="flex items-center gap-1.5 text-[11px] text-[var(--signal-err)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Melebihi batas {charLimit} karakter untuk platform ini.
                  </p>
                )}
              </div>
            </aside>
          </div>
        ) : (
          /* VIEW 2: Clean Schedule & History Manager */
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all' as const, label: `Semua (${broadcasts.length})` },
                    { id: 'active' as const, label: `Aktif (${activeScheduleCount})` },
                    {
                      id: 'recurring' as const,
                      label: `Berkala (${broadcasts.filter((b) => b.repeatEveryHours > 0).length})`,
                    },
                    {
                      id: 'completed' as const,
                      label: `Selesai (${broadcasts.filter((b) => !b.enabled).length})`,
                    },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setHistoryFilter(chip.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      historyFilter === chip.id
                        ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                        : 'border-[var(--border-hairline)] bg-transparent text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Cari broadcast..."
                  aria-label="Cari jadwal atau riwayat broadcast"
                  className="field-input !py-1.5 !pl-8 text-xs"
                />
              </div>
            </div>

            {filteredBroadcasts.length === 0 ? (
              <div className="surface-panel flex flex-col items-center justify-center gap-3 py-14 text-center">
                <p className="text-sm text-[var(--fg-secondary)]">
                  {broadcasts.length === 0
                    ? 'Belum ada broadcast terjadwal atau riwayat.'
                    : 'Tidak ada broadcast yang cocok dengan filter.'}
                </p>
                {broadcasts.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveView('editor')}
                    className="btn-secondary !text-xs"
                  >
                    <PenSquare className="h-3.5 w-3.5" />
                    Tulis Broadcast Pertama
                  </button>
                )}
              </div>
            ) : (
              <div className="surface-panel divide-y divide-[var(--border-hairline)] overflow-hidden">
                {filteredBroadcasts.map((b) => {
                  const targetDests = b.destinationIds
                    .map((id) => destMap.get(id))
                    .filter((item): item is DestinationRecord => Boolean(item));

                  return (
                    <div
                      key={b.id}
                      className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[var(--bg-hover)] lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {b.mediaType && (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]">
                              {b.mediaType === 'video' ? (
                                <Film className="h-3 w-3" />
                              ) : (
                                <ImageIcon className="h-3 w-3" />
                              )}
                            </span>
                          )}
                          <span className="text-sm font-medium text-[var(--fg-primary)]">{b.title}</span>
                          {b.repeatEveryHours > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--signal-live)]">
                              <Repeat className="h-2.5 w-2.5" />
                              Tiap {b.repeatEveryHours}j
                            </span>
                          ) : (
                            <span className="rounded-full border border-[var(--border-hairline)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                              Sekali
                            </span>
                          )}
                          <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                            {b.runCount}x
                          </span>
                        </div>

                        <p className="line-clamp-2 text-xs leading-relaxed text-[var(--fg-secondary)]">
                          {b.text}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--fg-secondary)]">
                          {targetDests.slice(0, 3).map((td) => (
                            <span key={td.id} className="inline-flex items-center gap-1 text-[var(--fg-primary)]">
                              <PlatformIcon platform={td.type} size={11} branded />
                              <span className="max-w-[120px] truncate">{td.name}</span>
                            </span>
                          ))}
                          {targetDests.length > 3 && (
                            <span className="font-mono">+{targetDests.length - 3}</span>
                          )}
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="h-3 w-3" />
                            {b.enabled ? formatTime(b.nextRunAt) : 'Selesai'}
                          </span>
                          {b.lastRunAt && (
                            <span className="font-mono">Terakhir {formatRelativeTime(b.lastRunAt)}</span>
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
                          className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Muat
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
          </div>
        )}
      </div>
    </ReducedMotionConfig>
  );
}
