import QRCode from 'qrcode';
import type { HubEvent } from '../../server/engine/events.js';
import type { RelayMode } from '../../shared/types.js';
import { saveCliPrefs } from '../config.js';
import type { RuntimeHandle } from '../runtime.js';
import { CellBuffer } from './core/buffer.js';
import { openExternalEditor } from './core/editor.js';
import { parseInputChunk, type InputEvent } from './core/input.js';
import { AnsiRenderer } from './core/renderer.js';
import { TerminalSession } from './core/terminal.js';
import { THEME } from './core/theme.js';
import { drawActionBar, maskSensitive, statusColor, truncateWidth } from './core/widgets.js';
import { handleOverlayKey, handleOverlayPaste, renderOverlay } from './overlays.js';
import {
  createInitialState,
  TUI_TABS,
  type HitRegion,
  type LiveEventEntry,
  type OverlayState,
  type Rect,
  type StreamFilter,
  type TuiActions,
  type TuiState,
  type TuiTabKey,
  type ViewDefinition,
} from './state.js';

const STREAM_FILTERS: readonly StreamFilter[] = ['ALL', 'DELIVERY', 'ERROR', 'WA'];

export function filterLiveEvents(events: LiveEventEntry[], filter: StreamFilter): LiveEventEntry[] {
  if (filter === 'ALL') return events;
  if (filter === 'ERROR') {
    return events.filter((e) => e.level === 'err');
  }
  if (filter === 'WA') {
    return events.filter((e) => e.category === 'wa' || e.tag.trim() === 'WHATSAPP');
  }
  return events.filter(
    (e) =>
      e.category === 'delivery' ||
      ['DELIVERED', 'PENDING', 'DRAFT', 'FAILED', 'SKIPPED'].includes(e.tag.trim())
  );
}

function summarizeHubEvent(evt: HubEvent, privacy: boolean): LiveEventEntry {
  const payload = evt.payload ?? {};
  if (evt.type === 'delivery.updated') {
    const status = String(payload.status ?? 'UPDATED').toUpperCase();
    const id = String(payload.deliveryId ?? payload.id ?? '').slice(0, 8);
    const level =
      status === 'DELIVERED' ? 'live' : status === 'FAILED' ? 'err' : status === 'DRAFT' ? 'warn' : 'muted';
    return {
      at: evt.at,
      tag: status.padEnd(10),
      summary: `delivery ${id || 'batch'} · ${String(payload.error ?? payload.detail ?? payload.count ?? status)}`,
      level,
      category: 'delivery',
    };
  }
  if (evt.type === 'source.polled') {
    const src = maskSensitive(String(payload.sourceName ?? payload.sourceId ?? 'source'), privacy);
    if (payload.error) {
      return {
        at: evt.at,
        tag: payload.authExpired ? 'X AUTH ERR' : 'POLL ERR  ',
        summary: `${src} · ${String(payload.error)}`,
        level: 'err',
        category: 'source',
      };
    }
    return {
      at: evt.at,
      tag: 'POLLED    ',
      summary: `${src} · fetched=${String(payload.fetchedCount ?? 0)} new=${String(payload.newItemsCount ?? 0)}`,
      level: 'muted',
      category: 'source',
    };
  }
  if (evt.type === 'whatsapp.updated') {
    const st = String(payload.status ?? 'UPDATED').toUpperCase();
    const phone = payload.phone ? ` (${maskSensitive(String(payload.phone), privacy)})` : '';
    const loggedOut = payload.reason === 'logged_out';
    const level = st === 'CONNECTED' ? 'live' : st === 'ERROR' || loggedOut ? 'err' : 'warn';
    return {
      at: evt.at,
      tag: 'WHATSAPP  ',
      summary: `${String(payload.accountId ?? 'primary')} · ${st}${loggedOut ? ' (LOGGED OUT)' : ''}${phone}`,
      level,
      category: 'wa',
    };
  }
  return {
    at: evt.at,
    tag: 'SETTINGS  ',
    summary: Object.keys(payload).join(', ') || 'updated',
    level: 'muted',
    category: 'settings',
  };
}

const COMPACT_TAB_LABELS: Record<TuiTabKey, string> = {
  overview: 'Ov',
  compose: 'Cmp',
  sources: 'Src',
  destinations: 'Dst',
  routes: 'Rte',
  queue: 'Que',
  analytics: 'Anl',
  settings: 'Set',
};

