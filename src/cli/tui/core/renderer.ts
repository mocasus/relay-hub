import type { Cell, CellBuffer } from './buffer.js';
import { detectColorMode, hexToRgb, rgbToAnsi256, type ColorMode } from './theme.js';

function cellsEqual(a: Cell | null, b: Cell | null): boolean {
  if (!a || !b) return false;
  return (
    a.char === b.char &&
    a.fg === b.fg &&
    a.bg === b.bg &&
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.dim) === Boolean(b.dim) &&
    Boolean(a.inverse) === Boolean(b.inverse) &&
    Boolean(a.underline) === Boolean(b.underline) &&
    Boolean(a.wideContinuation) === Boolean(b.wideContinuation)
  );
}

function styleKey(cell: Cell): string {
  return `${cell.fg ?? ''}|${cell.bg ?? ''}|${cell.bold ? 1 : 0}${cell.dim ? 1 : 0}${cell.inverse ? 1 : 0}${cell.underline ? 1 : 0}`;
}

export class AnsiRenderer {
  private readonly colorMode: ColorMode;

  constructor(colorMode: ColorMode = detectColorMode()) {
    this.colorMode = colorMode;
  }

  private buildSgr(cell: Cell): string {
    if (this.colorMode === 'none') {
      const codes: string[] = ['0'];
      if (cell.bold) codes.push('1');
      if (cell.dim) codes.push('2');
      if (cell.underline) codes.push('4');
      if (cell.inverse) codes.push('7');
      return `\x1b[${codes.join(';')}m`;
    }

    const codes: string[] = ['0'];
    if (cell.bold) codes.push('1');
    if (cell.dim) codes.push('2');
    if (cell.underline) codes.push('4');
    if (cell.inverse) codes.push('7');

    if (cell.fg) {
      const [r, g, b] = hexToRgb(cell.fg);
      if (this.colorMode === 'truecolor') {
        codes.push(`38;2;${r};${g};${b}`);
      } else {
        codes.push(`38;5;${rgbToAnsi256(r, g, b)}`);
      }
    }

    if (cell.bg) {
      const [r, g, b] = hexToRgb(cell.bg);
      if (this.colorMode === 'truecolor') {
        codes.push(`48;2;${r};${g};${b}`);
      } else {
        codes.push(`48;5;${rgbToAnsi256(r, g, b)}`);
      }
    }

    return `\x1b[${codes.join(';')}m`;
  }

  renderDiff(next: CellBuffer, prev: CellBuffer | null): string {
    const fullRedraw = !prev || prev.width !== next.width || prev.height !== next.height;
    let body = fullRedraw ? '\x1b[0m\x1b[2J\x1b[H' : '';
    let lastX = -1;
    let lastY = -1;
    let lastStyle = '';

    for (let y = 0; y < next.height; y += 1) {
      for (let x = 0; x < next.width; x += 1) {
        // Never write the bottom-right corner cell to prevent line-wrap scroll on Windows conhost/PowerShell
        if (y === next.height - 1 && x === next.width - 1) continue;

        const cell = next.getCell(x, y);
        if (!cell || cell.wideContinuation) continue;
        const oldCell = fullRedraw ? null : prev.getCell(x, y);
        if (!fullRedraw && cellsEqual(cell, oldCell)) continue;

        if (y !== lastY || x !== lastX) {
          body += `\x1b[${y + 1};${x + 1}H`;
        }

        const key = styleKey(cell);
        if (key !== lastStyle) {
          body += this.buildSgr(cell);
          lastStyle = key;
        }

        body += cell.char;
        const nextCell = next.getCell(x + 1, y);
        // After any wide char, force explicit cursor positioning on the next cell so font width quirks cannot drift the row
        lastX = nextCell?.wideContinuation ? -1 : x + 1;
        lastY = y;
      }
    }

    if (!body) return '';
    return `\x1b[?2026h\x1b[?25l${body}\x1b[0m\x1b[?2026l`;
  }
}
