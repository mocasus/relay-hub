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
import type { TuiActions, TuiState, ViewDefinition } from '../state.js';

function openComposeModal(state: TuiState, actions: TuiActions, initialText = ''): void {
  const defaultDestIds = state.destinations
    .filter((d) => d.enabled)
    .map((d) => d.id)
    .slice(0, 3)
    .join(',');

  actions.openForm({
    title: 'COMPOSE BROADCAST BARU',
    subtitle: 'Pisahkan beberapa destination ID dengan koma. Gunakan [e] di layar utama untuk teks panjang.',
    fields: [
      { key: 'title', label: 'Judul (Opsional)', value: '', placeholder: 'Contoh: Update Pagi' },
      { key: 'text', label: 'Teks Pesan', value: initialText, placeholder: 'Isi pesan broadcast...', required: true },
      { key: 'dests', label: 'Destination IDs (koma)', value: defaultDestIds, placeholder: 'id1,id2', required: true },
      { key: 'file', label: 'Path File Lokal / URL Media (Opsional)', value: '', placeholder: 'C:\\path\\foto.png atau https://...' },
      { key: 'repeat', label: 'Ulangi Tiap Jam (0 = 1x)', value: '0', options: ['0', '4', '6', '12', '24'] },
      { key: 'mode', label: 'Waktu Kirim', value: 'now', options: ['now', 'schedule'] },
    ],
    onSubmit: async (vals) => {
      const destinationIds = vals.dests
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (destinationIds.length === 0) {
        throw new Error('Minimal satu Destination ID wajib diisi.');
      }

      let mediaUrl: string | undefined;
      let mediaType: 'image' | 'video' | undefined;
      const mediaInput = vals.file.trim();
      if (mediaInput) {
        if (/^https?:\/\//i.test(mediaInput)) {
          mediaUrl = mediaInput;
          mediaType = /\.(mp4|webm)(\?|$)/i.test(mediaInput) ? 'video' : 'image';
        } else {
          const { upload } = await actions.client.uploadLocalFile(mediaInput, 'media');
          mediaUrl = upload.url;
          mediaType = upload.mimeType.startsWith('video/') ? 'video' : 'image';
        }
      }

      const repeatEveryHours = Number(vals.repeat) || 0;
      const sendNow = vals.mode === 'now';
      const res = await actions.client.createBroadcast({
        title: vals.title.trim() || undefined,
        text: vals.text,
        mediaUrl,
        mediaType,
        destinationIds,
        repeatEveryHours,
        sendNow,
      });

      if (res.runResult) {
        actions.notify(
          `Broadcast dikirim ke ${res.runResult.sentCount} tujuan` +
            (res.runResult.errors.length ? ` (${res.runResult.errors.length} error)` : '.'),
          res.runResult.errors.length ? 'warn' : 'live'
        );
      } else {
        actions.notify(`Broadcast dijadwalkan (${res.broadcast.id.slice(0, 8)}).`, 'live');
      }
      await actions.refreshAll(true);
    },
  });
}

function getFilteredBroadcasts(state: TuiState) {
  const q = state.filterQuery.trim().toLowerCase();
  if (!q) return state.broadcasts;
  return state.broadcasts.filter(
    (b) => b.title.toLowerCase().includes(q) || b.text.toLowerCase().includes(q)
  );
}

