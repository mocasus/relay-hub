import type os from 'node:os';
import { describe, expect, it } from 'vitest';
import {
  copyTextToClipboard,
  detectLanEndpoints,
  pickPrimaryBrowserUrl,
} from '../src/cli/network.js';

describe('Android/LAN IP Auto-Detection & Clipboard Helper', () => {
  it('prioritizes Wi-Fi and LAN IPv4 addresses over virtual bridges and skips loopback/link-local', () => {
    const fakeIfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
      lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '00:00:00:00:00:00', internal: true, cidr: '127.0.0.1/8' }],
      docker0: [{ address: '172.17.0.1', netmask: '255.255.0.0', family: 'IPv4', mac: '00:00:00:00:00:01', internal: false, cidr: '172.17.0.1/16' }],
      tailscale0: [{ address: '100.88.12.34', netmask: '255.255.255.255', family: 'IPv4', mac: '00:00:00:00:00:02', internal: false, cidr: '100.88.12.34/32' }],
      wlan0: [{ address: '192.168.1.42', netmask: '255.255.255.0', family: 'IPv4', mac: '00:00:00:00:00:03', internal: false, cidr: '192.168.1.42/24' }],
      apipa: [{ address: '169.254.10.20', netmask: '255.255.0.0', family: 'IPv4', mac: '00:00:00:00:00:04', internal: false, cidr: '169.254.10.20/16' }],
    };

    const endpoints = detectLanEndpoints(3001, fakeIfaces);
    expect(endpoints.map((e) => e.address)).toEqual(['192.168.1.42', '100.88.12.34', '172.17.0.1']);
    expect(endpoints[0]).toEqual({
      address: '192.168.1.42',
      interfaceName: 'wlan0',
      url: 'http://192.168.1.42:3001',
      kind: 'wifi',
    });
    expect(endpoints[1].kind).toBe('tailscale');

    const primary = pickPrimaryBrowserUrl(3001, fakeIfaces);
    expect(primary.url).toBe('http://192.168.1.42:3001');
  });

  it('falls back cleanly to localhost when offline', () => {
    const primary = pickPrimaryBrowserUrl(3001, {});
    expect(primary.url).toBe('http://localhost:3001');
    expect(primary.endpoint).toBeNull();
  });

  it('copies via OSC 52 on TTY when native clipboard binaries are unavailable (e.g., Android Termux without termux-api)', () => {
    let emitted = '';
    const res = copyTextToClipboard('http://192.168.1.42:3001', {
      platform: 'android',
      isTermux: true,
      isTty: true,
      writeStdout: (s) => {
        emitted += s;
      },
    });
    expect(res.copied).toBe(true);
    expect(res.method).toBe('osc52');
    const expectedB64 = Buffer.from('http://192.168.1.42:3001', 'utf8').toString('base64');
    expect(emitted).toBe(`\x1b]52;c;${expectedB64}\x07`);
  });
});
