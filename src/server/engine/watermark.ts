import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  MediaAttachment,
  WatermarkBackdropStyle,
  WatermarkCapabilities,
  WatermarkConfig,
  WatermarkFontFamily,
  WatermarkMode,
  WatermarkPosition,
} from '../../shared/types.js';
import type { PreparedMediaAttachment } from '../adapters/destinations/types.js';
import { logger } from '../logger.js';
import { isTikTokVideoUrl, resolveTikTokMedia } from './tiktok-media.js';

const execFileAsync = promisify(execFile);

export interface WatermarkTemplateContext {
  channelName?: string;
  sourceName?: string;
  authorHandle?: string;
  now?: Date;
}

type SharpFactory = (typeof import('sharp'))['default'];
let sharpLoader: Promise<SharpFactory | null> | null = null;
let warnedMissingSharp = false;
let warnedMissingFfmpeg = false;
let resolvedFfmpegBin: { bin: string | null; checkedAt: number } | null = null;
let resolvedFfprobeBin: { bin: string | null; checkedAt: number } | null = null;
const NEGATIVE_BIN_CACHE_MS = 30_000;

function getCandidateBinaries(kind: 'ffmpeg' | 'ffprobe'): string[] {
  const envPath =
    kind === 'ffmpeg'
      ? process.env.RELAYHUB_FFMPEG_PATH?.trim()
      : process.env.RELAYHUB_FFPROBE_PATH?.trim();
  const candidates: string[] = [];
  if (envPath) candidates.push(envPath);
  candidates.push(kind);

  if (process.platform === 'win32') {
    const exe = `${kind}.exe`;
    const localAppData = process.env.LOCALAPPDATA?.trim();
    const userProfile = process.env.USERPROFILE?.trim();
    const programData = process.env.ProgramData?.trim() || 'C:\\ProgramData';

    const winPaths = [
      localAppData ? path.join(localAppData, 'Microsoft', 'WinGet', 'Links', exe) : '',
      userProfile ? path.join(userProfile, 'scoop', 'shims', exe) : '',
      path.join(programData, 'chocolatey', 'bin', exe),
      path.join('C:\\ffmpeg', 'bin', exe),
    ].filter(Boolean);

    for (const p of winPaths) {
      if (fs.existsSync(p)) candidates.push(p);
    }

    if (localAppData) {
      const wingetPkgDir = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
      try {
        if (fs.existsSync(wingetPkgDir)) {
          for (const entry of fs.readdirSync(wingetPkgDir)) {
            if (!entry.toLowerCase().includes('ffmpeg')) continue;
            const pkgPath = path.join(wingetPkgDir, entry);
            for (const sub of fs.readdirSync(pkgPath)) {
              const binPath = path.join(pkgPath, sub, 'bin', exe);
              if (fs.existsSync(binPath)) candidates.push(binPath);
            }
          }
        }
      } catch {
        // Ignore directory scan errors
      }
    }
  } else {
    for (const p of [`/usr/bin/${kind}`, `/usr/local/bin/${kind}`, `/opt/homebrew/bin/${kind}`]) {
      if (fs.existsSync(p)) candidates.push(p);
    }
  }

  return Array.from(new Set(candidates));
}

async function resolveBinary(kind: 'ffmpeg' | 'ffprobe'): Promise<string | null> {
  const cached = kind === 'ffmpeg' ? resolvedFfmpegBin : resolvedFfprobeBin;
  if (cached) {
    if (cached.bin) return cached.bin;
    if (Date.now() - cached.checkedAt < NEGATIVE_BIN_CACHE_MS) return null;
  }

  for (const candidate of getCandidateBinaries(kind)) {
    if (await checkBinaryAvailable(candidate)) {
      const entry = { bin: candidate, checkedAt: Date.now() };
      if (kind === 'ffmpeg') resolvedFfmpegBin = entry;
      else resolvedFfprobeBin = entry;
      return candidate;
    }
  }

  const miss = { bin: null, checkedAt: Date.now() };
  if (kind === 'ffmpeg') resolvedFfmpegBin = miss;
  else resolvedFfprobeBin = miss;
  return null;
}

function getFfmpegBin(): string {
  return resolvedFfmpegBin?.bin || process.env.RELAYHUB_FFMPEG_PATH?.trim() || 'ffmpeg';
}

function getFfprobeBin(): string {
  return resolvedFfprobeBin?.bin || process.env.RELAYHUB_FFPROBE_PATH?.trim() || 'ffprobe';
}

async function getSharp(): Promise<SharpFactory | null> {
  if (!sharpLoader) {
    sharpLoader = import('sharp')
      .then((mod) => mod.default)
      .catch(() => null);
  }
  return sharpLoader;
}

async function checkBinaryAvailable(bin: string): Promise<boolean> {
  try {
    await execFileAsync(bin, ['-version'], {
      timeout: 5_000,
      windowsHide: true,
      maxBuffer: 256 * 1024,
    });
    return true;
  } catch {
    return false;
  }
}

export async function isFfmpegAvailable(): Promise<boolean> {
  return Boolean(await resolveBinary('ffmpeg'));
}

export async function isFfprobeAvailable(): Promise<boolean> {
  return Boolean(await resolveBinary('ffprobe'));
}

export function resetWatermarkCapabilitiesCache(): void {
  resolvedFfmpegBin = null;
  resolvedFfprobeBin = null;
}