export const composeView: ViewDefinition = {
  title: 'COMPOSE & BROADCASTS',
  footerHints: '[n] Baru  [e] Editor Inline  [E] $EDITOR  [r] Jalankan  [Space] Toggle  [d] Hapus',

  getItemCount: (state) => getFilteredBroadcasts(state).length,

  renderList(buf, rect, state, hitRegions) {
    const items = getFilteredBroadcasts(state);
    let y = rect.y;
    buf.writeText(
      rect.x,
      y,
      `JADWAL BROADCAST (${items.length})  ·  [n] Baru  [e] Editor`,
      { fg: THEME.fgSecondary, bold: true },
      rect.w
    );
    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;

    if (items.length === 0) {
      buf.writeText(rect.x, y, 'Belum ada broadcast terjadwal.', { fg: THEME.fgMuted }, rect.w);
      buf.writeText(rect.x, y + 2, 'Tekan [n] untuk buat cepat atau [e] untuk editor multi-baris.', { fg: THEME.fgSecondary }, rect.w);
      return;
    }

    const maxRows = Math.max(1, rect.y + rect.h - y);
    const sel = Math.max(0, Math.min(state.selectedIndex.compose ?? 0, items.length - 1));
    const start = Math.max(0, sel - Math.floor(maxRows / 2));

    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const item = items[idx];
      if (!item) break;
      const rowY = y + i;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgCanvas;
      if (isSel) buf.fillRect(rect.x, rowY, rect.w - 1, 1, { bg });

      const cadence = item.repeatEveryHours > 0 ? `tiap ${item.repeatEveryHours}j` : '1x';
      const title = item.title || truncateWidth(item.text, 24);
      buf.writeText(rect.x, rowY, isSel ? '▎ ' : '  ', { fg: THEME.signalLive, bg, bold: isSel }, 2);
      buf.writeText(
        rect.x + 2,
        rowY,
        item.enabled ? '● ' : '○ ',
        { fg: item.enabled ? THEME.signalLive : THEME.fgMuted, bg },
        2
      );
      const nameW = Math.max(8, rect.w - 17);
      buf.writeText(
        rect.x + 4,
        rowY,
        truncateWidth(title, nameW),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
        nameW
      );
      buf.writeText(rect.x + rect.w - 11, rowY, cadence.padStart(10), { fg: THEME.fgMuted, bg }, 10);

      hitRegions.push({
        rect: { x: rect.x, y: rowY, w: rect.w, h: 1 },
        kind: 'listRow',
        rowIndex: idx,
      });
    }
    drawScrollbar(buf, rect.x + rect.w - 1, y, maxRows, items.length, start, maxRows);
  },

  renderInspector(buf, rect, state) {
    const items = getFilteredBroadcasts(state);
    const item = items[Math.max(0, Math.min(state.selectedIndex.compose ?? 0, Math.max(0, items.length - 1)))];
    let y = rect.y;

    if (!item) {
      buf.writeText(rect.x, y, 'COMPOSE STUDIO (TERMINAL)', { fg: THEME.fgPrimary, bold: true }, rect.w);
      y += 2;
      buf.writeText(rect.x, y, 'Kirim broadcast langsung atau jadwalkan berulang (4j/6j/12j/24j).', { fg: THEME.fgSecondary }, rect.w);
      buf.writeText(rect.x, y + 2, 'Daftar Destination tersedia:', { fg: THEME.fgSecondary, bold: true }, rect.w);
      state.destinations.slice(0, 8).forEach((d, idx) => {
        const lineY = y + 3 + idx;
        if (lineY < rect.y + rect.h - 2) {
          buf.writeText(
            rect.x,
            lineY,
            truncateWidth(`${d.id.slice(0, 12)}  ${maskSensitive(d.name, state.privacyMode)} (${d.type})`, rect.w),
            { fg: THEME.fgMuted },
            rect.w
          );
        }
      });
      return;
    }

    const dstMap = new Map(state.destinations.map((d) => [d.id, d.name]));
    const destNames = item.destinationIds
      .map((id) => maskSensitive(dstMap.get(id) ?? id.slice(0, 8), state.privacyMode))
      .join(', ');

    buf.writeText(rect.x, y, truncateWidth(item.title || `Broadcast ${item.id.slice(0, 8)}`, rect.w), { fg: THEME.fgPrimary, bold: true }, rect.w);
    y += 2;

    y = drawKeyValueBlock(buf, rect.x, y, rect.w, [
      {
        label: 'Status',
        value: item.enabled ? '● AKTIF' : '○ JEDA',
        valueStyle: { fg: statusColor(item.enabled ? 'AKTIF' : 'JEDA'), bold: true },
      },
      { label: 'Jadwal', value: item.repeatEveryHours > 0 ? `Ulangi tiap ${item.repeatEveryHours} jam` : 'Sekali kirim' },
      { label: 'Next Run', value: item.nextRunAt.slice(0, 16) },
      { label: 'Last Run', value: `${formatRelativeTime(item.lastRunAt)} (${item.runCount}x)` },
      { label: 'Tujuan', value: destNames || '-' },
      { label: 'Media', value: item.mediaUrl ? `${item.mediaType ?? 'media'} (${maskSensitive(item.mediaUrl, state.privacyMode)})` : 'Tidak ada' },
    ]);

    // Per-platform character gauge
    y += 1;
    const len = item.text.length;
    const gaugeText = `${len} karakter · Discord ${len}/2000 · WA/TG ${len}/4096`;
    buf.writeText(
      rect.x,
      y,
      truncateWidth(gaugeText, rect.w),
      { fg: len > 2000 ? THEME.signalWarn : THEME.fgMuted },
      rect.w
    );
    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;

    const lines = wrapLines(item.text, rect.w);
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
        ['r', 'Run'],
        ['Spc', 'On/Off'],
        ['n', 'Baru'],
        ['e', 'Edit'],
        ['d', 'Del'],
      ],
      { bg: THEME.bgSurface, keyFg: THEME.signalLive }
    );
  },

  async handleKey(key, state, actions) {
    if (key.name === 'n') {
      openComposeModal(state, actions, '');
      return true;
    }

    if (key.name === 'e') {
      actions.openInlineEditor({
        title: 'TULIS CAPTION BROADCAST (MULTI-BARIS)',
        subtitle: 'Tekan Ctrl+S untuk lanjut memilih tujuan & jadwal kirim.',
        initialText: '',
        onSave: async (text) => {
          const trimmed = text.trim();
          if (!trimmed) {
            throw new Error('Teks broadcast tidak boleh kosong.');
          }
          openComposeModal(state, actions, trimmed);
        },
      });
      return true;
    }

    if (key.name === 'E') {
      const res = await actions.editInExternalEditor('', '.txt');
      if (res.error) {
        actions.notify(res.error, 'err');
        return true;
      }
      if (!res.cancelled && res.text.trim()) {
        openComposeModal(state, actions, res.text.trim());
      }
      return true;
    }

    const items = getFilteredBroadcasts(state);
    const item = items[state.selectedIndex.compose ?? 0];
    if (!item) return false;

    if (key.name === 'r') {
      const res = await actions.client.runBroadcastNow(item.id);
      actions.notify(
        `Broadcast dijalankan: ${res.sentCount} terkirim` +
          (res.errors.length ? `, ${res.errors.length} error` : '.'),
        res.errors.length ? 'warn' : 'live'
      );
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === ' ') {
      await actions.client.updateBroadcast(item.id, { enabled: !item.enabled });
      actions.notify(`Broadcast ${item.enabled ? 'dijeda' : 'diaktifkan'}.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'd') {
      actions.openConfirm({
        title: 'HAPUS BROADCAST',
        message: `Hapus jadwal broadcast "${item.title || item.id.slice(0, 8)}"?`,
        danger: true,
        onConfirm: async () => {
          await actions.client.deleteBroadcast(item.id);
          actions.notify('Broadcast dihapus.', 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    return false;
  },
};
