export interface CellStyle {
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  inverse?: boolean;
  underline?: boolean;
}

export interface Cell extends CellStyle {
  char: string;
  wideContinuation?: boolean;
}

const ANSI_ESCAPE_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\x1b[@-Z\\-_]/g;

export function isZeroWidthCodePoint(cp: number): boolean {
  return (
    cp < 0x20 ||
    (cp >= 0x7f && cp < 0xa0) ||
    cp === 0x200d ||
    cp === 0x200c ||
    cp === 0x200b ||
    cp === 0xfeff ||
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0x1f3fb && cp <= 0x1f3ff)
  );
}

export function isWideCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd) ||
    cp === 0x2614 ||
    cp === 0x2615 ||
    (cp >= 0x2648 && cp <= 0x2653) ||
    cp === 0x267f ||
    cp === 0x2693 ||
    cp === 0x26a1 ||
    cp === 0x26aa ||
    cp === 0x26ab ||
    cp === 0x26bd ||
    cp === 0x26be ||
    cp === 0x26c4 ||
    cp === 0x26c5 ||
    cp === 0x26ce ||
    cp === 0x26d4 ||
    cp === 0x26ea ||
    cp === 0x26f2 ||
    cp === 0x26f3 ||
    cp === 0x26f5 ||
    cp === 0x26fa ||
    cp === 0x26fd ||
    cp === 0x2705 ||
    cp === 0x270a ||
    cp === 0x270b ||
    cp === 0x2728 ||
    cp === 0x274c ||
    cp === 0x274e ||
    (cp >= 0x2753 && cp <= 0x2755) ||
    cp === 0x2757 ||
    (cp >= 0x2795 && cp <= 0x2797) ||
    cp === 0x27b0 ||
    cp === 0x27bf
  );
}

export function charDisplayWidth(ch: string): number {
  const cp = ch.codePointAt(0);
  if (cp === undefined || isZeroWidthCodePoint(cp)) return 0;
  return isWideCodePoint(cp) ? 2 : 1;
}

export function stringDisplayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += charDisplayWidth(ch);
  }
  return width;
}

export function sanitizeInlineText(raw: string): string {
  return raw
    .replace(ANSI_ESCAPE_RE, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, '');
}

function makeBlankCell(style?: CellStyle): Cell {
  return {
    char: ' ',
    fg: style?.fg,
    bg: style?.bg,
    bold: style?.bold,
    dim: style?.dim,
    inverse: style?.inverse,
    underline: style?.underline,
  };
}

export class CellBuffer {
  readonly width: number;
  readonly height: number;
  private readonly cells: Cell[];

