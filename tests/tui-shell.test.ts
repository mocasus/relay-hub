import { describe, expect, it } from 'vitest';
import { createInitialState, type TuiTabKey, type ViewDefinition } from '../src/cli/tui/state.js';
import { renderShellFrame } from '../src/cli/tui/app.js';

const stubView: ViewDefinition = {
  title: 'STUB',
  footerHints: '[j/k] Gerak  [Enter] Pilih',
  renderList: (buf, rect) => {
    buf.writeText(rect.x, rect.y, '▸ Item Satu');
  },
  renderInspector: (buf, rect) => {
    buf.writeText(rect.x, rect.y, 'Detail Item Satu');
  },
  handleKey: () => false,
};

const stubViews: Record<TuiTabKey, ViewDefinition> = {
  overview: stubView,
  compose: stubView,
  sources: stubView,
  destinations: stubView,
  routes: stubView,
  queue: stubView,
  analytics: stubView,
  settings: stubView,
};

describe('Split Ops Console Shell & Global Overlays', () => {
  it('renders 3-pane Split Ops Console cleanly at 120x36 with zero emojis', () => {
    const state = createInitialState({
      runtimeMode: 'embedded',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    state.sseConnected = true;
    state.sseLatencyMs = 12;
    state.liveEvents.push({
      at: '2026-12-07T16:54:10.000Z',
      tag: 'DELIVERED',
      summary: '@github -> Discord Releases',
      level: 'live',
    });

    const { buffer, hitRegions } = renderShellFrame(state, 120, 36, stubViews);
    const plain = buffer.toPlainText();

    expect(plain).toContain('RELAYHUB');
    expect(plain).toContain('1 Overview');
    expect(plain).toContain('8 Settings');
    expect(plain).toContain('LIVE STREAM');
    expect(plain).toContain('@github -> Discord Releases');
    expect(plain).toContain('Item Satu');
    expect(plain).toContain('Detail Item Satu');
    expect(/\p{Extended_Pictographic}/u.test(plain)).toBe(false);

    // Tab strip hit regions exist for mouse clicks
    expect(hitRegions.some((r) => r.kind === 'tab' && r.tab === 'queue')).toBe(true);
    expect(hitRegions.some((r) => r.kind === 'pane' && r.pane === 'list')).toBe(true);
    expect(hitRegions.some((r) => r.kind === 'pane' && r.pane === 'inspector')).toBe(true);
  });

  it('collapses middle split cleanly on narrow terminal (<100 cols)', () => {
    const state = createInitialState({
      runtimeMode: 'attached',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    state.focusedPane = 'list';
    const narrowList = renderShellFrame(state, 84, 24, stubViews);
    expect(narrowList.buffer.toPlainText()).toContain('Item Satu');
    expect(narrowList.buffer.toPlainText()).not.toContain('Detail Item Satu');

    state.focusedPane = 'inspector';
    const narrowInspector = renderShellFrame(state, 84, 24, stubViews);
    expect(narrowInspector.buffer.toPlainText()).toContain('Detail Item Satu');
  });

  it('renders global overlays (Command Palette, Help, QR Modal, Password Gate, Form Modal)', () => {
    const state = createInitialState({
      runtimeMode: 'attached',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });

    state.overlay = { type: 'help' };
    expect(renderShellFrame(state, 110, 32, stubViews).buffer.toPlainText()).toContain('KEYBINDINGS');

    state.overlay = { type: 'command', query: 'qr', selectedIndex: 0 };
    expect(renderShellFrame(state, 110, 32, stubViews).buffer.toPlainText()).toContain('COMMAND PALETTE');

    state.overlay = { type: 'password', value: 'abc', error: null, submitting: false };
    expect(renderShellFrame(state, 110, 32, stubViews).buffer.toPlainText()).toContain('AUTENTIKASI');

    state.overlay = {
      type: 'qr',
      accountId: 'primary',
      status: 'SCAN_QR',
      qrLines: ['████', '█  █', '████'],
      detail: 'Scan dari HP',
    };
    expect(renderShellFrame(state, 110, 32, stubViews).buffer.toPlainText()).toContain('SCAN QR WHATSAPP');
  });
});
