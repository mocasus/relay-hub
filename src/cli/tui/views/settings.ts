import fs from 'node:fs';
import path from 'node:path';
import type { WatermarkConfig, WatermarkPosition, WhatsAppDriver } from '../../../shared/types.js';
import { THEME } from '../core/theme.js';
import {
  drawActionBar,
  drawKeyValueBlock,
  maskSensitive,
  statusColor,
  truncateWidth,
} from '../core/widgets.js';
import type { TuiState, ViewDefinition } from '../state.js';

interface SettingsSection {
  id: string;
  label: string;
  summary: (state: TuiState) => string;
}

const SECTIONS: SettingsSection[] = [
  {
    id: 'x-session',
    label: 'X Session & Proxy',
    summary: (s) => (s.settings?.xAuthToken ? '● Cookie aktif' : '○ Guest Mode'),
  },
  {
    id: 'wa-driver',
    label: 'WhatsApp Driver',
    summary: (s) => (s.settings?.waDriver ?? 'baileys').toUpperCase(),
  },
  {
    id: 'watermark',
    label: 'Watermark Studio',
    summary: (s) => (s.settings?.watermark.enabled ? `● ${s.settings.watermark.mode}` : '○ Nonaktif'),
  },
  {
    id: 'delivery',
    label: 'Delivery & Dedup',
    summary: (s) => `${s.settings?.minSendDelayMs ?? 15000}ms · ${s.settings?.dedupWindowHours ?? 48}j`,
  },
  {
    id: 'alert',
    label: 'Alert Webhook',
    summary: (s) => (s.settings?.alertWebhookUrl ? '● Aktif' : '○ Kosong'),
  },
  {
    id: 'security',
    label: 'Security (Password)',
    summary: () => 'Dashboard Lock',
  },
  {
    id: 'maintenance',
    label: 'Maintenance & Backup',
    summary: (s) => `Retensi ${s.settings?.retentionDays ?? 30}h`,
  },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    summary: (s) => `${s.diagnostics?.storage.dbSizeKb ?? 0} KB`,
  },
];

