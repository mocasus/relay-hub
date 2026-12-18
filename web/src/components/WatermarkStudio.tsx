import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Columns2,
  Download,
  Eye,
  Film,
  Grid2x2,
  Moon,
  Move,
  RotateCcw,
  Sliders,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  MediaUploadRecord,
  WatermarkBackdropStyle,
  WatermarkCapabilities,
  WatermarkConfig,
  WatermarkMode,
  WatermarkPosition,
} from '../../../src/shared/types';
import { api } from '../api';
import {
  WATERMARK_FONT_OPTIONS,
  WatermarkOverlay,
  getEffectiveBackdrop,
} from './WatermarkOverlay';

interface WatermarkStudioProps {
  value: WatermarkConfig;
  onChange: (next: WatermarkConfig) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type PreviewAspect = '16:9' | '1:1' | '9:16';
type InspectorTab = 'content' | 'style';

interface SavedWatermarkPreset {
  id: string;
  label: string;
  patch: Partial<WatermarkConfig>;
}

const CUSTOM_PRESETS_STORAGE_KEY = 'relayhub-wm-custom-presets';

const MODE_OPTIONS: Array<{ value: WatermarkMode; label: string }> = [
  { value: 'text', label: 'Teks' },
  { value: 'logo', label: 'Logo' },
  { value: 'logo-text', label: 'Logo + Teks' },
];

const BACKDROP_OPTIONS: Array<{ value: WatermarkBackdropStyle; label: string }> = [
  { value: 'none', label: 'Tanpa' },
  { value: 'pill', label: 'Pill' },
  { value: 'outline', label: 'Outline' },
];

const ASPECT_OPTIONS: Array<{ value: PreviewAspect; label: string; frameClass: string }> = [
  { value: '16:9', label: '16:9', frameClass: 'aspect-[16/10] w-full' },
  { value: '1:1', label: '1:1', frameClass: 'aspect-square h-[260px] w-auto mx-auto' },
  { value: '9:16', label: '9:16', frameClass: 'aspect-[9/16] h-[270px] w-auto mx-auto' },
];

const ANCHOR_POINTS: Array<{
  pos: Exclude<WatermarkPosition, 'tile' | 'custom'>;
  label: string;
  dotClass: string;
}> = [
  { pos: 'top-left', label: 'Kiri Atas', dotClass: 'top-2.5 left-2.5' },
  { pos: 'top-right', label: 'Kanan Atas', dotClass: 'top-2.5 right-2.5' },
  { pos: 'center', label: 'Tengah', dotClass: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2' },
  { pos: 'bottom-left', label: 'Kiri Bawah', dotClass: 'bottom-2.5 left-2.5' },
  { pos: 'bottom-right', label: 'Kanan Bawah', dotClass: 'bottom-2.5 right-2.5' },
];

const DYNAMIC_VARIABLES: Array<{ token: string; label: string; hint: string }> = [
  { token: '{{channel}}', label: 'Saluran', hint: 'Nama saluran tujuan' },
  { token: '{{author}}', label: 'Penulis', hint: 'Handle akun sumber' },
  { token: '{{source}}', label: 'Sumber', hint: 'Nama sumber feed' },
  { token: '{{date}}', label: 'Tanggal', hint: 'Tanggal hari ini' },
];

const BUILTIN_PRESETS: SavedWatermarkPreset[] = [
  {
    id: 'corner',
    label: 'Sudut Rapi',
    patch: {
      fontFamily: 'sans',
      position: 'bottom-right',
      opacity: 0.85,
      size: 4,
      color: '#FFFFFF',
      bgEnabled: true,
      backdropStyle: 'pill',
      pillColor: '',
      padding: 20,
      rotation: 0,
    },
  },
  {
    id: 'reels',
    label: 'Reels / Video',
    patch: {
      fontFamily: 'sans',
      position: 'top-right',
      opacity: 0.88,
      size: 3,
      color: '#FFFFFF',
      bgEnabled: false,
      backdropStyle: 'outline',
      shadowEnabled: true,
      padding: 24,
      rotation: 0,
      applyToVideo: true,
    },
  },
  {
    id: 'signature',
    label: 'Signature',
    patch: {
      fontFamily: 'signature',
      position: 'bottom-right',
      opacity: 0.9,
      size: 5,
      color: '#FFFFFF',
      bgEnabled: false,
      backdropStyle: 'none',
      shadowEnabled: true,
      padding: 24,
      rotation: -6,
    },
  },
  {
    id: 'editorial',
    label: 'Cap Editorial',
    patch: {
      fontFamily: 'mono',
      position: 'top-left',
      opacity: 0.9,
      size: 3,
      color: '#09090B',
      bgEnabled: true,
      backdropStyle: 'pill',
      pillColor: '#FFFFFF',
      padding: 18,
      rotation: 0,
    },
  },
  {
    id: 'tile',
    label: 'Diagonal',
    patch: {
      fontFamily: 'display',
      position: 'tile',
      opacity: 0.25,
      size: 5,
      color: '#FFFFFF',
      bgEnabled: false,
      backdropStyle: 'none',
      tileSpacing: 5,
      rotation: -24,
    },
  },
];

const COLOR_SWATCHES = ['#FFFFFF', '#09090B', '#34D399', '#FBBF24', '#60A5FA'];
const PILL_SWATCHES: Array<{ value: string; label: string; bg: string }> = [
  { value: '', label: 'Auto', bg: 'linear-gradient(135deg, #09090B 50%, #FFFFFF 50%)' },
  { value: '#09090B', label: 'Hitam', bg: '#09090B' },
  { value: '#FFFFFF', label: 'Putih', bg: '#FFFFFF' },
  { value: '#065F46', label: 'Emerald', bg: '#065F46' },
  { value: '#1E3A8A', label: 'Biru', bg: '#1E3A8A' },
];

const POSITION_LABELS: Record<WatermarkPosition, string> = {
  'top-left': 'Kiri Atas',
  'top-right': 'Kanan Atas',
  'bottom-left': 'Kiri Bawah',
  'bottom-right': 'Kanan Bawah',
  center: 'Tengah',
  tile: 'Diagonal (Tile)',
  custom: 'Kustom (Seret)',
};

function loadCustomPresets(): SavedWatermarkPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedWatermarkPreset[];
    return Array.isArray(parsed)
      ? parsed.filter((p) => p && typeof p.id === 'string' && typeof p.label === 'string' && p.patch)
      : [];
  } catch {
    return [];
  }
}