  constructor(width: number, height: number, fillStyle?: CellStyle) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.cells = new Array<Cell>(this.width * this.height);
    for (let i = 0; i < this.cells.length; i += 1) {
      this.cells[i] = makeBlankCell(fillStyle);
    }
  }

  getCell(x: number, y: number): Cell | null {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null;
    return this.cells[y * this.width + x];
  }

  setCell(x: number, y: number, char: string, style?: CellStyle, wideContinuation = false): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const idx = y * this.width + x;
    const prev = this.cells[idx];
    // If overwriting the right half of a wide character, clear its left partner
    if (!wideContinuation && prev.wideContinuation && x > 0) {
      this.cells[idx - 1] = { ...this.cells[idx - 1], char: ' ', wideContinuation: false };
    }
    // If overwriting the left half of a wide character, clear its right continuation partner
    if (!wideContinuation && x + 1 < this.width && this.cells[idx + 1].wideContinuation) {
      this.cells[idx + 1] = { ...this.cells[idx + 1], char: ' ', wideContinuation: false };
    }
    this.cells[idx] = {
      char,
      fg: style?.fg,
      bg: style?.bg ?? prev.bg,
      bold: style?.bold,
      dim: style?.dim,
      inverse: style?.inverse,
      underline: style?.underline,
      wideContinuation,
    };
  }

  fillRect(x: number, y: number, w: number, h: number, style?: CellStyle, char = ' '): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    for (let row = y0; row < y1; row += 1) {
      for (let col = x0; col < x1; col += 1) {
        this.cells[row * this.width + col] = {
          char,
          fg: style?.fg,
          bg: style?.bg,
          bold: style?.bold,
          dim: style?.dim,
          inverse: style?.inverse,
          underline: style?.underline,
        };
      }
    }
  }

  writeText(x: number, y: number, rawText: string, style?: CellStyle, maxWidth?: number): number {
    if (y < 0 || y >= this.height) return 0;
    const clean = sanitizeInlineText(rawText);
    const limitX =
      maxWidth !== undefined
        ? Math.min(this.width, Math.floor(x) + Math.max(0, Math.floor(maxWidth)))
        : this.width;

    let col = Math.floor(x);
    let writtenCols = 0;

    for (const ch of clean) {
      const cw = charDisplayWidth(ch);
      if (cw === 0) continue;
      if (col + cw > limitX) break;
      if (col >= 0 && col < this.width) {
        this.setCell(col, y, ch, style, false);
        if (cw === 2 && col + 1 < this.width) {
          this.setCell(col + 1, y, '', style, true);
        }
      }
      col += cw;
      writtenCols += cw;
    }

    return writtenCols;
  }

  drawHLine(x: number, y: number, len: number, style?: CellStyle, char = '─'): void {
    if (y < 0 || y >= this.height) return;
    const x0 = Math.max(0, Math.floor(x));
    const x1 = Math.min(this.width, Math.floor(x + len));
    for (let col = x0; col < x1; col += 1) {
      this.setCell(col, y, char, style);
    }
  }

  drawVLine(x: number, y: number, len: number, style?: CellStyle, char = '│'): void {
    if (x < 0 || x >= this.width) return;
    const y0 = Math.max(0, Math.floor(y));
    const y1 = Math.min(this.height, Math.floor(y + len));
    for (let row = y0; row < y1; row += 1) {
      this.setCell(x, row, char, style);
    }
  }

  drawBox(
    x: number,
    y: number,
    w: number,
    h: number,
    opts?: {
      borderStyle?: CellStyle;
      fillStyle?: CellStyle;
      title?: string;
      titleStyle?: CellStyle;
      rightTitle?: string;
      rightTitleStyle?: CellStyle;
      rounded?: boolean;
    }
  ): void {
    if (w < 2 || h < 2) return;
    const bs = opts?.borderStyle;
    const rounded = opts?.rounded !== false;
    if (opts?.fillStyle) {
      this.fillRect(x + 1, y + 1, w - 2, h - 2, opts.fillStyle);
    }
    this.setCell(x, y, rounded ? '╭' : '┌', bs);
    this.setCell(x + w - 1, y, rounded ? '╮' : '┐', bs);
    this.setCell(x, y + h - 1, rounded ? '╰' : '└', bs);
    this.setCell(x + w - 1, y + h - 1, rounded ? '╯' : '┘', bs);
    this.drawHLine(x + 1, y, w - 2, bs, '─');
    this.drawHLine(x + 1, y + h - 1, w - 2, bs, '─');
    this.drawVLine(x, y + 1, h - 2, bs, '│');
    this.drawVLine(x + w - 1, y + 1, h - 2, bs, '│');

    if (opts?.title && w > 6) {
      const label = ` ${opts.title} `;
      this.writeText(x + 2, y, label, opts.titleStyle ?? bs, w - 4);
    }
    if (opts?.rightTitle && w > 12) {
      const rightLabel = ` ${opts.rightTitle} `;
      const rw = stringDisplayWidth(rightLabel);
      const rx = x + w - 2 - rw;
      if (rx > x + 4) {
        this.writeText(rx, y, rightLabel, opts.rightTitleStyle ?? bs, rw);
      }
    }
  }

  getRowPlain(y: number): string {
    if (y < 0 || y >= this.height) return '';
    let out = '';
    const start = y * this.width;
    for (let x = 0; x < this.width; x += 1) {
      const cell = this.cells[start + x];
      if (!cell.wideContinuation) {
        out += cell.char;
      }
    }
    return out;
  }

  toPlainText(): string {
    const lines: string[] = [];
    for (let y = 0; y < this.height; y += 1) {
      lines.push(this.getRowPlain(y));
    }
    return lines.join('\n');
  }

  clone(): CellBuffer {
    const copy = new CellBuffer(this.width, this.height);
    for (let i = 0; i < this.cells.length; i += 1) {
      copy.cells[i] = { ...this.cells[i] };
    }
    return copy;
  }
}
