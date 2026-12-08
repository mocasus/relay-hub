import {
  charDisplayWidth,
  sanitizeInlineText,
  stringDisplayWidth,
  type CellBuffer,
  type CellStyle,
} from './buffer.js';
import { THEME } from './theme.js';

export function truncateWidth(raw: string, maxWidth: number): string {
  const text = sanitizeInlineText(raw);
  if (maxWidth <= 0) return '';
  if (stringDisplayWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return '…';

  let out = '';
  let w = 0;
  for (const ch of text) {
    const cw = charDisplayWidth(ch);
    if (w + cw > maxWidth - 1) break;
    out += ch;
    w += cw;
  }
  return `${out}…`;
}

export function wrapLines(raw: string, maxWidth: number): string[] {
  if (maxWidth <= 1) return [raw.slice(0, 1)];
  const paragraphs = raw.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const clean = sanitizeInlineText(para);
    if (!clean) {
      lines.push('');
      continue;
    }

    const words = clean.split(' ');
    let current = '';
    let currentW = 0;

    for (const word of words) {
      const ww = stringDisplayWidth(word);
      if (currentW === 0) {
        if (ww <= maxWidth) {
          current = word;
          currentW = ww;
        } else {
          // Hard split long token
          let chunk = '';
          let cw = 0;
          for (const ch of word) {
            const w = charDisplayWidth(ch);
            if (cw + w > maxWidth) {
              lines.push(chunk);
              chunk = ch;
              cw = w;
            } else {
              chunk += ch;
              cw += w;
            }
          }
          current = chunk;
          currentW = cw;
        }
      } else if (currentW + 1 + ww <= maxWidth) {
        current += ` ${word}`;
        currentW += 1 + ww;
      } else {
        lines.push(current);
        if (ww <= maxWidth) {
          current = word;
          currentW = ww;
        } else {
          let chunk = '';
          let cw = 0;
          for (const ch of word) {
            const w = charDisplayWidth(ch);
            if (cw + w > maxWidth) {
              lines.push(chunk);
              chunk = ch;
              cw = w;
            } else {
              chunk += ch;
              cw += w;
            }
          }
          current = chunk;
          currentW = cw;
        }
      }
    }

    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

export function maskSensitive(value: string, privacyMode: boolean): string {
  if (!privacyMode || !value) return value;
  const trimmed = value.trim();
  if (!trimmed) return value;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      return `${u.protocol}//${u.host}/***`;
    } catch {
      return 'https://***';
    }
  }
  if (trimmed.startsWith('@')) {
    const head = trimmed.slice(0, 3);
    return `${head}***`;
  }
  if (/^\+?\d{6,}$/.test(trimmed)) {
    return `${trimmed.slice(0, 3)}***${trimmed.slice(-3)}`;
  }
  if (trimmed.includes('@newsletter') || trimmed.includes('@g.us')) {
    const [left, domain] = trimmed.split('@');
    return `${left.slice(0, 4)}***@${domain}`;
  }
  if (trimmed.length <= 4) return '***';
  return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
}

export function drawKeyValueBlock(
  buf: CellBuffer,
  x: number,
  y: number,
  width: number,
  rows: Array<{ label: string; value: string; valueStyle?: CellStyle }>
): number {
  const labelW = Math.min(14, Math.max(8, ...rows.map((r) => r.label.length + 1)));
  let rowY = y;
  for (const row of rows) {
    buf.writeText(x, rowY, row.label.padEnd(labelW), { fg: THEME.fgSecondary }, labelW);
    buf.writeText(
      x + labelW + 1,
      rowY,
      truncateWidth(row.value, Math.max(1, width - labelW - 1)),
      row.valueStyle ?? { fg: THEME.fgPrimary },
      Math.max(1, width - labelW - 1)
    );
    rowY += 1;
  }
  return rowY;
}

const SPARK_BLOCKS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

