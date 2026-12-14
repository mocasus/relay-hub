import type { SourceConfig, SourceType } from '../../../shared/types.js';
import { formatRelativeTime } from '../../format.js';
import { THEME } from '../core/theme.js';
import {
  drawActionBar,
  drawKeyValueBlock,
  drawScrollbar,
  formatPlatformTag,
  maskSensitive,
  statusColor,
  truncateWidth,
  wrapLines,
} from '../core/widgets.js';
import type { TuiState, ViewDefinition } from '../state.js';

const ALL_SOURCE_TYPES: SourceType[] = [
  'x',
  'youtube',
  'telegram-public',
  'bluesky',
  'instagram',
  'tiktok',
  'threads',
  'github-releases',
  'rss',
  'webhook',
];

function getFilteredSources(state: TuiState) {
  const q = state.filterQuery.trim().toLowerCase();
  if (!q) return state.sources;
  return state.sources.filter(
    (s) => s.name.toLowerCase().includes(q) || s.type.toLowerCase().includes(q)
  );
}

function buildConfigForType(type: SourceType, target: string, extra: string): SourceConfig {
  switch (type) {
    case 'x':
      return { username: target };
    case 'rss':
      return { feedUrl: target };
    case 'youtube':
      return { channelInput: target };
    case 'telegram-public':
      return { channelUsername: target };
    case 'bluesky':
      return { handle: target };
    case 'instagram':
      return {
        username: target,
        ...(extra.startsWith('http') ? { bridgeUrl: extra } : extra ? { sessionId: extra } : {}),
      };
    case 'tiktok':
    case 'threads':
      return { username: target, ...(extra ? { bridgeUrl: extra } : {}) };
    case 'github-releases':
      return { repo: target, includePrereleases: extra.toLowerCase() === 'true' };
    case 'webhook':
      return { defaultAuthor: target || undefined };
  }
}

