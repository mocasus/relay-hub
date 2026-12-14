import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Eye, Image as ImageIcon, RotateCcw, Trash2, Type, Upload, X } from 'lucide-react';
import type {
  MediaUploadRecord,
  WatermarkConfig,
  WatermarkFontFamily,
  WatermarkMode,
  WatermarkPosition,
} from '../../../src/shared/types';
import { api } from '../api';

interface WatermarkStudioProps {
  value: WatermarkConfig;
  onChange: (next: WatermarkConfig) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MODE_OPTIONS: Array<{ value: WatermarkMode; label: string }> = [
  { value: 'text', label: 'Teks' },
  { value: 'logo', label: 'Logo PNG' },
  { value: 'logo-text', label: 'Logo + Teks' },
];

const POSITION_OPTIONS: Array<{ value: WatermarkPosition; label: string }> = [
  { value: 'top-left', label: 'Kiri Atas' },
  { value: 'top-right', label: 'Kanan Atas' },
  { value: 'center', label: 'Tengah' },
  { value: 'bottom-left', label: 'Kiri Bawah' },
  { value: 'bottom-right', label: 'Kanan Bawah' },
  { value: 'tile', label: 'Diagonal (Tile)' },
];

const FONT_OPTIONS: Array<{
  value: WatermarkFontFamily;
  label: string;
  cssFamily: string;
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
  letterSpacing: string;
}> = [
  {
    value: 'sans',
    label: 'Modern Sans',
    cssFamily: '"Segoe UI", "Geist", Arial, sans-serif',
    fontWeight: 700,
    fontStyle: 'normal',
    letterSpacing: '0em',
  },
  {
    value: 'mono',
    label: 'Tech Mono',
    cssFamily: '"Consolas", "Geist Mono", monospace',
    fontWeight: 700,
    fontStyle: 'normal',
    letterSpacing: '0.02em',
  },
  {
    value: 'serif',
    label: 'Editorial Serif',
    cssFamily: 'Georgia, "Times New Roman", serif',
    fontWeight: 700,
    fontStyle: 'normal',
    letterSpacing: '0.01em',
  },
  {
    value: 'display',
    label: 'Bold Display',
    cssFamily: 'Impact, "Arial Black", sans-serif',
    fontWeight: 800,
    fontStyle: 'normal',
    letterSpacing: '0.04em',
  },
  {
    value: 'rounded',
    label: 'Soft Rounded',
    cssFamily: '"Trebuchet MS", "Segoe UI", sans-serif',
    fontWeight: 700,
    fontStyle: 'normal',
    letterSpacing: '0.02em',
  },
  {
    value: 'signature',
    label: 'Signature',
    cssFamily: 'Georgia, "Palatino Linotype", serif',
    fontWeight: 600,
    fontStyle: 'italic',
    letterSpacing: '0.02em',
  },
];

const WATERMARK_PRESETS: Array<{
  id: string;
  label: string;
  patch: Partial<WatermarkConfig>;
}> = [
  {
    id: 'corner',
    label: 'Sudut Rapi',
    patch: {
      mode: 'text',
      fontFamily: 'sans',
      position: 'bottom-right',
      opacity: 0.85,
      size: 4,
      color: '#FFFFFF',
      bgEnabled: true,
      padding: 20,
      rotation: 0,
    },
  },
  {
    id: 'signature',
    label: 'Signature Miring',
    patch: {
      mode: 'text',
      fontFamily: 'signature',
      position: 'bottom-right',
      opacity: 0.9,
      size: 5,
      color: '#FFFFFF',
      bgEnabled: false,
      padding: 24,
      rotation: -6,
    },
  },
  {
    id: 'editorial',
    label: 'Cap Editorial',
    patch: {
      mode: 'text',
      fontFamily: 'mono',
      position: 'top-left',
      opacity: 0.88,
      size: 3,
      color: '#09090B',
      bgEnabled: true,
      padding: 18,
      rotation: 0,
    },
  },
  {
    id: 'tile',
    label: 'Diagonal Anti-Curi',
    patch: {
      fontFamily: 'display',
      position: 'tile',
      opacity: 0.25,
      size: 5,
      color: '#FFFFFF',
      bgEnabled: false,
      rotation: -24,
    },
  },
];

const COLOR_SWATCHES = ['#FFFFFF', '#09090B', '#34D399', '#FBBF24', '#60A5FA'];

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

export function WatermarkStudio({ value, onChange, onNotify }: WatermarkStudioProps) {
  const [tone, setTone] = useState<'dark' | 'light'>('dark');
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string | null>(null);
  const [serverPreviewUrl, setServerPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [logos, setLogos] = useState<MediaUploadRecord[]>([]);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const mode: WatermarkMode = value.mode || 'text';
  const logoScale = value.logoScale ?? 4;
  const activeFont = FONT_OPTIONS.find((f) => f.value === value.fontFamily) ?? FONT_OPTIONS[0];
  const activeLogoUrl = value.logoFilename
    ? `/api/uploads/file/${encodeURIComponent(value.logoFilename)}`
    : null;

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
  }, [loadLogos]);

