import { formatRelativeTime } from '../../format.js';
import { THEME } from '../core/theme.js';
import {
  drawActionBar,
  drawKeyValueBlock,
  drawScrollbar,
  maskSensitive,
  statusColor,
  truncateWidth,
  wrapLines,
} from '../core/widgets.js';
import type { TuiState, ViewDefinition } from '../state.js';

export const overviewView: ViewDefinition = {
  title: 'OVERVIEW',
  footerHints: '[j/k] Aktivitas  [x] Cookie X  [s] Sync Semua  [a] Approve Draft',

  getItemCount: (state) => state.overview?.recentDeliveries.length ?? 0,

  renderList(buf, rect, state, hitRegions) {
    const ov = state.overview;
    if (!ov) {
      buf.writeText(rect.x, rect.y, 'Memuat ringkasan RelayHub...', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    let y = rect.y;
    const c = ov.counts;

    // KPI Strip
    buf.writeText(rect.x, y, 'RINGKASAN 24 JAM', { fg: THEME.fgSecondary, bold: true }, rect.w);
    y += 1;
    const colW = Math.max(10, Math.floor(rect.w / 4));
    const metrics: Array<[string, string, string]> = [
      ['SOURCES', `${c.activeSources}/${c.sources}`, THEME.fgPrimary],
      ['ROUTES', String(c.routes), THEME.fgPrimary],
      ['SENT 24H', String(c.delivered24h), THEME.signalLive],
      ['DRAFT/ERR', `${c.drafts}/${c.failed}`, c.failed > 0 ? THEME.signalErr : c.drafts > 0 ? THEME.signalWarn : THEME.fgSecondary],
    ];
    metrics.forEach(([label, val, fg], idx) => {
      const mx = rect.x + idx * colW;
      const padLeft = idx > 0 ? 2 : 0;
      if (idx > 0 && mx > rect.x) {
        buf.setCell(mx, y, '│', { fg: THEME.borderDim });
        buf.setCell(mx, y + 1, '│', { fg: THEME.borderDim });
      }
      buf.writeText(mx + padLeft, y, label, { fg: THEME.fgMuted }, Math.max(1, colW - padLeft - 1));
      buf.writeText(mx + padLeft, y + 1, val, { fg, bold: true }, Math.max(1, colW - padLeft - 1));
    });
    y += 3;

    // 3-Stage Pipeline Summary
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;
    buf.writeText(rect.x, y, 'PIPELINE', { fg: THEME.fgSecondary, bold: true }, rect.w);
    y += 1;
    const pipeText = `Sources (${c.activeSources}/${c.sources})  ──▸  Routes (${c.routes})  ──▸  Dest (${c.destinations})`;
    buf.writeText(rect.x, y, truncateWidth(pipeText, rect.w), { fg: THEME.fgPrimary }, rect.w);
    y += 2;

    // Connections
    const waPhone = ov.whatsapp.phone ? ` (${maskSensitive(ov.whatsapp.phone, state.privacyMode)})` : '';
    buf.writeText(
      rect.x,
      y,
      truncateWidth(`WA  ● ${ov.whatsapp.status}${waPhone} · ${ov.whatsapp.driver}`, rect.w),
      { fg: statusColor(ov.whatsapp.status) },
      rect.w
    );
    y += 1;
    buf.writeText(
      rect.x,
      y,
      truncateWidth(
        `X   ${ov.xAuth.configured ? '● COOKIE AKTIF' : '○ GUEST MODE'} · ${state.waAccounts.length} akun WA`,
        rect.w
      ),
      { fg: ov.xAuth.configured ? THEME.signalLive : THEME.fgSecondary },
      rect.w
    );
    y += 2;

    // Recent Deliveries list
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;
    buf.writeText(
      rect.x,
      y,
      `AKTIVITAS TERBARU (${ov.recentDeliveries.length})`,
      { fg: THEME.fgSecondary, bold: true },
      rect.w
    );
    y += 1;

    const list = ov.recentDeliveries;
    if (list.length === 0) {
      buf.writeText(rect.x, y, 'Belum ada pengiriman terbaru.', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    const maxRows = Math.max(1, rect.y + rect.h - y);
    const sel = Math.max(0, Math.min(state.selectedIndex.overview ?? 0, list.length - 1));
    const start = Math.max(0, sel - Math.floor(maxRows / 2));

    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const item = list[idx];
      if (!item) break;
      const rowY = y + i;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgCanvas;
      if (isSel) buf.fillRect(rect.x, rowY, rect.w - 1, 1, { bg });

      const src = maskSensitive(item.sourceName ?? '-', state.privacyMode);
      const dst = maskSensitive(item.destinationName ?? '-', state.privacyMode);
      const rel = formatRelativeTime(item.updatedAt);

      buf.writeText(rect.x, rowY, isSel ? '▎ ' : '  ', { fg: THEME.signalLive, bg, bold: isSel }, 2);
      buf.writeText(rect.x + 2, rowY, item.status.padEnd(9), { fg: statusColor(item.status), bg, bold: isSel }, 9);
      const midW = Math.max(6, rect.w - 23);
      buf.writeText(
        rect.x + 12,
        rowY,
        truncateWidth(`${src} -> ${dst}`, midW),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg },
        midW
      );
      buf.writeText(rect.x + rect.w - 10, rowY, rel.padStart(9), { fg: THEME.fgMuted, bg }, 9);

      hitRegions.push({
        rect: { x: rect.x, y: rowY, w: rect.w, h: 1 },
        kind: 'listRow',
        rowIndex: idx,
      });
    }
    drawScrollbar(buf, rect.x + rect.w - 1, y, maxRows, list.length, start, maxRows);
  },

  renderInspector(buf, rect, state) {
    const ov = state.overview;
    if (!ov) return;

    const list = ov.recentDeliveries;
    const sel = Math.max(0, Math.min(state.selectedIndex.overview ?? 0, Math.max(0, list.length - 1)));
    const item = list[sel];
    let y = rect.y;

    if (!item) {
      buf.writeText(rect.x, y, 'SIAP OPERASI', { fg: THEME.fgPrimary, bold: true }, rect.w);
      y += 2;
      const xProf = ov.xAuth.profile;
      const xLabel = ov.xAuth.configured
        ? xProf
          ? `${maskSensitive(`@${xProf.userName}`, state.privacyMode)} (${maskSensitive(xProf.fullName, state.privacyMode)})`
          : 'Cookie aktif (belum dicek)'
        : 'Guest Mode';
      y = drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'Server', value: maskSensitive(state.serverUrl, state.privacyMode) },
        { label: 'Mode', value: ov.relayMode.toUpperCase(), valueStyle: { fg: statusColor(ov.relayMode), bold: true } },
        { label: 'WhatsApp', value: ov.whatsapp.detail ?? ov.whatsapp.status },
        { label: 'Akun X', value: xLabel },
      ]);
      y += 2;
      buf.writeText(rect.x, y, 'Aksi Cepat:', { fg: THEME.fgSecondary, bold: true }, rect.w);
      buf.writeText(rect.x, y + 1, '[Ctrl+K] Command Palette · [4] Dest & WA QR · [x] Cookie X', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    buf.writeText(
      rect.x,
      y,
      `DELIVERY · ${item.id.slice(0, 12)}`,
      { fg: THEME.fgPrimary, bold: true },
      rect.w
    );
    y += 2;

    y = drawKeyValueBlock(buf, rect.x, y, rect.w, [
      { label: 'Source', value: maskSensitive(item.sourceName ?? '-', state.privacyMode) },
      { label: 'Destination', value: maskSensitive(item.destinationName ?? '-', state.privacyMode) },
      {
        label: 'Status',
        value: `● ${item.status} (${item.attempts}/${item.maxAttempts})`,
        valueStyle: { fg: statusColor(item.status), bold: true },
      },
      { label: 'Waktu', value: formatRelativeTime(item.updatedAt) },
    ]);

    if (item.lastError) {
      y += 1;
      buf.writeText(rect.x, y, 'Error:', { fg: THEME.signalErr, bold: true }, rect.w);
      y += 1;
      for (const ln of wrapLines(item.lastError, rect.w).slice(0, 3)) {
        if (y >= rect.y + rect.h - 2) break;
        buf.writeText(rect.x, y, ln, { fg: THEME.signalErr }, rect.w);
        y += 1;
      }
    }

    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;
    buf.writeText(rect.x, y, 'Caption:', { fg: THEME.fgSecondary, bold: true }, rect.w);
    y += 1;

    const caption = item.renderedText || item.item?.text || '(tanpa teks)';
    const lines = wrapLines(caption, rect.w);
    const maxLines = Math.max(1, rect.y + rect.h - y - 2);
    const scroll = Math.max(0, Math.min(state.inspectorScroll, Math.max(0, lines.length - maxLines)));
    for (let i = 0; i < maxLines; i += 1) {
      const ln = lines[scroll + i];
      if (ln === undefined) break;
      buf.writeText(rect.x, y + i, ln, { fg: THEME.fgPrimary }, rect.w);
    }

    buf.drawHLine(rect.x, rect.y + rect.h - 2, rect.w, { fg: THEME.borderDim });
    drawActionBar(
      buf,
      rect.x,
      rect.y + rect.h - 1,
      rect.w,
      [
        ['a', 'Approve'],
        ['x', 'Cookie'],
        ['s', 'Sync'],
        ['m', 'Mode'],
      ],
      { bg: THEME.bgSurface, keyFg: THEME.signalLive }
    );
  },

  async handleKey(key, state, actions) {
    if (key.name === 'x') {
      actions.openForm({
        title: 'TEMPEL COOKIE X / TWITTER',
        subtitle: 'Mendukung JSON Cookie-Editor, cURL, atau header cookie mentah.',
        fields: [
          { key: 'cookie', label: 'Cookie X (JSON / cURL / Header)', value: '', required: true, masked: false },
        ],
        onSubmit: async (vals) => {
          await actions.client.updateSettings({ xRawCookie: vals.cookie });
          const test = await actions.client.testXConnection();
          actions.notify(
            test.ok ? `Cookie X tersimpan & aktif (${test.detail}).` : `Cookie disimpan, tes: ${test.detail}`,
            test.ok ? 'live' : 'warn'
          );
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (key.name === 's') {
      const enabled = state.sources.filter((s) => s.enabled);
      if (enabled.length === 0) {
        actions.notify('Tidak ada source aktif untuk disinkronkan.', 'warn');
        return true;
      }
      actions.notify(`Menyinkronkan ${enabled.length} source aktif...`, 'warn');
      let totalNew = 0;
      for (const src of enabled) {
        try {
          const { result } = await actions.client.syncSource(src.id, false);
          totalNew += result.newItemsCount;
        } catch {
          // continue syncing others
        }
      }
      actions.notify(`Sync selesai (${enabled.length} source, ${totalNew} item baru).`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'a') {
      const list = state.overview?.recentDeliveries ?? [];
      const item = list[state.selectedIndex.overview ?? 0];
      if (!item || item.status !== 'DRAFT') {
        actions.notify('Pilih item berstatus DRAFT untuk disetujui.', 'warn');
        return true;
      }
      await actions.client.approveDelivery(item.id);
      actions.notify(`Draft ${item.id.slice(0, 8)} disetujui ke antrean kirim.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    return false;
  },
};
