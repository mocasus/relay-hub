import { z } from 'zod';
import type { RouteFilters } from '../../../shared/types.js';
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

const routeEditorSchema = z.object({
  template: z.string().min(1).max(4000).optional(),
  autoPublish: z.boolean().optional(),
  filters: z
    .object({
      skipReplies: z.boolean().optional(),
      skipReposts: z.boolean().optional(),
      skipQuotes: z.boolean().optional(),
      combineThreads: z.boolean().optional(),
      deduplicate: z.boolean().optional(),
      stripRtPrefix: z.boolean().optional(),
      mediaOnly: z.boolean().optional(),
      mediaTypes: z.enum(['all', 'image', 'video']).optional(),
      includeKeywords: z.array(z.string()).optional(),
      excludeKeywords: z.array(z.string()).optional(),
      regexInclude: z.string().optional(),
      regexExclude: z.string().optional(),
      minTextLength: z.number().int().min(0).optional(),
      maxTextLength: z.number().int().min(0).optional(),
      stripUrls: z.boolean().optional(),
      stripHashtags: z.boolean().optional(),
      hashtagMode: z.enum(['keep', 'remove', 'unhash']).optional(),
      hashtagAllowlist: z.array(z.string()).optional(),
      replaceRules: z.array(z.object({ find: z.string(), replace: z.string() })).optional(),
      quietHoursStart: z.string().optional(),
      quietHoursEnd: z.string().optional(),
    })
    .optional(),
});

