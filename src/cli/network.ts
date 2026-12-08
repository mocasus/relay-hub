import { spawnSync } from 'node:child_process';
import os from 'node:os';

export interface NetworkEndpoint {
  address: string;
  interfaceName: string;
  url: string;
  kind: 'wifi' | 'lan' | 'tailscale' | 'other';
}

export interface ClipboardResult {
  copied: boolean;
  method: string | null;
}

const VIRTUAL_IFACE_RE =
  /^(docker\d*|br-[0-9a-f]+|veth|virbr|vmnet|vboxnet|lo|utun|awdl|llw|anpi|bridge)|vethernet|wsl|hyper-v|vmware|virtualbox|loopback/i;
const WIFI_IFACE_RE = /^(wlan\d*|wlp|wlx|en0|wi-?fi)|wi-?fi|wireless/i;
const TAILSCALE_IFACE_RE = /tailscale|^ts\d+$/i;

function isTailscaleIp(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function isPrivateLanIp(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4) return false;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function isLinkLocalIp(ip: string): boolean {
  return ip.startsWith('169.254.');
}

export function isTermuxEnv(): boolean {
  return process.platform === 'android' || Boolean(process.env.TERMUX_VERSION);
}

export function detectLanEndpoints(
  port: number,
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()
): NetworkEndpoint[] {
  const found: Array<NetworkEndpoint & { rank: number }> = [];
  const seen = new Set<string>();

  for (const [ifaceName, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const info of addrs) {
      const isV4 = info.family === 'IPv4' || (info.family as unknown) === 4;
      if (!isV4 || info.internal || !info.address || isLinkLocalIp(info.address)) continue;
      if (seen.has(info.address)) continue;
      seen.add(info.address);

      const isVirtual = VIRTUAL_IFACE_RE.test(ifaceName);
      let kind: NetworkEndpoint['kind'] = 'other';
      let rank = 40;

      if (isTailscaleIp(info.address) || TAILSCALE_IFACE_RE.test(ifaceName)) {
        kind = 'tailscale';
        rank = 30;
      } else if (WIFI_IFACE_RE.test(ifaceName) && isPrivateLanIp(info.address)) {
        kind = 'wifi';
        rank = 10;
      } else if (isPrivateLanIp(info.address)) {
        kind = 'lan';
        rank = isVirtual ? 50 : 20;
      } else if (isVirtual) {
        rank = 60;
      }

      found.push({
        address: info.address,
        interfaceName: ifaceName,
        url: `http://${info.address}:${port}`,
        kind,
        rank,
      });
    }
  }

  found.sort((a, b) => a.rank - b.rank || a.address.localeCompare(b.address));
  return found.map(({ rank: _rank, ...ep }) => ep);
}

export function pickPrimaryBrowserUrl(
  port: number,
  interfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>
): { url: string; endpoint: NetworkEndpoint | null; allEndpoints: NetworkEndpoint[] } {
  const allEndpoints = detectLanEndpoints(port, interfaces);
  const endpoint = allEndpoints[0] ?? null;
  return {
    url: endpoint ? endpoint.url : `http://localhost:${port}`,
    endpoint,
    allEndpoints,
  };
}

function tryCommandClipboard(cmd: string, args: string[], text: string): boolean {
  try {
    const res = spawnSync(cmd, args, {
      input: text,
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout: 1500,
      windowsHide: true,
    });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

export function copyTextToClipboard(
  text: string,
  opts?: { isTty?: boolean; writeStdout?: (chunk: string) => void; platform?: NodeJS.Platform; isTermux?: boolean }
): ClipboardResult {
  const platform = opts?.platform ?? process.platform;
  const termux = opts?.isTermux ?? isTermuxEnv();
  const candidates: Array<{ cmd: string; args: string[]; label: string }> = [];

  if (termux) {
    candidates.push({ cmd: 'termux-clipboard-set', args: [], label: 'termux-clipboard-set' });
  } else if (platform === 'win32') {
    candidates.push({ cmd: 'clip', args: [], label: 'clip' });
  } else if (platform === 'darwin') {
    candidates.push({ cmd: 'pbcopy', args: [], label: 'pbcopy' });
  } else {
    candidates.push(
      { cmd: 'wl-copy', args: [], label: 'wl-copy' },
      { cmd: 'xclip', args: ['-selection', 'clipboard'], label: 'xclip' },
      { cmd: 'xsel', args: ['--clipboard', '--input'], label: 'xsel' }
    );
  }

  for (const c of candidates) {
    if (tryCommandClipboard(c.cmd, c.args, text)) {
      return { copied: true, method: c.label };
    }
  }

  // Universal OSC 52 clipboard fallback (works natively in Termux, Windows Terminal, iTerm2, Kitty, Alacritty)
  const isTty = opts?.isTty ?? Boolean(process.stdout.isTTY);
  const writeStdout = opts?.writeStdout ?? ((chunk: string) => process.stdout.write(chunk));
  if (isTty) {
    try {
      const b64 = Buffer.from(text, 'utf8').toString('base64');
      writeStdout(`\x1b]52;c;${b64}\x07`);
      return { copied: true, method: 'osc52' };
    } catch {
      // ignore
    }
  }

  return { copied: false, method: null };
}
