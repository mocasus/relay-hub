import { THEME } from '../core/theme.js';
import {
  buildSparkline,
  drawHorizontalBar,
  maskSensitive,
  truncateWidth,
} from '../core/widgets.js';
import type { ViewDefinition } from '../state.js';

export const analyticsView: ViewDefinition = {
  title: 'ANALYTICS · 7 HARI',
  footerHints: '[r] Refresh Analitik',

  getItemCount: () => 0,

  renderList(buf, rect, state) {
    const data = state.analytics;
    if (!data) {
      buf.writeText(rect.x, rect.y, 'Memuat data analitik 7 hari...', { fg: THEME.fgMuted }, rect.w);
      return;
    }

    let y = rect.y;
    const s = data.summary;

    buf.writeText(rect.x, y, 'RINGKASAN PENGIRIMAN', { fg: THEME.fgSecondary, bold: true }, rect.w);
    y += 1;
    const colW = Math.max(10, Math.floor(rect.w / 4));
    const stats: Array<[string, string, string]> = [
      ['DELIVERED', String(s.totalDelivered), THEME.signalLive],
      ['FAILED', String(s.totalFailed), s.totalFailed > 0 ? THEME.signalErr : THEME.fgSecondary],
      ['SUCCESS', `${s.successRate}%`, s.successRate >= 85 ? THEME.signalLive : THEME.signalWarn],
      ['AVG/HARI', String(s.avgPerDay), THEME.fgPrimary],
    ];
    stats.forEach(([label, val, fg], idx) => {
      const mx = rect.x + idx * colW;
      buf.writeText(mx, y, label, { fg: THEME.fgMuted }, colW - 1);
      buf.writeText(mx, y + 1, val, { fg, bold: true }, colW - 1);
    });
    y += 3;

    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;
    const spark = buildSparkline(data.daily.map((d) => d.delivered));
    buf.writeText(rect.x, y, `TREN HARIAN  ${spark}`, { fg: THEME.signalLive, bold: true }, rect.w);
    y += 2;

    const maxVal = Math.max(1, ...data.daily.map((d) => d.delivered + d.failed));
    const barW = Math.max(8, rect.w - 24);
    for (const day of data.daily) {
      if (y >= rect.y + rect.h - 1) break;
      buf.writeText(rect.x, y, day.label.padEnd(8), { fg: THEME.fgSecondary }, 8);
      drawHorizontalBar(buf, rect.x + 9, y, barW, day.delivered, maxVal, THEME.signalLive);
      const countText = `${String(day.delivered).padStart(4)} ok  ${String(day.failed).padStart(2)} err`;
      buf.writeText(
        rect.x + 10 + barW,
        y,
        countText,
        { fg: day.failed > 0 ? THEME.signalWarn : THEME.fgMuted },
        14
      );
      y += 1;
    }
  },

  renderInspector(buf, rect, state) {
    const data = state.analytics;
    if (!data) return;

    let y = rect.y;
    buf.writeText(rect.x, y, 'TOP SOURCES', { fg: THEME.fgPrimary, bold: true }, rect.w);
    y += 1;
    buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
    y += 1;

    if (data.topSources.length === 0) {
      buf.writeText(rect.x, y, 'Belum ada data pengiriman sumber.', { fg: THEME.fgMuted }, rect.w);
      y += 2;
    } else {
      const maxS = Math.max(1, ...data.topSources.map((x) => x.count));
      const barW = Math.max(8, Math.floor(rect.w * 0.35));
      const nameW = Math.max(10, rect.w - barW - 9);
      for (const src of data.topSources.slice(0, 6)) {
        if (y >= rect.y + Math.floor(rect.h / 2)) break;
        buf.writeText(
          rect.x,
          y,
          truncateWidth(maskSensitive(src.name, state.privacyMode), nameW),
          { fg: THEME.fgPrimary },
          nameW
        );
        drawHorizontalBar(buf, rect.x + nameW + 1, y, barW, src.count, maxS, THEME.signalLive);
        buf.writeText(rect.x + rect.w - 6, y, String(src.count).padStart(6), { fg: THEME.fgSecondary }, 6);
        y += 1;
      }
      y += 1;
    }

    if (y + 3 < rect.y + rect.h) {
      buf.writeText(rect.x, y, 'TOP DESTINATIONS', { fg: THEME.fgPrimary, bold: true }, rect.w);
      y += 1;
      buf.drawHLine(rect.x, y, rect.w, { fg: THEME.borderDim });
      y += 1;

      if (data.topDestinations.length === 0) {
        buf.writeText(rect.x, y, 'Belum ada data pengiriman tujuan.', { fg: THEME.fgMuted }, rect.w);
      } else {
        const maxD = Math.max(1, ...data.topDestinations.map((x) => x.count));
        const barW = Math.max(8, Math.floor(rect.w * 0.35));
        const nameW = Math.max(10, rect.w - barW - 9);
        for (const dst of data.topDestinations.slice(0, 6)) {
          if (y >= rect.y + rect.h - 1) break;
          buf.writeText(
            rect.x,
            y,
            truncateWidth(maskSensitive(dst.name, state.privacyMode), nameW),
            { fg: THEME.fgPrimary },
            nameW
          );
          drawHorizontalBar(buf, rect.x + nameW + 1, y, barW, dst.count, maxD, THEME.fgPrimary);
          buf.writeText(rect.x + rect.w - 6, y, String(dst.count).padStart(6), { fg: THEME.fgSecondary }, 6);
          y += 1;
        }
      }
    }
  },

  handleKey() {
    return false;
  },
};
