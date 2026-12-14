import type { DeliveryStatus } from '../../../shared/types.js';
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

const QUEUE_FILTERS: Array<DeliveryStatus | 'ALL'> = [
  'ALL',
  'DRAFT',
  'PENDING',
  'DELIVERED',
  'FAILED',
  'SKIPPED',
];

function getFilteredDeliveries(state: TuiState) {
  const q = state.filterQuery.trim().toLowerCase();
  return state.deliveries.filter((d) => {
    if (state.queueStatusFilter !== 'ALL' && d.status !== state.queueStatusFilter) {
      return false;
    }
    if (!q) return true;
    return (
      (d.sourceName ?? '').toLowerCase().includes(q) ||
      (d.destinationName ?? '').toLowerCase().includes(q) ||
      (d.renderedText ?? d.item?.text ?? '').toLowerCase().includes(q) ||
      (d.lastError ?? '').toLowerCase().includes(q)
    );
  });
}

export const queueView: ViewDefinition = {
  title: 'QUEUE & KURASI',
  footerHints: '[[ / ]] Filter  [a/A] Approve  [e] Editor Inline  [E] $EDITOR  [r/R] Retry  [s] Kirim',

  getItemCount: (state) => getFilteredDeliveries(state).length,

  renderList(buf, rect, state, hitRegions) {
    let y = rect.y;

    // Status filter strip
    let fx = rect.x;
    for (const status of QUEUE_FILTERS) {
      const active = state.queueStatusFilter === status;
      const label = active ? `[${status}]` : ` ${status} `;
      if (fx + label.length <= rect.x + rect.w) {
        buf.writeText(
          fx,
          y,
          label,
          {
            fg: active ? (status === 'ALL' ? THEME.fgPrimary : statusColor(status)) : THEME.fgMuted,
            bold: active,
          },
          label.length
        );
        fx += label.length + 1;
      }
    }
    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;

    const items = getFilteredDeliveries(state);
    if (items.length === 0) {
      buf.writeText(rect.x, y, `Antrean kosong untuk filter ${state.queueStatusFilter}.`, { fg: THEME.fgMuted }, rect.w);
      return;
    }

    const maxRows = Math.max(1, rect.y + rect.h - y);
    const sel = Math.max(0, Math.min(state.selectedIndex.queue ?? 0, items.length - 1));
    const start = Math.max(0, sel - Math.floor(maxRows / 2));

    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const d = items[idx];
      if (!d) break;
      const rowY = y + i;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgCanvas;
      if (isSel) buf.fillRect(rect.x, rowY, rect.w - 1, 1, { bg });

      const src = maskSensitive(d.sourceName ?? '-', state.privacyMode);
      const dst = maskSensitive(d.destinationName ?? '-', state.privacyMode);
      const rel = formatRelativeTime(d.updatedAt);

      buf.writeText(rect.x, rowY, isSel ? '▎ ' : '  ', { fg: THEME.signalLive, bg, bold: isSel }, 2);
      buf.writeText(rect.x + 2, rowY, d.status.padEnd(9), { fg: statusColor(d.status), bg, bold: isSel }, 9);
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
    drawScrollbar(buf, rect.x + rect.w - 1, y, maxRows, items.length, start, maxRows);
  },

  renderInspector(buf, rect, state) {
    const items = getFilteredDeliveries(state);
    const d = items[Math.max(0, Math.min(state.selectedIndex.queue ?? 0, Math.max(0, items.length - 1)))];
    let y = rect.y;

    if (!d) {
      buf.writeText(rect.x, y, 'Pilih item antrean untuk inspeksi dan kurasi.', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    buf.writeText(rect.x, y, `DELIVERY · ${d.id.slice(0, 12)}`, { fg: THEME.fgPrimary, bold: true }, rect.w);
    y += 2;

    const mediaInfo = d.item?.media?.length
      ? `${d.item.media.length} media (${d.item.media.map((m) => m.type).join(', ')})`
      : 'Teks saja';

    y = drawKeyValueBlock(buf, rect.x, y, rect.w, [
      { label: 'Source', value: maskSensitive(d.sourceName ?? '-', state.privacyMode) },
      { label: 'Destination', value: maskSensitive(d.destinationName ?? '-', state.privacyMode) },
      {
        label: 'Status',
        value: `● ${d.status} (percobaan ${d.attempts}/${d.maxAttempts})`,
        valueStyle: { fg: statusColor(d.status), bold: true },
      },
      { label: 'Media', value: mediaInfo },
      { label: 'Dibuat', value: formatRelativeTime(d.createdAt) },
    ]);

    if (d.lastError) {
      const isFailed = d.status === 'FAILED';
      const reasonLabel = isFailed
        ? 'Alasan Gagal:'
        : d.status === 'SKIPPED'
          ? 'Alasan Dilewati:'
          : 'Info:';
      const reasonFg = isFailed ? THEME.signalErr : THEME.fgSecondary;
      y += 1;
      buf.writeText(rect.x, y, reasonLabel, { fg: reasonFg, bold: true }, rect.w);
      y += 1;
      for (const ln of wrapLines(d.lastError, rect.w).slice(0, 3)) {
        if (y >= rect.y + rect.h - 2) break;
        buf.writeText(rect.x, y, ln, { fg: reasonFg }, rect.w);
        y += 1;
      }
    }

    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;
    buf.writeText(rect.x, y, 'Caption:', { fg: THEME.fgSecondary, bold: true }, rect.w);
    y += 1;

    const caption = d.renderedText ?? d.item?.text ?? '(tanpa caption)';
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
        ['a', 'Appr'],
        ['A', 'All'],
        ['e', 'Edit'],
        ['E', '$ED'],
        ['r', 'Retry'],
        ['s', 'Kirim'],
      ],
      { bg: THEME.bgSurface, keyFg: THEME.signalLive }
    );
  },

  async handleKey(key, state, actions) {
    if (key.name === '[' || key.name === ']') {
      const idx = QUEUE_FILTERS.indexOf(state.queueStatusFilter);
      const next =
        QUEUE_FILTERS[
          (idx + (key.name === ']' ? 1 : -1) + QUEUE_FILTERS.length) % QUEUE_FILTERS.length
        ];
      state.queueStatusFilter = next;
      state.selectedIndex.queue = 0;
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'A') {
      const res = await actions.client.approveAllDrafts();
      actions.notify(`${res.count} draft disetujui ke antrean kirim.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'R') {
      const res = await actions.client.retryAllFailed();
      actions.notify(`${res.count} pengiriman gagal dijadwalkan ulang.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    const items = getFilteredDeliveries(state);
    const d = items[state.selectedIndex.queue ?? 0];
    if (!d) return false;

    if (key.name === 'a') {
      if (d.status !== 'DRAFT') {
        actions.notify('Hanya item berstatus DRAFT yang bisa disetujui.', 'warn');
        return true;
      }
      await actions.client.approveDelivery(d.id);
      actions.notify(`Delivery ${d.id.slice(0, 8)} disetujui.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'e') {
      if (d.status !== 'DRAFT') {
        actions.notify('Hanya item berstatus DRAFT yang bisa diedit caption-nya.', 'warn');
        return true;
      }
      actions.openInlineEditor({
        title: `EDIT CAPTION DRAFT · ${d.id.slice(0, 8)}`,
        subtitle: `${d.sourceName ?? '-'} -> ${d.destinationName ?? '-'} (Ctrl+S simpan & setujui)`,
        initialText: d.renderedText ?? d.item?.text ?? '',
        onSave: async (text) => {
          await actions.client.approveDelivery(d.id, text);
          actions.notify(`Draft ${d.id.slice(0, 8)} diperbarui & disetujui.`, 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (key.name === 'E') {
      if (d.status !== 'DRAFT') {
        actions.notify('Hanya item berstatus DRAFT yang bisa diedit caption-nya.', 'warn');
        return true;
      }
      const edited = await actions.editInExternalEditor(d.renderedText ?? d.item?.text ?? '', '.txt');
      if (edited.error) {
        actions.notify(edited.error, 'err');
        return true;
      }
      if (!edited.cancelled) {
        await actions.client.approveDelivery(d.id, edited.text);
        actions.notify(`Draft ${d.id.slice(0, 8)} diperbarui & disetujui.`, 'live');
        await actions.refreshAll(true);
      }
      return true;
    }

    if (key.name === 'r') {
      await actions.client.retryDelivery(d.id);
      actions.notify(`Delivery ${d.id.slice(0, 8)} dijadwalkan ulang.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 's') {
      await actions.client.sendDeliveryNow(d.id);
      actions.notify(`Delivery ${d.id.slice(0, 8)} dipercepat kirim sekarang.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    return false;
  },
};
