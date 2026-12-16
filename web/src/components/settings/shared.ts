import { Cpu, Server } from 'lucide-react';
import type { WhatsAppDriver } from '../../../../src/shared/types';

export type AccentChoiceId = 'emerald' | 'blue' | 'amber' | 'violet' | 'mono';

export const ACCENT_CHOICES: Array<{
  id: AccentChoiceId;
  label: string;
  swatch: string;
}> = [
  { id: 'emerald', label: 'Emerald', swatch: '#34D399' },
  { id: 'blue', label: 'Biru', swatch: '#60A5FA' },
  { id: 'amber', label: 'Amber', swatch: '#FBBF24' },
  { id: 'violet', label: 'Violet', swatch: '#C084FC' },
  { id: 'mono', label: 'Monokrom', swatch: '#A1A1AA' },
];

export const PROXY_PRESETS: Array<{ label: string; value: string; hint: string }> = [
  { label: 'Clash / Mihomo (:7890)', value: 'http://127.0.0.1:7890', hint: 'Proxy lokal Clash Verge / Mihomo' },
  { label: 'V2Ray / NekoBox (:10808)', value: 'socks5://127.0.0.1:10808', hint: 'SOCKS5 lokal V2RayN / NekoBox' },
  { label: 'WARP Proxy (:40000)', value: 'socks5://127.0.0.1:40000', hint: 'Cloudflare WARP mode proxy' },
  { label: 'SSH Tunnel (:1080)', value: 'socks5://127.0.0.1:1080', hint: 'Tunnel ssh -N -D 1080 user@vps' },
];

export type SettingsSectionId = 'x' | 'delivery' | 'appearance' | 'system';

export const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  desc: string;
}> = [
  { id: 'x', label: 'Koneksi X', desc: 'Cookie, Proxy & Pemilah' },
  { id: 'delivery', label: 'WhatsApp & Kirim', desc: 'Driver, Pool & Anti-Spam' },
  { id: 'appearance', label: 'Tampilan & Akses', desc: 'Password, Privasi & Tema' },
  { id: 'system', label: 'Sistem & Backup', desc: 'JSON, Diagnostik & CLI' },
];

export const WA_DRIVERS: Array<{
  id: WhatsAppDriver;
  title: string;
  tag: string;
  desc: string;
  specs: string[];
  icon: typeof Cpu;
}> = [
  {
    id: 'baileys',
    title: 'Baileys Lokal',
    tag: 'Direkomendasikan · Bawaan',
    desc: 'Terhubung langsung dari Node.js via WebSocket lokal. Cukup scan QR sekali tanpa server tambahan.',
    specs: ['Multi-Akun', 'QR Instan', 'Tanpa Docker'],
    icon: Cpu,
  },
  {
    id: 'waha',
    title: 'WAHA HTTP Gateway',
    tag: 'Self-Hosted · REST API',
    desc: 'Sambungkan ke instance WAHA terpisah di Docker/VPS untuk isolasi sesi atau skala operasional besar.',
    specs: ['Docker / VPS', 'API Key', 'Session Terpisah'],
    icon: Server,
  },
];
