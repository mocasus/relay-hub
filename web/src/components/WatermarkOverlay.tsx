import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type {
  WatermarkBackdropStyle,
  WatermarkConfig,
  WatermarkFontFamily,
  WatermarkMode,
  WatermarkPosition,
} from '../../../src/shared/types';

export const WATERMARK_FONT_OPTIONS: Array<{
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

const ID_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function resolvePreviewWatermarkText(
  rawText: string,
  opts?: { channelName?: string; sourceName?: string; authorHandle?: string }
): string {
  const trimmed = rawText.trim();
  if (!trimmed || !trimmed.includes('{{')) return trimmed;
  const now = new Date();
  const dateStr = `${now.getDate()} ${ID_MONTHS[now.getMonth()] ?? ''} ${now.getFullYear()}`.trim();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return trimmed
    .replace(/\{\{\s*channel\s*\}\}/gi, opts?.channelName || 'Saluran Utama')
    .replace(/\{\{\s*source\s*\}\}/gi, opts?.sourceName || 'RelayHub')
    .replace(/\{\{\s*author\s*\}\}/gi, opts?.authorHandle || '@infotech_id')
    .replace(/\{\{\s*date\s*\}\}/gi, dateStr)
    .replace(/\{\{\s*time\s*\}\}/gi, timeStr);
}

export function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(9, 9, 11, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getEffectiveBackdrop(cfg: WatermarkConfig): WatermarkBackdropStyle {
  if (cfg.backdropStyle === 'none' || cfg.backdropStyle === 'pill' || cfg.backdropStyle === 'outline') {
    return cfg.backdropStyle;
  }
  return cfg.bgEnabled ? 'pill' : 'none';
}

const POSITION_CLASS: Record<Exclude<WatermarkPosition, 'tile' | 'custom'>, string> = {
  'top-left': 'items-start justify-start',
  'top-right': 'items-start justify-end',
  'bottom-left': 'items-end justify-start',
  'bottom-right': 'items-end justify-end',
  center: 'items-center justify-center',
};

interface WatermarkOverlayProps {
  config: WatermarkConfig;
  scaleFactor?: number;
  fallbackText?: string;
  previewChannelName?: string;
  interactive?: boolean;
  onDragPosition?: (xPct: number, yPct: number) => void;
}

export function WatermarkOverlay({
  config,
  scaleFactor = 1,
  fallbackText = '@relayhub',
  previewChannelName,
  interactive = false,
  onDragPosition,
}: WatermarkOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [snapX, setSnapX] = useState(false);
  const [snapY, setSnapY] = useState(false);

  const mode: WatermarkMode = config.mode || 'text';
  const logoScale = config.logoScale ?? 4;
  const backdrop = getEffectiveBackdrop(config);
  const shadowOn = config.shadowEnabled !== false;
  const activeFont =
    WATERMARK_FONT_OPTIONS.find((f) => f.value === config.fontFamily) ?? WATERMARK_FONT_OPTIONS[0];
  const activeLogoUrl = config.logoFilename
    ? `/api/uploads/file/${encodeURIComponent(config.logoFilename)}`
    : null;

  const fontSizePx = Math.max(9, Math.round((10 + config.size * 1.9) * scaleFactor));
  const logoSizePx = Math.max(16, Math.round((20 + logoScale * 7.2) * scaleFactor));
  const logoInlinePx = Math.max(14, Math.round(fontSizePx * (0.95 + logoScale * 0.16)));
  const marginPx = Math.max(4, Math.round(config.padding * 0.42 * scaleFactor));
  const darkText = isDarkHex(config.color);
  const pillBg = config.pillColor
    ? hexToRgba(config.pillColor, 0.72)
    : darkText
      ? 'rgba(255, 255, 255, 0.78)'
      : 'rgba(9, 9, 11, 0.58)';
  const strokeColor = darkText ? '#FFFFFF' : '#09090B';

  const resolvedRaw = resolvePreviewWatermarkText(config.text, {
    channelName: previewChannelName,
  });
  const labelText = resolvedRaw || fallbackText;
  const showLogo = Boolean(activeLogoUrl) && (mode === 'logo' || mode === 'logo-text');
  const showText = mode === 'text' || mode === 'logo-text' || !showLogo;
  const showPill = backdrop === 'pill' && config.position !== 'tile' && (showText || showLogo);
  const showOutline = backdrop === 'outline' && showText;

  const textShadowStyle = showPill
    ? 'none'
    : showOutline
      ? `0 0 2px ${strokeColor}, 1px 1px 0 ${strokeColor}, -1px -1px 0 ${strokeColor}, 1px -1px 0 ${strokeColor}, -1px 1px 0 ${strokeColor}`
      : shadowOn
        ? darkText
          ? '0 1px 2px rgba(255,255,255,0.75)'
          : '0 1px 3px rgba(0,0,0,0.72)'
        : 'none';

  function updateFromPointer(clientX: number, clientY: number) {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0 || !onDragPosition) return;
    let x = ((clientX - rect.left) / rect.width) * 100;
    let y = ((clientY - rect.top) / rect.height) * 100;
    x = Math.min(95, Math.max(5, x));
    y = Math.min(95, Math.max(5, y));

    const snappedCenterX = Math.abs(x - 50) < 2.6;
    const snappedCenterY = Math.abs(y - 50) < 2.6;
    if (snappedCenterX) x = 50;
    if (snappedCenterY) y = 50;
    setSnapX(snappedCenterX);
    setSnapY(snappedCenterY);
    onDragPosition(Math.round(x), Math.round(y));
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLSpanElement>) {
    if (!interactive || !onDragPosition) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX, e.clientY);
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLSpanElement>) {
    if (!dragging) return;
    e.preventDefault();
    updateFromPointer(e.clientX, e.clientY);
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLSpanElement>) {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    setSnapX(false);
    setSnapY(false);
  }

  if (config.position === 'tile') {
    const spacing = config.tileSpacing ?? 5;
    const gridCols = spacing <= 3 ? 4 : spacing <= 7 ? 3 : 2;
    const gridRows = spacing <= 3 ? 4 : spacing <= 7 ? 3 : 2;
    const count = gridCols * gridRows;

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden"
        style={{
          opacity: config.opacity,
          gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${gridRows}, minmax(0, 1fr))`,
        }}
      >
        {Array.from({ length: count }).map((_, idx) => (
          <span
            key={idx}
            style={{
              transform: `rotate(${config.rotation === 0 ? -24 : config.rotation}deg)`,
            }}
            className="inline-flex select-none items-center gap-1.5 whitespace-nowrap"
          >
            {showLogo && activeLogoUrl && (
              <img
                src={activeLogoUrl}
                alt=""
                loading="lazy"
                decoding="async"
                style={{
                  height: `${Math.max(14, Math.round((mode === 'logo-text' ? logoInlinePx : logoSizePx) * 0.65))}px`,
                  width: 'auto',
                }}
                className="object-contain"
              />
            )}
            {showText && (
              <span
                style={{
                  color: config.color,
                  fontFamily: activeFont.cssFamily,
                  fontWeight: activeFont.fontWeight,
                  fontStyle: activeFont.fontStyle,
                  letterSpacing: activeFont.letterSpacing,
                  fontSize: `${Math.max(9, Math.round(fontSizePx * 0.72))}px`,
                  textShadow: textShadowStyle,
                }}
              >
                {labelText}
              </span>
            )}
          </span>
        ))}
      </div>
    );
  }

  const stampContent = (
    <span
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      title={interactive ? 'Seret untuk memindahkan posisi watermark' : undefined}
      style={{
        opacity: config.opacity,
        backgroundColor: showPill ? pillBg : 'transparent',
        padding: showPill ? '0.28em 0.62em' : 0,
        borderRadius: showPill ? '0.35em' : 0,
        transform:
          config.position === 'custom'
            ? `translate(-50%, -50%) rotate(${config.rotation}deg)`
            : `rotate(${config.rotation}deg)`,
        fontSize: `${Math.round(fontSizePx * 0.85)}px`,
        touchAction: interactive ? 'none' : undefined,
        ...(config.position === 'custom'
          ? {
              position: 'absolute' as const,
              left: `${config.customX ?? 85}%`,
              top: `${config.customY ?? 88}%`,
            }
          : {}),
      }}
      className={`inline-flex select-none items-center gap-1.5 whitespace-nowrap leading-none ${
        interactive
          ? `pointer-events-auto cursor-grab active:cursor-grabbing ${
              dragging ? 'ring-1 ring-[var(--signal-live)] ring-offset-2 ring-offset-transparent' : ''
            }`
          : 'pointer-events-none'
      }`}
    >
      {showLogo && activeLogoUrl && (
        <img
          src={activeLogoUrl}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          style={{
            height: mode === 'logo-text' ? `${logoInlinePx}px` : `${logoSizePx}px`,
            width: 'auto',
            filter: !showPill && shadowOn ? 'drop-shadow(0 1px 2px rgba(0,0,0,0.55))' : undefined,
          }}
          className="object-contain"
        />
      )}
      {showText && (
        <span
          style={{
            color: config.color,
            fontFamily: activeFont.cssFamily,
            fontWeight: activeFont.fontWeight,
            fontStyle: activeFont.fontStyle,
            letterSpacing: activeFont.letterSpacing,
            textShadow: textShadowStyle,
          }}
        >
          {labelText}
        </span>
      )}
    </span>
  );

  return (
    <div
      ref={containerRef}
      aria-hidden={!interactive}
      className={
        config.position === 'custom'
          ? 'pointer-events-none absolute inset-0 overflow-hidden'
          : `pointer-events-none absolute inset-0 flex overflow-hidden ${POSITION_CLASS[config.position]}`
      }
      style={config.position === 'custom' ? undefined : { padding: `${marginPx}px` }}
    >
      {/* Magnetic Center Snap Guides when dragging */}
      {dragging && snapX && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--signal-live)]/80"
        />
      )}
      {dragging && snapY && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[var(--signal-live)]/80"
        />
      )}

      {stampContent}

      {dragging && (
        <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded-full bg-black/80 px-2.5 py-0.5 font-mono text-[10px] tabular-nums text-white">
          X {config.customX ?? 50}% · Y {config.customY ?? 50}%
        </div>
      )}
    </div>
  );
}
