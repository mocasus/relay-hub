import type { RelayMode } from '../../shared/types.js';
import type { CellBuffer } from './core/buffer.js';
import type { KeyEvent } from './core/input.js';
import { THEME } from './core/theme.js';
import { statusColor, truncateWidth, wrapLines } from './core/widgets.js';
import { TUI_TABS, type TuiActions, type TuiState } from './state.js';

export interface CommandPaletteItem {
  id: string;
  label: string;
  category: string;
  hint?: string;
  run: (state: TuiState, actions: TuiActions) => Promise<void> | void;
}

export function buildCommandPaletteItems(state: TuiState): CommandPaletteItem[] {
  const items: CommandPaletteItem[] = [];

  for (const tab of TUI_TABS) {
    items.push({
      id: `tab:${tab.key}`,
      label: `Buka ${tab.label}`,
      category: 'Navigasi',
      hint: tab.num,
      run: (_s, a) => a.setTab(tab.key),
    });
  }

  items.push(
    {
      id: 'act:qr',
      label: 'WhatsApp: Scan QR Pairing',
      category: 'Aksi',
      hint: 'q',
      run: (_s, a) => a.openQrModal('primary'),
    },
    {
      id: 'act:approve-all',
      label: 'Queue: Setujui Semua Draft',
      category: 'Aksi',
      run: async (_s, a) => {
        const res = await a.client.approveAllDrafts();
        a.notify(`${res.count} draft disetujui ke antrean kirim.`, 'live');
        await a.refreshAll(true);
      },
    },
    {
      id: 'act:retry-all',
      label: 'Queue: Ulangi Semua Gagal',
      category: 'Aksi',
      run: async (_s, a) => {
        const res = await a.client.retryAllFailed();
        a.notify(`${res.count} pengiriman gagal dijadwalkan ulang.`, 'live');
        await a.refreshAll(true);
      },
    },
    {
      id: 'act:mode-autopilot',
      label: 'Mode: Autopilot (Terbit otomatis)',
      category: 'Mode',
      run: (_s, a) => a.switchRelayMode('autopilot'),
    },
    {
      id: 'act:mode-review',
      label: 'Mode: Kurasi (Masuk Draft dulu)',
      category: 'Mode',
      run: (_s, a) => a.switchRelayMode('review'),
    },
    {
      id: 'act:mode-paused',
      label: 'Mode: Standby (Polling dijeda)',
      category: 'Mode',
      run: (_s, a) => a.switchRelayMode('paused'),
    },
    {
      id: 'act:privacy',
      label: state.privacyMode ? 'Privasi: Matikan Sensor' : 'Privasi: Aktifkan Sensor',
      category: 'Tampilan',
      hint: 'p',
      run: (s, a) => {
        s.privacyMode = !s.privacyMode;
        a.notify(s.privacyMode ? 'Mode Privasi aktif.' : 'Mode Privasi nonaktif.', 'live');
        a.requestRender();
      },
    },
    {
      id: 'act:workspace',
      label: 'Workspace: Ganti / Buat Workspace',
      category: 'Workspace',
      hint: 'w',
      run: (s, a) => {
        s.overlay = { type: 'workspace', selectedIndex: 0 };
        a.requestRender();
      },
    },
    {
      id: 'act:refresh',
      label: 'Refresh Semua Data',
      category: 'Aksi',
      hint: 'r',
      run: (_s, a) => a.refreshAll(),
    },
    {
      id: 'act:quit',
      label: 'Keluar dari RelayHub TUI',
      category: 'Sistem',
      hint: 'q',
      run: (_s, a) => a.quit(),
    }
  );

  for (const ws of state.workspaces) {
    items.push({
      id: `ws:${ws.id}`,
      label: `Pindah ke Workspace: ${ws.name} (${ws.id})`,
      category: 'Workspace',
      run: (_s, a) => a.switchWorkspace(ws.id),
    });
  }

  return items;
}

export function filterCommandPaletteItems(
  items: CommandPaletteItem[],
  query: string
): CommandPaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(q) || item.category.toLowerCase().includes(q)
  );
}

const MODE_CHOICES: Array<{ mode: RelayMode; label: string; desc: string }> = [
  { mode: 'autopilot', label: 'AUTOPILOT', desc: 'Terbit otomatis sesuai rute aktif' },
  { mode: 'review', label: 'KURASI', desc: 'Semua post masuk DRAFT dulu sebelum kirim' },
  { mode: 'paused', label: 'STANDBY', desc: 'Polling sumber dijeda sementara' },
];