  useEffect(() => {
    setServerPreviewUrl(null);
  }, [value, tone]);

  useEffect(() => {
    return () => {
      if (customPhotoUrl) URL.revokeObjectURL(customPhotoUrl);
    };
  }, [customPhotoUrl]);

  function patch(partial: Partial<WatermarkConfig>) {
    onChange({ ...value, ...partial });
  }

  function handleLocalPhotoSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (customPhotoUrl) URL.revokeObjectURL(customPhotoUrl);
    setCustomPhotoUrl(URL.createObjectURL(file));
    setServerPreviewUrl(null);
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
      onNotify(`Logo "${upload.originalName}" diunggah dan dipilih.`);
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

  async function handleRenderServerPreview() {
    setRendering(true);
    try {
      const res = await api.previewWatermark({ ...value, enabled: true }, tone);
      setServerPreviewUrl(res.dataUrl);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRendering(false);
    }
  }

  const fontSizePx = Math.round(10 + value.size * 1.9);
  const logoSizePx = Math.round(22 + logoScale * 7.5);
  const marginPx = Math.round(value.padding * 0.42);
  const darkText = isDarkHex(value.color);
  const pillBg = darkText ? 'rgba(255, 255, 255, 0.78)' : 'rgba(9, 9, 11, 0.58)';
  const labelText = value.text.trim() || '@relayhub';
  const showLogoInPreview = Boolean(activeLogoUrl) && (mode === 'logo' || mode === 'logo-text');
  const showTextInPreview = mode === 'text' || mode === 'logo-text' || !showLogoInPreview;

  const positionClass: Record<Exclude<WatermarkPosition, 'tile'>, string> = {
    'top-left': 'items-start justify-start',
    'top-right': 'items-start justify-end',
    'bottom-left': 'items-end justify-start',
    'bottom-right': 'items-end justify-end',
    center: 'items-center justify-center',
  };