export const sourcesView: ViewDefinition = {
  title: 'SOURCES',
  footerHints: '[n] Tambah  [b] Bulk X  [c] Katalog  [s] Sync  [p] Pratinjau  [Space] Toggle  [d] Hapus',

  getItemCount: (state) =>
    state.sourcePreview ? state.sourcePreview.posts.length : getFilteredSources(state).length,

  renderList(buf, rect, state, hitRegions) {
    if (state.sourcePreview) {
      const pv = state.sourcePreview;
      let y = rect.y;
      buf.writeText(
        rect.x,
        y,
        `PRATINJAU · ${maskSensitive(pv.sourceName, state.privacyMode)} (${pv.posts.length})`,
        { fg: THEME.signalLive, bold: true },
        rect.w
      );
      y += 1;
      buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
      y += 1;

      if (pv.posts.length === 0) {
        buf.writeText(rect.x, y, 'Tidak ada postingan terbaca.', { fg: THEME.fgMuted }, rect.w);
        return;
      }

      const maxRows = Math.max(1, rect.y + rect.h - y - 1);
      const sel = Math.max(0, Math.min(pv.selectedIndex, pv.posts.length - 1));
      const start = Math.max(0, sel - Math.floor(maxRows / 2));

      for (let i = 0; i < maxRows; i += 1) {
        const idx = start + i;
        const post = pv.posts[idx];
        if (!post) break;
        const rowY = y + i;
        const isSel = idx === sel;
        const bg = isSel ? THEME.bgSelected : THEME.bgCanvas;
        if (isSel) buf.fillRect(rect.x - 1, rowY, rect.w + 2, 1, { bg });

        const tag = post.alreadyPosted ? 'POSTED' : 'BARU  ';
        const tagFg = post.alreadyPosted ? THEME.fgMuted : THEME.signalLive;
        buf.writeText(rect.x, rowY, isSel ? '▸ ' : '  ', { fg: THEME.signalLive, bg }, 2);
        buf.writeText(rect.x + 2, rowY, tag, { fg: tagFg, bg, bold: isSel }, 7);
        buf.writeText(
          rect.x + 10,
          rowY,
          truncateWidth(post.text || '(media)', Math.max(1, rect.w - 11)),
          { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg },
          Math.max(1, rect.w - 11)
        );
        hitRegions.push({
          rect: { x: rect.x, y: rowY, w: rect.w, h: 1 },
          kind: 'listRow',
          rowIndex: idx,
        });
      }

      buf.writeText(rect.x, rect.y + rect.h - 1, '[Enter] Terbitkan  [e] Edit $EDITOR  [Esc] Kembali', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    const items = getFilteredSources(state);
    let y = rect.y;
    const hdrNameW = Math.max(6, rect.w - 18);
    buf.writeText(
      rect.x,
      y,
      `  ST PLAT  ${'SUMBER'.padEnd(hdrNameW)} ${'INT'.padStart(5)}`,
      { fg: THEME.fgMuted },
      rect.w
    );
    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;

    if (items.length === 0) {
      buf.writeText(rect.x, y, 'Belum ada source. Tekan [n] untuk menambah atau [b] Bulk X.', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    const maxRows = Math.max(1, rect.y + rect.h - y);
    const sel = Math.max(0, Math.min(state.selectedIndex.sources ?? 0, items.length - 1));
    const start = Math.max(0, sel - Math.floor(maxRows / 2));

    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const src = items[idx];
      if (!src) break;
      const rowY = y + i;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgCanvas;
      if (isSel) buf.fillRect(rect.x, rowY, rect.w - 1, 1, { bg });

      const statusFg = src.lastError ? THEME.signalErr : src.enabled ? THEME.signalLive : THEME.fgMuted;
      const tag = formatPlatformTag(src.type).padEnd(5);
      buf.writeText(rect.x, rowY, isSel ? '▎ ' : '  ', { fg: THEME.signalLive, bg, bold: isSel }, 2);
      buf.writeText(rect.x + 2, rowY, src.enabled ? '● ' : '○ ', { fg: statusFg, bg }, 2);
      buf.writeText(rect.x + 4, rowY, `${tag} `, { fg: THEME.fgMuted, bg }, 6);
      const nameW = Math.max(6, rect.w - 18);
      buf.writeText(
        rect.x + 10,
        rowY,
        truncateWidth(maskSensitive(src.name, state.privacyMode), nameW),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
        nameW
      );
      buf.writeText(rect.x + rect.w - 7, rowY, `${src.pollIntervalSec}d`.padStart(6), { fg: THEME.fgMuted, bg }, 6);

      hitRegions.push({
        rect: { x: rect.x, y: rowY, w: rect.w, h: 1 },
        kind: 'listRow',
        rowIndex: idx,
      });
    }
    drawScrollbar(buf, rect.x + rect.w - 1, y, maxRows, items.length, start, maxRows);
  },

  renderInspector(buf, rect, state) {
    let y = rect.y;

    if (state.sourcePreview) {
      const pv = state.sourcePreview;
      const post = pv.posts[Math.max(0, Math.min(pv.selectedIndex, Math.max(0, pv.posts.length - 1)))];
      if (!post) return;

      buf.writeText(rect.x, y, 'PRATINJAU POSTINGAN', { fg: THEME.fgPrimary, bold: true }, rect.w);
      y += 2;
      y = drawKeyValueBlock(buf, rect.x, y, rect.w, [
        { label: 'Author', value: maskSensitive(`@${post.authorHandle} (${post.authorName})`, state.privacyMode) },
        {
          label: 'Status',
          value: post.alreadyPosted ? `Sudah dipost (${post.deliveryStatus ?? 'OK'})` : 'Belum dipost',
          valueStyle: { fg: post.alreadyPosted ? THEME.fgMuted : THEME.signalLive, bold: true },
        },
        { label: 'Media', value: post.media.length > 0 ? `${post.media.length} lampiran (${post.media.map((m) => m.type).join(', ')})` : 'Teks saja' },
        { label: 'URL', value: maskSensitive(post.url, state.privacyMode) },
      ]);
      y += 1;
      buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
      y += 1;
      const lines = wrapLines(post.text || '(tanpa teks)', rect.w);
      const maxLines = Math.max(1, rect.y + rect.h - y - 2);
      for (let i = 0; i < maxLines; i += 1) {
        if (lines[i] === undefined) break;
        buf.writeText(rect.x, y + i, lines[i], { fg: THEME.fgPrimary }, rect.w);
      }
      buf.writeText(rect.x, rect.y + rect.h - 1, '[Enter] Terbitkan Sekarang  [e] Edit & Terbitkan  [Esc] Tutup Pratinjau', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    const items = getFilteredSources(state);
    const src = items[Math.max(0, Math.min(state.selectedIndex.sources ?? 0, Math.max(0, items.length - 1)))];
    if (!src) {
      buf.writeText(rect.x, y, 'Pilih sumber untuk melihat detail konfigurasi.', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    buf.writeText(
      rect.x,
      y,
      truncateWidth(maskSensitive(src.name, state.privacyMode), rect.w),
      { fg: THEME.fgPrimary, bold: true },
      rect.w
    );
    y += 2;

    const cfgDisplay = Object.entries(src.config ?? {})
      .map(([k, v]) => `${k}=${maskSensitive(String(v ?? ''), state.privacyMode)}`)
      .join(' · ');

    y = drawKeyValueBlock(buf, rect.x, y, rect.w, [
      { label: 'ID', value: src.id },
      { label: 'Platform', value: src.type },
      {
        label: 'Status',
        value: src.enabled ? '● AKTIF' : '○ JEDA',
        valueStyle: { fg: statusColor(src.enabled ? 'AKTIF' : 'JEDA'), bold: true },
      },
      { label: 'Interval', value: `${src.pollIntervalSec} detik` },
      { label: 'Last Sync', value: formatRelativeTime(src.lastPolledAt) },
      { label: 'Seeded', value: src.seeded ? 'Ya' : 'Belum' },
      { label: 'Config', value: cfgDisplay || '-' },
    ]);

    if (src.lastError) {
      y += 1;
      buf.writeText(rect.x, y, 'Error Terakhir:', { fg: THEME.signalErr, bold: true }, rect.w);
      y += 1;
      for (const ln of wrapLines(src.lastError, rect.w).slice(0, 4)) {
        if (y >= rect.y + rect.h - 2) break;
        buf.writeText(rect.x, y, ln, { fg: THEME.signalErr }, rect.w);
        y += 1;
      }
    }

    buf.drawHLine(rect.x, rect.y + rect.h - 2, rect.w, { fg: THEME.borderDim });
    drawActionBar(
      buf,
      rect.x,
      rect.y + rect.h - 1,
      rect.w,
      [
        ['s', 'Sync'],
        ['p', 'Prev'],
        ['n', 'Baru'],
        ['b', 'Bulk'],
        ['c', 'Katalog'],
        ['Spc', 'On/Off'],
        ['d', 'Del'],
      ],
      { bg: THEME.bgSurface, keyFg: THEME.signalLive }
    );
  },

  async handleKey(key, state, actions) {
    // Preview sub-mode navigation
    if (state.sourcePreview) {
      const pv = state.sourcePreview;
      if (key.name === 'escape' || key.name === 'p') {
        state.sourcePreview = null;
        return true;
      }
      if (key.name === 'j' || key.name === 'down') {
        pv.selectedIndex = Math.min(Math.max(0, pv.posts.length - 1), pv.selectedIndex + 1);
        return true;
      }
      if (key.name === 'k' || key.name === 'up') {
        pv.selectedIndex = Math.max(0, pv.selectedIndex - 1);
        return true;
      }
      const post = pv.posts[pv.selectedIndex];
      if (!post) return true;

      if (key.name === 'enter') {
        const res = await actions.client.publishPreviewPost(pv.sourceId, { post });
        actions.notify(`Postingan masuk antrean (${res.enqueuedCount} job, status ${res.status}).`, 'live');
        await actions.refreshAll(true);
        return true;
      }
      if (key.name === 'e') {
        const edited = await actions.editInExternalEditor(post.text, '.txt');
        if (edited.error) {
          actions.notify(edited.error, 'err');
          return true;
        }
        if (!edited.cancelled) {
          const res = await actions.client.publishPreviewPost(pv.sourceId, {
            post,
            customText: edited.text,
          });
          actions.notify(`Postingan teredit masuk antrean (${res.enqueuedCount} job).`, 'live');
          await actions.refreshAll(true);
        }
        return true;
      }
      return true;
    }

    if (key.name === 'n') {
      actions.openForm({
        title: 'TAMBAH SUMBER BARU',
        subtitle: 'Gunakan ←/→ pada Platform untuk memilih dari 10 platform sumber.',
        fields: [
          { key: 'type', label: 'Platform', value: 'x', options: ALL_SOURCE_TYPES, required: true },
          { key: 'target', label: 'Username / Handle / Repo / URL (opsional utk webhook)', value: '', placeholder: '@akun atau https://...' },
          { key: 'name', label: 'Label (Opsional)', value: '', placeholder: 'Otomatis dari nama akun' },
          { key: 'interval', label: 'Interval Cek (detik)', value: '90', options: ['60', '90', '180', '300', '900'] },
          { key: 'extra', label: 'Bridge URL / Session / Prerelease (Opsional)', value: '', placeholder: 'Opsional untuk IG/TikTok/Threads/GitHub' },
        ],
        onSubmit: async (vals) => {
          const type = vals.type as SourceType;
          const target = vals.target.trim();
          if (type !== 'webhook' && !target) {
            throw new Error('Username / Handle / Repo / URL wajib diisi untuk platform ini.');
          }
          const config = buildConfigForType(type, target, vals.extra.trim());
          const res = await actions.client.createSource({
            type,
            name: vals.name.trim() || undefined,
            config,
            pollIntervalSec: Number(vals.interval) || 90,
          });
          actions.notify(`Sumber "${res.source.name}" ditambahkan.`, 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    if (key.name === 'b') {
      const template = '# Masukkan 1 username/URL akun X per baris\n# @akun1\n# @akun2\n';
      const edited = await actions.editInExternalEditor(template, '.txt');
      if (edited.error) {
        actions.notify(edited.error, 'err');
        return true;
      }
      if (edited.cancelled) return true;
      const usernames = edited.text
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('#'));
      if (usernames.length === 0) {
        actions.notify('Tidak ada username X yang diisi.', 'warn');
        return true;
      }
      const res = await actions.client.bulkCreateSources({ usernames });
      actions.notify(
        `Bulk import X: ${res.created.length} dibuat, ${res.skipped.length} dilewati.`,
        'live'
      );
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'c') {
      actions.openCatalogSearch();
      return true;
    }

    const items = getFilteredSources(state);
    const src = items[state.selectedIndex.sources ?? 0];
    if (!src) return false;

    if (key.name === 's') {
      actions.notify(`Menyinkronkan ${src.name}...`, 'warn');
      const { result } = await actions.client.syncSource(src.id, false);
      actions.notify(
        `${src.name}: ${result.fetchedCount} dicek, ${result.newItemsCount} baru, ${result.enqueuedCount} masuk antrean.`,
        'live'
      );
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'p') {
      actions.notify(`Memuat pratinjau ${src.name}...`, 'warn');
      const res = await actions.client.testSource(src.id);
      state.sourcePreview = {
        sourceId: src.id,
        sourceName: src.name,
        posts: res.posts,
        selectedIndex: 0,
      };
      actions.notify(`Membaca ${res.posts.length} post terbaru dari ${src.name}.`, 'live');
      return true;
    }

    if (key.name === ' ') {
      await actions.client.updateSource(src.id, { enabled: !src.enabled });
      actions.notify(`Source "${src.name}" ${src.enabled ? 'dijeda' : 'diaktifkan'}.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'd') {
      actions.openConfirm({
        title: 'HAPUS SOURCE',
        message: `Hapus source "${src.name}" beserta semua route terkait?`,
        danger: true,
        onConfirm: async () => {
          await actions.client.deleteSource(src.id);
          actions.notify(`Source "${src.name}" dihapus.`, 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    return false;
  },
};