export function renderOverlay(buf: CellBuffer, state: TuiState): void {
  const ov = state.overlay;
  if (!ov) return;

  const W = buf.width;
  const H = buf.height;

  const drawCenteredBox = (
    boxW: number,
    boxH: number,
    title: string,
    rightTitle?: string,
    marginY = 2
  ) => {
    const w = Math.min(W - 2, Math.max(32, boxW));
    const h = Math.min(H - marginY * 2, Math.max(8, boxH));
    const x = Math.max(1, Math.floor((W - w) / 2));
    const y = Math.max(0, Math.floor((H - h) / 2));
    buf.drawBox(x, y, w, h, {
      borderStyle: { fg: THEME.borderFocus, bg: THEME.bgSurface },
      fillStyle: { fg: THEME.fgPrimary, bg: THEME.bgSurface },
      title: title.startsWith('◆ ') ? title : `◆ ${title}`,
      titleStyle: { fg: THEME.fgPrimary, bg: THEME.bgSurface, bold: true },
      rightTitle,
      rightTitleStyle: { fg: THEME.fgMuted, bg: THEME.bgSurface },
    });
    return { x: x + 2, y: y + 1, w: w - 4, h: h - 2, boxX: x, boxY: y, boxW: w, boxH: h };
  };

  if (ov.type === 'help') {
    const r = drawCenteredBox(74, 22, 'KEYBINDINGS · RELAYHUB TUI', 'Esc tutup');
    const sections: Array<[string, string]> = [
      ['1 – 8', 'Pindah tab (Overview, Compose, Sources, Dest, Routes, Queue, Analytics, Settings)'],
      ['Tab / h / l', 'Pindah fokus pane (List / Inspector / Live Stream)'],
      ['j / k / ↑ / ↓', 'Navigasi item ke bawah / atas (juga scroll mouse)'],
      ['/', 'Filter cepat daftar aktif'],
      ['Ctrl+K / :', 'Buka Command Palette'],
      ['c', 'Di Sources: cari katalog sumber lalu tambah sebagai sumber'],
      ['w', 'Buka Workspace Switcher'],
      ['m', 'Ganti Relay Mode (Autopilot / Kurasi / Standby)'],
      ['p', 'Toggle Privacy Mode (sensor nomor WA, handle, URL)'],
      ['L / F', 'Ukuran Live Stream SSE (L) & Filter ALL/DEL/ERR/WA (F)'],
      ['r / Ctrl+L', 'Refresh data dari server (r) / Repaint penuh layar terminal (Ctrl+L)'],
      ['e / E', 'Edit teks multi-baris di modal inline (e) atau $EDITOR eksternal (E)'],
      ['?', 'Buka / tutup panduan keybindings ini'],
      ['q / Ctrl+C', 'Keluar rapi dan pulihkan terminal'],
    ];
    let y = r.y + 1;
    for (const [k, desc] of sections) {
      if (y >= r.y + r.h - 1) break;
      buf.writeText(r.x, y, k.padEnd(15), { fg: THEME.signalLive, bg: THEME.bgSurface, bold: true }, 15);
      buf.writeText(r.x + 16, y, truncateWidth(desc, r.w - 16), { fg: THEME.fgPrimary, bg: THEME.bgSurface }, r.w - 16);
      y += 1;
    }
    return;
  }

  if (ov.type === 'command') {
    const all = buildCommandPaletteItems(state);
    const filtered = filterCommandPaletteItems(all, ov.query);
    const r = drawCenteredBox(68, 18, 'COMMAND PALETTE', 'Enter pilih · Esc tutup');
    buf.writeText(r.x, r.y, `> ${ov.query}▏`, { fg: THEME.fgPrimary, bg: THEME.bgSurface, bold: true }, r.w);
    buf.drawHLine(r.boxX + 1, r.y + 1, r.boxW - 2, { fg: THEME.borderDim, bg: THEME.bgSurface });

    const maxRows = r.h - 3;
    const sel = Math.max(0, Math.min(ov.selectedIndex, Math.max(0, filtered.length - 1)));
    const start = Math.max(0, sel - Math.floor(maxRows / 2));
    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const item = filtered[idx];
      if (!item) break;
      const rowY = r.y + 2 + i;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgSurface;
      buf.fillRect(r.x - 1, rowY, r.w + 2, 1, { bg });
      buf.writeText(r.x, rowY, isSel ? '▸ ' : '  ', { fg: THEME.signalLive, bg }, 2);
      buf.writeText(r.x + 2, rowY, `[${item.category}] `, { fg: THEME.fgMuted, bg }, 13);
      buf.writeText(
        r.x + 14,
        rowY,
        truncateWidth(item.label, Math.max(1, r.w - 19)),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
        Math.max(1, r.w - 19)
      );
      if (item.hint) {
        buf.writeText(r.x + r.w - 4, rowY, item.hint.padStart(4), { fg: THEME.fgMuted, bg }, 4);
      }
    }
    if (filtered.length === 0) {
      buf.writeText(r.x, r.y + 3, 'Tidak ada perintah yang cocok.', { fg: THEME.fgMuted, bg: THEME.bgSurface }, r.w);
    }
    return;
  }

  if (ov.type === 'catalog') {
    const r = drawCenteredBox(68, 18, 'KATALOG SUMBER', ov.phase === 'results' ? 'Enter tambah \u00b7 Esc kembali' : 'Enter cari \u00b7 Esc tutup');
    const queryLine = ov.phase === 'input' ? `> ${ov.query}\u258f` : `> ${ov.query}`;
    buf.writeText(r.x, r.y, truncateWidth(queryLine, r.w), { fg: THEME.fgPrimary, bg: THEME.bgSurface, bold: true }, r.w);
    buf.drawHLine(r.boxX + 1, r.y + 1, r.boxW - 2, { fg: THEME.borderDim, bg: THEME.bgSurface });

    if (ov.phase === 'input') {
      let y = r.y + 2;
      if (ov.topics.length > 0) {
        buf.writeText(
          r.x,
          y,
          truncateWidth(`Populer: ${ov.topics.map((t) => t.id).join(' \u00b7 ')}`, r.w),
          { fg: THEME.fgMuted, bg: THEME.bgSurface },
          r.w
        );
        y += 1;
      }
      if (ov.error) {
        buf.writeText(r.x, y, truncateWidth(ov.error, r.w), { fg: THEME.signalErr, bg: THEME.bgSurface }, r.w);
      }
      buf.writeText(
        r.x,
        r.y + r.h - 1,
        '[Enter] Cari  [Esc] Tutup',
        { fg: THEME.fgMuted, bg: THEME.bgSurface },
        r.w
      );
      return;
    }

    if (ov.phase === 'loading') {
      buf.writeText(r.x, r.y + 2, 'Mencari\u2026', { fg: THEME.fgSecondary, bg: THEME.bgSurface }, r.w);
      buf.writeText(
        r.x,
        r.y + r.h - 1,
        '[Esc] Tutup',
        { fg: THEME.fgMuted, bg: THEME.bgSurface },
        r.w
      );
      return;
    }

    let rowsY = r.y + 2;
    if (ov.topicLabel) {
      buf.writeText(
        r.x,
        rowsY,
        truncateWidth(`Topik cocok: ${ov.topicLabel}`, r.w),
        { fg: THEME.signalLive, bg: THEME.bgSurface, bold: true },
        r.w
      );
      rowsY += 1;
    }
    const footerY = r.y + r.h - 1;
    const errorY = ov.error ? footerY - 1 : -1;
    const maxRows = Math.max(0, (ov.error ? errorY : footerY) - rowsY);
    const sel = Math.max(0, Math.min(ov.selectedIndex, Math.max(0, ov.results.length - 1)));
    const start = Math.max(0, sel - Math.floor(maxRows / 2));
    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const rec = ov.results[idx];
      if (!rec) break;
      const rowY = rowsY + i;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgSurface;
      buf.fillRect(r.x - 1, rowY, r.w + 2, 1, { bg });
      buf.writeText(r.x, rowY, isSel ? '\u25b8 ' : '  ', { fg: THEME.signalLive, bg }, 2);
      const rowText = `${rec.platform} ${rec.displayName} (@${rec.handle})${rec.verified ? ' \u2713' : ''} \u2014 ${rec.description}`;
      buf.writeText(
        r.x + 2,
        rowY,
        truncateWidth(rowText, Math.max(1, r.w - 2)),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
        Math.max(1, r.w - 2)
      );
    }
    if (ov.results.length === 0) {
      buf.writeText(r.x, rowsY, truncateWidth(`Tidak ada hasil untuk "${ov.query}".`, r.w), { fg: THEME.fgMuted, bg: THEME.bgSurface }, r.w);
    }
    if (ov.error) {
      buf.writeText(r.x, errorY, truncateWidth(ov.error, r.w), { fg: THEME.signalErr, bg: THEME.bgSurface }, r.w);
    }
    buf.writeText(
      r.x,
      footerY,
      '[Enter] Tambah Sumber  [\u2191\u2193] Pilih  [Esc] Kembali/Cari',
      { fg: THEME.fgMuted, bg: THEME.bgSurface },
      r.w
    );
    return;
  }

  if (ov.type === 'workspace') {
    const r = drawCenteredBox(58, Math.min(18, state.workspaces.length + 7), 'WORKSPACE SWITCHER', 'n baru · d hapus · Esc');
    let y = r.y + 1;
    state.workspaces.forEach((ws, idx) => {
      if (y >= r.y + r.h - 2) return;
      const isSel = idx === ov.selectedIndex;
      const isActive = ws.id === state.workspaceId;
      const bg = isSel ? THEME.bgSelected : THEME.bgSurface;
      buf.fillRect(r.x - 1, y, r.w + 2, 1, { bg });
      buf.writeText(r.x, y, isSel ? '▸ ' : '  ', { fg: THEME.signalLive, bg }, 2);
      buf.writeText(
        r.x + 2,
        y,
        truncateWidth(`${ws.name} (${ws.id})`, r.w - 18),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
        r.w - 18
      );
      buf.writeText(
        r.x + r.w - 14,
        y,
        isActive ? '● AKTIF' : ws.relayMode.toUpperCase(),
        { fg: isActive ? THEME.signalLive : THEME.fgMuted, bg },
        14
      );
      y += 1;
    });
    buf.writeText(
      r.x,
      r.y + r.h - 1,
      '[Enter] Pilih  [n] Buat Workspace  [d] Hapus',
      { fg: THEME.fgMuted, bg: THEME.bgSurface },
      r.w
    );
    return;
  }

  if (ov.type === 'mode') {
    const r = drawCenteredBox(60, 10, 'RELAY MODE WORKSPACE', 'Enter pilih · Esc');
    MODE_CHOICES.forEach((choice, idx) => {
      const y = r.y + 1 + idx * 2;
      const isSel = idx === ov.selectedIndex;
      const bg = isSel ? THEME.bgSelected : THEME.bgSurface;
      buf.fillRect(r.x - 1, y, r.w + 2, 1, { bg });
      buf.writeText(r.x, y, isSel ? '▸ ● ' : '  ○ ', { fg: statusColor(choice.mode), bg }, 4);
      buf.writeText(r.x + 4, y, choice.label.padEnd(11), { fg: THEME.fgPrimary, bg, bold: isSel }, 11);
      buf.writeText(r.x + 16, y, truncateWidth(choice.desc, r.w - 16), { fg: THEME.fgSecondary, bg }, r.w - 16);
    });
    return;
  }

  if (ov.type === 'password') {
    const r = drawCenteredBox(56, 10, 'AUTENTIKASI DASHBOARD', 'Enter masuk · Esc keluar');
    buf.writeText(
      r.x,
      r.y + 1,
      'Server RelayHub ini dikunci dengan Dashboard Password.',
      { fg: THEME.fgSecondary, bg: THEME.bgSurface },
      r.w
    );
    const masked = `${'•'.repeat(ov.value.length)}▏`;
    buf.fillRect(r.x, r.y + 3, r.w, 1, { bg: THEME.bgElevated });
    buf.writeText(r.x + 1, r.y + 3, masked, { fg: THEME.fgPrimary, bg: THEME.bgElevated }, r.w - 2);
    if (ov.error) {
      buf.writeText(r.x, r.y + 5, truncateWidth(ov.error, r.w), { fg: THEME.signalErr, bg: THEME.bgSurface }, r.w);
    } else {
      buf.writeText(
        r.x,
        r.y + 5,
        ov.submitting ? 'Memverifikasi...' : 'Ketik password lalu tekan Enter.',
        { fg: THEME.fgMuted, bg: THEME.bgSurface },
        r.w
      );
    }
    return;
  }

  if (ov.type === 'qr') {
    const qrHeight = ov.qrLines.length;
    const qrWidth = Math.max(36, ...ov.qrLines.map((l) => l.length));
    const r = drawCenteredBox(
      Math.max(54, qrWidth + 6),
      Math.max(12, qrHeight + 5),
      `SCAN QR WHATSAPP · ${ov.accountId}`,
      'Esc tutup',
      1
    );
    buf.writeText(
      r.x,
      r.y,
      `Status: ● ${ov.status}  —  ${truncateWidth(ov.detail, Math.max(1, r.w - 24))}`,
      { fg: statusColor(ov.status), bg: THEME.bgSurface, bold: true },
      r.w
    );
    const availQrRows = Math.max(0, r.h - 3);
    if (ov.qrLines.length === 0) {
      buf.writeText(
        r.x,
        r.y + 3,
        'Menunggu QR code dari WhatsApp Baileys/WAHA...',
        { fg: THEME.fgSecondary, bg: THEME.bgSurface },
        r.w
      );
    } else if (ov.qrLines.length > availQrRows) {
      buf.writeText(
        r.x,
        r.y + 2,
        `Terminal terlalu pendek (${H} baris) untuk QR (${qrHeight} baris). Perbesar tinggi terminal atau jalankan "relayhub wa qr".`,
        { fg: THEME.signalWarn, bg: THEME.bgSurface, bold: true },
        r.w
      );
    } else {
      const startX = r.x + Math.max(0, Math.floor((r.w - qrWidth) / 2));
      ov.qrLines.forEach((line, idx) => {
        buf.writeText(startX, r.y + 1 + idx, line, { fg: '#FAFAFA', bg: '#09090B' }, r.w);
      });
    }
    buf.writeText(
      r.x,
      r.y + r.h - 1,
      'WhatsApp HP -> Perangkat Tertaut -> Tautkan Perangkat (auto-tutup saat terhubung)',
      { fg: THEME.fgMuted, bg: THEME.bgSurface },
      r.w
    );
    return;
  }

  if (ov.type === 'confirm') {
    const r = drawCenteredBox(56, 9, ov.title, 'y / Enter ya · n / Esc batal');
    const lines = wrapLines(ov.message, r.w);
    lines.slice(0, 3).forEach((ln, idx) => {
      buf.writeText(r.x, r.y + 1 + idx, ln, { fg: THEME.fgPrimary, bg: THEME.bgSurface }, r.w);
    });
    buf.writeText(
      r.x,
      r.y + r.h - 1,
      '[y / Enter] Konfirmasi    [n / Esc] Batal',
      { fg: ov.danger ? THEME.signalErr : THEME.signalLive, bg: THEME.bgSurface, bold: true },
      r.w
    );
    return;
  }

  if (ov.type === 'picker') {
    const r = drawCenteredBox(68, Math.min(20, ov.items.length + 7), ov.title, 'Enter pilih · Esc');
    let y = r.y;
    if (ov.subtitle) {
      buf.writeText(r.x, y, truncateWidth(ov.subtitle, r.w), { fg: THEME.fgSecondary, bg: THEME.bgSurface }, r.w);
      y += 2;
    }
    const maxRows = r.y + r.h - y - 1;
    const start = Math.max(0, ov.selectedIndex - Math.floor(maxRows / 2));
    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const item = ov.items[idx];
      if (!item) break;
      const isSel = idx === ov.selectedIndex;
      const bg = isSel ? THEME.bgSelected : THEME.bgSurface;
      buf.fillRect(r.x - 1, y + i, r.w + 2, 1, { bg });
      buf.writeText(r.x, y + i, isSel ? '▸ ' : '  ', { fg: THEME.signalLive, bg }, 2);
      const labelW = Math.floor(r.w * 0.55);
      buf.writeText(
        r.x + 2,
        y + i,
        truncateWidth(item.label, labelW),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
        labelW
      );
      if (item.detail) {
        buf.writeText(
          r.x + 3 + labelW,
          y + i,
          truncateWidth(item.detail, Math.max(1, r.w - labelW - 4)),
          { fg: THEME.fgMuted, bg },
          Math.max(1, r.w - labelW - 4)
        );
      }
    }
    if (ov.items.length === 0) {
      buf.writeText(r.x, y, 'Tidak ada item tersedia.', { fg: THEME.fgMuted, bg: THEME.bgSurface }, r.w);
    }
    return;
  }

  if (ov.type === 'form') {
    const neededH = Math.min(H - 2, ov.fields.length * 3 + 7);
    const r = drawCenteredBox(68, neededH, ov.title, 'Tab pindah · Enter simpan · Esc', 1);
    let y = r.y;
    if (ov.subtitle) {
      buf.writeText(r.x, y, truncateWidth(ov.subtitle, r.w), { fg: THEME.fgSecondary, bg: THEME.bgSurface }, r.w);
      y += 2;
    }

    const availRows = Math.max(3, r.y + r.h - 2 - y);
    const maxVisibleFields = Math.max(1, Math.floor(availRows / 3));
    const startIdx = Math.max(
      0,
      Math.min(
        ov.focusedIndex - Math.floor(maxVisibleFields / 2),
        Math.max(0, ov.fields.length - maxVisibleFields)
      )
    );
    const visibleFields = ov.fields.slice(startIdx, startIdx + maxVisibleFields);

    visibleFields.forEach((field, offset) => {
      const idx = startIdx + offset;
      if (y + 2 > r.y + r.h - 2) return;
      const focused = idx === ov.focusedIndex;
      const reqMark = field.required ? ' *' : '';
      const optHint = field.options ? ' (←/→ pilih)' : '';
      const stepGlyph = focused ? '◆ ' : field.value ? '◇ ' : '○ ';
      buf.writeText(
        r.x,
        y,
        stepGlyph,
        { fg: focused ? THEME.signalLive : THEME.fgMuted, bg: THEME.bgSurface, bold: focused },
        2
      );
      buf.writeText(
        r.x + 2,
        y,
        `${field.label}${reqMark}${optHint}`,
        { fg: focused ? THEME.fgPrimary : THEME.fgSecondary, bg: THEME.bgSurface, bold: focused },
        Math.max(1, r.w - 2)
      );
      const inputBg = focused ? THEME.bgSelected : THEME.bgElevated;
      buf.writeText(r.x, y + 1, '│', { fg: focused ? THEME.signalLive : THEME.borderDim, bg: THEME.bgSurface }, 1);
      buf.fillRect(r.x + 2, y + 1, Math.max(1, r.w - 2), 1, { bg: inputBg });
      const shown = field.masked
        ? '•'.repeat(field.value.length)
        : field.value || field.placeholder || '';
      const isPlaceholder = !field.value && Boolean(field.placeholder);
      const display = focused ? `${truncateWidth(shown, Math.max(1, r.w - 5))}▏` : truncateWidth(shown, Math.max(1, r.w - 4));
      buf.writeText(
        r.x + 3,
        y + 1,
        display,
        { fg: isPlaceholder && !focused ? THEME.fgMuted : THEME.fgPrimary, bg: inputBg },
        Math.max(1, r.w - 4)
      );
      y += 3;
    });

    if (ov.error) {
      buf.writeText(r.x, r.y + r.h - 2, truncateWidth(ov.error, r.w), { fg: THEME.signalErr, bg: THEME.bgSurface }, r.w);
    }
    const scrollHint = ov.fields.length > maxVisibleFields ? ` (${ov.focusedIndex + 1}/${ov.fields.length})` : '';
    buf.writeText(
      r.x,
      r.y + r.h - 1,
      ov.submitting ? 'Menyimpan...' : `[Tab/↑↓] Field${scrollHint}  [←/→] Opsi  [Enter] Simpan  [Esc] Batal`,
      { fg: THEME.fgMuted, bg: THEME.bgSurface },
      r.w
    );
    return;
  }

  if (ov.type === 'editor') {
    const r = drawCenteredBox(Math.min(82, W - 4), Math.min(22, H - 2), ov.title, 'Ctrl+S simpan · Esc batal', 1);
    let y = r.y;
    if (ov.subtitle) {
      buf.writeText(r.x, y, truncateWidth(ov.subtitle, r.w), { fg: THEME.fgSecondary, bg: THEME.bgSurface }, r.w);
      y += 1;
    }

    const footerLines = ov.error ? 3 : 2;
    const editorH = Math.max(3, r.y + r.h - y - footerLines);
    const gutterW = 4; // "01 │"
    const textW = Math.max(10, r.w - gutterW - 1);

    if (ov.cursorRow < ov.scrollTop) {
      ov.scrollTop = ov.cursorRow;
    } else if (ov.cursorRow >= ov.scrollTop + editorH) {
      ov.scrollTop = ov.cursorRow - editorH + 1;
    }

    for (let i = 0; i < editorH; i += 1) {
      const rowIdx = ov.scrollTop + i;
      const rowY = y + i;
      const isCursorRow = rowIdx === ov.cursorRow;
      const rowBg = isCursorRow ? THEME.bgSelected : THEME.bgElevated;
      buf.fillRect(r.x, rowY, r.w, 1, { bg: rowBg });

      if (rowIdx < ov.lines.length) {
        const num = String(rowIdx + 1).padStart(2, ' ');
        buf.writeText(r.x, rowY, `${num} │`, { fg: isCursorRow ? THEME.signalLive : THEME.fgMuted, bg: rowBg }, gutterW);
        const rawLine = ov.lines[rowIdx];
        if (isCursorRow) {
          const col = Math.max(0, Math.min(ov.cursorCol, rawLine.length));
          const colOffset = Math.max(0, col - (textW - 2));
          const before = rawLine.slice(colOffset, col);
          const after = rawLine.slice(col, colOffset + textW - 1);
          const composed = `${before}▏${after}`;
          buf.writeText(r.x + gutterW + 1, rowY, truncateWidth(composed, textW), { fg: THEME.fgPrimary, bg: rowBg }, textW);
        } else {
          buf.writeText(r.x + gutterW + 1, rowY, truncateWidth(rawLine, textW), { fg: THEME.fgSecondary, bg: rowBg }, textW);
        }
      } else {
        buf.writeText(r.x, rowY, ' ~ │', { fg: THEME.borderMuted, bg: THEME.bgElevated }, gutterW);
      }
    }

    const totalText = ov.lines.join('\n');
    const len = totalText.length;
    const statsY = r.y + r.h - footerLines;
    const statsText = `Ln ${ov.cursorRow + 1}/${ov.lines.length} · Col ${ov.cursorCol + 1} · ${len} chars · Discord ${len}/2000 · WA/TG ${len}/4096`;
    buf.writeText(
      r.x,
      statsY,
      truncateWidth(statsText, r.w),
      { fg: len > 2000 ? THEME.signalWarn : THEME.fgMuted, bg: THEME.bgSurface },
      r.w
    );

    if (ov.error) {
      buf.writeText(r.x, r.y + r.h - 2, truncateWidth(ov.error, r.w), { fg: THEME.signalErr, bg: THEME.bgSurface }, r.w);
    }

    buf.writeText(
      r.x,
      r.y + r.h - 1,
      ov.submitting ? 'Menyimpan...' : '[Enter] Baris Baru  [Ctrl+S] Simpan  [Esc] Batal',
      { fg: THEME.fgMuted, bg: THEME.bgSurface },
      r.w
    );
  }
}

