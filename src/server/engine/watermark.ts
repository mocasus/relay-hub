import sharp from 'sharp';
import type {
  MediaAttachment,
  WatermarkConfig,
  WatermarkFontFamily,
  WatermarkPosition,
} from '../../shared/types.js';
import type { PreparedMediaAttachment } from '../adapters/destinations/types.js';
import { logger } from '../logger.js';

const VALID_POSITIONS: ReadonlySet<WatermarkPosition> = new Set([
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'center',
  'tile',
]);

const VALID_FONTS: ReadonlySet<WatermarkFontFamily> = new Set([
  'sans',
  'mono',
  'serif',
  'display',
  'rounded',
  'signature',
]);

const FONT_SPECS: Record<
  WatermarkFontFamily,
  { family: string; weight: string; style: string; charWidthFactor: number; letterSpacing: string }
> = {
  sans: {
    family: 'Segoe UI, DejaVu Sans, Arial, Helvetica, sans-serif',
    weight: '700',
    style: 'normal',
    charWidthFactor: 0.6,
    letterSpacing: '0',
  },
  mono: {
    family: 'Consolas, DejaVu Sans Mono, Courier New, monospace',
    weight: '700',
    style: 'normal',
    charWidthFactor: 0.62,
    letterSpacing: '0.02em',
  },
  serif: {
    family: 'Georgia, Times New Roman, DejaVu Serif, serif',
    weight: '700',
    style: 'normal',
    charWidthFactor: 0.58,
    letterSpacing: '0.01em',
  },
  display: {
    family: 'Impact, Arial Black, DejaVu Sans, sans-serif',
    weight: '800',
    style: 'normal',
    charWidthFactor: 0.62,
    letterSpacing: '0.04em',
  },
  rounded: {
    family: 'Trebuchet MS, Segoe UI, DejaVu Sans, sans-serif',
    weight: '700',
    style: 'normal',
    charWidthFactor: 0.59,
    letterSpacing: '0.02em',
  },
  signature: {
    family: 'Georgia, Palatino Linotype, DejaVu Serif, serif',
    weight: '600',
    style: 'italic',
    charWidthFactor: 0.56,
    letterSpacing: '0.02em',
  },
};

export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  enabled: false,
  text: '@relayhub',
  fontFamily: 'sans',
  position: 'bottom-right',
  opacity: 0.72,
  size: 4,
  color: '#FFFFFF',
  bgEnabled: true,
  padding: 20,
  rotation: 0,
};

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isDarkHexColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.45;
}

export function sanitizeWatermarkConfig(input?: Partial<WatermarkConfig> | null): WatermarkConfig {
  const pos = input?.position && VALID_POSITIONS.has(input.position) ? input.position : DEFAULT_WATERMARK_CONFIG.position;
  const fontFamily =
    input?.fontFamily && VALID_FONTS.has(input.fontFamily)
      ? input.fontFamily
      : DEFAULT_WATERMARK_CONFIG.fontFamily;
  const rawColor = typeof input?.color === 'string' ? input.color.trim() : '';
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor.toUpperCase() : DEFAULT_WATERMARK_CONFIG.color;

  return {
    enabled: Boolean(input?.enabled),
    text: typeof input?.text === 'string' ? input.text.slice(0, 80) : DEFAULT_WATERMARK_CONFIG.text,
    fontFamily,
    position: pos,
    opacity: clamp(typeof input?.opacity === 'number' ? input.opacity : DEFAULT_WATERMARK_CONFIG.opacity, 0.1, 1),
    size: Math.round(clamp(typeof input?.size === 'number' ? input.size : DEFAULT_WATERMARK_CONFIG.size, 1, 10)),
    color,
    bgEnabled: input?.bgEnabled !== undefined ? Boolean(input.bgEnabled) : DEFAULT_WATERMARK_CONFIG.bgEnabled,
    padding: Math.round(clamp(typeof input?.padding === 'number' ? input.padding : DEFAULT_WATERMARK_CONFIG.padding, 6, 80)),
    rotation: Math.round(clamp(typeof input?.rotation === 'number' ? input.rotation : DEFAULT_WATERMARK_CONFIG.rotation, -45, 45)),
  };
}

