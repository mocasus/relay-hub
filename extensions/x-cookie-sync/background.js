const DEFAULT_CONFIG = {
  baseUrl: 'http://localhost:3001',
  autoSync: true,
  bearerToken: '',
};

const TARGET_COOKIES = new Set(['auth_token', 'ct0', 'twid']);
let debounceTimer = null;

async function getConfig() {
  const stored = await chrome.storage.local.get(['relayHubConfig']);
  return { ...DEFAULT_CONFIG, ...(stored.relayHubConfig || {}) };
}

async function readXCookies() {
  const all = [
    ...(await chrome.cookies.getAll({ domain: 'x.com' })),
    ...(await chrome.cookies.getAll({ domain: 'twitter.com' })),
  ];

  let authToken = '';
  let ct0 = '';
  let twid = '';

  for (const c of all) {
    if (c.name === 'auth_token' && c.value && !authToken) authToken = c.value.trim();
    if (c.name === 'ct0' && c.value && !ct0) ct0 = c.value.trim();
    if (c.name === 'twid' && c.value && !twid) {
      const decoded = decodeURIComponent(c.value);
      const digits = decoded.match(/\d{4,25}/)?.[0];
      if (digits) twid = digits;
    }
  }

  return { authToken, ct0, twid };
}

async function syncCookiesToRelayHub(opts = { force: false }) {
  const cfg = await getConfig();
  const baseUrl = String(cfg.baseUrl || DEFAULT_CONFIG.baseUrl).trim().replace(/\/+$/, '');
  const { authToken, ct0, twid } = await readXCookies();

  if (!authToken) {
    const state = {
      ok: false,
      at: new Date().toISOString(),
      message: 'Belum login di x.com (auth_token tidak ditemukan).',
    };
    await chrome.storage.local.set({ lastSyncState: state });
    return state;
  }

  const fingerprint = `${baseUrl}::${authToken.slice(0, 8)}:${authToken.length}::${ct0.slice(0, 8)}:${ct0.length}`;
  if (!opts.force) {
    const prev = await chrome.storage.local.get(['lastCookieFingerprint']);
    if (prev.lastCookieFingerprint === fingerprint) {
      return { ok: true, skipped: true, message: 'Cookie tidak berubah.' };
    }
  }

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.bearerToken && cfg.bearerToken.trim()) {
    headers.Authorization = `Bearer ${cfg.bearerToken.trim()}`;
  }

  try {
    const res = await fetch(`${baseUrl}/api/settings/x-cookie-sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        authToken,
        ct0,
        twid: twid || undefined,
        source: 'extension',
        verify: true,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const state = {
        ok: false,
        at: new Date().toISOString(),
        message: data.error || `HTTP ${res.status} dari RelayHub`,
      };
      await chrome.storage.local.set({ lastSyncState: state });
      return state;
    }

    const handle = data.profile?.userName ? `@${data.profile.userName}` : 'Akun X';
    const state = {
      ok: true,
      at: new Date().toISOString(),
      message: `Tersinkron ke RelayHub (${handle})`,
      handle,
      ct0Bootstrapped: Boolean(data.ct0Bootstrapped),
    };
    await chrome.storage.local.set({
      lastSyncState: state,
      lastCookieFingerprint: fingerprint,
    });
    return state;
  } catch (err) {
    const state = {
      ok: false,
      at: new Date().toISOString(),
      message: `RelayHub tidak terjangkau di ${baseUrl} (${err?.message || 'offline'})`,
    };
    await chrome.storage.local.set({ lastSyncState: state });
    return state;
  }
}

chrome.cookies.onChanged.addListener((changeInfo) => {
  if (changeInfo.removed) return;
  const domain = String(changeInfo.cookie?.domain || '').toLowerCase();
  const name = String(changeInfo.cookie?.name || '');
  if (!TARGET_COOKIES.has(name)) return;
  if (!domain.endsWith('x.com') && !domain.endsWith('twitter.com')) return;

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(async () => {
    const cfg = await getConfig();
    if (!cfg.autoSync) return;
    await syncCookiesToRelayHub({ force: false });
  }, 1500);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'SYNC_NOW') {
    syncCookiesToRelayHub({ force: true }).then(sendResponse);
    return true;
  }
  return false;
});