export function WatermarkStudio({ value, onChange, onNotify }: WatermarkStudioProps) {
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('content');
  const [expandedWhenOff, setExpandedWhenOff] = useState(false);
  const [tone, setTone] = useState<'dark' | 'light'>('dark');
  const [aspect, setAspect] = useState<PreviewAspect>('16:9');
  const [compareMode, setCompareMode] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);

  const [customMedia, setCustomMedia] = useState<{ url: string; kind: 'image' | 'video' } | null>(null);
  const [serverPreview, setServerPreview] = useState<{
    kind: 'image' | 'video';
    url: string;
    sizeBytes?: number;
  } | null>(null);
  const [renderingKind, setRenderingKind] = useState<'image' | 'video' | null>(null);

  const [logos, setLogos] = useState<MediaUploadRecord[]>([]);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [capabilities, setCapabilities] = useState<WatermarkCapabilities | null>(null);
  const [customPresets, setCustomPresets] = useState<SavedWatermarkPreset[]>(() => loadCustomPresets());

  const fileRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);

  const mode: WatermarkMode = value.mode || 'text';
  const logoScale = value.logoScale ?? 4;
  const applyToVideo = value.applyToVideo !== false;
  const backdrop = getEffectiveBackdrop(value);
  const tileSpacing = value.tileSpacing ?? 5;
  const shadowEnabled = value.shadowEnabled !== false;
  const showStudio = value.enabled || expandedWhenOff;

  const loadLogos = useCallback(async () => {
    try {
      const res = await api.listUploads('logo');
      setLogos(res.uploads);
    } catch {
      // Non-critical
    }
  }, []);

  useEffect(() => {
    void loadLogos();
    void api
      .getWatermarkCapabilities()
      .then((res) => setCapabilities(res.capabilities))
      .catch(() => {});
  }, [loadLogos]);

  useEffect(() => {
    setServerPreview(null);
  }, [value, tone, aspect]);

  useEffect(() => {
    return () => {
      if (customMedia?.url) URL.revokeObjectURL(customMedia.url);
    };
  }, [customMedia]);

  function patch(partial: Partial<WatermarkConfig>) {
    onChange({ ...value, ...partial });
  }

  function insertVariable(token: string) {
    const input = textInputRef.current;
    if (!input) {
      patch({ text: `${value.text}${value.text ? ' ' : ''}${token}`.slice(0, 80) });
      return;
    }
    const start = input.selectionStart ?? value.text.length;
    const end = input.selectionEnd ?? value.text.length;
    const next = `${value.text.slice(0, start)}${token}${value.text.slice(end)}`.slice(0, 80);
    patch({ text: next });
    requestAnimationFrame(() => {
      input.focus();
      const caret = Math.min(next.length, start + token.length);
      input.setSelectionRange(caret, caret);
    });
  }

  function handleSaveCustomPreset() {
    const label = window.prompt('Nama preset watermark:', value.text.trim().slice(0, 20) || 'Gaya Saya');
    if (!label || !label.trim()) return;
    const nextItem: SavedWatermarkPreset = {
      id: `wm-preset-${Date.now()}`,
      label: label.trim().slice(0, 24),
      patch: {
        fontFamily: value.fontFamily,
        position: value.position,
        customX: value.customX,
        customY: value.customY,
        opacity: value.opacity,
        size: value.size,
        logoScale: value.logoScale,
        color: value.color,
        bgEnabled: backdrop === 'pill',
        backdropStyle: backdrop,
        pillColor: value.pillColor ?? '',
        shadowEnabled,
        tileSpacing,
        padding: value.padding,
        rotation: value.rotation,
      },
    };
    const nextList = [nextItem, ...customPresets].slice(0, 8);
    setCustomPresets(nextList);
    window.localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(nextList));
    onNotify(`Preset "${nextItem.label}" tersimpan.`);
  }

  function handleDeleteCustomPreset(id: string) {
    const nextList = customPresets.filter((p) => p.id !== id);
    setCustomPresets(nextList);
    window.localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(nextList));
    onNotify('Preset dihapus.');
  }

  function handleResetStyle() {
    patch({
      fontFamily: 'sans',
      position: 'bottom-right',
      customX: 85,
      customY: 88,
      opacity: 0.72,
      size: 4,
      logoScale: 4,
      color: '#FFFFFF',
      bgEnabled: true,
      backdropStyle: 'pill',
      pillColor: '',
      shadowEnabled: true,
      tileSpacing: 5,
      padding: 20,
      rotation: 0,
    });
    onNotify('Gaya watermark direset ke default.');
  }

  function handleLocalMediaSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (customMedia?.url) URL.revokeObjectURL(customMedia.url);
    const kind = file.type.startsWith('video/') ? 'video' : 'image';
    setCustomMedia({ url: URL.createObjectURL(file), kind });
    setServerPreview(null);
    e.target.value = '';
  }

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    try {
      const { upload } = await api.uploadFile(file, 'logo');
      await loadLogos();
      patch({
        logoFilename: upload.filename,
        mode: mode === 'text' ? 'logo-text' : mode,
      });
      onNotify(`Logo "${upload.originalName}" diunggah.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleDeleteLogo(item: MediaUploadRecord) {
    try {
      await api.deleteUpload(item.id);
      if (value.logoFilename === item.filename) {
        patch({ logoFilename: '' });
      }
      await loadLogos();
      onNotify('Logo dihapus.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function handleRenderServerImage() {
    setRenderingKind('image');
    try {
      const res = await api.previewWatermark({ ...value, enabled: true }, tone, aspect);
      setServerPreview({ kind: 'image', url: res.dataUrl });
      setCompareMode(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRenderingKind(null);
    }
  }

  async function handleRenderServerVideo() {
    setRenderingKind('video');
    try {
      const res = await api.previewWatermarkVideo({ ...value, enabled: true, applyToVideo: true }, tone, aspect);
      setServerPreview({ kind: 'video', url: res.dataUrl, sizeBytes: res.sizeBytes });
      setCompareMode(false);
      onNotify(`Video tes FFmpeg selesai (${Math.max(1, Math.round(res.sizeBytes / 1024))} KB).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRenderingKind(null);
    }
  }

  const activeAspectMeta = ASPECT_OPTIONS.find((a) => a.value === aspect) ?? ASPECT_OPTIONS[0];
  const hasVisibleInput = Boolean(value.text.trim() || value.logoFilename);

  return (
    <section className="surface-panel overflow-hidden">
      {/* Compact Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--fg-primary)]">Auto Watermark</h3>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                value.enabled
                  ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  value.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                }`}
              />
              {value.enabled ? (applyToVideo ? 'Foto & Video' : 'Foto saja') : 'Nonaktif'}
            </span>
            {capabilities && !capabilities.ffmpeg && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal-warn)]">
                <AlertTriangle className="h-2.5 w-2.5" />
                FFmpeg belum ada
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
            Seret watermark langsung di kanvas, pakai variabel otomatis, dan uji hasil render foto maupun video FFmpeg.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {value.enabled && (
            <button
              type="button"
              aria-pressed={applyToVideo}
              onClick={() => patch({ applyToVideo: !applyToVideo })}
              title="Aktifkan atau matikan watermark pada post video & GIF"
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                applyToVideo
                  ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]'
                  : 'border-[var(--border-hairline)] bg-transparent text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <Film className="h-3.5 w-3.5" />
              Video
              {applyToVideo && <Check className="h-3 w-3 text-[var(--signal-live)]" />}
            </button>
          )}

          {!value.enabled && (
            <button
              type="button"
              onClick={() => setExpandedWhenOff((v) => !v)}
              className="btn-ghost !min-h-8 !px-2.5 !text-xs"
            >
              <Sliders className="h-3.5 w-3.5" />
              {expandedWhenOff ? 'Tutup' : 'Atur'}
            </button>
          )}

          <button
            type="button"
            role="switch"
            aria-checked={value.enabled}
            data-checked={value.enabled}
            aria-label="Aktifkan Auto Watermark"
            onClick={() => patch({ enabled: !value.enabled })}
            className="toggle-switch"
          >
            <span className="toggle-switch-knob" />
          </button>
        </div>
      </div>

      {/* Studio Body */}
      {showStudio && (
        <div className="grid border-t border-[var(--border-hairline)] lg:grid-cols-12 lg:divide-x lg:divide-[var(--border-hairline)]">
          {/* LEFT: Interactive Canvas Stage */}
          <div className="flex flex-col justify-between gap-4 p-5 lg:col-span-7">
            <div className="relative flex min-h-[275px] items-center justify-center overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              <div
                className={`relative overflow-hidden rounded-lg shadow-lg ${activeAspectMeta.frameClass}`}
                style={
                  serverPreview || customMedia
                    ? undefined
                    : {
                        background:
                          tone === 'light'
                            ? 'linear-gradient(135deg, #E2E8F0 0%, #CBD5E1 52%, #94A3B8 100%)'
                            : 'linear-gradient(135deg, #0F172A 0%, #1E293B 54%, #064E3B 100%)',
                      }
                }
              >
                {serverPreview ? (
                  serverPreview.kind === 'video' ? (
                    <video
                      key={serverPreview.url}
                      src={serverPreview.url}
                      controls
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="h-full w-full bg-black object-contain"
                    />
                  ) : (
                    <img
                      src={serverPreview.url}
                      alt="Hasil render server Sharp"
                      className="h-full w-full object-cover"
                    />
                  )
                ) : (
                  <>
                    {customMedia?.kind === 'video' ? (
                      <video
                        src={customMedia.url}
                        controls
                        muted
                        loop
                        playsInline
                        className="h-full w-full bg-black object-contain"
                      />
                    ) : customMedia?.kind === 'image' ? (
                      <img
                        src={customMedia.url}
                        alt="Media uji lokal"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <>
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute -top-10 right-10 h-32 w-32 rounded-full"
                          style={{
                            backgroundColor:
                              tone === 'light' ? 'rgba(255,255,255,0.42)' : 'rgba(52,211,153,0.14)',
                          }}
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-6 left-6 space-y-2"
                        >
                          <div
                            className="h-3 w-32 rounded"
                            style={{
                              backgroundColor:
                                tone === 'light' ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.12)',
                            }}
                          />
                          <div
                            className="h-2 w-20 rounded"
                            style={{
                              backgroundColor:
                                tone === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)',
                            }}
                          />
                        </div>
                      </>
                    )}

                    {/* Watermark Overlay (with optional Before/After split clip) */}
                    <div
                      className="pointer-events-none absolute inset-0"
                      style={
                        compareMode
                          ? { clipPath: `inset(0 0 0 ${compareSplit}%)` }
                          : undefined
                      }
                    >
                      <WatermarkOverlay
                        config={value}
                        scaleFactor={aspect === '9:16' ? 0.68 : aspect === '1:1' ? 0.82 : 0.96}
                        interactive={!compareMode && value.position !== 'tile'}
                        onDragPosition={(x, y) =>
                          patch({ position: 'custom', customX: x, customY: y })
                        }
                      />
                    </div>

                    {/* Split Compare Divider */}
                    {compareMode && (
                      <>
                        <div
                          aria-hidden="true"
                          style={{ left: `${compareSplit}%` }}
                          className="pointer-events-none absolute inset-y-0 w-px bg-white/85 shadow"
                        />
                        <span className="pointer-events-none absolute top-2 left-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-white/90">
                          Asli
                        </span>
                        <span className="pointer-events-none absolute top-2 right-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-white/90">
                          Watermark
                        </span>
                        <input
                          type="range"
                          min={5}
                          max={95}
                          value={compareSplit}
                          onChange={(e) => setCompareSplit(Number(e.target.value))}
                          aria-label="Geser pembanding sebelum dan sesudah watermark"
                          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                        />
                      </>
                    )}
                  </>
                )}
              </div>

              {/* Floating Top Badges */}
              {serverPreview ? (
                <div className="absolute top-3 right-3 flex items-center gap-1.5">
                  <a
                    href={serverPreview.url}
                    download={serverPreview.kind === 'video' ? 'relayhub-wm-test.mp4' : 'relayhub-wm-test.jpg'}
                    className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/75 px-2 py-1 font-mono text-[10px] text-white hover:bg-black"
                  >
                    <Download className="h-3 w-3" />
                    Unduh
                  </a>
                  <button
                    type="button"
                    onClick={() => setServerPreview(null)}
                    className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/75 px-2 py-1 font-mono text-[10px] text-white hover:bg-black"
                  >
                    <X className="h-3 w-3" />
                    Live
                  </button>
                </div>
              ) : !value.enabled ? (
                <span className="pointer-events-none absolute top-3 left-3 rounded-md border border-white/15 bg-black/75 px-2 py-0.5 font-mono text-[10px] text-white/90">
                  Pratinjau · nyalakan switch untuk mengaktifkan
                </span>
              ) : !compareMode && value.position !== 'tile' ? (
                <span className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-1 rounded-md bg-black/55 px-2 py-0.5 font-mono text-[10px] text-white/80">
                  <Move className="h-2.5 w-2.5" />
                  Seret watermark untuk atur posisi
                </span>
              ) : null}
            </div>

            {/* Minimal Stage Utility Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setAspect(opt.value)}
                    className={`rounded-md px-2 py-1 font-mono text-[11px] transition-colors ${
                      aspect === opt.value
                        ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)]'
                        : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,video/mp4,video/webm"
                  onChange={handleLocalMediaSelect}
                  className="hidden"
                  aria-label="Uji dengan foto atau video lokal"
                />

                {!serverPreview && (
                  <button
                    type="button"
                    aria-pressed={compareMode}
                    onClick={() => setCompareMode((v) => !v)}
                    title="Bandingkan sebelum & sesudah watermark"
                    className={`btn-ghost !min-h-7 !px-2 !text-[11px] ${
                      compareMode ? '!bg-[var(--bg-active)] !text-[var(--fg-primary)]' : ''
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    Bandingkan
                  </button>
                )}

                {!customMedia && (
                  <button
                    type="button"
                    onClick={() => setTone((t) => (t === 'dark' ? 'light' : 'dark'))}
                    title={tone === 'dark' ? 'Uji di latar terang' : 'Uji di latar gelap'}
                    className="btn-ghost !min-h-7 !px-2 !text-[11px]"
                  >
                    {tone === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  </button>
                )}

                {customMedia ? (
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(customMedia.url);
                      setCustomMedia(null);
                    }}
                    className="btn-ghost !min-h-7 !px-2 !text-[11px]"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reset Uji
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="btn-ghost !min-h-7 !px-2 !text-[11px]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Uji Media
                  </button>
                )}

                <button
                  type="button"
                  disabled={renderingKind !== null || !hasVisibleInput}
                  onClick={() => void handleRenderServerImage()}
                  className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                >
                  <Eye className="h-3 w-3" />
                  {renderingKind === 'image' ? 'Merender...' : 'Render Foto'}
                </button>

                {capabilities?.videoWatermarkReady && applyToVideo && (
                  <button
                    type="button"
                    disabled={renderingKind !== null || !hasVisibleInput}
                    onClick={() => void handleRenderServerVideo()}
                    title="Render video MP4 sampel 1.6 detik dengan FFmpeg untuk cek hasil asli"
                    className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                  >
                    <Film className="h-3 w-3" />
                    {renderingKind === 'video' ? 'Merender...' : 'Tes Video'}
                  </button>
                )}
              </div>
            </div>

            {/* Presets Strip (Built-in + Saved Custom Presets) */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-hairline)] pt-3.5">
              <span className="mr-1 text-[11px] text-[var(--fg-secondary)]">Preset:</span>
              {BUILTIN_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => patch(preset.patch)}
                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                >
                  {preset.label}
                </button>
              ))}
              {customPresets.map((preset) => (
                <span
                  key={preset.id}
                  className="inline-flex items-center overflow-hidden rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--fg-primary)]"
                >
                  <button
                    type="button"
                    onClick={() => patch(preset.patch)}
                    className="px-2 py-1 hover:underline"
                  >
                    {preset.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomPreset(preset.id)}
                    aria-label={`Hapus preset ${preset.label}`}
                    className="border-l border-[var(--border-hairline)] px-1.5 py-1 text-[var(--fg-secondary)] hover:text-[var(--signal-err)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={handleSaveCustomPreset}
                title="Simpan pengaturan saat ini sebagai preset cepat"
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-[var(--border-strong)] px-2 py-1 text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--fg-primary)] hover:text-[var(--fg-primary)]"
              >
                <BookmarkPlus className="h-3 w-3" />
                Simpan
              </button>
            </div>
          </div>

          {/* RIGHT: Clean 2-Tab Inspector */}
          <div className="flex flex-col lg:col-span-5">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 pt-3">
              <div className="flex items-center">
                {(
                  [
                    { id: 'content' as const, label: 'Isi & Posisi' },
                    { id: 'style' as const, label: 'Gaya & Ukuran' },
                  ] as const
                ).map((t) => {
                  const active = inspectorTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInspectorTab(t.id)}
                      className={`relative mr-5 pb-2.5 text-xs font-medium transition-colors ${
                        active
                          ? 'text-[var(--fg-primary)]'
                          : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      {t.label}
                      {active && (
                        <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[var(--fg-primary)]" />
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleResetStyle}
                title="Reset gaya ke default"
                className="mb-2 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            <div className="flex-1 space-y-5 p-5">
              {inspectorTab === 'content' ? (
                <>
                  {/* Mode Selector */}
                  <div className="space-y-2">
                    <span className="block text-xs font-medium text-[var(--fg-secondary)]">Tipe</span>
                    <div className="segmented-track w-full">
                      {MODE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          data-active={mode === opt.value}
                          onClick={() => patch({ mode: opt.value })}
                          className="segmented-item flex-1 justify-center !min-h-7 !text-xs"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Watermark Text + Dynamic Variables */}
                  {mode !== 'logo' && (
                    <div className="space-y-2">
                      <label htmlFor="wm-text" className="block text-xs font-medium text-[var(--fg-secondary)]">
                        Teks Watermark
                      </label>
                      <input
                        ref={textInputRef}
                        id="wm-text"
                        type="text"
                        maxLength={80}
                        value={value.text}
                        onChange={(e) => patch({ text: e.target.value })}
                        placeholder="@namachannel · {{date}}"
                        className="field-input font-mono text-xs"
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="mr-0.5 text-[10px] text-[var(--fg-secondary)]">Variabel:</span>
                        {DYNAMIC_VARIABLES.map((v) => (
                          <button
                            key={v.token}
                            type="button"
                            title={`${v.hint} (${v.token})`}
                            onClick={() => insertVariable(v.token)}
                            className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                          >
                            +{v.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Logo Picker */}
                  {(mode === 'logo' || mode === 'logo-text') && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-[var(--fg-secondary)]">Logo PNG</span>
                        <input
                          ref={logoInputRef}
                          type="file"
                          accept="image/png,image/webp,image/jpeg"
                          onChange={(e) => void handleLogoUpload(e)}
                          className="hidden"
                          aria-label="Unggah logo PNG"
                        />
                        <button
                          type="button"
                          disabled={uploadingLogo}
                          onClick={() => logoInputRef.current?.click()}
                          className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                        >
                          <Upload className="h-3 w-3" />
                          {uploadingLogo ? 'Mengunggah...' : 'Unggah'}
                        </button>
                      </div>

                      {logos.length === 0 ? (
                        <p className="text-[11px] text-[var(--fg-secondary)]">
                          Unggah logo PNG transparan untuk ditempel otomatis.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {logos.map((item) => {
                            const selected = value.logoFilename === item.filename;
                            return (
                              <div
                                key={item.id}
                                className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 transition-colors ${
                                  selected
                                    ? 'border-[var(--fg-primary)] bg-[var(--bg-active)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => patch({ logoFilename: item.filename })}
                                  className="flex items-center gap-1.5"
                                >
                                  <img
                                    src={item.url}
                                    alt={item.originalName}
                                    loading="lazy"
                                    className="h-5 w-5 rounded object-contain"
                                  />
                                  <span className="max-w-[82px] truncate font-mono text-[11px] text-[var(--fg-primary)]">
                                    {item.originalName}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteLogo(item)}
                                  aria-label={`Hapus ${item.originalName}`}
                                  className="p-0.5 text-[var(--fg-secondary)] hover:text-[var(--signal-err)]"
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

                  {/* Visual Anchor Pad + Custom Drag Coordinates */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--fg-secondary)]">Posisi</span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                        {value.position === 'custom'
                          ? `Kustom (${value.customX ?? 85}%, ${value.customY ?? 88}%)`
                          : POSITION_LABELS[value.position]}
                      </span>
                    </div>

                    <div className="grid grid-cols-12 gap-2.5">
                      <div
                        role="group"
                        aria-label="Pilih titik posisi watermark"
                        className="relative col-span-8 h-24 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)]"
                      >
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-4 top-1/2 h-px bg-[var(--border-hairline)]"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-3 left-1/2 w-px bg-[var(--border-hairline)]"
                        />

                        {ANCHOR_POINTS.map((pt) => {
                          const active = value.position === pt.pos;
                          return (
                            <button
                              key={pt.pos}
                              type="button"
                              title={pt.label}
                              aria-label={pt.label}
                              aria-pressed={active}
                              onClick={() => patch({ position: pt.pos })}
                              className={`absolute flex h-6 w-6 items-center justify-center rounded-full transition-[transform,background-color,color] ${pt.dotClass} ${
                                active
                                  ? 'scale-110 bg-[var(--fg-primary)] text-[var(--bg-canvas)] shadow-sm'
                                  : 'bg-[var(--bg-elevated)] text-[var(--fg-secondary)] hover:bg-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                              }`}
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  active ? 'bg-[var(--bg-canvas)]' : 'bg-current'
                                }`}
                              />
                            </button>
                          );
                        })}

                        {/* Live Custom Dot Indicator when dragged freely */}
                        {value.position === 'custom' && (
                          <span
                            aria-hidden="true"
                            style={{
                              left: `${value.customX ?? 85}%`,
                              top: `${value.customY ?? 88}%`,
                            }}
                            className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--bg-canvas)] bg-[var(--signal-live)] shadow"
                          />
                        )}
                      </div>

                      <button
                        type="button"
                        aria-pressed={value.position === 'tile'}
                        onClick={() =>
                          patch({ position: value.position === 'tile' ? 'bottom-right' : 'tile' })
                        }
                        className={`col-span-4 flex flex-col items-center justify-center gap-1.5 rounded-lg border p-2 text-center transition-colors ${
                          value.position === 'tile'
                            ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        <Grid2x2 className="h-4 w-4" />
                        <span className="text-[11px] font-medium leading-tight">Diagonal Penuh</span>
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Font Family Picker */}
                  {mode !== 'logo' && (
                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[var(--fg-secondary)]">Font</span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {WATERMARK_FONT_OPTIONS.map((font) => {
                          const selected = value.fontFamily === font.value;
                          return (
                            <button
                              key={font.value}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => patch({ fontFamily: font.value })}
                              className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                                selected
                                  ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                              }`}
                            >
                              <span
                                style={{
                                  fontFamily: font.cssFamily,
                                  fontWeight: font.fontWeight,
                                  fontStyle: font.fontStyle,
                                }}
                                className="text-sm leading-tight text-[var(--fg-primary)]"
                              >
                                Aa
                              </span>
                              <span className="text-[10px]">{font.label.split(' ')[1] || font.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Backdrop Style Selector (Tanpa | Pill | Outline) */}
                  <div className="space-y-2.5 border-y border-[var(--border-hairline)] py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--fg-secondary)]">Latar & Kontras</span>
                      {backdrop !== 'pill' && (
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--fg-secondary)]">
                          <input
                            type="checkbox"
                            checked={shadowEnabled}
                            onChange={(e) => patch({ shadowEnabled: e.target.checked })}
                            className="h-3.5 w-3.5 accent-[var(--fg-primary)]"
                          />
                          Bayangan
                        </label>
                      )}
                    </div>

                    <div className="segmented-track w-full">
                      {BACKDROP_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={
                            (opt.value === 'pill' && value.position === 'tile') ||
                            (opt.value === 'outline' && mode === 'logo')
                          }
                          data-active={backdrop === opt.value}
                          onClick={() =>
                            patch({
                              backdropStyle: opt.value,
                              bgEnabled: opt.value === 'pill',
                            })
                          }
                          className="segmented-item flex-1 justify-center !min-h-7 !text-xs disabled:opacity-40"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {/* Text Color Swatches */}
                    {mode !== 'logo' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-[var(--fg-secondary)]">Warna teks</span>
                        <div className="flex items-center gap-1.5">
                          {COLOR_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`Warna ${hex}`}
                              onClick={() => patch({ color: hex })}
                              style={{ backgroundColor: hex }}
                              className={`h-5 w-5 rounded-full border transition-transform ${
                                value.color.toUpperCase() === hex
                                  ? 'scale-110 border-[var(--fg-primary)] ring-2 ring-[var(--signal-live)]'
                                  : 'border-[var(--border-strong)]'
                              }`}
                            />
                          ))}
                          <label
                            title="Warna kustom"
                            className="ml-0.5 inline-flex cursor-pointer items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
                          >
                            <input
                              type="color"
                              value={value.color}
                              onChange={(e) => patch({ color: e.target.value.toUpperCase() })}
                              className="h-3 w-3 cursor-pointer border-0 bg-transparent p-0"
                            />
                            {value.color}
                          </label>
                        </div>
                      </div>
                    )}

                    {/* Pill Color Swatches (only when Pill active) */}
                    {backdrop === 'pill' && value.position !== 'tile' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-[var(--fg-secondary)]">Warna pill</span>
                        <div className="flex items-center gap-1.5">
                          {PILL_SWATCHES.map((sw) => {
                            const active = (value.pillColor ?? '').toUpperCase() === sw.value;
                            return (
                              <button
                                key={sw.label}
                                type="button"
                                title={`Pill ${sw.label}`}
                                aria-label={`Warna pill ${sw.label}`}
                                onClick={() => patch({ pillColor: sw.value })}
                                style={{ background: sw.bg }}
                                className={`h-4 w-4 rounded-full border transition-transform ${
                                  active
                                    ? 'scale-115 border-[var(--fg-primary)] ring-2 ring-[var(--signal-live)]'
                                    : 'border-[var(--border-strong)]'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Clean Hairline Sliders */}
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor="wm-opacity" className="text-[var(--fg-secondary)]">
                          Opasitas
                        </label>
                        <span className="font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                          {Math.round(value.opacity * 100)}%
                        </span>
                      </div>
                      <input
                        id="wm-opacity"
                        type="range"
                        min={10}
                        max={100}
                        step={5}
                        value={Math.round(value.opacity * 100)}
                        onChange={(e) => patch({ opacity: Number(e.target.value) / 100 })}
                        className="studio-slider"
                      />
                    </div>

                    {mode !== 'logo' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label htmlFor="wm-size" className="text-[var(--fg-secondary)]">
                            Ukuran Teks
                          </label>
                          <span className="font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                            {value.size}/10
                          </span>
                        </div>
                        <input
                          id="wm-size"
                          type="range"
                          min={1}
                          max={10}
                          step={1}
                          value={value.size}
                          onChange={(e) => patch({ size: Number(e.target.value) })}
                          className="studio-slider"
                        />
                      </div>
                    )}

                    {(mode === 'logo' || mode === 'logo-text') && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label htmlFor="wm-logo-scale" className="text-[var(--fg-secondary)]">
                            Ukuran Logo
                          </label>
                          <span className="font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                            {logoScale}/10
                          </span>
                        </div>
                        <input
                          id="wm-logo-scale"
                          type="range"
                          min={1}
                          max={10}
                          step={1}
                          value={logoScale}
                          onChange={(e) => patch({ logoScale: Number(e.target.value) })}
                          className="studio-slider"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-4">
                      {value.position === 'tile' ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <label htmlFor="wm-tile-spacing" className="text-[var(--fg-secondary)]">
                              Jarak Tile
                            </label>
                            <span className="font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                              {tileSpacing}/10
                            </span>
                          </div>
                          <input
                            id="wm-tile-spacing"
                            type="range"
                            min={1}
                            max={10}
                            step={1}
                            value={tileSpacing}
                            onChange={(e) => patch({ tileSpacing: Number(e.target.value) })}
                            className="studio-slider"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <label htmlFor="wm-padding" className="text-[var(--fg-secondary)]">
                              Jarak Tepi
                            </label>
                            <span className="font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                              {value.padding}px
                            </span>
                          </div>
                          <input
                            id="wm-padding"
                            type="range"
                            min={6}
                            max={80}
                            step={2}
                            disabled={value.position === 'center' || value.position === 'custom'}
                            value={value.padding}
                            onChange={(e) => patch({ padding: Number(e.target.value) })}
                            className="studio-slider"
                          />
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label htmlFor="wm-rotation" className="text-[var(--fg-secondary)]">
                            Rotasi
                          </label>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                            {value.rotation}°
                            {value.rotation !== 0 && (
                              <button
                                type="button"
                                onClick={() => patch({ rotation: 0 })}
                                aria-label="Reset rotasi"
                                className="text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                              >
                                <RotateCcw className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        </div>
                        <input
                          id="wm-rotation"
                          type="range"
                          min={-45}
                          max={45}
                          step={3}
                          value={value.rotation}
                          onChange={(e) => patch({ rotation: Number(e.target.value) })}
                          className="studio-slider"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