export const settingsView: ViewDefinition = {
  title: 'SETTINGS',
  footerHints: '[Enter] Edit  [e] Edit JSON ($EDITOR)  [t] Tes Koneksi  [Space] Toggle',

  getItemCount: () => SECTIONS.length,

  renderList(buf, rect, state, hitRegions) {
    let y = rect.y;
    buf.writeText(rect.x, y, 'KATEGORI PENGATURAN', { fg: THEME.fgSecondary, bold: true }, rect.w);
    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;

    const sel = Math.max(0, Math.min(state.selectedIndex.settings ?? 0, SECTIONS.length - 1));
    SECTIONS.forEach((sec, idx) => {
      const rowY = y + idx;
      if (rowY >= rect.y + rect.h) return;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgCanvas;
      if (isSel) buf.fillRect(rect.x, rowY, rect.w - 1, 1, { bg });

      const sum = sec.summary(state);
      buf.writeText(rect.x, rowY, isSel ? '▎ ' : '  ', { fg: THEME.signalLive, bg, bold: isSel }, 2);
      const labelW = Math.max(12, rect.w - 20);
      buf.writeText(
        rect.x + 2,
        rowY,
        truncateWidth(sec.label, labelW),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
        labelW
      );
      buf.writeText(rect.x + rect.w - 17, rowY, truncateWidth(sum, 17).padStart(17), { fg: THEME.fgMuted, bg }, 17);

      hitRegions.push({
        rect: { x: rect.x, y: rowY, w: rect.w, h: 1 },
        kind: 'listRow',
        rowIndex: idx,
      });
    });
  },

  renderInspector(buf, rect, state) {
    const sel = Math.max(0, Math.min(state.selectedIndex.settings ?? 0, SECTIONS.length - 1));
    const sec = SECTIONS[sel];
    const st = state.settings;
    let y = rect.y;

    buf.writeText(rect.x, y, sec.label.toUpperCase(), { fg: THEME.fgPrimary, bold: true }, rect.w);
    y += 2;

    if (!st) {
      buf.writeText(rect.x, y, 'Memuat pengaturan...', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    if (sec.id === 'x-session') {
      const xHealth = state.overview?.xAuth.health;
      const xProfile = state.overview?.xAuth.profile ?? xHealth?.profile ?? null;
      const healthLabel =
        !st.xAuthToken
          ? '○ GUEST MODE'
          : xHealth?.status === 'healthy'
            ? '● SEHAT'
            : xHealth?.status === 'rate_limited'
              ? '● RATE-LIMIT'
              : xHealth?.status === 'expired'
                ? '● COOKIE EXPIRED'
                : xHealth?.status === 'error'
                  ? '● ERROR'
                  : '○ BELUM DIVERIFIKASI';
      const healthFg =
        !st.xAuthToken
          ? THEME.signalWarn
          : xHealth?.status === 'healthy'
            ? THEME.signalLive
            : xHealth?.status === 'rate_limited'
              ? THEME.signalWarn
              : xHealth?.status === 'expired' || xHealth?.status === 'error'
                ? THEME.signalErr
                : THEME.fgSecondary;

      const rows: Array<{ label: string; value: string; valueStyle?: { fg?: string; bold?: boolean } }> = [
        {
          label: 'Status X',
          value: healthLabel,
          valueStyle: { fg: healthFg, bold: true },
        },
        {
          label: 'Akun Aktif',
          value: xProfile
            ? `${maskSensitive(`@${xProfile.userName}`, state.privacyMode)} (${maskSensitive(xProfile.fullName, state.privacyMode)})`
            : st.xAuthToken
              ? 'Belum dicek — tekan [t] Tes Koneksi X'
              : '-',
        },
        {
          label: 'Poll 24 Jam',
          value: xHealth ? `${xHealth.pollsOk24h} ok · ${xHealth.pollsFailed24h} gagal` : '0 ok · 0 gagal',
        },
        {
          label: 'Cookie X',
          value: st.xAuthToken ? `auth=${st.xAuthToken.length}c, ct0=${st.xCt0.length}c` : 'Kosong',
        },
        { label: 'Proxy X', value: st.xProxyUrl ? maskSensitive(st.xProxyUrl, state.privacyMode) : 'Langsung (tanpa proxy)' },
      ];
      if (xHealth?.lastError) {
        rows.push({ label: 'Error', value: xHealth.lastError, valueStyle: { fg: THEME.signalErr } });
      }
      drawKeyValueBlock(buf, rect.x, y, rect.w, rows);
      buf.drawHLine(rect.x, rect.y + rect.h - 2, rect.w, { fg: THEME.borderDim });
      drawActionBar(
        buf,
        rect.x,
        rect.y + rect.h - 1,
        rect.w,
        [
          ['Enter', 'Cookie X'],
          ['e', 'Proxy URL'],
          ['t', 'Tes Koneksi X'],
        ],
        { keyFg: THEME.signalLive }
      );
      return;
    }

    if (sec.id === 'wa-driver') {
      drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'Driver Aktif', value: st.waDriver.toUpperCase(), valueStyle: { fg: THEME.signalLive, bold: true } },
        { label: 'WAHA URL', value: maskSensitive(st.wahaBaseUrl, state.privacyMode) },
        { label: 'WAHA Session', value: st.wahaSession },
        { label: 'Total Akun', value: `${state.waAccounts.length} akun pada workspace ini` },
      ]);
      buf.writeText(rect.x, rect.y + rect.h - 1, '[Enter] Ganti Driver (Baileys/WAHA)  [t] Tes Koneksi WAHA', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    if (sec.id === 'watermark') {
      const wm = st.watermark;
      drawKeyValueBlock(buf, rect.x, y, rect.w, [
        {
          label: 'Status',
          value: wm.enabled ? '● AKTIF' : '○ NONAKTIF',
          valueStyle: { fg: wm.enabled ? THEME.signalLive : THEME.fgMuted, bold: true },
        },
        { label: 'Mode', value: wm.mode },
        { label: 'Teks', value: wm.text || '-' },
        { label: 'Posisi', value: `${wm.position} · font=${wm.fontFamily} · size=${wm.size}` },
        { label: 'Opacity', value: `${Math.round(wm.opacity * 100)}% · warna=${wm.color} · rotasi=${wm.rotation}°` },
        { label: 'Logo PNG', value: wm.logoFilename || '(belum diunggah — preview visual di Web GUI)' },
      ]);
      buf.drawHLine(rect.x, rect.y + rect.h - 2, rect.w, { fg: THEME.borderDim });
      drawActionBar(
        buf,
        rect.x,
        rect.y + rect.h - 1,
        rect.w,
        [
          ['Space', 'Toggle'],
          ['Enter', 'Edit Cepat'],
          ['e', '13 Field JSON ($EDITOR)'],
        ],
        { keyFg: THEME.signalLive }
      );
      return;
    }

    if (sec.id === 'delivery') {
      drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'Send Delay', value: `${st.minSendDelayMs} ms (+${st.maxSendJitterMs} ms jitter)` },
        { label: 'Max Retry', value: `${st.maxDeliveryAttempts} percobaan` },
        { label: 'Default Poll', value: `${st.defaultPollIntervalSec} detik` },
        { label: 'Auto-Dedup', value: st.dedupEnabled ? `● Aktif (window ${st.dedupWindowHours} jam)` : '○ Nonaktif' },
      ]);
      buf.writeText(rect.x, rect.y + rect.h - 1, '[Enter] Edit Delay & Dedup', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    if (sec.id === 'alert') {
      drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'Webhook URL', value: st.alertWebhookUrl ? maskSensitive(st.alertWebhookUrl, state.privacyMode) : '(belum diisi)' },
      ]);
      buf.writeText(rect.x, rect.y + rect.h - 1, '[Enter] Set Alert Webhook URL  [t] Kirim Tes Alert', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    if (sec.id === 'security') {
      drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'Mode Akses', value: state.runtimeMode === 'embedded' ? 'Local Embedded (loopback)' : 'Attached HTTP + Bearer' },
        { label: 'Server', value: maskSensitive(state.serverUrl, state.privacyMode) },
        { label: 'Catatan', value: 'Kosongkan password baru untuk menonaktifkan kunci dashboard.' },
      ]);
      buf.writeText(rect.x, rect.y + rect.h - 1, '[Enter] Atur / Ubah / Nonaktifkan Dashboard Password', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    if (sec.id === 'maintenance') {
      drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'Retensi Log', value: `${st.retentionDays} hari` },
        { label: 'DB Size', value: `${state.diagnostics?.storage.dbSizeKb ?? 0} KB` },
        { label: 'Total Items', value: String(state.diagnostics?.storage.totalItems ?? 0) },
        { label: 'Deliveries', value: String(state.diagnostics?.storage.totalDeliveries ?? 0) },
      ]);
      buf.writeText(rect.x, rect.y + rect.h - 1, '[Enter] Bersihkan Log Lama  [x] Export JSON  [i] Import JSON', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    if (sec.id === 'diagnostics') {
      const diag = state.diagnostics;
      if (!diag) {
        buf.writeText(rect.x, y, 'Diagnostics belum tersedia.', { fg: THEME.fgMuted }, rect.w);
        return;
      }
      y = drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'Node.js', value: diag.nodeVersion },
        { label: 'Uptime', value: `${diag.uptimeSec} detik` },
        { label: 'WhatsApp', value: `● ${diag.whatsapp.status}`, valueStyle: { fg: statusColor(diag.whatsapp.status), bold: true } },
        { label: 'X Cookie', value: diag.xCookie.looksValid ? '● Valid' : diag.xCookie.hint },
        { label: 'SQLite DB', value: `${diag.storage.dbSizeKb} KB (${diag.storage.totalDeliveries} deliveries)` },
        { label: 'Source Errors', value: String(diag.sourceErrors.length) },
      ]);
      if (diag.sourceErrors.length > 0 && y + 2 < rect.y + rect.h) {
        y += 1;
        buf.writeText(rect.x, y, 'Error Source Terbaru:', { fg: THEME.signalErr, bold: true }, rect.w);
        diag.sourceErrors.slice(0, 4).forEach((se, idx) => {
          if (y + 1 + idx < rect.y + rect.h - 1) {
            buf.writeText(
              rect.x,
              y + 1 + idx,
              truncateWidth(`${maskSensitive(se.name, state.privacyMode)}: ${se.lastError}`, rect.w),
              { fg: THEME.signalErr },
              rect.w
            );
          }
        });
      }
      buf.writeText(rect.x, rect.y + rect.h - 1, '[r] Refresh Diagnostics', { fg: THEME.fgMuted }, rect.w);
    }
  },

  async handleKey(key, state, actions) {
    const sel = Math.max(0, Math.min(state.selectedIndex.settings ?? 0, SECTIONS.length - 1));
    const sec = SECTIONS[sel];
    const st = state.settings;
    if (!st) return false;

    if (sec.id === 'x-session') {
      if (key.name === 'enter') {
        actions.openForm({
          title: 'TEMPEL COOKIE X',
          subtitle: 'JSON Cookie-Editor, cURL, atau header cookie mentah.',
          fields: [{ key: 'cookie', label: 'Cookie X', value: '', required: true }],
          onSubmit: async (vals) => {
            await actions.client.updateSettings({ xRawCookie: vals.cookie });
            actions.notify('Cookie X disimpan.', 'live');
            await actions.refreshAll(true);
          },
        });
        return true;
      }
      if (key.name === 'e') {
        actions.openForm({
          title: 'ATUR PROXY X',
          subtitle: 'Kosongkan untuk koneksi langsung. Contoh: socks5://127.0.0.1:10808',
          fields: [{ key: 'proxy', label: 'X Proxy URL', value: st.xProxyUrl }],
          onSubmit: async (vals) => {
            await actions.client.updateSettings({ xProxyUrl: vals.proxy.trim() });
            actions.notify(vals.proxy.trim() ? 'Proxy X disimpan.' : 'Proxy X dinonaktifkan.', 'live');
            await actions.refreshAll(true);
          },
        });
        return true;
      }
      if (key.name === 't') {
        actions.notify('Menguji koneksi X...', 'warn');
        try {
          const res = await actions.client.testXConnection();
          actions.notify(`[${res.mode}] ${res.detail}`, res.ok ? 'live' : 'err');
        } finally {
          await actions.refreshAll(true);
        }
        return true;
      }
    }

    if (sec.id === 'wa-driver') {
      if (key.name === 'enter') {
        actions.openForm({
          title: 'DRIVER WHATSAPP',
          fields: [
            { key: 'driver', label: 'Driver', value: st.waDriver, options: ['baileys', 'waha'], required: true },
            { key: 'wahaBaseUrl', label: 'WAHA Base URL', value: st.wahaBaseUrl },
            { key: 'wahaApiKey', label: 'WAHA API Key', value: st.wahaApiKey, masked: true },
            { key: 'wahaSession', label: 'WAHA Session', value: st.wahaSession },
          ],
          onSubmit: async (vals) => {
            await actions.client.updateSettings({
              wahaBaseUrl: vals.wahaBaseUrl.trim(),
              wahaApiKey: vals.wahaApiKey.trim(),
              wahaSession: vals.wahaSession.trim(),
            });
            await actions.client.switchWhatsAppDriver(vals.driver as WhatsAppDriver);
            actions.notify(`Driver WA diset ke ${vals.driver.toUpperCase()}.`, 'live');
            await actions.refreshAll(true);
          },
        });
        return true;
      }
      if (key.name === 't') {
        actions.notify('Menguji koneksi WAHA...', 'warn');
        const res = await actions.client.testWahaConnection();
        actions.notify(`WAHA: ${res.status.status} (${res.status.detail ?? ''})`, res.ok ? 'live' : 'err');
        return true;
      }
    }

    if (sec.id === 'watermark') {
      if (key.name === ' ') {
        await actions.client.updateSettings({
          watermark: { enabled: !st.watermark.enabled },
        });
        actions.notify(`Watermark ${st.watermark.enabled ? 'dinonaktifkan' : 'diaktifkan'}.`, 'live');
        await actions.refreshAll(true);
        return true;
      }
      if (key.name === 'enter') {
        actions.openForm({
          title: 'WATERMARK CEPAT',
          subtitle: 'Untuk edit semua 13 field, tekan [e] untuk membuka JSON di $EDITOR.',
          fields: [
            { key: 'mode', label: 'Mode', value: st.watermark.mode, options: ['text', 'logo', 'logo-text'] },
            { key: 'text', label: 'Teks Watermark', value: st.watermark.text },
            {
              key: 'position',
              label: 'Posisi',
              value: st.watermark.position,
              options: ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'center', 'tile'],
            },
          ],
          onSubmit: async (vals) => {
            await actions.client.updateSettings({
              watermark: {
                enabled: true,
                mode: vals.mode as WatermarkConfig['mode'],
                text: vals.text,
                position: vals.position as WatermarkPosition,
              },
            });
            actions.notify('Watermark diperbarui.', 'live');
            await actions.refreshAll(true);
          },
        });
        return true;
      }
      if (key.name === 'e') {
        const edited = await actions.editInExternalEditor(JSON.stringify(st.watermark, null, 2), '.json');
        if (edited.error) {
          actions.notify(edited.error, 'err');
          return true;
        }
        if (!edited.cancelled && edited.changed) {
          try {
            const parsed = JSON.parse(edited.text) as Partial<WatermarkConfig>;
            await actions.client.updateSettings({ watermark: parsed });
            actions.notify('Konfigurasi Watermark (13 field) disimpan.', 'live');
            await actions.refreshAll(true);
          } catch (err) {
            actions.notify(`JSON Watermark tidak valid: ${err instanceof Error ? err.message : String(err)}`, 'err');
          }
        }
        return true;
      }
    }

    if (sec.id === 'delivery' && key.name === 'enter') {
      actions.openForm({
        title: 'DELIVERY & ANTI-SPAM',
        fields: [
          { key: 'delay', label: 'Min Send Delay (ms)', value: String(st.minSendDelayMs), required: true },
          { key: 'jitter', label: 'Random Jitter (ms)', value: String(st.maxSendJitterMs), required: true },
          { key: 'attempts', label: 'Max Retry (1-10)', value: String(st.maxDeliveryAttempts), required: true },
          { key: 'dedup', label: 'Auto-Dedup', value: st.dedupEnabled ? 'on' : 'off', options: ['on', 'off'] },
          { key: 'window', label: 'Dedup Window (jam, 1-168)', value: String(st.dedupWindowHours), required: true },
        ],
        onSubmit: async (vals) => {
          await actions.client.updateSettings({
            minSendDelayMs: Number(vals.delay),
            maxSendJitterMs: Number(vals.jitter),
            maxDeliveryAttempts: Number(vals.attempts),
            dedupEnabled: vals.dedup === 'on',
            dedupWindowHours: Number(vals.window),
          });
          actions.notify('Pengaturan delivery & dedup disimpan.', 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (sec.id === 'alert') {
      if (key.name === 'enter') {
        actions.openForm({
          title: 'ALERT WEBHOOK',
          fields: [{ key: 'url', label: 'Alert Webhook URL', value: st.alertWebhookUrl, placeholder: 'https://discord.com/api/webhooks/...' }],
          onSubmit: async (vals) => {
            await actions.client.updateSettings({ alertWebhookUrl: vals.url.trim() });
            actions.notify('Alert webhook disimpan.', 'live');
            await actions.refreshAll(true);
          },
        });
        return true;
      }
      if (key.name === 't') {
        const res = await actions.client.testAlertWebhook();
        actions.notify(res.detail, res.ok ? 'live' : 'err');
        return true;
      }
    }

    if (sec.id === 'security' && key.name === 'enter') {
      actions.openForm({
        title: 'DASHBOARD PASSWORD',
        subtitle: 'Kosongkan Password Baru untuk menonaktifkan proteksi login.',
        fields: [
          { key: 'current', label: 'Password Saat Ini (jika aktif)', value: '', masked: true },
          { key: 'next', label: 'Password Baru (kosong = matikan)', value: '', masked: true },
        ],
        onSubmit: async (vals) => {
          const res = await actions.client.updateDashboardPassword({
            currentPassword: vals.current || undefined,
            password: vals.next,
          });
          if (state.runtimeMode === 'attached') {
            actions.client.setToken(res.enabled ? vals.next.trim() : '');
          }
          actions.notify(res.enabled ? 'Dashboard Password aktif.' : 'Dashboard Password dinonaktifkan.', 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (sec.id === 'maintenance') {
      if (key.name === 'enter') {
        actions.openForm({
          title: 'BERSIHKAN LOG LAMA',
          fields: [
            { key: 'days', label: 'Hapus lebih lama dari (hari)', value: String(st.retentionDays), required: true },
            { key: 'failed', label: 'Sertakan status FAILED', value: 'no', options: ['no', 'yes'] },
          ],
          onSubmit: async (vals) => {
            const res = await actions.client.cleanupMaintenance({
              olderThanDays: Number(vals.days) || 30,
              includeFailed: vals.failed === 'yes',
            });
            actions.notify(`Cleanup: ${res.deletedDeliveries} deliveries, ${res.deletedItems} items dihapus.`, 'live');
            await actions.refreshAll(true);
          },
        });
        return true;
      }
      if (key.name === 'x') {
        const outPath = path.resolve('relayhub-config-export.json');
        const payload = await actions.client.exportConfig();
        fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
        actions.notify(`Config diekspor ke ${outPath}`, 'live');
        return true;
      }
      if (key.name === 'i') {
        actions.openForm({
          title: 'IMPORT CONFIG JSON',
          fields: [{ key: 'file', label: 'Path File JSON', value: 'relayhub-config-export.json', required: true }],
          onSubmit: async (vals) => {
            const p = path.resolve(vals.file.trim());
            if (!fs.existsSync(p)) throw new Error(`File tidak ditemukan: ${p}`);
            const data = JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>;
            const res = await actions.client.importConfig(data);
            actions.notify(
              `Import selesai: ${res.importedSources}s, ${res.importedDestinations}d, ${res.importedRoutes}r.`,
              'live'
            );
            await actions.refreshAll(true);
          },
        });
        return true;
      }
    }

    return false;
  },
};