export function buildSparkline(values: number[]): string {
  if (values.length === 0) return '';
  const max = Math.max(1, ...values);
  return values
    .map((v) => {
      if (v <= 0) return SPARK_BLOCKS[0];
      const idx = Math.min(SPARK_BLOCKS.length - 1, Math.floor((v / max) * (SPARK_BLOCKS.length - 1)));
      return SPARK_BLOCKS[idx];
    })
    .join('');
}

export function drawHorizontalBar(
  buf: CellBuffer,
  x: number,
  y: number,
  width: number,
  value: number,
  max: number,
  fillFg: string = THEME.signalLive
): void {
  if (width <= 0) return;
  const filled = max <= 0 || value <= 0 ? 0 : Math.max(1, Math.min(width, Math.round((value / max) * width)));
  if (filled > 0) {
    buf.writeText(x, y, '█'.repeat(filled), { fg: fillFg }, filled);
  }
  if (filled < width) {
    buf.writeText(x + filled, y, '░'.repeat(width - filled), { fg: THEME.borderDim }, width - filled);
  }
}

export function statusColor(status: string): string {
  const up = status.toUpperCase();
  if (['CONNECTED', 'DELIVERED', 'OK', 'AKTIF', 'AUTOPILOT'].includes(up)) return THEME.signalLive;
  if (['DRAFT', 'PENDING', 'SENDING', 'SCAN_QR', 'CONNECTING', 'REVIEW', 'KURASI'].includes(up)) {
    return THEME.signalWarn;
  }
  if (['FAILED', 'ERROR', 'DISCONNECTED'].includes(up)) return THEME.signalErr;
  return THEME.fgMuted;
}

export function formatPlatformTag(rawType: string): string {
  const map: Record<string, string> = {
    x: 'X',
    youtube: 'YT',
    'telegram-public': 'TG',
    telegram: 'TG',
    bluesky: 'BSKY',
    instagram: 'IG',
    tiktok: 'TT',
    threads: 'THRD',
    'github-releases': 'GH',
    rss: 'RSS',
    webhook: 'HOOK',
    'whatsapp-channel': 'WA-CH',
    'whatsapp-group': 'WA-GR',
    discord: 'DC',
    'webhook-out': 'WEBH',
  };
  return map[rawType] ?? rawType.toUpperCase().slice(0, 5);
}

export function drawActionBar(
  buf: CellBuffer,
  x: number,
  y: number,
  width: number,
  items: Array<[string, string]>,
  opts?: { bg?: string; keyFg?: string }
): void {
  const bg = opts?.bg ?? THEME.bgSurface;
  const keyFg = opts?.keyFg ?? THEME.fgPrimary;
  let cx = x;
  const limit = x + width;

  for (let i = 0; i < items.length; i += 1) {
    const [key, label] = items[i];
    const keyBadge = ` ${key} `;
    const needed = keyBadge.length + 1 + label.length;
    if (cx + needed > limit) break;
    cx += buf.writeText(cx, y, keyBadge, { fg: keyFg, bg: THEME.bgKeycap, bold: true }, limit - cx);
    cx += buf.writeText(cx, y, ` ${label}`, { fg: THEME.fgSecondary, bg }, limit - cx);
    if (i < items.length - 1 && cx + 2 < limit) {
      cx += buf.writeText(cx, y, '  ', { bg }, limit - cx);
    }
  }
}

export function drawScrollbar(
  buf: CellBuffer,
  x: number,
  y: number,
  height: number,
  total: number,
  offset: number,
  visible: number
): void {
  if (height < 2 || total <= visible) return;
  const thumbSize = Math.max(1, Math.round((visible / total) * height));
  const maxOffset = Math.max(1, total - visible);
  const thumbStart = Math.min(
    height - thumbSize,
    Math.round((Math.max(0, offset) / maxOffset) * (height - thumbSize))
  );

  for (let i = 0; i < height; i += 1) {
    const isThumb = i >= thumbStart && i < thumbStart + thumbSize;
    buf.setCell(x, y + i, isThumb ? '┃' : '│', {
      fg: isThumb ? THEME.fgSecondary : THEME.borderDim,
    });
  }
}
