import type {
  DestinationConfig,
  DestinationRecord,
  DestinationType,
  DestinationWatermarkMode,
  WhatsAppAccountRecord,
  WhatsAppDriver,
} from '../../../shared/types.js';
import { THEME } from '../core/theme.js';
import {
  drawActionBar,
  drawKeyValueBlock,
  drawScrollbar,
  formatPlatformTag,
  maskSensitive,
  statusColor,
  truncateWidth,
} from '../core/widgets.js';
import type { TuiState, ViewDefinition } from '../state.js';

const ALL_DEST_TYPES: DestinationType[] = [
  'whatsapp-channel',
  'whatsapp-group',
  'telegram',
  'discord',
  'webhook-out',
];

type DestListRow =
  | { kind: 'dest'; dest: DestinationRecord }
  | { kind: 'wa'; account: WhatsAppAccountRecord };

function buildDestRows(state: TuiState): DestListRow[] {
  const q = state.filterQuery.trim().toLowerCase();
  const destRows: DestListRow[] = state.destinations
    .filter((d) => !q || d.name.toLowerCase().includes(q) || d.type.toLowerCase().includes(q))
    .map((dest) => ({ kind: 'dest', dest }));
  const waRows: DestListRow[] = state.waAccounts
    .filter((a) => !q || a.label.toLowerCase().includes(q) || a.id.toLowerCase().includes(q))
    .map((account) => ({ kind: 'wa', account }));
  return [...destRows, ...waRows];
}

function buildDestConfig(type: DestinationType, target: string, extra: string, name: string): DestinationConfig {
  switch (type) {
    case 'whatsapp-channel':
      return { channelJid: target, channelName: name };
    case 'whatsapp-group':
      return { groupJid: target, groupName: name };
    case 'telegram':
      return { botToken: extra, chatId: target };
    case 'discord':
      return { webhookUrl: target };
    case 'webhook-out':
      return { url: target, secretValue: extra || undefined };
  }
}