export function handleOverlayPaste(text: string, state: TuiState, actions: TuiActions): void {
  const ov = state.overlay;
  if (!ov) return;

  if (ov.type === 'editor') {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (!normalized) return;
    const pasted = normalized.split('\n');
    const curLine = ov.lines[ov.cursorRow] ?? '';
    const before = curLine.slice(0, ov.cursorCol);
    const after = curLine.slice(ov.cursorCol);

    if (pasted.length === 1) {
      ov.lines[ov.cursorRow] = `${before}${pasted[0]}${after}`;
      ov.cursorCol += pasted[0].length;
    } else {
      const first = `${before}${pasted[0]}`;
      const middle = pasted.slice(1, -1);
      const lastPart = pasted[pasted.length - 1];
      const last = `${lastPart}${after}`;
      ov.lines.splice(ov.cursorRow, 1, first, ...middle, last);
      ov.cursorRow += pasted.length - 1;
      ov.cursorCol = lastPart.length;
    }
    ov.error = null;
    actions.requestRender();
    return;
  }

  const flat = text.replace(/\r?\n/g, ' ').trim();
  if (!flat) return;

  if (ov.type === 'form') {
    const field = ov.fields[ov.focusedIndex];
    if (field && !field.options) {
      field.value += flat;
      actions.requestRender();
    }
    return;
  }
  if (ov.type === 'password') {
    ov.value += flat;
    actions.requestRender();
    return;
  }
  if (ov.type === 'catalog') {
    if (ov.phase === 'input') {
      ov.query += flat;
      ov.error = null;
      actions.requestRender();
    }
    return;
  }
  if (ov.type === 'command') {
    ov.query += flat;
    ov.selectedIndex = 0;
    actions.requestRender();
  }
}