export function buildWatermarkSvg(width: number, height: number, rawConfig: WatermarkConfig): Buffer {
  const cfg = sanitizeWatermarkConfig(rawConfig);
  const font = FONT_SPECS[cfg.fontFamily] ?? FONT_SPECS.sans;
  const text = cfg.text.trim();
  const safeText = escapeXml(text);
  const minDim = Math.min(width, height);
  const fontSize = Math.max(12, Math.round((minDim * (2.2 + cfg.size * 0.72)) / 100));
  const padX = Math.round(fontSize * 0.65);
  const padY = Math.round(fontSize * 0.36);
  const estTextWidth = Math.max(fontSize * 2, Math.round(text.length * fontSize * font.charWidthFactor));
  const boxWidth = estTextWidth + padX * 2;
  const boxHeight = fontSize + padY * 2;
  const margin = Math.min(Math.round((cfg.padding / 720) * Math.max(width, 480)), Math.floor(minDim * 0.25));
  const pillFill = isDarkHexColor(cfg.color) ? '#FFFFFF' : '#09090B';
  const pillOpacity = isDarkHexColor(cfg.color) ? 0.76 : 0.56;
  const shadowColor = isDarkHexColor(cfg.color) ? '#FFFFFF' : '#000000';

  const defs = `
    <defs>
      <filter id="wm-shadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="${shadowColor}" flood-opacity="0.55" />
      </filter>
    </defs>
  `;

  if (cfg.position === 'tile') {
    const angle = cfg.rotation === 0 ? -24 : cfg.rotation;
    const stepX = Math.max(boxWidth + Math.round(fontSize * 2.2), Math.round(width / 3));
    const stepY = Math.max(boxHeight + Math.round(fontSize * 2.4), Math.round(height / 3));
    const items: string[] = [];

    for (let y = -stepY; y < height + stepY; y += stepY) {
      const rowShift = Math.floor(y / stepY) % 2 === 0 ? 0 : Math.round(stepX / 2);
      for (let x = -stepX; x < width + stepX; x += stepX) {
        const cx = x + rowShift;
        const cy = y;
        items.push(`
          <g transform="translate(${cx}, ${cy}) rotate(${angle})">
            <text
              x="0"
              y="0"
              text-anchor="middle"
              dominant-baseline="central"
              font-family="${font.family}"
              font-size="${fontSize}"
              font-weight="${font.weight}"
              font-style="${font.style}"
              letter-spacing="${font.letterSpacing}"
              fill="${cfg.color}"
              filter="url(#wm-shadow)"
            >${safeText}</text>
          </g>
        `);
      }
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      ${defs}
      <g opacity="${cfg.opacity.toFixed(2)}">${items.join('')}</g>
    </svg>`;
    return Buffer.from(svg, 'utf8');
  }

  let cx = width / 2;
  let cy = height / 2;

  switch (cfg.position) {
    case 'top-left':
      cx = margin + boxWidth / 2;
      cy = margin + boxHeight / 2;
      break;
    case 'top-right':
      cx = width - margin - boxWidth / 2;
      cy = margin + boxHeight / 2;
      break;
    case 'bottom-left':
      cx = margin + boxWidth / 2;
      cy = height - margin - boxHeight / 2;
      break;
    case 'bottom-right':
      cx = width - margin - boxWidth / 2;
      cy = height - margin - boxHeight / 2;
      break;
    case 'center':
    default:
      cx = width / 2;
      cy = height / 2;
      break;
  }

  const pillRect = cfg.bgEnabled
    ? `<rect x="${-boxWidth / 2}" y="${-boxHeight / 2}" width="${boxWidth}" height="${boxHeight}" rx="${Math.round(boxHeight * 0.28)}" fill="${pillFill}" fill-opacity="${pillOpacity}" />`
    : '';

  const textFilter = cfg.bgEnabled ? '' : ' filter="url(#wm-shadow)"';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    ${defs}
    <g opacity="${cfg.opacity.toFixed(2)}" transform="translate(${Math.round(cx)}, ${Math.round(cy)}) rotate(${cfg.rotation})">
      ${pillRect}
      <text
        x="0"
        y="0"
        text-anchor="middle"
        dominant-baseline="central"
        font-family="${font.family}"
        font-size="${fontSize}"
        font-weight="${font.weight}"
        font-style="${font.style}"
        letter-spacing="${font.letterSpacing}"
        fill="${cfg.color}"${textFilter}
      >${safeText}</text>
    </g>
  </svg>`;

  return Buffer.from(svg, 'utf8');
}

export async function applyWatermarkToImageBuffer(
  inputBuffer: Buffer,
  rawConfig: WatermarkConfig
): Promise<{ buffer: Buffer; mimeType: string }> {
  const cfg = sanitizeWatermarkConfig(rawConfig);
  if (!cfg.enabled || !cfg.text.trim()) {
    return { buffer: inputBuffer, mimeType: 'image/jpeg' };
  }

  const image = sharp(inputBuffer, { failOn: 'none' }).rotate();
  const meta = await image.metadata();
  const width = meta.width ?? 1080;
  const height = meta.height ?? 720;

  const overlaySvg = buildWatermarkSvg(width, height, cfg);
  const composited = image.composite([{ input: overlaySvg, top: 0, left: 0 }]);

  if (meta.format === 'png' && meta.hasAlpha) {
    const out = await composited.png({ compressionLevel: 7 }).toBuffer();
    return { buffer: out, mimeType: 'image/png' };
  }

  const out = await composited.jpeg({ quality: 91, mozjpeg: true }).toBuffer();
  return { buffer: out, mimeType: 'image/jpeg' };
}

export async function renderWatermarkPreviewBuffer(
  rawConfig: WatermarkConfig,
  tone: 'dark' | 'light' = 'dark'
): Promise<Buffer> {
  const width = 720;
  const height = 420;
  const bgSvg =
    tone === 'light'
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
          <defs>
            <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#E2E8F0" />
              <stop offset="55%" stop-color="#CBD5E1" />
              <stop offset="100%" stop-color="#94A3B8" />
            </linearGradient>
          </defs>
          <rect width="${width}" height="${height}" fill="url(#g)" />
          <circle cx="540" cy="120" r="110" fill="#FFFFFF" fill-opacity="0.42" />
          <rect x="64" y="250" width="290" height="22" rx="6" fill="#0F172A" fill-opacity="0.14" />
          <rect x="64" y="286" width="210" height="14" rx="5" fill="#0F172A" fill-opacity="0.1" />
        </svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
          <defs>
            <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#0F172A" />
              <stop offset="55%" stop-color="#1E293B" />
              <stop offset="100%" stop-color="#064E3B" />
            </linearGradient>
          </defs>
          <rect width="${width}" height="${height}" fill="url(#g)" />
          <circle cx="560" cy="110" r="125" fill="#34D399" fill-opacity="0.14" />
          <circle cx="150" cy="340" r="140" fill="#38BDF8" fill-opacity="0.12" />
          <rect x="56" y="254" width="290" height="22" rx="6" fill="#FFFFFF" fill-opacity="0.12" />
          <rect x="56" y="290" width="210" height="14" rx="5" fill="#FFFFFF" fill-opacity="0.08" />
        </svg>`;

  const baseBuf = await sharp(Buffer.from(bgSvg, 'utf8')).jpeg({ quality: 90 }).toBuffer();
  const forcedCfg = sanitizeWatermarkConfig({ ...rawConfig, enabled: true });
  if (!forcedCfg.text.trim()) return baseBuf;
  const result = await applyWatermarkToImageBuffer(baseBuf, forcedCfg);
  return result.buffer;
}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export async function prepareMediaWithWatermark(
  media: MediaAttachment[],
  rawConfig?: WatermarkConfig
): Promise<PreparedMediaAttachment[]> {
  if (!media.length || !rawConfig?.enabled || !rawConfig.text.trim()) {
    return media;
  }

  const cfg = sanitizeWatermarkConfig(rawConfig);
  const output: PreparedMediaAttachment[] = [];

  for (const item of media) {
    if (item.type !== 'image' || !/^https?:\/\//i.test(item.url)) {
      output.push(item);
      continue;
    }

    try {
      const res = await fetch(item.url, {
        headers: { 'User-Agent': 'RelayHub/1.5' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > MAX_IMAGE_BYTES) {
        throw new Error(`Ukuran gambar tidak valid (${arr.byteLength} byte)`);
      }

      const watermarked = await applyWatermarkToImageBuffer(Buffer.from(arr), cfg);
      output.push({
        ...item,
        buffer: watermarked.buffer,
        mimeType: watermarked.mimeType,
        filename: watermarked.mimeType === 'image/png' ? 'watermarked.png' : 'watermarked.jpg',
      });
    } catch (err) {
      logger.warn({ err, url: item.url }, 'Auto watermark failed, falling back to original image URL');
      output.push(item);
    }
  }

  return output;
}