export const destinationsView: ViewDefinition = {
  title: 'DESTINATIONS & WA POOL',
  footerHints: '[n] Dest  [a] Akun WA  [q] QR  [c] Channels  [g] Groups  [t] Test  [d] Hapus',

  getItemCount: (state) => buildDestRows(state).length,

  renderList(buf, rect, state, hitRegions) {
    const rows = buildDestRows(state);
    let y = rect.y;
    const hdrNameW = Math.max(6, rect.w - 22);
    buf.writeText(
      rect.x,
      y,
      `  ST PLAT   ${'TUJUAN / WA POOL'.padEnd(hdrNameW)} ${'INFO'.padStart(9)}`,
      { fg: THEME.fgMuted },
      rect.w
    );
    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;

    if (rows.length === 0) {
      buf.writeText(rect.x, y, 'Belum ada tujuan. Tekan [n] tambah tujuan atau [q] scan QR WA.', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    const maxRows = Math.max(1, rect.y + rect.h - y);
    const sel = Math.max(0, Math.min(state.selectedIndex.destinations ?? 0, rows.length - 1));
    const start = Math.max(0, sel - Math.floor(maxRows / 2));

    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const row = rows[idx];
      if (!row) break;
      const rowY = y + i;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgCanvas;
      if (isSel) buf.fillRect(rect.x, rowY, rect.w - 1, 1, { bg });

      buf.writeText(rect.x, rowY, isSel ? '▎ ' : '  ', { fg: THEME.signalLive, bg, bold: isSel }, 2);

      if (row.kind === 'dest') {
        const d = row.dest;
        buf.writeText(rect.x + 2, rowY, d.enabled ? '● ' : '○ ', { fg: d.enabled ? THEME.signalLive : THEME.fgMuted, bg }, 2);
        buf.writeText(rect.x + 4, rowY, `${formatPlatformTag(d.type).padEnd(6)} `, { fg: THEME.fgMuted, bg }, 7);
        const nameW = Math.max(6, rect.w - 20);
        buf.writeText(
          rect.x + 11,
          rowY,
          truncateWidth(maskSensitive(d.name, state.privacyMode), nameW),
          { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
          nameW
        );
        buf.writeText(rect.x + rect.w - 8, rowY, d.watermarkMode.padStart(7), { fg: THEME.fgMuted, bg }, 7);
      } else {
        const a = row.account;
        buf.writeText(rect.x + 2, rowY, '● ', { fg: statusColor(a.status), bg }, 2);
        buf.writeText(rect.x + 4, rowY, 'WA-ACC ', { fg: THEME.signalWarn, bg }, 7);
        const nameW = Math.max(6, rect.w - 25);
        buf.writeText(
          rect.x + 11,
          rowY,
          truncateWidth(maskSensitive(a.label, state.privacyMode), nameW),
          { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
          nameW
        );
        buf.writeText(rect.x + rect.w - 13, rowY, a.status.slice(0, 12).padStart(12), { fg: statusColor(a.status), bg }, 12);
      }

      hitRegions.push({
        rect: { x: rect.x, y: rowY, w: rect.w, h: 1 },
        kind: 'listRow',
        rowIndex: idx,
      });
    }
    drawScrollbar(buf, rect.x + rect.w - 1, y, maxRows, rows.length, start, maxRows);
  },

  renderInspector(buf, rect, state) {
    const rows = buildDestRows(state);
    const row = rows[Math.max(0, Math.min(state.selectedIndex.destinations ?? 0, Math.max(0, rows.length - 1)))];
    let y = rect.y;

    if (!row) {
      buf.writeText(rect.x, y, 'Pilih destination atau akun WhatsApp untuk detail.', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    if (row.kind === 'dest') {
      const d = row.dest;
      const cfgDisplay = Object.entries(d.config ?? {})
        .map(([k, v]) => `${k}=${maskSensitive(String(v ?? ''), state.privacyMode)}`)
        .join(' · ');

      buf.writeText(rect.x, y, truncateWidth(maskSensitive(d.name, state.privacyMode), rect.w), { fg: THEME.fgPrimary, bold: true }, rect.w);
      y += 2;
      drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'ID', value: d.id },
        { label: 'Platform', value: d.type },
        {
          label: 'Status',
          value: d.enabled ? '● AKTIF' : '○ JEDA',
          valueStyle: { fg: statusColor(d.enabled ? 'AKTIF' : 'JEDA'), bold: true },
        },
        { label: 'WA Account', value: d.waAccountId || 'primary' },
        { label: 'Watermark', value: d.watermarkMode },
        { label: 'Config', value: cfgDisplay || '-' },
      ]);

      buf.drawHLine(rect.x, rect.y + rect.h - 2, rect.w, { fg: THEME.borderDim });
      drawActionBar(
        buf,
        rect.x,
        rect.y + rect.h - 1,
        rect.w,
        [
          ['t', 'Test'],
          ['M', 'WM'],
          ['Spc', 'On/Off'],
          ['q', 'QR'],
          ['d', 'Del'],
        ],
        { bg: THEME.bgSurface, keyFg: THEME.signalLive }
      );
      return;
    }

    const acc = row.account;
    buf.writeText(rect.x, y, `AKUN WHATSAPP · ${acc.label}`, { fg: THEME.fgPrimary, bold: true }, rect.w);
    y += 2;
    drawKeyValueBlock(buf, rect.x, y, rect.w, [
      { label: 'Account ID', value: acc.id },
      { label: 'Driver', value: acc.driver },
      {
        label: 'Status',
        value: `● ${acc.status}`,
        valueStyle: { fg: statusColor(acc.status), bold: true },
      },
      { label: 'Phone', value: acc.phone ? maskSensitive(acc.phone, state.privacyMode) : '-' },
      { label: 'WAHA Session', value: acc.wahaSession },
      { label: 'Detail', value: acc.detail ?? '-' },
    ]);

    buf.drawHLine(rect.x, rect.y + rect.h - 2, rect.w, { fg: THEME.borderDim });
    drawActionBar(
      buf,
      rect.x,
      rect.y + rect.h - 1,
      rect.w,
      [
        ['q', 'QR'],
        ['c', 'Ch'],
        ['g', 'Grp'],
        ['x', 'Putus'],
        ['a', 'Baru'],
        ['d', 'Del'],
      ],
      { bg: THEME.bgSurface, keyFg: THEME.signalLive }
    );
  },

  async handleKey(key, state, actions) {
    const rows = buildDestRows(state);
    const row = rows[state.selectedIndex.destinations ?? 0];
    const activeWaId = row?.kind === 'wa' ? row.account.id : row?.kind === 'dest' ? row.dest.waAccountId || 'primary' : 'primary';

    if (key.name === 'q') {
      await actions.openQrModal(activeWaId);
      return true;
    }

    if (key.name === 'a') {
      actions.openForm({
        title: 'TAMBAH AKUN WHATSAPP BARU',
        fields: [
          { key: 'label', label: 'Label Akun', value: '', placeholder: 'Contoh: WA Cadangan', required: true },
          { key: 'driver', label: 'Driver', value: 'baileys', options: ['baileys', 'waha'], required: true },
          { key: 'session', label: 'WAHA Session (Opsional)', value: '', placeholder: 'default' },
        ],
        onSubmit: async (vals) => {
          const { account } = await actions.client.createWaAccount({
            label: vals.label.trim(),
            driver: vals.driver as WhatsAppDriver,
            wahaSession: vals.session.trim() || undefined,
          });
          actions.notify(`Akun WA "${account.label}" dibuat.`, 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (key.name === 'n') {
      const waIds = state.waAccounts.length > 0 ? state.waAccounts.map((a) => a.id) : ['primary'];
      actions.openForm({
        title: 'TAMBAH DESTINATION BARU',
        subtitle: 'Pilih platform dengan ←/→. Untuk Telegram, isi Bot Token di field Extra.',
        fields: [
          { key: 'type', label: 'Platform', value: 'whatsapp-channel', options: ALL_DEST_TYPES, required: true },
          { key: 'name', label: 'Nama Tujuan', value: '', placeholder: 'Contoh: Saluran Berita Utama', required: true },
          { key: 'target', label: 'JID / Chat ID / Webhook URL', value: '', placeholder: '120363...@newsletter atau https://...', required: true },
          { key: 'extra', label: 'Bot Token / Secret (Opsional)', value: '', placeholder: 'Wajib untuk Telegram' },
          { key: 'waAccountId', label: 'WA Account', value: waIds[0], options: waIds },
          { key: 'wm', label: 'Watermark Mode', value: 'inherit', options: ['inherit', 'off'] },
        ],
        onSubmit: async (vals) => {
          const type = vals.type as DestinationType;
          const config = buildDestConfig(type, vals.target.trim(), vals.extra.trim(), vals.name.trim());
          const { destination } = await actions.client.createDestination({
            type,
            name: vals.name.trim(),
            config,
            waAccountId: vals.waAccountId,
            watermarkMode: vals.wm as DestinationWatermarkMode,
          });
          actions.notify(`Destination "${destination.name}" ditambahkan.`, 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (key.name === 'c') {
      actions.notify(`Memindai WA Channels (${activeWaId})...`, 'warn');
      const { channels } = await actions.client.listWaAccountChannels(activeWaId);
      actions.openPicker({
        title: `WA CHANNELS (${activeWaId})`,
        subtitle: 'Pilih channel untuk langsung ditambahkan sebagai Destination.',
        items: channels.map((ch) => ({
          id: ch.id,
          label: ch.name,
          detail: `${ch.role ?? 'ADMIN'} · ${ch.id}`,
        })),
        onSelect: async (item) => {
          await actions.client.createDestination({
            type: 'whatsapp-channel',
            name: item.label,
            config: { channelJid: item.id, channelName: item.label },
            waAccountId: activeWaId,
          });
          actions.notify(`WA Channel "${item.label}" ditambahkan.`, 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (key.name === 'g') {
      actions.notify(`Memindai WA Groups (${activeWaId})...`, 'warn');
      const { groups } = await actions.client.listWaAccountGroups(activeWaId);
      actions.openPicker({
        title: `WA GROUPS (${activeWaId})`,
        subtitle: 'Pilih grup untuk langsung ditambahkan sebagai Destination.',
        items: groups.map((g) => ({
          id: g.id,
          label: g.name,
          detail: `${g.participantsCount ?? '?'} anggota · ${g.id}`,
        })),
        onSelect: async (item) => {
          await actions.client.createDestination({
            type: 'whatsapp-group',
            name: item.label,
            config: { groupJid: item.id, groupName: item.label },
            waAccountId: activeWaId,
          });
          actions.notify(`WA Group "${item.label}" ditambahkan.`, 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (!row) return false;

    if (row.kind === 'dest') {
      const d = row.dest;
      if (key.name === 't') {
        actions.notify(`Mengirim pesan tes ke ${d.name}...`, 'warn');
        const res = await actions.client.testDestination(d.id);
        actions.notify(`Tes kirim berhasil (${res.externalMessageId}).`, 'live');
        return true;
      }
      if (key.name === 'M') {
        const order: DestinationWatermarkMode[] = ['inherit', 'off', 'custom'];
        const next = order[(order.indexOf(d.watermarkMode) + 1) % order.length];
        await actions.client.updateDestination(d.id, { watermarkMode: next });
        actions.notify(`Watermark "${d.name}" -> ${next}.`, 'live');
        await actions.refreshAll(true);
        return true;
      }
      if (key.name === ' ') {
        await actions.client.updateDestination(d.id, { enabled: !d.enabled });
        actions.notify(`Destination "${d.name}" ${d.enabled ? 'dijeda' : 'diaktifkan'}.`, 'live');
        await actions.refreshAll(true);
        return true;
      }
      if (key.name === 'd') {
        actions.openConfirm({
          title: 'HAPUS DESTINATION',
          message: `Hapus destination "${d.name}" beserta route terkait?`,
          danger: true,
          onConfirm: async () => {
            await actions.client.deleteDestination(d.id);
            actions.notify(`Destination "${d.name}" dihapus.`, 'live');
            await actions.refreshAll(true);
          },
        });
        return true;
      }
    } else {
      const acc = row.account;
      if (key.name === 'x') {
        await actions.client.disconnectWaAccount(acc.id, false);
        actions.notify(`Sesi WA "${acc.label}" diputus.`, 'warn');
        await actions.refreshAll(true);
        return true;
      }
      if (key.name === 'd') {
        if (acc.id === 'primary') {
          actions.notify('Akun WhatsApp primary tidak bisa dihapus.', 'warn');
          return true;
        }
        actions.openConfirm({
          title: 'HAPUS AKUN WHATSAPP',
          message: `Hapus akun WhatsApp "${acc.label}" (${acc.id})?`,
          danger: true,
          onConfirm: async () => {
            await actions.client.deleteWaAccount(acc.id);
            actions.notify(`Akun WA "${acc.label}" dihapus.`, 'live');
            await actions.refreshAll(true);
          },
        });
        return true;
      }
    }

    return false;
  },
};
