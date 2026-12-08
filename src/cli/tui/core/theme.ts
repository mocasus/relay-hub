export type ColorMode = 'truecolor' | '256' | 'none';

export const THEME = {
  bgCanvas: '#09090B',
  bgSurface: '#111114',
  bgElevated: '#18181B',
  bgSelected: '#222228',
  bgKeycap: '#27272A',
  borderDim: '#27272A',
  borderMuted: '#3F3F46',
  borderFocus: '#D4D4D8',
  fgPrimary: '#FAFAFA',
  fgSecondary: '#A1A1AA',
  fgMuted: '#71717A',
  signalLive: '#34D399',
  signalWarn: '#FBBF24',
  signalErr: '#F87171',
} as const;

export function detectColorMode(): ColorMode {
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return 'none';
  if (process.env.FORCE_COLOR === '0') return 'none';
  const colorTerm = (process.env.COLORTERM ?? '').toLowerCase();
  if (
    colorTerm.includes('truecolor') ||
    colorTerm.includes('24bit') ||
    Boolean(process.env.WT_SESSION) ||
    process.env.TERM_PROGRAM === 'iTerm.app' ||
    process.env.TERM_PROGRAM === 'WezTerm' ||
    process.env.TERM_PROGRAM === 'vscode'
  ) {
    return 'truecolor';
  }
  return '256';
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const n = Number.parseInt(clean, 16);
  if (!Number.isFinite(n)) return [250, 250, 250];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToAnsi256(r: number, g: number, b: number): number {
  if (r === g && g === b) {
    if (r < 8) return 16;
    if (r > 248) return 231;
    return Math.round(((r - 8) / 247) * 24) + 232;
  }
  const ri = Math.round((r / 255) * 5);
  const gi = Math.round((g / 255) * 5);
  const bi = Math.round((b / 255) * 5);
  return 16 + 36 * ri + 6 * gi + bi;
}
