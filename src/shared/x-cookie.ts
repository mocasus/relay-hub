export interface ParsedXCookies {
  authToken: string;
  ct0: string;
  twid?: string;
  format: 'json' | 'base64' | 'curl' | 'header' | 'kv' | 'unknown';
}

function normalizeTwid(raw?: string): string | undefined {
  if (!raw) return undefined;
  const decoded = (() => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  })();
  const digits = decoded.match(/\d{4,25}/)?.[0];
  return digits || undefined;
}

function decodeBase64IfCookie(raw: string): string | null {
  const compact = raw.replace(/\s+/g, '');
  if (compact.length < 24 || !/^[A-Za-z0-9+/=_-]+$/.test(compact)) return null;
  try {
    const normalized = compact.replace(/-/g, '+').replace(/_/g, '/');
    const decoded =
      typeof Buffer !== 'undefined'
        ? Buffer.from(normalized, 'base64').toString('utf8')
        : atob(normalized);
    if (/auth_token\s*=|ct0\s*=/i.test(decoded)) {
      return decoded;
    }
  } catch {
    return null;
  }
  return null;
}

function extractCookiePair(text: string): { authToken: string; ct0: string; twid?: string } {
  const authMatch = text.match(/(?:^|[\s;'",&{])auth_token["']?\s*[:=]\s*["']?([A-Za-z0-9._-]{10,})["']?/i);
  const ct0Match = text.match(/(?:^|[\s;'",&{])ct0["']?\s*[:=]\s*["']?([A-Za-z0-9._-]{10,})["']?/i);
  const twidMatch = text.match(/(?:^|[\s;'",&{])twid["']?\s*[:=]\s*["']?([^;\s"',&}]+)["']?/i);
  return {
    authToken: authMatch?.[1]?.trim() ?? '',
    ct0: ct0Match?.[1]?.trim() ?? '',
    twid: normalizeTwid(twidMatch?.[1]),
  };
}

/**
 * Extracts X (Twitter) `auth_token` and `ct0` cookies from any common paste format:
 * - Cookie-Editor / EditThisCookie JSON export
 * - DevTools "Copy as cURL" command
 * - Raw HTTP Cookie header (`auth_token=...; ct0=...`)
 * - Rettiwt Base64 API key
 * - Plain `auth_token=...` / `ct0=...` lines
 */
export function parseXCookieInput(rawInput: string): ParsedXCookies {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { authToken: '', ct0: '', format: 'unknown' };
  }

  // 1. JSON array or object (e.g. Cookie-Editor export)
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      let authToken = '';
      let ct0 = '';
      let twid: string | undefined;

      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const name = String(rec.name ?? rec.key ?? '').toLowerCase();
          const val = String(rec.value ?? '').trim();
          if (name === 'auth_token' && val) authToken = val;
          if (name === 'ct0' && val) ct0 = val;
          if (name === 'twid' && val) twid = normalizeTwid(val);
        }
      } else if (parsed && typeof parsed === 'object') {
        const rec = parsed as Record<string, unknown>;
        authToken = String(rec.auth_token ?? rec.authToken ?? '').trim();
        ct0 = String(rec.ct0 ?? '').trim();
        if (rec.twid) twid = normalizeTwid(String(rec.twid));
      }

      if (authToken || ct0) {
        return { authToken, ct0, ...(twid ? { twid } : {}), format: 'json' };
      }
    } catch {
      // Fall through to regex extraction
    }
  }

  // 2. Base64-encoded Rettiwt API key
  const decodedB64 = decodeBase64IfCookie(trimmed);
  if (decodedB64) {
    const pair = extractCookiePair(decodedB64);
    if (pair.authToken || pair.ct0) {
      return { ...pair, format: 'base64' };
    }
  }

  // 3. cURL command, raw Cookie header, or key=value lines
  const pair = extractCookiePair(trimmed);
  if (pair.authToken || pair.ct0) {
    const format = /^\s*curl\b/i.test(trimmed)
      ? 'curl'
      : trimmed.includes(';')
        ? 'header'
        : 'kv';
    return { ...pair, format };
  }

  return { authToken: '', ct0: '', format: 'unknown' };
}