export function renderShellFrame(
  state: TuiState,
  width: number,
  height: number,
  views: Record<TuiTabKey, ViewDefinition>
): { buffer: CellBuffer; hitRegions: HitRegion[] } {
  const W = Math.max(20, Math.floor(width));
  const H = Math.max(10, Math.floor(height));
  const buf = new CellBuffer(W, H, { fg: THEME.fgPrimary, bg: THEME.bgCanvas });
  const hitRegions: HitRegion[] = [];

  // Row 0: Top Status Bar (Clack-aligned emerald diamond, balanced symmetric middots, elevated True-Black surface)
  buf.fillRect(0, 0, W, 1, { bg: THEME.bgSurface });
  let x = 2;
  x += buf.writeText(x, 0, '◆ ', { fg: THEME.signalLive, bg: THEME.bgSurface, bold: true });
  x += buf.writeText(x, 0, 'RELAYHUB', { fg: THEME.fgPrimary, bg: THEME.bgSurface, bold: true });
  if (W >= 112) {
    x += buf.writeText(x, 0, ' v2.3.0', { fg: THEME.fgMuted, bg: THEME.bgSurface });
  }
  x += buf.writeText(x, 0, ' · ', { fg: THEME.borderMuted, bg: THEME.bgSurface });
  x += buf.writeText(x, 0, state.workspaceId, { fg: THEME.fgSecondary, bg: THEME.bgSurface });
  x += buf.writeText(x, 0, ' · ', { fg: THEME.borderMuted, bg: THEME.bgSurface });
  const mode = state.overview?.relayMode ?? 'autopilot';
  const modeLabel = mode === 'autopilot' ? '● AUTOPILOT' : mode === 'review' ? '● KURASI' : '○ STANDBY';
  x += buf.writeText(x, 0, modeLabel, { fg: statusColor(mode), bg: THEME.bgSurface, bold: true });
  if (state.privacyMode) {
    x += buf.writeText(x, 0, '  PRIVACY ', { fg: THEME.signalWarn, bg: THEME.bgElevated, bold: true });
  }

  // Right status pills
  const connectedAcc = state.waAccounts.find((a) => a.status === 'CONNECTED');
  const waStatus = !state.overview
    ? 'LOADING'
    : state.overview.whatsapp.status === 'CONNECTED'
      ? 'CONNECTED'
      : connectedAcc
        ? 'CONNECTED'
        : state.overview.whatsapp.status;
  const rawPhone =
    state.overview?.whatsapp.status === 'CONNECTED'
      ? state.overview.whatsapp.phone
      : connectedAcc?.phone ?? state.overview?.whatsapp.phone;
  const formattedPhone = rawPhone
    ? ` ${rawPhone.startsWith('+') ? '' : '+'}${maskSensitive(rawPhone, state.privacyMode)}`
    : '';
  const xOk = state.overview?.xAuth.configured;
  const xHandle = state.overview?.xAuth.profile?.userName;
  const xHealthSt = state.overview?.xAuth.health?.status;
  const xPill = !xOk
    ? 'X ○ GUEST'
    : xHealthSt === 'expired'
      ? 'X ● EXPIRED'
      : xHealthSt === 'rate_limited'
        ? 'X ● 429'
        : xHandle
          ? `X ● ${maskSensitive(`@${xHandle}`, state.privacyMode)}`
          : 'X ● OK';
  const xPillFg = !xOk
    ? THEME.fgMuted
    : xHealthSt === 'expired' || xHealthSt === 'error'
      ? THEME.signalErr
      : xHealthSt === 'rate_limited'
        ? THEME.signalWarn
        : THEME.signalLive;
  const sseText = state.sseConnected
    ? `SSE ● ${state.sseLatencyMs ? `${state.sseLatencyMs}ms` : 'live'}`
    : 'SSE ○ off';
  const rtTag = state.serverUrl.includes('GUI+TUI')
    ? 'GUI+TUI'
    : state.runtimeMode === 'embedded'
      ? 'EMBEDDED'
      : 'ATTACHED';
  const waPill = waStatus === 'LOADING' ? 'WA ○ SYNC' : `WA ● ${waStatus}${formattedPhone}`;
  const rightSummary = `${waPill} · ${xPill} · ${sseText} · ${rtTag}`;
  const rx = Math.max(x + 2, W - rightSummary.length - 2);
  if (rx < W - 4) {
    let px = rx;
    px += buf.writeText(
      px,
      0,
      waPill,
      { fg: waStatus === 'LOADING' ? THEME.fgMuted : statusColor(waStatus), bg: THEME.bgSurface, bold: waStatus === 'CONNECTED' }
    );
    px += buf.writeText(px, 0, ' · ', { fg: THEME.borderMuted, bg: THEME.bgSurface });
    px += buf.writeText(
      px,
      0,
      xPill,
      { fg: xPillFg, bg: THEME.bgSurface }
    );
    px += buf.writeText(px, 0, ' · ', { fg: THEME.borderMuted, bg: THEME.bgSurface });
    px += buf.writeText(
      px,
      0,
      sseText,
      { fg: state.sseConnected ? THEME.signalLive : THEME.signalErr, bg: THEME.bgSurface }
    );
    px += buf.writeText(px, 0, ' · ', { fg: THEME.borderMuted, bg: THEME.bgSurface });
    px += buf.writeText(px, 0, rtTag, { fg: THEME.fgMuted, bg: THEME.bgSurface });
  }

  // Row 1: Horizontal Tab Strip (clean spacious active pill — never glued glyphs)
  buf.fillRect(0, 1, W, 1, { bg: THEME.bgCanvas });
  let tx = 1;
  const draftCount = state.overview?.counts.drafts ?? 0;
  const compactTabs = W < 108;
  for (const tab of TUI_TABS) {
    const extra = !compactTabs && tab.key === 'queue' && draftCount > 0 ? `(${draftCount})` : '';
    const tabName = compactTabs ? COMPACT_TAB_LABELS[tab.key] : tab.label;
    const active = state.activeTab === tab.key;
    const label = ` ${tab.num} ${tabName}${extra} `;
    if (tx + label.length <= W) {
      if (active) {
        buf.fillRect(tx, 1, label.length, 1, { bg: THEME.bgSelected });
        buf.writeText(tx + 1, 1, tab.num, { fg: THEME.signalLive, bg: THEME.bgSelected, bold: true }, 1);
        buf.writeText(
          tx + 2,
          1,
          ` ${tabName}${extra}`,
          { fg: THEME.fgPrimary, bg: THEME.bgSelected, bold: true },
          label.length - 2
        );
      } else {
        buf.writeText(tx + 1, 1, tab.num, { fg: THEME.fgMuted, bg: THEME.bgCanvas }, 1);
        buf.writeText(tx + 2, 1, ` ${tabName}`, { fg: THEME.fgSecondary, bg: THEME.bgCanvas }, tabName.length + 1);
        if (extra) {
          buf.writeText(
            tx + 3 + tabName.length,
            1,
            extra,
            { fg: THEME.signalWarn, bg: THEME.bgCanvas, bold: true },
            extra.length
          );
        }
      }
      hitRegions.push({
        rect: { x: tx, y: 1, w: label.length, h: 1 },
        kind: 'tab',
        tab: tab.key,
      });
      tx += label.length + 1;
    }
  }
  if (W >= 122 && tx + 24 < W) {
    buf.writeText(W - 24, 1, ' ^K Palette ', { fg: THEME.fgMuted, bg: THEME.bgSurface }, 12);
    buf.writeText(W - 10, 1, ' ? Help ', { fg: THEME.fgMuted, bg: THEME.bgSurface }, 8);
  } else if (W >= 104 && tx + 9 < W) {
    buf.writeText(W - 9, 1, ' ? Help ', { fg: THEME.fgMuted, bg: THEME.bgSurface }, 8);
  }

  // Layout dimensions
  const footerHeight = 1;
  const streamHeight =
    state.streamMode === 'hidden'
      ? 0
      : state.streamMode === 'expanded'
        ? Math.min(14, Math.max(6, Math.floor(H * 0.35)))
        : Math.min(6, Math.max(4, Math.floor(H * 0.18)));

  const middleTop = 2;
  const middleHeight = Math.max(8, H - middleTop - streamHeight - footerHeight);
  const activeView = views[state.activeTab];
  const isNarrow = W < 100;

  if (isNarrow) {
    const showingInspector = state.focusedPane === 'inspector';
    const boxRect: Rect = { x: 0, y: middleTop, w: W, h: middleHeight };
    buf.drawBox(boxRect.x, boxRect.y, boxRect.w, boxRect.h, {
      borderStyle: {
        fg: state.focusedPane !== 'stream' ? THEME.borderFocus : THEME.borderDim,
        bg: THEME.bgCanvas,
      },
      title: showingInspector ? `INSPECTOR · ${activeView.title}` : activeView.title,
      titleStyle: { fg: THEME.fgPrimary, bg: THEME.bgCanvas, bold: true },
      rightTitle: showingInspector ? 'Tab -> List' : 'Tab -> Inspector',
      rightTitleStyle: { fg: THEME.fgMuted, bg: THEME.bgCanvas },
    });
    const inner: Rect = { x: 2, y: middleTop + 1, w: Math.max(1, W - 4), h: Math.max(1, middleHeight - 2) };
    hitRegions.push({ rect: boxRect, kind: 'pane', pane: showingInspector ? 'inspector' : 'list' });
    if (showingInspector) {
      activeView.renderInspector(buf, inner, state);
    } else {
      activeView.renderList(buf, inner, state, hitRegions);
    }
  } else {
    const leftW = Math.floor((W - 1) * 0.49);
    const rightX = leftW + 1;
    const rightW = W - rightX;
    const leftBox: Rect = { x: 0, y: middleTop, w: leftW, h: middleHeight };
    const rightBox: Rect = { x: rightX, y: middleTop, w: rightW, h: middleHeight };

    const listTitle = state.filterActive
      ? `${activeView.title} · /${state.filterQuery}▏`
      : state.filterQuery
        ? `${activeView.title} · filter: ${state.filterQuery}`
        : activeView.title;

    buf.drawBox(leftBox.x, leftBox.y, leftBox.w, leftBox.h, {
      borderStyle: {
        fg: state.focusedPane === 'list' ? THEME.borderFocus : THEME.borderDim,
        bg: THEME.bgCanvas,
      },
      title: state.focusedPane === 'list' ? `◆ ${listTitle}` : `◇ ${listTitle}`,
      titleStyle: {
        fg: state.focusedPane === 'list' ? THEME.fgPrimary : THEME.fgSecondary,
        bg: THEME.bgCanvas,
        bold: state.focusedPane === 'list',
      },
    });
    buf.drawBox(rightBox.x, rightBox.y, rightBox.w, rightBox.h, {
      borderStyle: {
        fg: state.focusedPane === 'inspector' ? THEME.borderFocus : THEME.borderDim,
        bg: THEME.bgSurface,
      },
      fillStyle: { fg: THEME.fgPrimary, bg: THEME.bgSurface },
      title: state.focusedPane === 'inspector' ? '◆ INSPECTOR' : '◇ INSPECTOR',
      titleStyle: {
        fg: state.focusedPane === 'inspector' ? THEME.fgPrimary : THEME.fgSecondary,
        bg: THEME.bgSurface,
        bold: state.focusedPane === 'inspector',
      },
      rightTitle: state.inspectorScroll > 0 ? `scroll +${state.inspectorScroll}` : undefined,
      rightTitleStyle: { fg: THEME.fgMuted, bg: THEME.bgSurface },
    });

    hitRegions.push({ rect: leftBox, kind: 'pane', pane: 'list' });
    hitRegions.push({ rect: rightBox, kind: 'pane', pane: 'inspector' });

    const leftInner: Rect = { x: 2, y: middleTop + 1, w: Math.max(1, leftW - 4), h: Math.max(1, middleHeight - 2) };
    const rightInner: Rect = {
      x: rightX + 2,
      y: middleTop + 1,
      w: Math.max(1, rightW - 4),
      h: Math.max(1, middleHeight - 2),
    };

    activeView.renderList(buf, leftInner, state, hitRegions);
    activeView.renderInspector(buf, rightInner, state);
  }

  // Bottom Pane: Live SSE Stream
  if (streamHeight > 0) {
    const streamTop = middleTop + middleHeight;
    const streamRect: Rect = { x: 0, y: streamTop, w: W, h: streamHeight };
    const filteredEvents = filterLiveEvents(state.liveEvents, state.streamFilter);
    const countLabel =
      state.streamFilter === 'ALL'
        ? `${filteredEvents.length}`
        : `${filteredEvents.length}/${state.liveEvents.length}`;

    buf.drawBox(streamRect.x, streamRect.y, streamRect.w, streamRect.h, {
      borderStyle: {
        fg: state.focusedPane === 'stream' ? THEME.borderFocus : THEME.borderDim,
        bg: THEME.bgCanvas,
      },
      title: `${state.focusedPane === 'stream' ? '◆' : '◇'} LIVE STREAM · SSE (${countLabel})`,
      titleStyle: {
        fg: state.focusedPane === 'stream' ? THEME.fgPrimary : THEME.fgSecondary,
        bg: THEME.bgCanvas,
        bold: state.focusedPane === 'stream',
      },
      rightTitle: W >= 74 ? '[F] filter · [L] ukuran' : '[L]',
      rightTitleStyle: { fg: THEME.fgMuted, bg: THEME.bgCanvas },
    });

    hitRegions.push({ rect: streamRect, kind: 'pane', pane: 'stream' });

    // Clickable filter chips inside stream top border when space allows
    if (W >= 82) {
      const pills: Array<{ key: StreamFilter; label: string }> = [
        { key: 'ALL', label: 'ALL' },
        { key: 'DELIVERY', label: 'DEL' },
        { key: 'ERROR', label: 'ERR' },
        { key: 'WA', label: 'WA' },
      ];
      let px = Math.max(30, W - 50);
      for (const pill of pills) {
        const active = state.streamFilter === pill.key;
        const text = ` ${pill.label} `;
        const fg = active
          ? pill.key === 'ERROR'
            ? THEME.signalErr
            : THEME.signalLive
          : THEME.fgMuted;
        const bg = active ? THEME.bgSelected : THEME.bgCanvas;
        buf.writeText(px, streamTop, text, { fg, bg, bold: active }, text.length);
        hitRegions.push({
          rect: { x: px, y: streamTop, w: text.length, h: 1 },
          kind: 'streamFilter',
          streamFilter: pill.key,
        });
        px += text.length + 1;
      }
    }

    const maxLines = Math.max(1, streamHeight - 2);
    const total = filteredEvents.length;
    if (total === 0) {
      const emptyMsg =
        state.liveEvents.length === 0
          ? 'Menunggu event real-time dari server RelayHub (/api/events)...'
          : `Tidak ada event untuk filter ${state.streamFilter}. Tekan [F] untuk ganti filter.`;
      buf.writeText(2, streamTop + 1, emptyMsg, { fg: THEME.fgMuted }, W - 4);
    } else {
      const clampedOffset = Math.max(0, Math.min(state.streamScroll, Math.max(0, total - maxLines)));
      const start = Math.max(0, total - maxLines - clampedOffset);
      const visible = filteredEvents.slice(start, start + maxLines).reverse();
      visible.forEach((entry, idx) => {
        const y = streamTop + 1 + idx;
        const time = new Date(entry.at).toTimeString().slice(0, 8);
        const tagFg =
          entry.level === 'live'
            ? THEME.signalLive
            : entry.level === 'warn'
              ? THEME.signalWarn
              : entry.level === 'err'
                ? THEME.signalErr
                : THEME.fgMuted;
        buf.writeText(2, y, time, { fg: THEME.fgMuted }, 8);
        buf.writeText(12, y, entry.tag, { fg: tagFg, bold: entry.level !== 'muted' }, 11);
        buf.writeText(24, y, truncateWidth(entry.summary, Math.max(1, W - 26)), { fg: THEME.fgSecondary }, Math.max(1, W - 26));
      });
    }
  }

  // Last Row: Dynamic Keybind Footer (clean keycap pills, or active Toast banner)
  const footerY = H - 1;
  const now = Date.now();
  if (state.toast && state.toast.expiresAt > now) {
    const tFg =
      state.toast.level === 'live'
        ? THEME.signalLive
        : state.toast.level === 'warn'
          ? THEME.signalWarn
          : THEME.signalErr;
    buf.fillRect(0, footerY, W, 1, { bg: THEME.bgElevated });
    buf.writeText(2, footerY, `● ${truncateWidth(state.toast.text, W - 4)}`, { fg: tFg, bg: THEME.bgElevated, bold: true }, W - 3);
  } else {
    buf.fillRect(0, footerY, W, 1, { bg: THEME.bgSurface });
    drawActionBar(
      buf,
      2,
      footerY,
      W - 4,
      [
        ['1-8', 'Tab'],
        ['Tab', 'Pane'],
        ['/', 'Cari'],
        ['^K', 'Cmd'],
        ['w', 'Ws'],
        ['m', 'Mode'],
        ['p', 'Priv'],
        ['F', 'Flt'],
        ['L', 'Log'],
        ['?', 'Help'],
        ['q', 'Keluar'],
      ],
      { bg: THEME.bgSurface, keyFg: THEME.fgPrimary }
    );
  }

  // Overlay on top
  renderOverlay(buf, state);

  return { buffer: buf, hitRegions };
}

function pointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

export async function launchTui(
  runtime: RuntimeHandle,
  views: Record<TuiTabKey, ViewDefinition>
): Promise<void> {
  const session = new TerminalSession();
  const renderer = new AnsiRenderer();
  const state = createInitialState({
    runtimeMode: runtime.mode,
    serverUrl: runtime.url,
    workspaceId: runtime.client.getWorkspaceId(),
  });

  let prevBuffer: CellBuffer | null = null;
  let lastHitRegions: HitRegion[] = [];
  let renderScheduled = false;
  let qrPollTimer: NodeJS.Timeout | null = null;
  let toastTimer: NodeJS.Timeout | null = null;
  let refreshDebounce: NodeJS.Timeout | null = null;
  let syncTimer: NodeJS.Timeout | null = null;
  let sseSub: { close: () => void } | null = null;
  let resolveDone: (() => void) | null = null;
  let exiting = false;

  const drawNow = () => {
    renderScheduled = false;
    if (exiting) return;
    const { width, height } = session.getSize();
    const { buffer, hitRegions } = renderShellFrame(state, width, height, views);
    lastHitRegions = hitRegions;
    const diff = renderer.renderDiff(buffer, prevBuffer);
    if (diff) session.write(diff);
    prevBuffer = buffer;
  };

  const requestRender = () => {
    if (renderScheduled || exiting) return;
    renderScheduled = true;
    setImmediate(drawNow);
  };

  const stopQrPolling = () => {
    if (qrPollTimer) {
      clearInterval(qrPollTimer);
      qrPollTimer = null;
    }
  };

  const quit = () => {
    if (exiting) return;
    exiting = true;
    stopQrPolling();
    if (toastTimer) clearTimeout(toastTimer);
    if (refreshDebounce) clearTimeout(refreshDebounce);
    if (syncTimer) clearInterval(syncTimer);
    sseSub?.close();
    session.stdin.off('data', onData);
    session.stdout.off('resize', onResize);
    process.off('SIGINT', quit);
    process.off('SIGTERM', quit);
    process.off('uncaughtException', onFatalError);
    process.off('unhandledRejection', onUnhandledRejection);
    session.exit();
    resolveDone?.();
  };

  const onFatalError = (err: unknown) => {
    session.exit();
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    process.stderr.write(`\nRelayHub TUI fatal error: ${msg}\n`);
    quit();
  };

  const onUnhandledRejection = (reason: unknown) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    notify(`Error: ${msg}`, 'err');
  };

  const notify = (text: string, level: 'live' | 'warn' | 'err' = 'live') => {
    state.toast = { text, level, expiresAt: Date.now() + 4500 };
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.toast = null;
      requestRender();
    }, 4600);
    requestRender();
  };

  const refreshAll = async (silent = false) => {
    if (!silent) {
      state.loading = true;
      requestRender();
    }
    try {
      const [wsRes, waRes, ovRes, srcRes, dstRes, rtRes, delRes, bcRes, anRes, setRes, diagRes] =
        await Promise.all([
          runtime.client.listWorkspaces(),
          runtime.client.listWaAccounts(),
          runtime.client.getOverview(),
          runtime.client.listSources(),
          runtime.client.listDestinations(),
          runtime.client.listRoutes(),
          runtime.client.listDeliveries(
            state.queueStatusFilter === 'ALL' ? undefined : state.queueStatusFilter,
            100
          ),
          runtime.client.listBroadcasts(),
          runtime.client.getAnalytics(),
          runtime.client.getSettings(),
          runtime.client.getDiagnostics(),
        ]);

      state.workspaces = wsRes.workspaces;
      state.waAccounts = waRes.accounts;
      state.overview = ovRes;
      state.sources = srcRes.sources;
      state.destinations = dstRes.destinations;
      state.routes = rtRes.routes;
      state.deliveries = delRes.deliveries;
      state.broadcasts = bcRes.broadcasts;
      state.analytics = anRes;
      state.settings = setRes.settings;
      state.diagnostics = diagRes;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Autentikasi') || msg.includes('401')) {
        state.overlay = { type: 'password', value: '', error: null, submitting: false };
      } else {
        notify(`Gagal memuat data: ${msg}`, 'err');
      }
    } finally {
      state.loading = false;
      requestRender();
    }
  };

  const openQrModal = async (accountId = 'primary') => {
    stopQrPolling();
    state.overlay = {
      type: 'qr',
      accountId,
      status: 'CONNECTING',
      qrLines: [],
      detail: 'Memulai sesi WhatsApp...',
    };
    requestRender();

    try {
      await runtime.client.connectWaAccount(accountId);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }

    const pollOnce = async () => {
      if (state.overlay?.type !== 'qr') {
        stopQrPolling();
        return;
      }
      try {
        const st = await runtime.client.getWhatsAppStatus(accountId);
        if (st.status === 'CONNECTED') {
          stopQrPolling();
          state.overlay = null;
          notify(`WhatsApp (${accountId}) terhubung${st.phone ? ` (${st.phone})` : ''}.`, 'live');
          await refreshAll(true);
          return;
        }
        const qr = await runtime.client.getWaAccountQr(accountId);
        let qrLines = state.overlay.qrLines;
        if (qr.qrText) {
          const str = await QRCode.toString(qr.qrText, { type: 'terminal', small: true });
          qrLines = str.split('\n').filter((l) => l.length > 0);
        }
        if (state.overlay?.type === 'qr') {
          state.overlay = {
            type: 'qr',
            accountId,
            status: st.status,
            qrLines,
            detail: st.detail ?? 'Menunggu scan QR...',
          };
          requestRender();
        }
      } catch {
        // retry on next interval
      }
    };

    void pollOnce();
    qrPollTimer = setInterval(() => {
      void pollOnce();
    }, 1800);
  };

  const actions: TuiActions = {
    client: runtime.client,
    refreshAll,
    notify,
    setTab: (tab) => {
      state.activeTab = tab;
      state.filterActive = false;
      state.filterQuery = '';
      state.inspectorScroll = 0;
      state.sourcePreview = null;
      requestRender();
    },
    openQrModal,
    openForm: (opts) => {
      state.overlay = {
        type: 'form',
        title: opts.title,
        subtitle: opts.subtitle,
        fields: opts.fields.map((f) => ({ ...f })),
        focusedIndex: 0,
        error: null,
        submitting: false,
        onSubmit: opts.onSubmit,
      };
      requestRender();
    },
    openConfirm: (opts) => {
      state.overlay = {
        type: 'confirm',
        title: opts.title,
        message: opts.message,
        danger: opts.danger,
        onConfirm: opts.onConfirm,
      };
      requestRender();
    },
    openPicker: (opts) => {
      state.overlay = {
        type: 'picker',
        title: opts.title,
        subtitle: opts.subtitle,
        items: opts.items,
        selectedIndex: 0,
        onSelect: opts.onSelect,
      };
      requestRender();
    },
    openCatalogSearch: () => {
      const catalogOverlay: Extract<OverlayState, { type: 'catalog' }> = {
        type: 'catalog',
        query: '',
        phase: 'input',
        results: [],
        selectedIndex: 0,
        error: null,
        topics: [],
        topicLabel: null,
      };
      state.overlay = catalogOverlay;
      requestRender();
      void runtime.client
        .getCatalogTopics()
        .then((res) => {
          if (state.overlay !== catalogOverlay) return;
          catalogOverlay.topics = res.topics ?? [];
          requestRender();
        })
        .catch(() => {
          if (state.overlay === catalogOverlay) catalogOverlay.topics = [];
        });
    },
    openInlineEditor: (opts) => {
      const normalized = opts.initialText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const lines = normalized.length > 0 ? normalized.split('\n') : [''];
      const lastRow = lines.length - 1;
      state.overlay = {
        type: 'editor',
        title: opts.title,
        subtitle: opts.subtitle,
        lines,
        cursorRow: lastRow,
        cursorCol: lines[lastRow].length,
        scrollTop: 0,
        submitting: false,
        error: null,
        onSave: opts.onSave,
      };
      requestRender();
    },
    editInExternalEditor: async (initialText, ext) => {
      const res = await openExternalEditor(session, initialText, ext);
      prevBuffer = null;
      requestRender();
      return res;
    },
    switchWorkspace: async (workspaceId) => {
      runtime.client.setWorkspaceId(workspaceId);
      state.workspaceId = workspaceId;
      saveCliPrefs({ workspaceId });
      state.selectedIndex[state.activeTab] = 0;
      notify(`Workspace aktif: ${workspaceId}`, 'live');
      await refreshAll(true);
    },
    switchRelayMode: async (mode: RelayMode) => {
      await runtime.client.updateWorkspace(state.workspaceId, { relayMode: mode });
      notify(`Relay Mode diubah ke ${mode.toUpperCase()}.`, 'live');
      await refreshAll(true);
    },
    requestRender,
    quit,
  };

  const handleInputEvent = async (evt: InputEvent) => {
    if (evt.type === 'paste') {
      if (state.overlay) {
        handleOverlayPaste(evt.text, state, actions);
      } else if (state.filterActive) {
        state.filterQuery += evt.text.replace(/[\r\n]+/g, ' ');
        state.selectedIndex[state.activeTab] = 0;
        requestRender();
      }
      return;
    }

    if (evt.type === 'mouse') {
      if (state.overlay) return;
      if (evt.action === 'wheelUp' || evt.action === 'wheelDown') {
        const delta = evt.action === 'wheelUp' ? -1 : 1;
        if (state.focusedPane === 'inspector') {
          state.inspectorScroll = Math.max(0, state.inspectorScroll + delta * 2);
        } else if (state.focusedPane === 'stream') {
          state.streamScroll = Math.max(0, state.streamScroll - delta);
        } else if (state.activeTab === 'sources' && state.sourcePreview) {
          const max = Math.max(0, state.sourcePreview.posts.length - 1);
          state.sourcePreview.selectedIndex = Math.max(0, Math.min(max, state.sourcePreview.selectedIndex + delta));
          state.inspectorScroll = 0;
        } else {
          const cur = state.selectedIndex[state.activeTab] ?? 0;
          const max = Math.max(0, (views[state.activeTab].getItemCount?.(state) ?? 1) - 1);
          state.selectedIndex[state.activeTab] = Math.max(0, Math.min(max, cur + delta));
          state.inspectorScroll = 0;
        }
        requestRender();
        return;
      }

      if (evt.action === 'left' && !evt.release) {
        // Check listRow first, then tab, then pane
        for (let i = lastHitRegions.length - 1; i >= 0; i -= 1) {
          const region = lastHitRegions[i];
          if (!pointInRect(evt.x, evt.y, region.rect)) continue;
          if (region.kind === 'listRow' && region.rowIndex !== undefined) {
            state.focusedPane = 'list';
            if (state.activeTab === 'sources' && state.sourcePreview) {
              state.sourcePreview.selectedIndex = region.rowIndex;
            } else {
              state.selectedIndex[state.activeTab] = region.rowIndex;
            }
            state.inspectorScroll = 0;
            requestRender();
            return;
          }
          if (region.kind === 'tab' && region.tab) {
            actions.setTab(region.tab);
            return;
          }
          if (region.kind === 'streamFilter' && region.streamFilter) {
            state.streamFilter = region.streamFilter;
            state.streamScroll = 0;
            requestRender();
            return;
          }
          if (region.kind === 'pane' && region.pane) {
            state.focusedPane = region.pane;
            requestRender();
            return;
          }
        }
      }
      return;
    }

    // Keyboard event
    if (evt.ctrl && evt.name === 'c') {
      quit();
      return;
    }
    if (evt.ctrl && evt.name === 'l') {
      prevBuffer = null;
      requestRender();
      return;
    }

    if (state.overlay) {
      await handleOverlayKey(evt, state, actions);
      if (state.overlay?.type !== 'qr') stopQrPolling();
      return;
    }

    // Inline filter mode
    if (state.filterActive) {
      if (evt.name === 'escape' || evt.name === 'enter') {
        state.filterActive = false;
        requestRender();
        return;
      }
      if (evt.name === 'backspace') {
        state.filterQuery = state.filterQuery.slice(0, -1);
        state.selectedIndex[state.activeTab] = 0;
        requestRender();
        return;
      }
      if (!evt.ctrl && !evt.alt && evt.name.length === 1) {
        state.filterQuery += evt.name;
        state.selectedIndex[state.activeTab] = 0;
        requestRender();
        return;
      }
      return;
    }

    // Global shortcuts
    if ((evt.ctrl && evt.name === 'k') || evt.name === ':') {
      state.overlay = { type: 'command', query: '', selectedIndex: 0 };
      requestRender();
      return;
    }
    if (evt.name === '?') {
      state.overlay = { type: 'help' };
      requestRender();
      return;
    }
    if (evt.name === 'q' && state.activeTab !== 'destinations') {
      quit();
      return;
    }
    if (evt.name === 'w') {
      state.overlay = {
        type: 'workspace',
        selectedIndex: Math.max(0, state.workspaces.findIndex((w) => w.id === state.workspaceId)),
      };
      requestRender();
      return;
    }
    if (evt.name === 'm') {
      const cur = state.overview?.relayMode ?? 'autopilot';
      const idx = cur === 'autopilot' ? 0 : cur === 'review' ? 1 : 2;
      state.overlay = { type: 'mode', selectedIndex: idx };
      requestRender();
      return;
    }
    if (evt.name === 'p' && state.activeTab !== 'sources') {
      state.privacyMode = !state.privacyMode;
      notify(state.privacyMode ? 'Mode Privasi aktif.' : 'Mode Privasi nonaktif.', 'live');
      return;
    }
    if (evt.name === 'F') {
      const idx = STREAM_FILTERS.indexOf(state.streamFilter);
      state.streamFilter = STREAM_FILTERS[(idx + 1) % STREAM_FILTERS.length];
      state.streamScroll = 0;
      notify(`Filter Live Stream: ${state.streamFilter}`, 'live');
      return;
    }
    if (evt.name === 'L') {
      state.streamMode =
        state.streamMode === 'compact'
          ? 'expanded'
          : state.streamMode === 'expanded'
            ? 'hidden'
            : 'compact';
      if (state.streamMode === 'hidden' && state.focusedPane === 'stream') {
        state.focusedPane = 'list';
      }
      requestRender();
      return;
    }
    if (evt.name === '/') {
      state.filterActive = true;
      requestRender();
      return;
    }
    if (evt.name === 'r' && state.activeTab !== 'queue' && state.activeTab !== 'compose') {
      void refreshAll();
      return;
    }
    if (evt.name === 'tab') {
      const panes: Array<'list' | 'inspector' | 'stream'> =
        state.streamMode === 'hidden' ? ['list', 'inspector'] : ['list', 'inspector', 'stream'];
      const curIdx = panes.indexOf(state.focusedPane);
      const nextIdx = evt.shift
        ? (curIdx - 1 + panes.length) % panes.length
        : (curIdx + 1) % panes.length;
      state.focusedPane = panes[nextIdx];
      requestRender();
      return;
    }
    if (evt.name === 'h') {
      state.focusedPane = 'list';
      requestRender();
      return;
    }
    if (evt.name === 'l') {
      state.focusedPane = 'inspector';
      requestRender();
      return;
    }

    // Number keys 1-8 switch tabs
    const numIdx = Number(evt.name);
    if (!evt.ctrl && !evt.alt && evt.name.length === 1 && numIdx >= 1 && numIdx <= TUI_TABS.length) {
      actions.setTab(TUI_TABS[numIdx - 1].key);
      return;
    }

    // Stream / Inspector scrolling when focused
    if (state.focusedPane === 'stream') {
      if (evt.name === 'j' || evt.name === 'down') {
        state.streamScroll = Math.max(0, state.streamScroll - 1);
        requestRender();
        return;
      }
      if (evt.name === 'k' || evt.name === 'up') {
        state.streamScroll += 1;
        requestRender();
        return;
      }
    }
    if (state.focusedPane === 'inspector') {
      if (evt.name === 'j' || evt.name === 'down') {
        state.inspectorScroll += 1;
        requestRender();
        return;
      }
      if (evt.name === 'k' || evt.name === 'up') {
        state.inspectorScroll = Math.max(0, state.inspectorScroll - 1);
        requestRender();
        return;
      }
    }

    // Delegate to active view
    const activeView = views[state.activeTab];
    const handled = await activeView.handleKey(evt, state, actions);
    if (handled) {
      requestRender();
      return;
    }

    // Default list up/down navigation
    if (evt.name === 'j' || evt.name === 'down') {
      const count = activeView.getItemCount?.(state) ?? 0;
      if (count > 0) {
        state.selectedIndex[state.activeTab] = Math.min(count - 1, (state.selectedIndex[state.activeTab] ?? 0) + 1);
        state.inspectorScroll = 0;
        requestRender();
      }
      return;
    }
    if (evt.name === 'k' || evt.name === 'up') {
      state.selectedIndex[state.activeTab] = Math.max(0, (state.selectedIndex[state.activeTab] ?? 0) - 1);
      state.inspectorScroll = 0;
      requestRender();
      return;
    }
    if (evt.name === 'q') {
      quit();
    }
  };

  const onData = (chunk: unknown) => {
    const events = parseInputChunk(chunk as Buffer | string);
    void (async () => {
      for (const evt of events) {
        if (exiting) break;
        try {
          await handleInputEvent(evt);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          notify(msg, 'err');
        }
      }
    })();
  };

  const onResize = () => {
    prevBuffer = null;
    requestRender();
  };

  session.enter();
  session.stdin.on('data', onData);
  session.stdout.on('resize', onResize);
  process.once('SIGINT', quit);
  process.once('SIGTERM', quit);
  process.on('uncaughtException', onFatalError);
  process.on('unhandledRejection', onUnhandledRejection);

  if (runtime.authRequired) {
    state.overlay = { type: 'password', value: '', error: null, submitting: false };
    drawNow();
  } else {
    drawNow();
    void refreshAll();
  }

  // Subscribe live SSE stream (refresh once connected so early Baileys status transitions are never missed)
  let wasSseConnected = false;
  sseSub = runtime.client.subscribeEvents(
    (evt) => {
      state.liveEvents.push(summarizeHubEvent(evt, state.privacyMode));
      if (state.liveEvents.length > 200) {
        state.liveEvents.splice(0, state.liveEvents.length - 200);
      }
      requestRender();
      if (refreshDebounce) clearTimeout(refreshDebounce);
      refreshDebounce = setTimeout(() => {
        if (!exiting && !state.overlay) {
          void refreshAll(true);
        }
      }, 450);
    },
    (st) => {
      state.sseConnected = st.connected;
      state.sseLatencyMs = st.latencyMs;
      requestRender();
      if (st.connected && !wasSseConnected && !exiting && !state.overlay) {
        wasSseConnected = true;
        void refreshAll(true);
      } else if (!st.connected) {
        wasSseConnected = false;
      }
    }
  );

  // Periodic background health sync (2.5s while WA is still connecting, 12s steady-state)
  // Plus periodic clean full repaint (~60s) so long sessions self-heal after terminal sleep/glitches
  let tickCounter = 0;
  syncTimer = setInterval(() => {
    if (exiting || state.overlay || state.loading) return;
    tickCounter += 1;
    if (tickCounter % 24 === 0) {
      prevBuffer = null;
      requestRender();
    }
    const waSt = state.overview?.whatsapp.status;
    const connecting = waSt === 'CONNECTING' || waSt === 'DISCONNECTED' || !state.overview;
    if (connecting || tickCounter % 5 === 0) {
      void refreshAll(true);
    }
  }, 2500);

  await new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
}
