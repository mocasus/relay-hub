import { describe, expect, it } from 'vitest';
import { CellBuffer } from '../src/cli/tui/core/buffer.js';
import { AnsiRenderer } from '../src/cli/tui/core/renderer.js';
import { parseInputChunk } from '../src/cli/tui/core/input.js';
import { TerminalSession } from '../src/cli/tui/core/terminal.js';
import { maskSensitive, truncateWidth, wrapLines } from '../src/cli/tui/core/widgets.js';

describe('Double-buffered ANSI TUI Engine Core', () => {
  it('sanitizes ANSI escapes and control chars, clamps bounds, and handles wide glyphs in CellBuffer', () => {
    const buf = new CellBuffer(20, 4);
    buf.writeText(0, 0, '\x1b[31mHello\nWorld\r\t!');
    // No raw ESC or newline in buffer cells
    const row0 = buf.getRowPlain(0);
    expect(row0).not.toContain('\x1b');
    expect(row0).not.toContain('\n');
    expect(row0.trim()).toBe('Hello World !');

    // Out of bounds writes are safely clamped without throwing
    buf.writeText(-5, -2, 'clip-me');
    buf.writeText(18, 0, 'overflowing-text');
    expect(buf.getRowPlain(0).length).toBe(20);

    // Wide CJK chars occupy 2 columns without drifting width
    buf.writeText(0, 1, '中文AB');
    expect(buf.getCell(0, 1)?.char).toBe('中');
    expect(buf.getCell(1, 1)?.wideContinuation).toBe(true);
    expect(buf.getCell(2, 1)?.char).toBe('文');
    expect(buf.getCell(4, 1)?.char).toBe('A');
    expect(buf.getCell(5, 1)?.char).toBe('B');
  });

  it('diffs CellBuffers with zero output when unchanged and synchronized minimal delta when changed', () => {
    const renderer = new AnsiRenderer('truecolor');
    const a = new CellBuffer(10, 2);
    a.writeText(0, 0, 'RELAYHUB', { fg: '#FAFAFA', bold: true });
    const firstFrame = renderer.renderDiff(a, null);
    expect(firstFrame).toContain('\x1b[?2026h');
    expect(firstFrame).toContain('\x1b[?2026l');
    expect(firstFrame).toContain('38;2;250;250;250');

    // Identical frame produces zero diff bytes
    const b = a.clone();
    expect(renderer.renderDiff(b, a)).toBe('');

    // Single cell mutation emits minimal cursor jump
    b.writeText(0, 1, 'X', { fg: '#34D399' });
    const delta = renderer.renderDiff(b, a);
    expect(delta).toContain('\x1b[2;1H');
    expect(delta).toContain('38;2;52;211;153');

    // 256-color fallback does not emit 38;2; RGB codes
    const r256 = new AnsiRenderer('256');
    const frame256 = r256.renderDiff(a, null);
    expect(frame256).not.toContain('38;2;');
    expect(frame256).toContain('38;5;');
  });

  it('parses keyboard CSI sequences, Ctrl chords, Shift+Tab, and SGR mouse click/wheel events', () => {
    expect(parseInputChunk('\x1b[A')).toEqual([{ type: 'key', name: 'up', ctrl: false, alt: false, shift: false }]);
    expect(parseInputChunk('\x1b[Z')).toEqual([{ type: 'key', name: 'tab', ctrl: false, alt: false, shift: true }]);
    expect(parseInputChunk('\x0b')).toEqual([{ type: 'key', name: 'k', ctrl: true, alt: false, shift: false }]);
    expect(parseInputChunk('\x1b[<0;12;5M')).toEqual([
      { type: 'mouse', action: 'left', x: 11, y: 4, release: false },
    ]);
    expect(parseInputChunk('\x1b[<64;10;8M')).toEqual([
      { type: 'mouse', action: 'wheelUp', x: 9, y: 7, release: false },
    ]);
    expect(parseInputChunk('\x1b[<65;10;8M')).toEqual([
      { type: 'mouse', action: 'wheelDown', x: 9, y: 7, release: false },
    ]);
  });

  it('guarantees idempotent TerminalSession cleanup restoring cursor, mouse, and alternate screen', () => {
    let written = '';
    const fakeOut = {
      isTTY: true,
      columns: 100,
      rows: 30,
      write: (s: string) => {
        written += s;
        return true;
      },
      on: () => fakeOut,
      off: () => fakeOut,
    };
    const fakeIn = {
      isTTY: true,
      setRawMode: () => {},
      resume: () => {},
      pause: () => {},
      on: () => fakeIn,
      off: () => fakeIn,
    };

    const session = new TerminalSession(fakeIn as never, fakeOut as never);
    const origLog = console.log;
    session.enter();
    expect(written).toContain('\x1b[?1049h');
    expect(written).toContain('\x1b[?7l');
    expect(written).toContain('\x1b[?1006h');
    // console.log is muted while TUI owns the screen (prevents Baileys/libsignal corruption)
    expect(console.log).not.toBe(origLog);

    written = '';
    session.exit();
    expect(written).toContain('\x1b[?25h');
    expect(written).toContain('\x1b[?7h');
    expect(written).toContain('\x1b[?1006l');
    expect(written).toContain('\x1b[?1049l');
    expect(console.log).toBe(origLog);

    // Second exit is a no-op (idempotent)
    written = '';
    session.exit();
    expect(written).toBe('');
  });

  it('prevents bottom-right scroll wrap and wide-char cursor drift on full redraws', () => {
    const renderer = new AnsiRenderer('truecolor');
    const buf = new CellBuffer(6, 2);
    buf.writeText(0, 0, '中A');
    buf.writeText(0, 1, '12345Z');
    const frame = renderer.renderDiff(buf, null);
    expect(frame).toContain('\x1b[2J\x1b[H');
    // Explicit cursor positioning emitted after wide char '中' -> col 3 (1-based)
    expect(frame).toContain('\x1b[1;3H');
    // Bottom-right corner cell (6,2) 'Z' is skipped to avoid Windows terminal scroll wrap
    expect(frame).not.toContain('Z');
  });

  it('masks sensitive handles, phones, and URLs in Privacy Mode and wraps/truncates text cleanly', () => {
    expect(maskSensitive('+6281234567890', true)).toMatch(/\*\*\*/);
    expect(maskSensitive('@technews', true)).toMatch(/^@.*\*\*\*/);
    expect(maskSensitive('https://discord.com/api/webhooks/123/secret', true)).toContain('***');
    expect(maskSensitive('@technews', false)).toBe('@technews');

    expect(truncateWidth('RelayHub Split Ops Console', 10)).toBe('RelayHub …');
    expect(wrapLines('satu dua tiga empat lima', 10).length).toBeGreaterThanOrEqual(2);
  });
});