export async function handleOverlayKey(
  key: KeyEvent,
  state: TuiState,
  actions: TuiActions
): Promise<boolean> {
  const ov = state.overlay;
  if (!ov) return false;

  if (ov.type === 'help') {
    if (key.name === 'escape' || key.name === '?' || key.name === 'q' || key.name === 'enter') {
      state.overlay = null;
      actions.requestRender();
    }
    return true;
  }

  if (ov.type === 'qr') {
    if (key.name === 'escape' || key.name === 'q') {
      state.overlay = null;
      actions.requestRender();
    }
    return true;
  }

  if (ov.type === 'password') {
    if (key.name === 'escape' || (key.ctrl && key.name === 'c')) {
      actions.quit();
      return true;
    }
    if (key.name === 'enter' && !ov.submitting) {
      ov.submitting = true;
      ov.error = null;
      actions.requestRender();
      try {
        await actions.client.login(ov.value);
        actions.client.setToken(ov.value);
        state.overlay = null;
        actions.notify('Login berhasil.', 'live');
        await actions.refreshAll(true);
      } catch (err) {
        ov.submitting = false;
        ov.error = err instanceof Error ? err.message : 'Password salah.';
        actions.requestRender();
      }
      return true;
    }
    if (key.name === 'backspace') {
      ov.value = ov.value.slice(0, -1);
      actions.requestRender();
      return true;
    }
    if (!key.ctrl && !key.alt && key.name.length === 1) {
      ov.value += key.name;
      actions.requestRender();
    }
    return true;
  }

  if (ov.type === 'command') {
    const items = filterCommandPaletteItems(buildCommandPaletteItems(state), ov.query);
    if (key.name === 'escape') {
      state.overlay = null;
      actions.requestRender();
      return true;
    }
    if (key.name === 'up' || (key.ctrl && key.name === 'p')) {
      ov.selectedIndex = Math.max(0, ov.selectedIndex - 1);
      actions.requestRender();
      return true;
    }
    if (key.name === 'down' || (key.ctrl && key.name === 'n')) {
      ov.selectedIndex = Math.min(Math.max(0, items.length - 1), ov.selectedIndex + 1);
      actions.requestRender();
      return true;
    }
    if (key.name === 'enter') {
      const chosen = items[Math.min(ov.selectedIndex, items.length - 1)];
      state.overlay = null;
      actions.requestRender();
      if (chosen) {
        try {
          await chosen.run(state, actions);
        } catch (err) {
          actions.notify(err instanceof Error ? err.message : String(err), 'err');
        }
      }
      return true;
    }
    if (key.name === 'backspace') {
      ov.query = ov.query.slice(0, -1);
      ov.selectedIndex = 0;
      actions.requestRender();
      return true;
    }
    if (!key.ctrl && !key.alt && key.name.length === 1) {
      ov.query += key.name;
      ov.selectedIndex = 0;
      actions.requestRender();
    }
    return true;
  }

  if (ov.type === 'catalog') {
    if (ov.phase === 'loading') {
      if (key.name === 'escape') {
        state.overlay = null;
        actions.requestRender();
      }
      return true;
    }
    if (ov.phase === 'results') {
      if (key.name === 'escape') {
        ov.phase = 'input';
        ov.error = null;
        ov.results = [];
        ov.selectedIndex = 0;
        ov.topicLabel = null;
        actions.requestRender();
        return true;
      }
      if (key.name === 'up' || key.name === 'k') {
        ov.selectedIndex = Math.max(0, ov.selectedIndex - 1);
        actions.requestRender();
        return true;
      }
      if (key.name === 'down' || key.name === 'j') {
        ov.selectedIndex = Math.min(Math.max(0, ov.results.length - 1), ov.selectedIndex + 1);
        actions.requestRender();
        return true;
      }
      if (key.name === 'enter') {
        const rec = ov.results[Math.max(0, Math.min(ov.selectedIndex, ov.results.length - 1))];
        if (!rec) return true;
        ov.error = null;
        actions.requestRender();
        try {
          await actions.client.createSourceFromCatalog({ catalogId: rec.catalogId });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (state.overlay === ov) ov.error = msg;
          actions.notify(msg, 'err');
          actions.requestRender();
          return true;
        }
        if (state.overlay === ov) state.overlay = null;
        actions.notify(`Sumber "${rec.displayName}" ditambahkan dari katalog.`, 'live');
        await actions.refreshAll(true);
        actions.requestRender();
        return true;
      }
      return true;
    }
    if (key.name === 'escape') {
      state.overlay = null;
      actions.requestRender();
      return true;
    }
    if (key.name === 'backspace') {
      ov.query = ov.query.slice(0, -1);
      ov.error = null;
      actions.requestRender();
      return true;
    }
    if (key.name === 'enter') {
      const q = ov.query.trim();
      if (!q) {
        actions.notify('Ketik topik dulu', 'warn');
        return true;
      }
      ov.phase = 'loading';
      ov.error = null;
      ov.results = [];
      ov.selectedIndex = 0;
      ov.topicLabel = null;
      actions.requestRender();
      void actions.client.searchCatalog(q, undefined, 20).then((res) => {
        if (state.overlay !== ov || ov.phase !== 'loading') return;
        ov.phase = 'results';
        ov.results = res.recommendations ?? [];
        if (res.topics) ov.topics = res.topics;
        ov.topicLabel = res.topic?.matched ? res.topic.label : null;
        ov.selectedIndex = 0;
        ov.error = null;
        actions.requestRender();
      }).catch((err) => {
        if (state.overlay !== ov || ov.phase !== 'loading') return;
        const msg = err instanceof Error ? err.message : String(err);
        ov.phase = 'input';
        ov.error = msg;
        actions.notify(msg, 'err');
        actions.requestRender();
      });
      return true;
    }
    if (!key.ctrl && !key.alt && key.name.length === 1) {
      ov.query += key.name;
      ov.error = null;
      actions.requestRender();
    }
    return true;
  }

  if (ov.type === 'workspace') {
    if (key.name === 'escape') {
      state.overlay = null;
      actions.requestRender();
      return true;
    }
    if (key.name === 'up' || key.name === 'k') {
      ov.selectedIndex = Math.max(0, ov.selectedIndex - 1);
      actions.requestRender();
      return true;
    }
    if (key.name === 'down' || key.name === 'j') {
      ov.selectedIndex = Math.min(Math.max(0, state.workspaces.length - 1), ov.selectedIndex + 1);
      actions.requestRender();
      return true;
    }
    if (key.name === 'enter') {
      const ws = state.workspaces[ov.selectedIndex];
      state.overlay = null;
      if (ws) await actions.switchWorkspace(ws.id);
      return true;
    }
    if (key.name === 'n') {
      actions.openForm({
        title: 'BUAT WORKSPACE BARU',
        fields: [{ key: 'name', label: 'Nama Workspace', value: '', placeholder: 'Contoh: Brand Tech', required: true }],
        onSubmit: async (vals) => {
          const { workspace } = await actions.client.createWorkspace(vals.name.trim());
          actions.notify(`Workspace "${workspace.name}" dibuat.`, 'live');
          await actions.switchWorkspace(workspace.id);
        },
      });
      return true;
    }
    if (key.name === 'd') {
      const ws = state.workspaces[ov.selectedIndex];
      if (!ws || ws.id === 'default') {
        actions.notify('Workspace default tidak bisa dihapus.', 'warn');
        return true;
      }
      actions.openConfirm({
        title: 'HAPUS WORKSPACE',
        message: `Hapus workspace "${ws.name}" (${ws.id}) beserta seluruh sumber, tujuan, dan rutenya?`,
        danger: true,
        onConfirm: async () => {
          await actions.client.deleteWorkspace(ws.id);
          actions.notify(`Workspace "${ws.name}" dihapus.`, 'live');
          if (state.workspaceId === ws.id) {
            await actions.switchWorkspace('default');
          } else {
            await actions.refreshAll(true);
          }
        },
      });
      return true;
    }
    return true;
  }

  if (ov.type === 'mode') {
    if (key.name === 'escape') {
      state.overlay = null;
      actions.requestRender();
      return true;
    }
    if (key.name === 'up' || key.name === 'k') {
      ov.selectedIndex = Math.max(0, ov.selectedIndex - 1);
      actions.requestRender();
      return true;
    }
    if (key.name === 'down' || key.name === 'j') {
      ov.selectedIndex = Math.min(MODE_CHOICES.length - 1, ov.selectedIndex + 1);
      actions.requestRender();
      return true;
    }
    if (key.name === 'enter') {
      const choice = MODE_CHOICES[ov.selectedIndex];
      state.overlay = null;
      if (choice) await actions.switchRelayMode(choice.mode);
      return true;
    }
    return true;
  }

  if (ov.type === 'confirm') {
    if (key.name === 'escape' || key.name === 'n') {
      state.overlay = null;
      actions.requestRender();
      return true;
    }
    if (key.name === 'y' || key.name === 'enter') {
      const fn = ov.onConfirm;
      state.overlay = null;
      actions.requestRender();
      try {
        await fn();
      } catch (err) {
        actions.notify(err instanceof Error ? err.message : String(err), 'err');
      }
      return true;
    }
    return true;
  }

  if (ov.type === 'picker') {
    if (key.name === 'escape') {
      state.overlay = null;
      actions.requestRender();
      return true;
    }
    if (key.name === 'up' || key.name === 'k') {
      ov.selectedIndex = Math.max(0, ov.selectedIndex - 1);
      actions.requestRender();
      return true;
    }
    if (key.name === 'down' || key.name === 'j') {
      ov.selectedIndex = Math.min(Math.max(0, ov.items.length - 1), ov.selectedIndex + 1);
      actions.requestRender();
      return true;
    }
    if (key.name === 'enter') {
      const item = ov.items[ov.selectedIndex];
      const onSelect = ov.onSelect;
      state.overlay = null;
      actions.requestRender();
      if (item) {
        try {
          await onSelect(item);
        } catch (err) {
          actions.notify(err instanceof Error ? err.message : String(err), 'err');
        }
      }
      return true;
    }
    return true;
  }

  if (ov.type === 'form') {
    if (key.name === 'escape') {
      state.overlay = null;
      actions.requestRender();
      return true;
    }
    const field = ov.fields[ov.focusedIndex];
    if (key.name === 'tab' || key.name === 'down') {
      if (key.shift) {
        ov.focusedIndex = (ov.focusedIndex - 1 + ov.fields.length) % ov.fields.length;
      } else {
        ov.focusedIndex = (ov.focusedIndex + 1) % ov.fields.length;
      }
      actions.requestRender();
      return true;
    }
    if (key.name === 'up') {
      ov.focusedIndex = (ov.focusedIndex - 1 + ov.fields.length) % ov.fields.length;
      actions.requestRender();
      return true;
    }
    if (field?.options && (key.name === 'left' || key.name === 'right')) {
      const cur = Math.max(0, field.options.indexOf(field.value));
      const delta = key.name === 'right' ? 1 : -1;
      field.value = field.options[(cur + delta + field.options.length) % field.options.length];
      actions.requestRender();
      return true;
    }
    if (key.name === 'enter' && !ov.submitting) {
      for (const f of ov.fields) {
        if (f.required && !f.value.trim()) {
          ov.error = `Field "${f.label}" wajib diisi.`;
          actions.requestRender();
          return true;
        }
      }
      ov.submitting = true;
      ov.error = null;
      actions.requestRender();
      const values: Record<string, string> = {};
      for (const f of ov.fields) values[f.key] = f.value;
      try {
        await ov.onSubmit(values);
        state.overlay = null;
        actions.requestRender();
      } catch (err) {
        ov.submitting = false;
        ov.error = err instanceof Error ? err.message : String(err);
        actions.requestRender();
      }
      return true;
    }
    if (field && !field.options) {
      if (key.name === 'backspace') {
        field.value = field.value.slice(0, -1);
        actions.requestRender();
        return true;
      }
      if (!key.ctrl && !key.alt && key.name.length === 1) {
        field.value += key.name;
        actions.requestRender();
        return true;
      }
    }
    return true;
  }

  if (ov.type === 'editor') {
    if (key.name === 'escape') {
      state.overlay = null;
      actions.requestRender();
      return true;
    }
    if (key.ctrl && key.name === 's' && !ov.submitting) {
      ov.submitting = true;
      ov.error = null;
      actions.requestRender();
      const text = ov.lines.join('\n');
      const onSave = ov.onSave;
      try {
        await onSave(text);
        if (state.overlay === ov) {
          state.overlay = null;
        }
        actions.requestRender();
      } catch (err) {
        ov.submitting = false;
        ov.error = err instanceof Error ? err.message : String(err);
        actions.requestRender();
      }
      return true;
    }
    if (ov.submitting) return true;

    const line = ov.lines[ov.cursorRow] ?? '';
    if (key.name === 'enter') {
      const before = line.slice(0, ov.cursorCol);
      const after = line.slice(ov.cursorCol);
      ov.lines[ov.cursorRow] = before;
      ov.lines.splice(ov.cursorRow + 1, 0, after);
      ov.cursorRow += 1;
      ov.cursorCol = 0;
      actions.requestRender();
      return true;
    }
    if (key.name === 'backspace') {
      if (ov.cursorCol > 0) {
        ov.lines[ov.cursorRow] = line.slice(0, ov.cursorCol - 1) + line.slice(ov.cursorCol);
        ov.cursorCol -= 1;
      } else if (ov.cursorRow > 0) {
        const prev = ov.lines[ov.cursorRow - 1];
        ov.cursorCol = prev.length;
        ov.lines[ov.cursorRow - 1] = prev + line;
        ov.lines.splice(ov.cursorRow, 1);
        ov.cursorRow -= 1;
      }
      actions.requestRender();
      return true;
    }
    if (key.name === 'delete') {
      if (ov.cursorCol < line.length) {
        ov.lines[ov.cursorRow] = line.slice(0, ov.cursorCol) + line.slice(ov.cursorCol + 1);
      } else if (ov.cursorRow < ov.lines.length - 1) {
        ov.lines[ov.cursorRow] = line + ov.lines[ov.cursorRow + 1];
        ov.lines.splice(ov.cursorRow + 1, 1);
      }
      actions.requestRender();
      return true;
    }
    if (key.name === 'left') {
      if (ov.cursorCol > 0) {
        ov.cursorCol -= 1;
      } else if (ov.cursorRow > 0) {
        ov.cursorRow -= 1;
        ov.cursorCol = ov.lines[ov.cursorRow].length;
      }
      actions.requestRender();
      return true;
    }
    if (key.name === 'right') {
      if (ov.cursorCol < line.length) {
        ov.cursorCol += 1;
      } else if (ov.cursorRow < ov.lines.length - 1) {
        ov.cursorRow += 1;
        ov.cursorCol = 0;
      }
      actions.requestRender();
      return true;
    }
    if (key.name === 'up') {
      if (ov.cursorRow > 0) {
        ov.cursorRow -= 1;
        ov.cursorCol = Math.min(ov.cursorCol, ov.lines[ov.cursorRow].length);
      }
      actions.requestRender();
      return true;
    }
    if (key.name === 'down') {
      if (ov.cursorRow < ov.lines.length - 1) {
        ov.cursorRow += 1;
        ov.cursorCol = Math.min(ov.cursorCol, ov.lines[ov.cursorRow].length);
      }
      actions.requestRender();
      return true;
    }
    if (key.name === 'home') {
      ov.cursorCol = 0;
      actions.requestRender();
      return true;
    }
    if (key.name === 'end') {
      ov.cursorCol = line.length;
      actions.requestRender();
      return true;
    }
    if (key.name === 'tab') {
      ov.lines[ov.cursorRow] = line.slice(0, ov.cursorCol) + '  ' + line.slice(ov.cursorCol);
      ov.cursorCol += 2;
      actions.requestRender();
      return true;
    }
    if (!key.ctrl && !key.alt && key.name.length === 1) {
      ov.lines[ov.cursorRow] = line.slice(0, ov.cursorCol) + key.name + line.slice(ov.cursorCol);
      ov.cursorCol += 1;
      actions.requestRender();
    }
    return true;
  }

  return true;
}
