const ANSI_REGEX = /\x1b\[[0-9;]*[a-zA-Z]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, '');
}

export function shouldUseColor(noColorFlag: boolean, isTty: boolean): boolean {
  if (noColorFlag) return false;
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return false;
  if (process.env.FORCE_COLOR === '0') return false;
  return isTty;
}

export function ansi(color: boolean) {
  const wrap = (code: string, text: string) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  return {
    bold: (s: string) => wrap('1', s),
    dim: (s: string) => wrap('2', s),
    primary: (s: string) => wrap('38;2;250;250;250', s),
    secondary: (s: string) => wrap('38;2;161;161;170', s),
    muted: (s: string) => wrap('38;2;113;113;122', s),
    live: (s: string) => wrap('38;2;52;211;153', s),
    warn: (s: string) => wrap('38;2;251;191;36', s),
    err: (s: string) => wrap('38;2;248;113;113', s),
  };
}

export function truncatePlain(text: string, maxLen: number): string {
  const clean = text.replace(/[\r\n\t]+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  if (maxLen <= 1) return clean.slice(0, maxLen);
  return `${clean.slice(0, maxLen - 1)}…`;
}

export function formatTable(
  headers: string[],
  rows: string[][],
  opts?: { color?: boolean; maxColWidth?: number }
): string {
  const color = opts?.color ?? false;
  const maxColWidth = opts?.maxColWidth ?? 48;
  const style = ansi(color);

  const normalizedRows = rows.map((row) =>
    headers.map((_, idx) => {
      const cell = row[idx] ?? '';
      const plain = stripAnsi(cell);
      if (plain.length <= maxColWidth) return cell;
      return truncatePlain(plain, maxColWidth);
    })
  );

  const widths = headers.map((header, idx) => {
    let w = stripAnsi(header).length;
    for (const row of normalizedRows) {
      const len = stripAnsi(row[idx] ?? '').length;
      if (len > w) w = len;
    }
    return w;
  });

  const padCell = (cell: string, width: number) => {
    const visible = stripAnsi(cell).length;
    return `${cell}${' '.repeat(Math.max(0, width - visible))}`;
  };

  const headerLine = headers.map((h, i) => style.secondary(padCell(h, widths[i]))).join('  ');
  const ruleLine = style.muted(widths.map((w) => '─'.repeat(w)).join('──'));
  const bodyLines = normalizedRows.map((row) =>
    row.map((cell, i) => padCell(cell, widths[i])).join('  ')
  );

  return [headerLine, ruleLine, ...bodyLines].join('\n');
}

export function formatKeyValue(
  pairs: Array<[string, string]>,
  opts?: { color?: boolean }
): string {
  const style = ansi(opts?.color ?? false);
  const maxKey = pairs.reduce((m, [k]) => Math.max(m, k.length), 0);
  return pairs
    .map(([k, v]) => `${style.secondary(k.padEnd(maxKey))}  ${v}`)
    .join('\n');
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'belum pernah';
  const date = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 15) return 'baru saja';
  if (diffSec < 60) return `${diffSec}d lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}j lalu`;
  const diffDays = Math.floor(diffHour / 24);
  return `${diffDays}h lalu`;
}

export function formatBar(value: number, max: number, width = 18): string {
  if (max <= 0 || value <= 0) return '░'.repeat(width);
  const filled = Math.max(1, Math.min(width, Math.round((value / max) * width)));
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)}`;
}

export function formatModeBadge(mode: string, color: boolean): string {
  const s = ansi(color);
  if (mode === 'autopilot') return s.live('● AUTOPILOT');
  if (mode === 'review') return s.warn('● KURASI');
  return s.muted('○ STANDBY');
}

export function formatStatusBadge(status: string, color: boolean): string {
  const s = ansi(color);
  const up = status.toUpperCase();
  if (['CONNECTED', 'DELIVERED', 'OK', 'AKTIF'].includes(up)) return s.live(`● ${up}`);
  if (['DRAFT', 'PENDING', 'SENDING', 'SCAN_QR', 'CONNECTING'].includes(up)) return s.warn(`● ${up}`);
  if (['FAILED', 'ERROR', 'DISCONNECTED'].includes(up)) return s.err(`● ${up}`);
  return s.muted(`○ ${up}`);
}
