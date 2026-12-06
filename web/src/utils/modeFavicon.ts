import type { RelayMode } from '../../../src/shared/types';

const MODE_FAVICON_SPEC: Record<
  RelayMode,
  { accent: string; title: string; badgeSvg: string }
> = {
  autopilot: {
    accent: '#34D399',
    title: 'RelayHub · Autopilot',
    badgeSvg: '<circle cx="204" cy="52" r="34" fill="#09090B"/><circle cx="204" cy="52" r="22" fill="#34D399"/>',
  },
  review: {
    accent: '#FBBF24',
    title: 'RelayHub · Kurasi',
    badgeSvg:
      '<circle cx="204" cy="52" r="34" fill="#09090B"/><circle cx="204" cy="52" r="22" fill="#FBBF24"/>',
  },
  paused: {
    accent: '#71717A',
    title: 'RelayHub · Standby',
    badgeSvg:
      '<circle cx="204" cy="52" r="34" fill="#09090B"/><rect x="190" y="34" width="10" height="36" rx="3" fill="#A1A1AA"/><rect x="208" y="34" width="10" height="36" rx="3" fill="#A1A1AA"/>',
  },
};

export function buildModeFaviconSvg(mode: RelayMode): string {
  const spec = MODE_FAVICON_SPEC[mode] ?? MODE_FAVICON_SPEC.autopilot;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">',
    '<rect width="256" height="256" rx="56" fill="#09090B"/>',
    '<path fill="#FAFAFA" fill-rule="evenodd" d="M 39 40 H 143 A 56 56 0 0 1 143 152 H 77 V 216 H 39 Z M 77 76 V 116 H 143 A 20 20 0 0 0 143 76 Z"/>',
    `<path fill="${spec.accent}" d="M 115 164 H 165 L 217 216 H 167 Z"/>`,
    spec.badgeSvg,
    '</svg>',
  ].join('');
}

export function applyModeFavicon(mode: RelayMode): void {
  if (typeof document === 'undefined') return;
  const spec = MODE_FAVICON_SPEC[mode] ?? MODE_FAVICON_SPEC.autopilot;
  document.title = spec.title;

  const svg = buildModeFaviconSvg(mode);
  const href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    document.head.appendChild(link);
  }
  link.type = 'image/svg+xml';
  link.href = href;
}
