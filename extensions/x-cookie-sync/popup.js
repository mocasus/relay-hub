const baseUrlEl = document.getElementById('base-url');
const bearerEl = document.getElementById('bearer');
const autoSyncEl = document.getElementById('auto-sync');
const syncBtn = document.getElementById('sync-btn');
const statusEl = document.getElementById('status');

function renderStatus(state) {
  if (!state) return;
  statusEl.className = `status ${state.ok ? 'ok' : 'err'}`;
  const time = state.at ? new Date(state.at).toLocaleTimeString('id-ID') : '';
  statusEl.textContent = time ? `[${time}] ${state.message}` : state.message;
}

async function saveConfig() {
  const cfg = {
    baseUrl: baseUrlEl.value.trim() || 'http://localhost:3001',
    bearerToken: bearerEl.value.trim(),
    autoSync: Boolean(autoSyncEl.checked),
  };
  await chrome.storage.local.set({ relayHubConfig: cfg });
}

async function init() {
  const { relayHubConfig, lastSyncState } = await chrome.storage.local.get([
    'relayHubConfig',
    'lastSyncState',
  ]);
  baseUrlEl.value = relayHubConfig?.baseUrl || 'http://localhost:3001';
  bearerEl.value = relayHubConfig?.bearerToken || '';
  autoSyncEl.checked = relayHubConfig?.autoSync !== false;
  if (lastSyncState) renderStatus(lastSyncState);
}

baseUrlEl.addEventListener('change', saveConfig);
bearerEl.addEventListener('change', saveConfig);
autoSyncEl.addEventListener('change', saveConfig);

syncBtn.addEventListener('click', async () => {
  await saveConfig();
  syncBtn.disabled = true;
  syncBtn.textContent = 'Menyinkronkan...';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'SYNC_NOW' });
    renderStatus(res);
  } catch (err) {
    renderStatus({ ok: false, message: err?.message || 'Gagal menghubungi service worker.' });
  } finally {
    syncBtn.disabled = false;
    syncBtn.textContent = 'Sync Cookie X Sekarang';
  }
});

void init();