export function parseRouteEditorPayload(raw: string): {
  template?: string;
  autoPublish?: boolean;
  filters?: Partial<RouteFilters>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`JSON tidak valid: ${err instanceof Error ? err.message : String(err)}`);
  }
  const checked = routeEditorSchema.safeParse(parsed);
  if (!checked.success) {
    const detail = checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Skema route tidak valid: ${detail}`);
  }
  return checked.data;
}

function getFilteredRoutes(state: TuiState) {
  const q = state.filterQuery.trim().toLowerCase();
  if (!q) return state.routes;
  const srcMap = new Map(state.sources.map((s) => [s.id, s.name.toLowerCase()]));
  const dstMap = new Map(state.destinations.map((d) => [d.id, d.name.toLowerCase()]));
  return state.routes.filter((r) => {
    const sn = srcMap.get(r.sourceId) ?? r.sourceId;
    const dn = dstMap.get(r.destinationId) ?? r.destinationId;
    return sn.includes(q) || dn.includes(q) || r.template.toLowerCase().includes(q);
  });
}

export const routesView: ViewDefinition = {
  title: 'ROUTES',
  footerHints: '[n] Tambah/Batch  [e] Edit Filter ($EDITOR)  [a] Auto/Draft  [Space] Toggle  [d] Hapus',

  getItemCount: (state) => getFilteredRoutes(state).length,

  renderList(buf, rect, state, hitRegions) {
    const items = getFilteredRoutes(state);
    const srcMap = new Map(state.sources.map((s) => [s.id, s.name]));
    const dstMap = new Map(state.destinations.map((d) => [d.id, d.name]));

    let y = rect.y;
    buf.writeText(rect.x, y, `RUTE FAN-OUT (${items.length})`, { fg: THEME.fgSecondary, bold: true }, rect.w);
    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;

    if (items.length === 0) {
      buf.writeText(rect.x, y, 'Belum ada rute. Tekan [n] untuk membuat rute tunggal atau batch.', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    const maxRows = Math.max(1, rect.y + rect.h - y);
    const sel = Math.max(0, Math.min(state.selectedIndex.routes ?? 0, items.length - 1));
    const start = Math.max(0, sel - Math.floor(maxRows / 2));

    for (let i = 0; i < maxRows; i += 1) {
      const idx = start + i;
      const r = items[idx];
      if (!r) break;
      const rowY = y + i;
      const isSel = idx === sel;
      const bg = isSel ? THEME.bgSelected : THEME.bgCanvas;
      if (isSel) buf.fillRect(rect.x, rowY, rect.w - 1, 1, { bg });

      const sn = maskSensitive(srcMap.get(r.sourceId) ?? r.sourceId.slice(0, 8), state.privacyMode);
      const dn = maskSensitive(dstMap.get(r.destinationId) ?? r.destinationId.slice(0, 8), state.privacyMode);
      const modeTag = r.autoPublish ? 'AUTO ' : 'DRAFT';
      const modeFg = r.autoPublish ? THEME.signalLive : THEME.signalWarn;

      buf.writeText(rect.x, rowY, isSel ? '▎ ' : '  ', { fg: THEME.signalLive, bg, bold: isSel }, 2);
      buf.writeText(rect.x + 2, rowY, r.enabled ? '● ' : '○ ', { fg: r.enabled ? THEME.signalLive : THEME.fgMuted, bg }, 2);
      const midW = Math.max(8, rect.w - 12);
      buf.writeText(
        rect.x + 4,
        rowY,
        truncateWidth(`${sn} -> ${dn}`, midW),
        { fg: isSel ? THEME.fgPrimary : THEME.fgSecondary, bg, bold: isSel },
        midW
      );
      buf.writeText(rect.x + rect.w - 7, rowY, modeTag.padStart(6), { fg: modeFg, bg }, 6);

      hitRegions.push({
        rect: { x: rect.x, y: rowY, w: rect.w, h: 1 },
        kind: 'listRow',
        rowIndex: idx,
      });
    }
    drawScrollbar(buf, rect.x + rect.w - 1, y, maxRows, items.length, start, maxRows);
  },

  renderInspector(buf, rect, state) {
    const items = getFilteredRoutes(state);
    const r = items[Math.max(0, Math.min(state.selectedIndex.routes ?? 0, Math.max(0, items.length - 1)))];
    let y = rect.y;

    if (!r) {
      buf.writeText(rect.x, y, 'Pilih rute untuk melihat template dan filter aktif.', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    const srcName = state.sources.find((s) => s.id === r.sourceId)?.name ?? r.sourceId;
    const dstName = state.destinations.find((d) => d.id === r.destinationId)?.name ?? r.destinationId;
    const f = r.filters;

    buf.writeText(rect.x, y, `ROUTE · ${r.id.slice(0, 12)}`, { fg: THEME.fgPrimary, bold: true }, rect.w);
    y += 2;

    const flags: string[] = [];
    if (f.skipReplies) flags.push('skipReplies');
    if (f.skipReposts) flags.push('skipReposts');
    if (f.skipQuotes) flags.push('skipQuotes');
    if (f.combineThreads) flags.push('combineThreads');
    if (f.mediaOnly) flags.push(`mediaOnly(${f.mediaTypes ?? 'all'})`);
    if (f.stripUrls) flags.push('stripUrls');
    { const htMode = f.hashtagMode ?? (f.stripHashtags ? 'remove' : 'keep'); if (htMode !== 'keep') flags.push(`hashtag:${htMode}`); }
    if ((f.hashtagAllowlist?.length ?? 0) > 0) flags.push(`tag-allow:${f.hashtagAllowlist!.length}`);
    if (f.stripRtPrefix) flags.push('stripRtPrefix');

    y = drawKeyValueBlock(buf, rect.x, y, rect.w, [
      { label: 'Source', value: maskSensitive(srcName, state.privacyMode) },
      { label: 'Destination', value: maskSensitive(dstName, state.privacyMode) },
      {
        label: 'Status',
        value: `${r.enabled ? '● AKTIF' : '○ JEDA'} · ${r.autoPublish ? 'AUTO-PUBLISH' : 'DRAFT KURASI'}`,
        valueStyle: { fg: statusColor(r.enabled ? (r.autoPublish ? 'AKTIF' : 'DRAFT') : 'JEDA'), bold: true },
      },
      { label: 'Filters', value: flags.join(', ') || 'default' },
      { label: 'Keywords +', value: f.includeKeywords?.join(', ') || '-' },
      { label: 'Keywords -', value: f.excludeKeywords?.join(', ') || '-' },
      { label: 'Quiet Hours', value: f.quietHoursStart && f.quietHoursEnd ? `${f.quietHoursStart} -> ${f.quietHoursEnd}` : '-' },
      { label: 'Replace', value: f.replaceRules?.length ? `${f.replaceRules.length} aturan` : '-' },
    ]);

    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;
    buf.writeText(rect.x, y, 'Template:', { fg: THEME.fgSecondary, bold: true }, rect.w);
    y += 1;
    for (const ln of wrapLines(r.template, rect.w).slice(0, Math.max(1, rect.y + rect.h - y - 2))) {
      buf.writeText(rect.x, y, ln, { fg: THEME.fgPrimary }, rect.w);
      y += 1;
    }

    buf.drawHLine(rect.x, rect.y + rect.h - 2, rect.w, { fg: THEME.borderDim });
    drawActionBar(
      buf,
      rect.x,
      rect.y + rect.h - 1,
      rect.w,
      [
        ['e', 'Filter'],
        ['a', 'Auto/Draft'],
        ['Spc', 'On/Off'],
        ['d', 'Del'],
      ],
      { bg: THEME.bgSurface, keyFg: THEME.signalLive }
    );
  },

  async handleKey(key, state, actions) {
    if (key.name === 'n') {
      const defaultSrc = state.sources[0]?.id ?? '';
      const defaultDst = state.destinations[0]?.id ?? '';
      actions.openForm({
        title: 'TAMBAH ROUTE (TUNGGAL / BATCH)',
        subtitle: 'Pisahkan beberapa ID dengan koma untuk membuat batch fan-out sekaligus.',
        fields: [
          { key: 'sources', label: 'Source ID(s) (koma)', value: defaultSrc, required: true },
          { key: 'dests', label: 'Destination ID(s) (koma)', value: defaultDst, required: true },
          { key: 'mode', label: 'Mode Terbit', value: 'auto', options: ['auto', 'draft'], required: true },
          { key: 'template', label: 'Template Pesan', value: '{{text}}\n\n{{url}}' },
        ],
        onSubmit: async (vals) => {
          const sourceIds = vals.sources.split(',').map((s) => s.trim()).filter(Boolean);
          const destinationIds = vals.dests.split(',').map((s) => s.trim()).filter(Boolean);
          if (sourceIds.length === 1 && destinationIds.length === 1) {
            await actions.client.createRoute({
              sourceId: sourceIds[0],
              destinationId: destinationIds[0],
              autoPublish: vals.mode === 'auto',
              template: vals.template,
            });
            actions.notify('Route baru dibuat.', 'live');
          } else {
            const res = await actions.client.batchCreateRoutes({
              sourceIds,
              destinationIds,
              autoPublish: vals.mode === 'auto',
              template: vals.template,
            });
            actions.notify(`Batch route: ${res.created.length} dibuat, ${res.skippedExisting} dilewati.`, 'live');
          }
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    const items = getFilteredRoutes(state);
    const r = items[state.selectedIndex.routes ?? 0];
    if (!r) return false;

    if (key.name === 'e') {
      const initial = JSON.stringify(
        {
          template: r.template,
          autoPublish: r.autoPublish,
          filters: r.filters,
        },
        null,
        2
      );
      const edited = await actions.editInExternalEditor(initial, '.json');
      if (edited.error) {
        actions.notify(edited.error, 'err');
        return true;
      }
      if (!edited.cancelled && edited.changed) {
        try {
          const patch = parseRouteEditorPayload(edited.text);
          await actions.client.updateRoute(r.id, patch);
          actions.notify(`Template & filter route ${r.id.slice(0, 8)} diperbarui.`, 'live');
          await actions.refreshAll(true);
        } catch (err) {
          actions.notify(err instanceof Error ? err.message : String(err), 'err');
        }
      }
      return true;
    }

    if (key.name === 'a') {
      await actions.client.updateRoute(r.id, { autoPublish: !r.autoPublish });
      actions.notify(`Route diubah ke ${!r.autoPublish ? 'AUTO-PUBLISH' : 'DRAFT KURASI'}.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === ' ') {
      await actions.client.updateRoute(r.id, { enabled: !r.enabled });
      actions.notify(`Route ${r.enabled ? 'dijeda' : 'diaktifkan'}.`, 'live');
      await actions.refreshAll(true);
      return true;
    }

    if (key.name === 'd') {
      actions.openConfirm({
        title: 'HAPUS ROUTE',
        message: `Hapus route ${r.id.slice(0, 10)}?`,
        danger: true,
        onConfirm: async () => {
          await actions.client.deleteRoute(r.id);
          actions.notify('Route dihapus.', 'live');
          await actions.refreshAll(true);
        },
      });
      return true;
    }

    return false;
  },
};