  return (
    <div className="surface-panel space-y-5 p-5">
      {/* Studio Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]">
            <ImageIcon className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--fg-primary)]">
                Auto Watermark Foto (Default Workspace)
              </h3>
              <span
                style={
                  value.enabled
                    ? {
                        color: 'var(--signal-live)',
                        backgroundColor: 'var(--signal-live-bg)',
                        borderColor: 'var(--signal-live-border)',
                      }
                    : undefined
                }
                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-secondary)]"
              >
                {value.enabled ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
              Dukung Teks, Logo PNG transparan, atau Logo + Teks. Bisa dioverride khusus per tujuan di halaman Destinations.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={value.enabled}
          data-checked={value.enabled}
          aria-label="Aktifkan Auto Watermark Foto"
          onClick={() => patch({ enabled: !value.enabled })}
          className="toggle-switch"
        >
          <span className="toggle-switch-knob" />
        </button>
      </div>

      {/* Mode Switcher + Quick Presets */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="segmented-track">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-active={mode === opt.value}
              onClick={() => patch({ mode: opt.value })}
              className="segmented-item !min-h-7 !px-3 !text-xs"
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {WATERMARK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => patch(preset.patch)}
              className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Studio Grid */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Preview + Logo / Font */}
        <div className="space-y-4 lg:col-span-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--fg-secondary)]">
                {serverPreviewUrl
                  ? 'Render Server (Sharp)'
                  : customPhotoUrl
                    ? 'Pratinjau Foto Lokal'
                    : 'Pratinjau Instan'}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLocalPhotoSelect}
                  className="hidden"
                  aria-label="Pilih foto lokal untuk uji watermark"
                />
                {customPhotoUrl ? (
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(customPhotoUrl);
                      setCustomPhotoUrl(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                  >
                    <X className="h-3 w-3" />
                    Reset Foto
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                    >
                      <Upload className="h-3 w-3" />
                      Uji Foto
                    </button>
                    <button
                      type="button"
                      onClick={() => setTone((t) => (t === 'dark' ? 'light' : 'dark'))}
                      className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                    >
                      {tone === 'dark' ? 'Foto Gelap' : 'Foto Terang'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={rendering || (!value.text.trim() && !value.logoFilename)}
                  onClick={() => void handleRenderServerPreview()}
                  className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-active)] disabled:opacity-40"
                >
                  <span className="inline-flex items-center gap-1">
                    <Eye className="h-3 w-3" />
                    {rendering ? 'Merender...' : 'Render Sharp'}
                  </span>
                </button>
              </div>
            </div>

            <div
              className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-[var(--border-strong)]"
              style={
                serverPreviewUrl || customPhotoUrl
                  ? undefined
                  : {
                      background:
                        tone === 'light'
                          ? 'linear-gradient(135deg, #E2E8F0 0%, #CBD5E1 52%, #94A3B8 100%)'
                          : 'linear-gradient(135deg, #0F172A 0%, #1E293B 54%, #064E3B 100%)',
                    }
              }
            >
              {serverPreviewUrl ? (
                <img
                  src={serverPreviewUrl}
                  alt="Hasil render watermark server"
                  className="h-full w-full object-cover"
                />
              ) : (
                <>
                  {customPhotoUrl ? (
                    <img
                      src={customPhotoUrl}
                      alt="Foto uji lokal"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-10 right-10 h-32 w-32 rounded-full"
                        style={{
                          backgroundColor:
                            tone === 'light' ? 'rgba(255,255,255,0.45)' : 'rgba(52,211,153,0.14)',
                        }}
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-6 left-6 space-y-2"
                      >
                        <div
                          className="h-3.5 w-36 rounded"
                          style={{
                            backgroundColor:
                              tone === 'light' ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.11)',
                          }}
                        />
                        <div
                          className="h-2.5 w-24 rounded"
                          style={{
                            backgroundColor:
                              tone === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.07)',
                          }}
                        />
                      </div>
                    </>
                  )}

                  {value.position === 'tile' ? (
                    <div
                      className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 place-items-center overflow-hidden"
                      style={{ opacity: value.opacity }}
                    >
                      {Array.from({ length: 9 }).map((_, idx) => (
                        <span
                          key={idx}
                          style={{
                            transform: `rotate(${value.rotation === 0 ? -24 : value.rotation}deg)`,
                          }}
                          className="inline-flex select-none items-center gap-1.5 whitespace-nowrap"
                        >
                          {showLogoInPreview && activeLogoUrl && (
                            <img
                              src={activeLogoUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              style={{
                                height: `${Math.max(16, Math.round(logoSizePx * 0.6))}px`,
                                width: 'auto',
                              }}
                              className="object-contain"
                            />
                          )}
                          {showTextInPreview && (
                            <span
                              style={{
                                color: value.color,
                                fontFamily: activeFont.cssFamily,
                                fontWeight: activeFont.fontWeight,
                                fontStyle: activeFont.fontStyle,
                                letterSpacing: activeFont.letterSpacing,
                                fontSize: `${Math.max(10, Math.round(fontSizePx * 0.72))}px`,
                                textShadow: darkText
                                  ? '0 1px 2px rgba(255,255,255,0.65)'
                                  : '0 1px 3px rgba(0,0,0,0.6)',
                              }}
                            >
                              {labelText}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div
                      className={`pointer-events-none absolute inset-0 flex ${positionClass[value.position]}`}
                      style={{ padding: `${marginPx}px` }}
                    >
                      <span
                        style={{
                          opacity: value.opacity,
                          backgroundColor:
                            value.bgEnabled && showTextInPreview ? pillBg : 'transparent',
                          padding: value.bgEnabled && showTextInPreview ? '0.28em 0.65em' : 0,
                          borderRadius: value.bgEnabled && showTextInPreview ? '0.35em' : 0,
                          transform: `rotate(${value.rotation}deg)`,
                          fontSize: `${Math.round(fontSizePx * 0.85)}px`,
                        }}
                        className="inline-flex select-none items-center gap-2 whitespace-nowrap leading-none transition-[transform,opacity] duration-100"
                      >
                        {showLogoInPreview && activeLogoUrl && (
                          <img
                            src={activeLogoUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            style={{
                              height:
                                mode === 'logo-text'
                                  ? `${Math.round(fontSizePx * 1.15)}px`
                                  : `${logoSizePx}px`,
                              width: 'auto',
                            }}
                            className="object-contain"
                          />
                        )}
                        {showTextInPreview && (
                          <span
                            style={{
                              color: value.color,
                              fontFamily: activeFont.cssFamily,
                              fontWeight: activeFont.fontWeight,
                              fontStyle: activeFont.fontStyle,
                              letterSpacing: activeFont.letterSpacing,
                              textShadow: value.bgEnabled
                                ? 'none'
                                : darkText
                                  ? '0 1px 2px rgba(255,255,255,0.7)'
                                  : '0 1px 3px rgba(0,0,0,0.65)',
                            }}
                          >
                            {labelText}
                          </span>
                        )}
                      </span>
                    </div>
                  )}

                  {!value.enabled && (
                    <div className="absolute top-2.5 left-2.5 rounded-md border border-white/15 bg-black/60 px-2 py-0.5 font-mono text-[10px] text-white/90">
                      Nonaktif · nyalakan switch untuk menerapkan
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Logo PNG Library (visible when Logo or Logo+Text mode) */}
          {(mode === 'logo' || mode === 'logo-text') && (
            <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--fg-primary)]">
                  Logo PNG Transparan
                </span>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  onChange={(e) => void handleLogoUpload(e)}
                  className="hidden"
                  aria-label="Unggah file logo PNG watermark"
                />
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => logoInputRef.current?.click()}
                  className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                >
                  <Upload className="h-3 w-3" />
                  {uploadingLogo ? 'Mengunggah...' : 'Unggah Logo'}
                </button>
              </div>

              {logos.length === 0 ? (
                <p className="text-[11px] text-[var(--fg-secondary)]">
                  Belum ada logo diunggah. Unggah file PNG transparan untuk ditempel ke foto otomatis.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {logos.map((item) => {
                    const selected = value.logoFilename === item.filename;
                    return (
                      <div
                        key={item.id}
                        className={`group relative flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors ${
                          selected
                            ? 'border-[var(--fg-primary)] bg-[var(--bg-active)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => patch({ logoFilename: item.filename })}
                          className="flex items-center gap-2 text-left"
                        >
                          <img
                            src={item.url}
                            alt={item.originalName}
                            loading="lazy"
                            decoding="async"
                            className="h-7 w-7 rounded bg-[var(--bg-elevated)] object-contain p-0.5"
                          />
                          <span className="max-w-[96px] truncate font-mono text-[11px] text-[var(--fg-primary)]">
                            {item.originalName}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteLogo(item)}
                          aria-label={`Hapus logo ${item.originalName}`}
                          className="rounded p-0.5 text-[var(--fg-secondary)] hover:text-[var(--signal-err)]"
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

          {/* Font Family Picker (when text is shown) */}
          {mode !== 'logo' && (
            <div>
              <span className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)]">
                <Type className="h-3.5 w-3.5" />
                Jenis Font
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {FONT_OPTIONS.map((font) => {
                  const selected = value.fontFamily === font.value;
                  return (
                    <button
                      key={font.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => patch({ fontFamily: font.value })}
                      className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors ${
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
                          letterSpacing: font.letterSpacing,
                        }}
                        className="text-sm leading-tight text-[var(--fg-primary)]"
                      >
                        Aa
                      </span>
                      <span className="mt-0.5 text-[10px] leading-tight">{font.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: Controls Grid */}
        <div className="flex flex-col justify-between gap-4 lg:col-span-6">
          <div className="grid gap-3.5 sm:grid-cols-2">
            {mode !== 'logo' && (
              <div className="sm:col-span-2">
                <label htmlFor="wm-text" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Teks Watermark
                </label>
                <input
                  id="wm-text"
                  type="text"
                  maxLength={80}
                  value={value.text}
                  onChange={(e) => patch({ text: e.target.value })}
                  placeholder="Contoh: @infotech_id · RelayHub"
                  className="field-input font-mono text-xs"
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Posisi Watermark
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {POSITION_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={value.position === opt.value}
                    onClick={() => patch({ position: opt.value })}
                    className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                      value.position === opt.value
                        ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label htmlFor="wm-opacity" className="text-[var(--fg-secondary)]">
                  Opasitas
                </label>
                <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--fg-primary)]">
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
                className="w-full accent-[var(--signal-live)]"
              />
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label htmlFor="wm-size" className="text-[var(--fg-secondary)]">
                  {mode === 'logo' ? 'Ukuran Logo' : 'Ukuran Teks'}
                </label>
                <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--fg-primary)]">
                  Lv {mode === 'logo' ? logoScale : value.size}/10
                </span>
              </div>
              <input
                id="wm-size"
                type="range"
                min={1}
                max={10}
                step={1}
                value={mode === 'logo' ? logoScale : value.size}
                onChange={(e) =>
                  mode === 'logo'
                    ? patch({ logoScale: Number(e.target.value) })
                    : patch({ size: Number(e.target.value) })
                }
                className="w-full accent-[var(--signal-live)]"
              />
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label htmlFor="wm-padding" className="text-[var(--fg-secondary)]">
                  Jarak Tepi
                </label>
                <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--fg-primary)]">
                  {value.padding}px
                </span>
              </div>
              <input
                id="wm-padding"
                type="range"
                min={6}
                max={80}
                step={2}
                disabled={value.position === 'center' || value.position === 'tile'}
                value={value.padding}
                onChange={(e) => patch({ padding: Number(e.target.value) })}
                className="w-full accent-[var(--signal-live)] disabled:opacity-40"
              />
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label htmlFor="wm-rotation" className="text-[var(--fg-secondary)]">
                  Rotasi
                </label>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium tabular-nums text-[var(--fg-primary)]">
                  {value.rotation}°
                  {value.rotation !== 0 && (
                    <button
                      type="button"
                      onClick={() => patch({ rotation: 0 })}
                      aria-label="Reset rotasi ke 0 derajat"
                      className="rounded p-0.5 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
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
                className="w-full accent-[var(--signal-live)]"
              />
            </div>
          </div>

          {/* Color & Pill Row */}
          {mode !== 'logo' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--fg-secondary)]">Warna</span>
                {COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Pilih warna ${hex}`}
                    onClick={() => patch({ color: hex })}
                    style={{ backgroundColor: hex }}
                    className={`h-5 w-5 rounded-full border transition-colors ${
                      value.color.toUpperCase() === hex
                        ? 'border-[var(--fg-primary)] ring-2 ring-[var(--signal-live)]'
                        : 'border-[var(--border-strong)] hover:border-[var(--fg-primary)]'
                    }`}
                  />
                ))}
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)]">
                  <input
                    type="color"
                    value={value.color}
                    onChange={(e) => patch({ color: e.target.value.toUpperCase() })}
                    aria-label="Pilih warna kustom"
                    className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                  />
                  {value.color}
                </label>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--fg-primary)]">
                <input
                  type="checkbox"
                  checked={value.bgEnabled}
                  disabled={value.position === 'tile'}
                  onChange={(e) => patch({ bgEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--fg-primary)]"
                />
                Latar pill
              </label>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