export async function getWatermarkCapabilities(): Promise<WatermarkCapabilities> {
  const [sharpFn, ffmpeg, ffprobe] = await Promise.all([
    getSharp(),
    isFfmpegAvailable(),
    isFfprobeAvailable(),
  ]);
  const sharp = Boolean(sharpFn);
  return {
    sharp,
    ffmpeg,
    ffprobe,
    videoWatermarkReady: sharp && ffmpeg,
  };
}

const VALID_POSITIONS: ReadonlySet<WatermarkPosition> = new Set([
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'center',
  'tile',
  'custom',
]);

const VALID_BACKDROPS: ReadonlySet<WatermarkBackdropStyle> = new Set(['none', 'pill', 'outline']);

const VALID_FONTS: ReadonlySet<WatermarkFontFamily> = new Set([
  'sans',
  'mono',
  'serif',
  'display',
  'rounded',
  'signature',
]);

const VALID_MODES: ReadonlySet<WatermarkMode> = new Set(['text', 'logo', 'logo-text']);

const FONT_SPECS: Record<
  WatermarkFontFamily,
  {
    family: string;
    weight: string;
    style: string;
    charWidthFactor: number;
    letterSpacing: string;
    letterSpacingEm: number;
  }
> = {
  sans: {
    family: 'Segoe UI, DejaVu Sans, Arial, Helvetica, sans-serif',
    weight: '700',
    style: 'normal',
    charWidthFactor: 0.58,
    letterSpacing: '0',
    letterSpacingEm: 0,
  },
  mono: {
    family: 'Consolas, DejaVu Sans Mono, Courier New, monospace',
    weight: '700',
    style: 'normal',
    charWidthFactor: 0.62,
    letterSpacing: '0.02em',
    letterSpacingEm: 0.02,
  },
  serif: {
    family: 'Georgia, Times New Roman, DejaVu Serif, serif',
    weight: '700',
    style: 'normal',
    charWidthFactor: 0.57,
    letterSpacing: '0.01em',
    letterSpacingEm: 0.01,
  },
  display: {
    family: 'Impact, Arial Black, DejaVu Sans, sans-serif',
    weight: '800',
    style: 'normal',
    charWidthFactor: 0.61,
    letterSpacing: '0.04em',
    letterSpacingEm: 0.04,
  },
  rounded: {
    family: 'Trebuchet MS, Segoe UI, DejaVu Sans, sans-serif',
    weight: '700',
    style: 'normal',
    charWidthFactor: 0.57,
    letterSpacing: '0.02em',
    letterSpacingEm: 0.02,
  },
  signature: {
    family: 'Georgia, Palatino Linotype, DejaVu Serif, serif',
    weight: '600',
    style: 'italic',
    charWidthFactor: 0.55,
    letterSpacing: '0.02em',
    letterSpacingEm: 0.02,
  },
};

export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  enabled: false,
  applyToVideo: true,
  mode: 'text',
  text: '@relayhub',
  logoFilename: '',
  logoScale: 4,
  fontFamily: 'sans',
  position: 'bottom-right',
  customX: 85,
  customY: 88,
  opacity: 0.72,
  size: 4,
  color: '#FFFFFF',
  bgEnabled: true,
  backdropStyle: 'pill',
  pillColor: '',
  shadowEnabled: true,
  tileSpacing: 5,
  padding: 20,
  rotation: 0,
};

const ID_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function resolveWatermarkText(rawText: string, ctx?: WatermarkTemplateContext): string {
  const trimmed = rawText.trim();
  if (!trimmed || !trimmed.includes('{{')) return trimmed;

  const now = ctx?.now ?? new Date();
  const dateStr = `${now.getDate()} ${ID_MONTHS[now.getMonth()] ?? ''} ${now.getFullYear()}`.trim();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const cleanAuthor = (ctx?.authorHandle ?? '').trim().replace(/^@+/, '');
  const authorVal = cleanAuthor ? `@${cleanAuthor}` : '@relayhub';
  const channelVal = (ctx?.channelName ?? '').trim() || 'Saluran Utama';
  const sourceVal = (ctx?.sourceName ?? '').trim() || 'RelayHub';

  return trimmed
    .replace(/\{\{\s*channel\s*\}\}/gi, channelVal)
    .replace(/\{\{\s*source\s*\}\}/gi, sourceVal)
    .replace(/\{\{\s*author\s*\}\}/gi, authorVal)
    .replace(/\{\{\s*date\s*\}\}/gi, dateStr)
    .replace(/\{\{\s*time\s*\}\}/gi, timeStr)
    .slice(0, 100);
}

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

function detectImageMimeType(buf: Buffer): string {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF89a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF87a')
  ) {
    return 'image/gif';
  }
  return 'image/jpeg';
}

