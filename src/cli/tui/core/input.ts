export interface KeyEvent {
  type: 'key';
  name: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

export interface MouseEvent {
  type: 'mouse';
  action: 'left' | 'right' | 'middle' | 'wheelUp' | 'wheelDown';
  x: number;
  y: number;
  release: boolean;
}

export interface PasteEvent {
  type: 'paste';
  text: string;
}

export type InputEvent = KeyEvent | MouseEvent | PasteEvent;

const SGR_MOUSE_RE = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/;

export function parseInputChunk(chunk: Buffer | string): InputEvent[] {
  const input = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  const events: InputEvent[] = [];
  let i = 0;

  while (i < input.length) {
    const rest = input.slice(i);

    // Bracketed paste sequence: ESC [ 200 ~ ... ESC [ 201 ~
    if (rest.startsWith('\x1b[200~')) {
      const endIdx = rest.indexOf('\x1b[201~', 6);
      if (endIdx >= 0) {
        events.push({ type: 'paste', text: rest.slice(6, endIdx) });
        i += endIdx + 6;
        continue;
      }
      events.push({ type: 'paste', text: rest.slice(6) });
      break;
    }

    // SGR mouse sequence: ESC [ < btn ; col ; row M|m
    if (rest.startsWith('\x1b[<')) {
      const m = SGR_MOUSE_RE.exec(rest);
      if (m) {
        const btn = Number(m[1]);
        const x = Math.max(0, Number(m[2]) - 1);
        const y = Math.max(0, Number(m[3]) - 1);
        const release = m[4] === 'm';

        let action: MouseEvent['action'] | null = null;
        if (btn === 64) action = 'wheelUp';
        else if (btn === 65) action = 'wheelDown';
        else if ((btn & 3) === 0 && (btn & 32) === 0) action = 'left';
        else if ((btn & 3) === 1 && (btn & 32) === 0) action = 'middle';
        else if ((btn & 3) === 2 && (btn & 32) === 0) action = 'right';

        if (action) {
          events.push({ type: 'mouse', action, x, y, release });
        }
        i += m[0].length;
        continue;
      }
    }

    // CSI escape sequences
    if (rest.startsWith('\x1b[')) {
      if (rest.startsWith('\x1b[A')) {
        events.push({ type: 'key', name: 'up', ctrl: false, alt: false, shift: false });
        i += 3;
        continue;
      }
      if (rest.startsWith('\x1b[B')) {
        events.push({ type: 'key', name: 'down', ctrl: false, alt: false, shift: false });
        i += 3;
        continue;
      }
      if (rest.startsWith('\x1b[C')) {
        events.push({ type: 'key', name: 'right', ctrl: false, alt: false, shift: false });
        i += 3;
        continue;
      }
      if (rest.startsWith('\x1b[D')) {
        events.push({ type: 'key', name: 'left', ctrl: false, alt: false, shift: false });
        i += 3;
        continue;
      }
      if (rest.startsWith('\x1b[Z')) {
        events.push({ type: 'key', name: 'tab', ctrl: false, alt: false, shift: true });
        i += 3;
        continue;
      }
      if (rest.startsWith('\x1b[H') || rest.startsWith('\x1b[1~')) {
        events.push({ type: 'key', name: 'home', ctrl: false, alt: false, shift: false });
        i += rest.startsWith('\x1b[H') ? 3 : 4;
        continue;
      }
      if (rest.startsWith('\x1b[F') || rest.startsWith('\x1b[4~')) {
        events.push({ type: 'key', name: 'end', ctrl: false, alt: false, shift: false });
        i += rest.startsWith('\x1b[F') ? 3 : 4;
        continue;
      }
      if (rest.startsWith('\x1b[3~')) {
        events.push({ type: 'key', name: 'delete', ctrl: false, alt: false, shift: false });
        i += 4;
        continue;
      }
      if (rest.startsWith('\x1b[5~')) {
        events.push({ type: 'key', name: 'pageup', ctrl: false, alt: false, shift: false });
        i += 4;
        continue;
      }
      if (rest.startsWith('\x1b[6~')) {
        events.push({ type: 'key', name: 'pagedown', ctrl: false, alt: false, shift: false });
        i += 4;
        continue;
      }
      // Consume unrecognized CSI sequence cleanly
      const csiEnd = /^\x1b\[[0-9;?]*[ -/]*[@-~]/.exec(rest);
      if (csiEnd) {
        i += csiEnd[0].length;
        continue;
      }
    }

    // SS3 arrow keys (some Windows/xterm terminals)
    if (rest.startsWith('\x1bO') && rest.length >= 3) {
      const code = rest[2];
      const map: Record<string, string> = { A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end' };
      if (map[code]) {
        events.push({ type: 'key', name: map[code], ctrl: false, alt: false, shift: false });
        i += 3;
        continue;
      }
    }

    const ch = input[i];
    const code = ch.charCodeAt(0);

    // Lone Escape
    if (code === 0x1b) {
      if (i + 1 < input.length && input[i + 1] !== '\x1b') {
        const nextCh = input[i + 1];
        events.push({ type: 'key', name: nextCh, ctrl: false, alt: true, shift: nextCh !== nextCh.toLowerCase() });
        i += 2;
        continue;
      }
      events.push({ type: 'key', name: 'escape', ctrl: false, alt: false, shift: false });
      i += 1;
      continue;
    }

    if (code === 0x0d || code === 0x0a) {
      events.push({ type: 'key', name: 'enter', ctrl: false, alt: false, shift: false });
      i += 1;
      continue;
    }
    if (code === 0x09) {
      events.push({ type: 'key', name: 'tab', ctrl: false, alt: false, shift: false });
      i += 1;
      continue;
    }
    if (code === 0x7f || code === 0x08) {
      events.push({ type: 'key', name: 'backspace', ctrl: false, alt: false, shift: false });
      i += 1;
      continue;
    }
    if (code >= 0x01 && code <= 0x1a) {
      const letter = String.fromCharCode(code + 96);
      events.push({ type: 'key', name: letter, ctrl: true, alt: false, shift: false });
      i += 1;
      continue;
    }

    // Printable UTF-8 character (handle surrogate pairs)
    const cp = input.codePointAt(i);
    if (cp !== undefined) {
      const glyph = String.fromCodePoint(cp);
      const isUpper = glyph.length === 1 && glyph >= 'A' && glyph <= 'Z';
      events.push({ type: 'key', name: glyph, ctrl: false, alt: false, shift: isUpper });
      i += glyph.length;
    } else {
      i += 1;
    }
  }

  return events;
}
