export interface TerminalInputLike {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => void;
  resume: () => void;
  pause: () => void;
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  off: (event: string, listener: (...args: unknown[]) => void) => unknown;
}

export interface TerminalOutputLike {
  isTTY?: boolean;
  columns?: number;
  rows?: number;
  write: (chunk: string) => boolean;
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  off: (event: string, listener: (...args: unknown[]) => void) => unknown;
}

export class TerminalSession {
  private active = false;
  private suspended = false;

  constructor(
    readonly stdin: TerminalInputLike = process.stdin,
    readonly stdout: TerminalOutputLike = process.stdout
  ) {}

  getSize(): { width: number; height: number } {
    return {
      width: Math.max(40, this.stdout.columns ?? 120),
      height: Math.max(16, this.stdout.rows ?? 32),
    };
  }

  enter(): void {
    if (this.active) return;
    this.active = true;
    this.suspended = false;
    if (this.stdin.isTTY && typeof this.stdin.setRawMode === 'function') {
      this.stdin.setRawMode(true);
    }
    this.stdin.resume();
    // Enter alternate screen, hide cursor, enable SGR mouse tracking & bracketed paste
    this.stdout.write('\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[2J\x1b[H');
  }

  suspend(): void {
    if (!this.active || this.suspended) return;
    this.suspended = true;
    this.stdout.write('\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l');
    if (this.stdin.isTTY && typeof this.stdin.setRawMode === 'function') {
      this.stdin.setRawMode(false);
    }
    this.stdin.pause();
  }

  resume(): void {
    if (!this.active || !this.suspended) return;
    this.suspended = false;
    if (this.stdin.isTTY && typeof this.stdin.setRawMode === 'function') {
      this.stdin.setRawMode(true);
    }
    this.stdin.resume();
    this.stdout.write('\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[2J\x1b[H');
  }

  exit(): void {
    if (!this.active) return;
    this.active = false;
    this.suspended = false;
    try {
      this.stdout.write('\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[0m\x1b[?1049l');
    } catch {
      // ignore write error on dying stream
    }
    try {
      if (this.stdin.isTTY && typeof this.stdin.setRawMode === 'function') {
        this.stdin.setRawMode(false);
      }
      this.stdin.pause();
    } catch {
      // ignore
    }
  }

  write(data: string): void {
    if (!this.active || this.suspended || !data) return;
    this.stdout.write(data);
  }
}