function estimateOpticalTextWidth(
  text: string,
  fontSize: number,
  font: (typeof FONT_SPECS)[WatermarkFontFamily]
): number {
  if (!text) return 0;
  let units = 0;
  for (const ch of text) {
    if (/[iIl1!|.,:;'` ]/.test(ch)) {
      units += 0.36;
    } else if (/[fjrt()\-/\\[\]]/.test(ch)) {
      units += 0.46;
    } else if (/[MW@#%&]/.test(ch)) {
      units += 0.86;
    } else if (/[A-Z]/.test(ch)) {
      units += Math.max(font.charWidthFactor, 0.68);
    } else {
      units += font.charWidthFactor;
    }
  }
  const spacingExtra = Math.max(0, text.length - 1) * font.letterSpacingEm;
  return Math.max(fontSize * 1.6, Math.round((units + spacingExtra) * fontSize));
}

export function sanitizeFilename(name?: string): string {
  if (!name || typeof name !== 'string') return '';
  const base = path.basename(name.trim());
  if (!/^[a-zA-Z0-9._-]{1,120}$/.test(base)) return '';
  return base;
}

export function resolveBackdropStyle(cfg: Pick<WatermarkConfig, 'backdropStyle' | 'bgEnabled'>): WatermarkBackdropStyle {
  if (cfg.backdropStyle && VALID_BACKDROPS.has(cfg.backdropStyle)) {
    return cfg.backdropStyle;
  }
  return cfg.bgEnabled ? 'pill' : 'none';
}

export function sanitizeWatermarkConfig(input?: Partial<WatermarkConfig> | null): WatermarkConfig {
  const pos =
    input?.position && VALID_POSITIONS.has(input.position)
      ? input.position
      : DEFAULT_WATERMARK_CONFIG.position;
  const fontFamily =
    input?.fontFamily && VALID_FONTS.has(input.fontFamily)
      ? input.fontFamily
      : DEFAULT_WATERMARK_CONFIG.fontFamily;
  const mode =
    input?.mode && VALID_MODES.has(input.mode) ? input.mode : DEFAULT_WATERMARK_CONFIG.mode;
  const rawColor = typeof input?.color === 'string' ? input.color.trim() : '';
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor)
    ? rawColor.toUpperCase()
    : DEFAULT_WATERMARK_CONFIG.color;

  const rawPillColor = typeof input?.pillColor === 'string' ? input.pillColor.trim() : '';
  const pillColor = /^#[0-9a-fA-F]{6}$/.test(rawPillColor) ? rawPillColor.toUpperCase() : '';

  const bgEnabledRaw =
    input?.bgEnabled !== undefined ? Boolean(input.bgEnabled) : DEFAULT_WATERMARK_CONFIG.bgEnabled;
  const backdropStyle: WatermarkBackdropStyle =
    input?.backdropStyle && VALID_BACKDROPS.has(input.backdropStyle)
      ? input.backdropStyle
      : bgEnabledRaw
        ? 'pill'
        : 'none';

  return {
    enabled: Boolean(input?.enabled),
    applyToVideo:
      input?.applyToVideo !== undefined
        ? Boolean(input.applyToVideo)
        : DEFAULT_WATERMARK_CONFIG.applyToVideo,
    mode,
    text: typeof input?.text === 'string' ? input.text.slice(0, 80) : DEFAULT_WATERMARK_CONFIG.text,
    logoFilename: sanitizeFilename(input?.logoFilename),
    logoScale: Math.round(clamp(typeof input?.logoScale === 'number' ? input.logoScale : 4, 1, 10)),
    fontFamily,
    position: pos,
    customX: Math.round(
      clamp(typeof input?.customX === 'number' ? input.customX : DEFAULT_WATERMARK_CONFIG.customX!, 5, 95)
    ),
    customY: Math.round(
      clamp(typeof input?.customY === 'number' ? input.customY : DEFAULT_WATERMARK_CONFIG.customY!, 5, 95)
    ),
    opacity: clamp(
      typeof input?.opacity === 'number' ? input.opacity : DEFAULT_WATERMARK_CONFIG.opacity,
      0.1,
      1
    ),
    size: Math.round(
      clamp(typeof input?.size === 'number' ? input.size : DEFAULT_WATERMARK_CONFIG.size, 1, 10)
    ),
    color,
    bgEnabled: backdropStyle === 'pill',
    backdropStyle,
    pillColor,
    shadowEnabled:
      input?.shadowEnabled !== undefined
        ? Boolean(input.shadowEnabled)
        : DEFAULT_WATERMARK_CONFIG.shadowEnabled,
    tileSpacing: Math.round(
      clamp(
        typeof input?.tileSpacing === 'number'
          ? input.tileSpacing
          : DEFAULT_WATERMARK_CONFIG.tileSpacing!,
        1,
        10
      )
    ),
    padding: Math.round(
      clamp(
        typeof input?.padding === 'number' ? input.padding : DEFAULT_WATERMARK_CONFIG.padding,
        6,
        80
      )
    ),
    rotation: Math.round(
      clamp(
        typeof input?.rotation === 'number' ? input.rotation : DEFAULT_WATERMARK_CONFIG.rotation,
        -45,
        45
      )
    ),
  };
}

function loadLogoDataUri(dataDir: string | undefined, logoFilename?: string): string | null {
  const safeName = sanitizeFilename(logoFilename);
  if (!dataDir || !safeName) return null;
  const fullPath = path.join(dataDir, 'uploads', safeName);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const buf = fs.readFileSync(fullPath);
    const ext = path.extname(safeName).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.svg'
            ? 'image/svg+xml'
            : 'image/jpeg';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export function buildWatermarkSvg(
  width: number,
  height: number,
  rawConfig: WatermarkConfig,
  logoDataUri?: string | null,
  ctx?: WatermarkTemplateContext
): Buffer {
  const cfg = sanitizeWatermarkConfig(rawConfig);
  const font = FONT_SPECS[cfg.fontFamily] ?? FONT_SPECS.sans;
  const text = resolveWatermarkText(cfg.text, ctx);
  const safeText = escapeXml(text);
  const hasLogo = Boolean(logoDataUri) && (cfg.mode === 'logo' || cfg.mode === 'logo-text');
  const hasText = Boolean(text) && (cfg.mode === 'text' || cfg.mode === 'logo-text' || !hasLogo);
  const backdrop = resolveBackdropStyle(cfg);

  const minDim = Math.min(width, height);
  const fontSize = Math.max(12, Math.round((minDim * (2.2 + cfg.size * 0.72)) / 100));
  const logoScaleVal = cfg.logoScale ?? 4;
  const logoSize = Math.max(24, Math.round((minDim * (5 + logoScaleVal * 2.1)) / 100));
  const gap = hasLogo && hasText ? Math.round(fontSize * 0.45) : 0;

  const estTextWidth = hasText ? estimateOpticalTextWidth(text, fontSize, font) : 0;
  const innerLogoWidth = hasLogo
    ? cfg.mode === 'logo-text'
      ? Math.max(18, Math.round(fontSize * (0.95 + logoScaleVal * 0.16)))
      : logoSize
    : 0;
  const innerLogoHeight = innerLogoWidth;
  const contentWidth = innerLogoWidth + gap + estTextWidth;
  const contentHeight = Math.max(hasText ? fontSize : 0, innerLogoHeight);

  const padX = Math.round((hasText ? fontSize : innerLogoHeight * 0.45) * 0.62);
  const padY = Math.round((hasText ? fontSize : innerLogoHeight * 0.45) * 0.36);

  const showPill = backdrop === 'pill' && cfg.position !== 'tile' && (hasText || hasLogo);
  const showOutline = backdrop === 'outline' && hasText;
  const boxWidth = contentWidth + (showPill ? padX * 2 : 0);
  const boxHeight = contentHeight + (showPill ? padY * 2 : 0);
  const margin = Math.min(
    Math.round((cfg.padding / 720) * Math.max(minDim, 480)),
    Math.floor(minDim * 0.22)
  );
  const darkText = isDarkHexColor(cfg.color);
  const pillFill = cfg.pillColor || (darkText ? '#FFFFFF' : '#09090B');
  const pillOpacity = cfg.pillColor ? 0.72 : darkText ? 0.78 : 0.58;
  const shadowColor = darkText ? '#FFFFFF' : '#000000';
  const strokeColor = darkText ? '#FFFFFF' : '#09090B';
  const strokeWidth = Math.max(2, Math.round(fontSize * 0.14));

  const defs = `
    <defs>
      <filter id="wm-shadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="1" stdDeviation="2.2" flood-color="${shadowColor}" flood-opacity="0.6" />
      </filter>
    </defs>
  `;

  function renderStampInner(): string {
    const startX = -contentWidth / 2;
    const parts: string[] = [];
    if (showPill) {
      parts.push(
        `<rect x="${Math.round(-boxWidth / 2)}" y="${Math.round(-boxHeight / 2)}" width="${Math.round(boxWidth)}" height="${Math.round(boxHeight)}" rx="${Math.round(boxHeight * 0.28)}" fill="${pillFill}" fill-opacity="${pillOpacity}" />`
      );
    }
    if (hasLogo && logoDataUri) {
      const logoFilter = !showPill && cfg.shadowEnabled !== false ? ' filter="url(#wm-shadow)"' : '';
      parts.push(
        `<image href="${logoDataUri}" x="${Math.round(startX)}" y="${Math.round(-innerLogoHeight / 2)}" width="${innerLogoWidth}" height="${innerLogoHeight}" preserveAspectRatio="xMidYMid meet"${logoFilter} />`
      );
    }
    if (hasText) {
      const textCenterX = startX + innerLogoWidth + gap + estTextWidth / 2;
      const textFilter =
        !showPill && cfg.shadowEnabled !== false ? ' filter="url(#wm-shadow)"' : '';
      const outlineAttrs = showOutline
        ? ` stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" paint-order="stroke"`
        : '';
      parts.push(`
        <text
          x="${Math.round(textCenterX)}"
          y="0"
          text-anchor="middle"
          dominant-baseline="central"
          font-family="${font.family}"
          font-size="${fontSize}"
          font-weight="${font.weight}"
          font-style="${font.style}"
          letter-spacing="${font.letterSpacing}"
          fill="${cfg.color}"${outlineAttrs}${textFilter}
        >${safeText}</text>
      `);
    }
    return parts.join('');
  }

  if (cfg.position === 'tile') {
    const angle = cfg.rotation === 0 ? -24 : cfg.rotation;
    const spacingFactor = 0.55 + ((cfg.tileSpacing ?? 5) - 1) * 0.14; // 0.55 (tight) -> 1.81 (airy)
    const stepX = Math.max(
      Math.round((contentWidth + fontSize * 1.4) * spacingFactor),
      Math.round((width / 3.4) * spacingFactor)
    );
    const stepY = Math.max(
      Math.round((contentHeight + fontSize * 1.8) * spacingFactor),
      Math.round((height / 3.4) * spacingFactor)
    );
    const items: string[] = [];

    for (let y = -stepY; y < height + stepY; y += stepY) {
      const rowShift = Math.floor(y / stepY) % 2 === 0 ? 0 : Math.round(stepX / 2);
      for (let x = -stepX; x < width + stepX; x += stepX) {
        const cx = x + rowShift;
        const cy = y;
        items.push(`
          <g transform="translate(${cx}, ${cy}) rotate(${angle})">
            ${renderStampInner()}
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
    case 'custom':
      cx = (width * (cfg.customX ?? 85)) / 100;
      cy = (height * (cfg.customY ?? 88)) / 100;
      break;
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

  if (cfg.rotation === 0 && boxWidth < width - 8) {
    cx = clamp(cx, boxWidth / 2 + 4, width - boxWidth / 2 - 4);
  }
  if (cfg.rotation === 0 && boxHeight < height - 8) {
    cy = clamp(cy, boxHeight / 2 + 4, height - boxHeight / 2 - 4);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    ${defs}
    <g opacity="${cfg.opacity.toFixed(2)}" transform="translate(${Math.round(cx)}, ${Math.round(cy)}) rotate(${cfg.rotation})">
      ${renderStampInner()}
    </g>
  </svg>`;

  return Buffer.from(svg, 'utf8');
}

function hasWatermarkContent(cfg: WatermarkConfig, logoDataUri: string | null): boolean {
  return (
    (cfg.mode === 'logo' && Boolean(logoDataUri)) ||
    (cfg.mode === 'logo-text' && (Boolean(logoDataUri) || Boolean(cfg.text.trim()))) ||
    Boolean(cfg.text.trim())
  );
}

export async function applyWatermarkToImageBuffer(
  inputBuffer: Buffer,
  rawConfig: WatermarkConfig,
  dataDir?: string,
  ctx?: WatermarkTemplateContext
): Promise<{ buffer: Buffer; mimeType: string }> {
  const cfg = sanitizeWatermarkConfig(rawConfig);
  const logoDataUri = loadLogoDataUri(dataDir, cfg.logoFilename);
  const originalMime = detectImageMimeType(inputBuffer);

  if (!cfg.enabled || !hasWatermarkContent(cfg, logoDataUri)) {
    return { buffer: inputBuffer, mimeType: originalMime };
  }

  const sharpFn = await getSharp();
  if (!sharpFn) {
    if (!warnedMissingSharp) {
      warnedMissingSharp = true;
      logger.warn('Sharp tidak tersedia — watermark foto dilewati (foto tetap terkirim normal).');
    }
    return { buffer: inputBuffer, mimeType: originalMime };
  }

  const image = sharpFn(inputBuffer, { failOn: 'none' }).rotate();
  const meta = await image.metadata();
  const width = meta.width ?? 1080;
  const height = meta.height ?? 720;

  const overlaySvg = buildWatermarkSvg(width, height, cfg, logoDataUri, ctx);
  const composited = image.composite([{ input: overlaySvg, top: 0, left: 0 }]);

  if (meta.format === 'png' && meta.hasAlpha) {
    const out = await composited.png({ compressionLevel: 7 }).toBuffer();
    return { buffer: out, mimeType: 'image/png' };
  }

  const out = await composited.jpeg({ quality: 91, mozjpeg: true }).toBuffer();
  return { buffer: out, mimeType: 'image/jpeg' };
}

async function probeVideoDimensions(videoPath: string): Promise<{ width: number; height: number }> {
  if (await isFfprobeAvailable()) {
    try {
      const { stdout } = await execFileAsync(
        getFfprobeBin(),
        [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=width,height,side_data_list:stream_tags=rotate',
          '-of',
          'json',
          videoPath,
        ],
        { timeout: 15_000, windowsHide: true, maxBuffer: 512 * 1024 }
      );

      const parsed = JSON.parse(stdout) as {
        streams?: Array<{
          width?: number;
          height?: number;
          tags?: { rotate?: string };
          side_data_list?: Array<{ rotation?: number }>;
        }>;
      };
      const stream = parsed.streams?.[0];
      if (stream?.width && stream?.height) {
        let width = Math.max(64, Math.round(stream.width));
        let height = Math.max(64, Math.round(stream.height));

        const tagRot = stream.tags?.rotate ? Number(stream.tags.rotate) : 0;
        const sideRot =
          stream.side_data_list?.find((sd) => typeof sd.rotation === 'number')?.rotation ?? 0;
        const rotation = Math.abs(tagRot || sideRot) % 360;
        if (rotation === 90 || rotation === 270) {
          [width, height] = [height, width];
        }
        return { width, height };
      }
    } catch {
      // Fall through to ffmpeg stderr parse
    }
  }

  try {
    await execFileAsync(getFfmpegBin(), ['-hide_banner', '-i', videoPath], {
      timeout: 10_000,
      windowsHide: true,
      maxBuffer: 512 * 1024,
    });
  } catch (err) {
    const stderr = String((err as { stderr?: string })?.stderr ?? '');
    const match = stderr.match(/Video:.*?,\s*(\d{2,5})x(\d{2,5})/i);
    if (match) {
      const width = Math.max(64, Number(match[1]));
      const height = Math.max(64, Number(match[2]));
      if (Number.isFinite(width) && Number.isFinite(height)) {
        return { width, height };
      }
    }
  }

  return { width: 1280, height: 720 };
}

function guessVideoExtension(mimeType?: string, filename?: string): string {
  const lowerMime = (mimeType ?? '').toLowerCase();
  if (lowerMime.includes('webm') || filename?.toLowerCase().endsWith('.webm')) return '.webm';
  if (lowerMime.includes('quicktime') || filename?.toLowerCase().endsWith('.mov')) return '.mov';
  if (lowerMime.includes('gif') || filename?.toLowerCase().endsWith('.gif')) return '.gif';
  return '.mp4';
}

export async function applyWatermarkToVideoBuffer(
  inputBuffer: Buffer,
  rawConfig: WatermarkConfig,
  dataDir?: string,
  opts?: { mimeType?: string; filename?: string; timeoutMs?: number; ctx?: WatermarkTemplateContext }
): Promise<{ buffer: Buffer; mimeType: string; watermarked: boolean }> {
  const cfg = sanitizeWatermarkConfig(rawConfig);
  const fallbackMime = opts?.mimeType || 'video/mp4';
  const logoDataUri = loadLogoDataUri(dataDir, cfg.logoFilename);

  if (!cfg.enabled || cfg.applyToVideo === false || !hasWatermarkContent(cfg, logoDataUri)) {
    return { buffer: inputBuffer, mimeType: fallbackMime, watermarked: false };
  }

  const [sharpFn, ffmpegOk] = await Promise.all([getSharp(), isFfmpegAvailable()]);
  if (!sharpFn || !ffmpegOk) {
    if (!warnedMissingFfmpeg && !ffmpegOk) {
      warnedMissingFfmpeg = true;
      logger.warn(
        'FFmpeg tidak ditemukan di PATH — auto watermark video dilewati (video tetap terkirim normal). Install FFmpeg agar video otomatis diberi watermark.'
      );
    }
    return { buffer: inputBuffer, mimeType: fallbackMime, watermarked: false };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-wm-'));
  try {
    const ext = guessVideoExtension(opts?.mimeType, opts?.filename);
    const inputPath = path.join(tmpDir, `input${ext}`);
    const overlayPath = path.join(tmpDir, 'overlay.png');
    const outputPath = path.join(tmpDir, 'output.mp4');

    fs.writeFileSync(inputPath, inputBuffer);

    const { width, height } = await probeVideoDimensions(inputPath);
    const overlaySvg = buildWatermarkSvg(width, height, cfg, logoDataUri, opts?.ctx);
    const overlayPng = await sharpFn(overlaySvg)
      .resize(width, height, { fit: 'fill' })
      .png({ compressionLevel: 6 })
      .toBuffer();
    fs.writeFileSync(overlayPath, overlayPng);

    const isWebmOrGif = ext === '.webm' || ext === '.gif';
    const timeoutMs = opts?.timeoutMs ?? 120_000;

    const runFfmpeg = async (copyAudio: boolean, useRefScale: boolean) => {
      const audioArgs = copyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '128k'];
      const filterGraph = useRefScale
        ? '[1:v][0:v]scale=rw:rh[wm];[0:v][wm]overlay=0:0:format=auto,scale=trunc(iw/2)*2:trunc(ih/2)*2[v]'
        : '[0:v][1:v]overlay=0:0:format=auto,scale=trunc(iw/2)*2:trunc(ih/2)*2[v]';
      const args = [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputPath,
        '-i',
        overlayPath,
        '-filter_complex',
        filterGraph,
        '-map',
        '[v]',
        '-map',
        '0:a?',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '23',
        '-pix_fmt',
        'yuv420p',
        ...audioArgs,
        '-movflags',
        '+faststart',
        outputPath,
      ];

      await execFileAsync(getFfmpegBin(), args, {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      });
    };

    try {
      await runFfmpeg(!isWebmOrGif, true);
    } catch (firstErr) {
      logger.debug(
        { err: firstErr },
        'FFmpeg primary video watermark pass failed, retrying with compatible overlay + AAC audio'
      );
      try {
        await runFfmpeg(false, true);
      } catch {
        await runFfmpeg(false, false);
      }
    }

    if (!fs.existsSync(outputPath)) {
      throw new Error('FFmpeg selesai tanpa menghasilkan file video output');
    }
    const outBuffer = fs.readFileSync(outputPath);
    if (outBuffer.byteLength === 0) {
      throw new Error('File video hasil watermark kosong');
    }

    logger.info(
      {
        width,
        height,
        inBytes: inputBuffer.byteLength,
        outBytes: outBuffer.byteLength,
        position: cfg.position,
        mode: cfg.mode,
      },
      'Applied auto watermark to video'
    );

    return { buffer: outBuffer, mimeType: 'video/mp4', watermarked: true };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export type WatermarkPreviewAspect = '16:9' | '1:1' | '9:16';

export async function renderWatermarkPreviewBuffer(
  rawConfig: WatermarkConfig,
  tone: 'dark' | 'light' = 'dark',
  dataDir?: string,
  aspect: WatermarkPreviewAspect = '16:9',
  ctx?: WatermarkTemplateContext
): Promise<Buffer> {
  const dims =
    aspect === '9:16'
      ? { width: 420, height: 740 }
      : aspect === '1:1'
        ? { width: 540, height: 540 }
        : { width: 720, height: 420 };
  const { width, height } = dims;
  const barY = Math.round(height * 0.62);
  const barW = Math.round(width * 0.44);
  const subBarW = Math.round(width * 0.31);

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
          <circle cx="${Math.round(width * 0.76)}" cy="${Math.round(height * 0.25)}" r="${Math.round(Math.min(width, height) * 0.24)}" fill="#FFFFFF" fill-opacity="0.42" />
          <rect x="44" y="${barY}" width="${barW}" height="20" rx="6" fill="#0F172A" fill-opacity="0.14" />
          <rect x="44" y="${barY + 34}" width="${subBarW}" height="13" rx="5" fill="#0F172A" fill-opacity="0.1" />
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
          <circle cx="${Math.round(width * 0.78)}" cy="${Math.round(height * 0.24)}" r="${Math.round(Math.min(width, height) * 0.28)}" fill="#34D399" fill-opacity="0.14" />
          <circle cx="${Math.round(width * 0.22)}" cy="${Math.round(height * 0.8)}" r="${Math.round(Math.min(width, height) * 0.3)}" fill="#38BDF8" fill-opacity="0.12" />
          <rect x="44" y="${barY}" width="${barW}" height="20" rx="6" fill="#FFFFFF" fill-opacity="0.12" />
          <rect x="44" y="${barY + 34}" width="${subBarW}" height="13" rx="5" fill="#FFFFFF" fill-opacity="0.08" />
        </svg>`;

  const sharpFn = await getSharp();
  if (!sharpFn) {
    throw new Error(
      'Sharp tidak tersedia pada perangkat ini (mis. Android Termux tanpa libvips). Install libvips atau nonaktifkan watermark.'
    );
  }

  const baseBuf = await sharpFn(Buffer.from(bgSvg, 'utf8')).jpeg({ quality: 90 }).toBuffer();
  const forcedCfg = sanitizeWatermarkConfig({ ...rawConfig, enabled: true });
  const result = await applyWatermarkToImageBuffer(baseBuf, forcedCfg, dataDir, ctx);
  return result.buffer;
}

export async function renderWatermarkVideoPreviewBuffer(
  rawConfig: WatermarkConfig,
  tone: 'dark' | 'light' = 'dark',
  dataDir?: string,
  aspect: WatermarkPreviewAspect = '16:9',
  ctx?: WatermarkTemplateContext
): Promise<Buffer> {
  const caps = await getWatermarkCapabilities();
  if (!caps.videoWatermarkReady) {
    throw new Error('FFmpeg dan Sharp diperlukan untuk merender video tes watermark.');
  }

  const dims =
    aspect === '9:16'
      ? { width: 360, height: 640 }
      : aspect === '1:1'
        ? { width: 480, height: 480 }
        : { width: 640, height: 360 };
  const baseHex = tone === 'light' ? '0xCBD5E1' : '0x111827';
  const accentHex = tone === 'light' ? '0x94A3B8' : '0x065F46';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-wm-vidprev-'));
  try {
    const samplePath = path.join(tmpDir, 'sample.mp4');
    await execFileAsync(
      getFfmpegBin(),
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=${baseHex}:s=${dims.width}x${dims.height}:d=1.6:r=24`,
        '-vf',
        `drawbox=x='mod(t*220,iw)':y=ih*0.2:w=iw*0.28:h=ih*0.6:color=${accentHex}@0.45:t=fill`,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        samplePath,
      ],
      { timeout: 25_000, windowsHide: true }
    );

    const sampleBuf = fs.readFileSync(samplePath);
    const forcedCfg = sanitizeWatermarkConfig({
      ...rawConfig,
      enabled: true,
      applyToVideo: true,
    });
    const stamped = await applyWatermarkToVideoBuffer(sampleBuf, forcedCfg, dataDir, {
      mimeType: 'video/mp4',
      filename: 'preview.mp4',
      timeoutMs: 30_000,
      ctx,
    });
    return stamped.buffer;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_LOCAL_MEDIA_BYTES = 55 * 1024 * 1024;

function readLocalUploadBuffer(url: string, dataDir?: string): { buffer: Buffer; filename: string } | null {
  if (!dataDir) return null;
  const match = url.match(/\/api\/uploads\/file\/([a-zA-Z0-9._-]+)(?:\?.*)?$/);
  if (!match) return null;
  const safeName = sanitizeFilename(match[1]);
  if (!safeName) return null;
  const fullPath = path.join(dataDir, 'uploads', safeName);
  if (!fs.existsSync(fullPath)) return null;
  const stat = fs.statSync(fullPath);
  if (stat.size <= 0 || stat.size > MAX_LOCAL_MEDIA_BYTES) return null;
  return { buffer: fs.readFileSync(fullPath), filename: safeName };
}

export async function prepareMediaWithWatermark(
  media: MediaAttachment[],
  rawConfig?: WatermarkConfig,
  dataDir?: string,
  opts?: {
    fetchImpl?: typeof fetch;
    maxTikTokBytes?: number;
    maxVideoBytes?: number;
    context?: WatermarkTemplateContext;
  }
): Promise<PreparedMediaAttachment[]> {
  if (!media.length) return media;

  const fetchImpl = opts?.fetchImpl ?? fetch;
  const maxVideoBytes = opts?.maxVideoBytes ?? MAX_VIDEO_BYTES;
  const ctx = opts?.context;
  const cfg = rawConfig ? sanitizeWatermarkConfig(rawConfig) : DEFAULT_WATERMARK_CONFIG;
  const hasContent =
    Boolean(cfg.text.trim()) ||
    ((cfg.mode === 'logo' || cfg.mode === 'logo-text') && Boolean(cfg.logoFilename));
  const shouldWatermarkImage = cfg.enabled && hasContent;
  const shouldWatermarkVideo = shouldWatermarkImage && cfg.applyToVideo !== false;

  const maybeWatermarkRemoteImage = async (
    imgItem: MediaAttachment
  ): Promise<PreparedMediaAttachment> => {
    if (!shouldWatermarkImage || imgItem.type !== 'image' || !/^https?:\/\//i.test(imgItem.url)) {
      return imgItem;
    }
    try {
      const res = await fetchImpl(imgItem.url, {
        headers: { 'User-Agent': 'RelayHub/2.2' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > MAX_IMAGE_BYTES) {
        throw new Error(`Ukuran gambar tidak valid (${arr.byteLength} byte)`);
      }

      const watermarked = await applyWatermarkToImageBuffer(Buffer.from(arr), cfg, dataDir, ctx);
      return {
        ...imgItem,
        buffer: watermarked.buffer,
        mimeType: watermarked.mimeType,
        filename: watermarked.mimeType === 'image/png' ? 'watermarked.png' : 'watermarked.jpg',
      };
    } catch (err) {
      logger.warn({ err, url: imgItem.url }, 'Auto watermark failed, falling back to original image URL');
      return imgItem;
    }
  };

  const maybeWatermarkRemoteVideo = async (
    vidItem: MediaAttachment
  ): Promise<PreparedMediaAttachment> => {
    if (
      !shouldWatermarkVideo ||
      (vidItem.type !== 'video' && vidItem.type !== 'gif') ||
      !/^https?:\/\//i.test(vidItem.url)
    ) {
      return vidItem;
    }

    const caps = await getWatermarkCapabilities();
    if (!caps.videoWatermarkReady) {
      if (!warnedMissingFfmpeg && !caps.ffmpeg) {
        warnedMissingFfmpeg = true;
        logger.warn('FFmpeg tidak tersedia — auto watermark video dilewati, mengirim URL video asli.');
      }
      return vidItem;
    }

    try {
      const res = await fetchImpl(vidItem.url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: '*/*',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const contentLen = Number(res.headers.get('content-length') ?? 0);
      if (contentLen > maxVideoBytes) {
        throw new Error(`Ukuran video terlalu besar untuk watermark (${contentLen} byte)`);
      }
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > maxVideoBytes) {
        throw new Error(`Ukuran video tidak valid (${arr.byteLength} byte)`);
      }

      const ct = res.headers.get('content-type')?.split(';')[0].trim() || vidItem.mimeType || 'video/mp4';
      const watermarked = await applyWatermarkToVideoBuffer(Buffer.from(arr), cfg, dataDir, {
        mimeType: ct,
        filename: vidItem.filename,
        ctx,
      });
      if (!watermarked.watermarked) {
        return vidItem;
      }
      return {
        ...vidItem,
        buffer: watermarked.buffer,
        mimeType: watermarked.mimeType,
        filename: 'watermarked.mp4',
      };
    } catch (err) {
      logger.warn({ err, url: vidItem.url }, 'Auto video watermark failed, falling back to original video URL');
      return vidItem;
    }
  };

  const output: PreparedMediaAttachment[] = [];

  for (const item of media) {
    const localFile = readLocalUploadBuffer(item.url, dataDir);
    if (localFile) {
      if (item.type === 'image' && shouldWatermarkImage) {
        try {
          const watermarked = await applyWatermarkToImageBuffer(localFile.buffer, cfg, dataDir, ctx);
          output.push({
            ...item,
            buffer: watermarked.buffer,
            mimeType: watermarked.mimeType,
            filename: watermarked.mimeType === 'image/png' ? 'watermarked.png' : 'watermarked.jpg',
          });
          continue;
        } catch (err) {
          logger.warn({ err, filename: localFile.filename }, 'Watermark failed on local upload, sending raw file');
        }
      } else if ((item.type === 'video' || item.type === 'gif') && shouldWatermarkVideo) {
        try {
          const watermarked = await applyWatermarkToVideoBuffer(localFile.buffer, cfg, dataDir, {
            mimeType: item.mimeType,
            filename: item.filename || localFile.filename,
            ctx,
          });
          if (watermarked.watermarked) {
            output.push({
              ...item,
              buffer: watermarked.buffer,
              mimeType: watermarked.mimeType,
              filename: 'watermarked.mp4',
            });
            continue;
          }
        } catch (err) {
          logger.warn(
            { err, filename: localFile.filename },
            'Video watermark failed on local upload, sending raw video'
          );
        }
      }

      output.push({
        ...item,
        buffer: localFile.buffer,
        filename: item.filename || localFile.filename,
      });
      continue;
    }

    if ((item.type === 'video' || item.type === 'gif') && isTikTokVideoUrl(item.url)) {
      const resolved = await resolveTikTokMedia(item.url, {
        fetchImpl,
        maxBytes: opts?.maxTikTokBytes,
      });
      if (resolved?.kind === 'video') {
        if (shouldWatermarkVideo) {
          try {
            const watermarked = await applyWatermarkToVideoBuffer(resolved.buffer, cfg, dataDir, {
              mimeType: resolved.mimeType,
              filename: item.filename || resolved.filename,
              ctx,
            });
            if (watermarked.watermarked) {
              output.push({
                ...item,
                buffer: watermarked.buffer,
                mimeType: watermarked.mimeType,
                filename: 'watermarked.mp4',
              });
              continue;
            }
          } catch (err) {
            logger.warn({ err, url: item.url }, 'Video watermark failed on TikTok video, sending original');
          }
        }
        output.push({
          ...item,
          buffer: resolved.buffer,
          mimeType: resolved.mimeType,
          filename: item.filename || resolved.filename,
        });
        continue;
      }
      if (resolved?.kind === 'images') {
        for (const slide of resolved.items) {
          output.push(
            await maybeWatermarkRemoteImage({
              type: 'image',
              url: slide.url,
              mimeType: slide.mimeType,
              filename: slide.filename,
            })
          );
        }
        continue;
      }
      if (item.thumbnailUrl && /^https?:\/\//i.test(item.thumbnailUrl)) {
        logger.warn({ url: item.url }, 'TikTok video unavailable, falling back to thumbnail cover');
        output.push(
          await maybeWatermarkRemoteImage({
            type: 'image',
            url: item.thumbnailUrl,
            mimeType: 'image/jpeg',
            filename: 'tiktok-cover.jpg',
          })
        );
      } else {
        logger.warn({ url: item.url }, 'TikTok video unavailable without thumbnail, sending text only');
      }
      continue;
    }

    if (item.type === 'video' || item.type === 'gif') {
      output.push(await maybeWatermarkRemoteVideo(item));
      continue;
    }

    output.push(await maybeWatermarkRemoteImage(item));
  }

  return output;
}
