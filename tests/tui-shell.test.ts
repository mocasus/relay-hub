import { describe, expect, it, vi } from 'vitest';
import {
  createInitialState,
  type TuiActions,
  type TuiTabKey,
  type ViewDefinition,
} from '../src/cli/tui/state.js';
import { filterLiveEvents, renderShellFrame } from '../src/cli/tui/app.js';
import { handleOverlayKey, handleOverlayPaste } from '../src/cli/tui/overlays.js';
import { sourcesView } from '../src/cli/tui/views/sources.js';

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

  it('filters Live Stream SSE events cleanly across ALL, DELIVERY, ERROR, and WA', () => {
    const state = createInitialState({
      runtimeMode: 'attached',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    state.liveEvents.push(
      { at: '2026-12-08T01:00:00.000Z', tag: 'DELIVERED ', summary: 'delivery ok', level: 'live', category: 'delivery' },
      { at: '2026-12-08T01:00:01.000Z', tag: 'X AUTH ERR', summary: 'cookie expired 401', level: 'err', category: 'source' },
      { at: '2026-12-08T01:00:02.000Z', tag: 'WHATSAPP  ', summary: 'primary · CONNECTED', level: 'live', category: 'wa' }
    );

    expect(filterLiveEvents(state.liveEvents, 'ALL')).toHaveLength(3);
    expect(filterLiveEvents(state.liveEvents, 'DELIVERY')).toHaveLength(1);
    expect(filterLiveEvents(state.liveEvents, 'ERROR')).toHaveLength(1);
    expect(filterLiveEvents(state.liveEvents, 'WA')).toHaveLength(1);

    state.streamFilter = 'ERROR';
    const { buffer, hitRegions } = renderShellFrame(state, 120, 36, stubViews);
    const plain = buffer.toPlainText();
    expect(plain).toContain('cookie expired 401');
    expect(plain).not.toContain('delivery ok');
    expect(plain).toContain('SSE (1/3)');
    expect(/\p{Extended_Pictographic}/u.test(plain)).toBe(false);

    const streamPaneIdx = hitRegions.findIndex((r) => r.kind === 'pane' && r.pane === 'stream');
    const errFilterIdx = hitRegions.findIndex((r) => r.kind === 'streamFilter' && r.streamFilter === 'ERROR');
    expect(errFilterIdx).toBeGreaterThan(streamPaneIdx);
  });

  it('supports inline multi-line editor typing, newline, merge, multi-line paste, and Ctrl+S save', async () => {
    const state = createInitialState({
      runtimeMode: 'embedded',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    const saved: string[] = [];
    const actions = {
      requestRender: vi.fn(),
      notify: vi.fn(),
    } as unknown as TuiActions;

    state.overlay = {
      type: 'editor',
      title: 'EDIT CAPTION DRAFT',
      subtitle: 'Ctrl+S untuk simpan',
      lines: ['Baris 1'],
      cursorRow: 0,
      cursorCol: 7,
      scrollTop: 0,
      submitting: false,
      error: null,
      onSave: async (text) => {
        saved.push(text);
      },
    };

    const rendered = renderShellFrame(state, 110, 30, stubViews).buffer.toPlainText();
    expect(rendered).toContain('EDIT CAPTION DRAFT');
    expect(rendered).toContain('Baris 1');
    expect(rendered).toContain('Discord 7/2000');
    expect(/\p{Extended_Pictographic}/u.test(rendered)).toBe(false);

    // Enter newline + type 'Baris 2'
    await handleOverlayKey({ type: 'key', name: 'enter', raw: '\r', ctrl: false, alt: false, shift: false }, state, actions);
    for (const ch of 'Baris 2') {
      await handleOverlayKey({ type: 'key', name: ch, raw: ch, ctrl: false, alt: false, shift: false }, state, actions);
    }
    expect(state.overlay?.type === 'editor' && state.overlay.lines).toEqual(['Baris 1', 'Baris 2']);

    // Multi-line bracketed paste
    handleOverlayPaste('\nBaris 3\nBaris 4', state, actions);
    expect(state.overlay?.type === 'editor' && state.overlay.lines).toEqual([
      'Baris 1',
      'Baris 2',
      'Baris 3',
      'Baris 4',
    ]);

    // Home + Backspace merges line 4 into line 3
    await handleOverlayKey({ type: 'key', name: 'home', raw: '', ctrl: false, alt: false, shift: false }, state, actions);
    await handleOverlayKey({ type: 'key', name: 'backspace', raw: '\x7f', ctrl: false, alt: false, shift: false }, state, actions);
    expect(state.overlay?.type === 'editor' && state.overlay.lines).toEqual([
      'Baris 1',
      'Baris 2',
      'Baris 3Baris 4',
    ]);

    // Ctrl+S invokes onSave and closes modal
    await handleOverlayKey({ type: 'key', name: 's', raw: '\x13', ctrl: true, alt: false, shift: false }, state, actions);
    expect(saved).toEqual(['Baris 1\nBaris 2\nBaris 3Baris 4']);
    expect(state.overlay).toBeNull();
  });

  it('catalog overlay: type query, Enter -> results, navigate, Esc -> input, Enter adds source', async () => {
    const state = createInitialState({
      runtimeMode: 'embedded',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    const rec1 = { catalogId: 'cat_1', platform: 'youtube' as const, handle: 'mlbbindo', displayName: 'MLBB Indo', description: 'Turnamen & highlight', tags: ['mlbb'], verified: true, configPreview: {} };
    const rec2 = { catalogId: 'cat_2', platform: 'x' as const, handle: 'ainews', displayName: 'AI News ID', description: 'Berita AI harian', tags: ['ai'], verified: false, configPreview: {} };
    const searchCatalog = vi.fn().mockResolvedValue({
      topic: { id: 'mlbb', label: 'Mobile Legends', matched: true },
      recommendations: [rec1, rec2],
      topics: [],
    });
    const createSourceFromCatalog = vi.fn().mockResolvedValue({ source: { id: 'src_new' } });
    const notify = vi.fn();
    const refreshAll = vi.fn().mockResolvedValue(undefined);
    const actions = {
      client: {
        searchCatalog,
        createSourceFromCatalog,
        getCatalogTopics: vi.fn().mockResolvedValue({ topics: [] }),
      },
      notify,
      refreshAll,
      requestRender: vi.fn(),
    } as unknown as TuiActions;
    const key = (name: string) => ({ type: 'key' as const, name, raw: name, ctrl: false, alt: false, shift: false });
    const flush = async () => {
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
    };

    state.overlay = {
      type: 'catalog',
      query: '',
      phase: 'input',
      results: [],
      selectedIndex: 0,
      error: null,
      topics: [
        { id: 'mlbb', label: 'Mobile Legends', aliases: [], platforms: ['youtube'], popular: true },
        { id: 'ai', label: 'Artificial Intelligence', aliases: [], platforms: ['x'], popular: true },
      ],
      topicLabel: null,
    };

    const inputFrame = renderShellFrame(state, 110, 32, stubViews).buffer.toPlainText();
    expect(inputFrame).toContain('KATALOG SUMBER');
    expect(inputFrame).toContain('Populer: mlbb');

    for (const ch of 'mlbb') {
      await handleOverlayKey(key(ch), state, actions);
    }
    expect(state.overlay?.type === 'catalog' && state.overlay.query).toBe('mlbb');

    await handleOverlayKey(key('enter'), state, actions);
    expect(searchCatalog).toHaveBeenCalledWith('mlbb', undefined, 20);

    await flush();
    expect(state.overlay?.type === 'catalog' && state.overlay.phase).toBe('results');
    expect(state.overlay?.type === 'catalog' && state.overlay.results).toHaveLength(2);
    expect(state.overlay?.type === 'catalog' && state.overlay.topicLabel).toBe('Mobile Legends');

    const resultsFrame = renderShellFrame(state, 110, 32, stubViews).buffer.toPlainText();
    expect(resultsFrame).toContain('Topik cocok: Mobile Legends');
    expect(resultsFrame).toContain('MLBB Indo');
    expect(resultsFrame).toContain('youtube');

    await handleOverlayKey(key('j'), state, actions);
    expect(state.overlay?.type === 'catalog' && state.overlay.selectedIndex).toBe(1);

    await handleOverlayKey(key('escape'), state, actions);
    expect(state.overlay?.type === 'catalog' && state.overlay.phase).toBe('input');
    expect(state.overlay?.type === 'catalog' && state.overlay.query).toBe('mlbb');

    await handleOverlayKey(key('enter'), state, actions);
    await flush();
    expect(state.overlay?.type === 'catalog' && state.overlay.phase).toBe('results');
    expect(state.overlay?.type === 'catalog' && state.overlay.selectedIndex).toBe(0);

    await handleOverlayKey(key('enter'), state, actions);
    expect(createSourceFromCatalog).toHaveBeenCalledWith({ catalogId: 'cat_1' });
    expect(notify).toHaveBeenCalledWith('Sumber "MLBB Indo" ditambahkan dari katalog.', 'live');
    expect(state.overlay).toBeNull();
    expect(refreshAll).toHaveBeenCalledWith(true);
  });

  it('catalog overlay: empty Enter warns, paste appends, search error returns to input', async () => {
    const state = createInitialState({
      runtimeMode: 'embedded',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    const searchCatalog = vi.fn().mockRejectedValue(new Error('jaringan putus'));
    const notify = vi.fn();
    const actions = {
      client: { searchCatalog },
      notify,
      refreshAll: vi.fn().mockResolvedValue(undefined),
      requestRender: vi.fn(),
    } as unknown as TuiActions;
    const key = (name: string) => ({ type: 'key' as const, name, raw: name, ctrl: false, alt: false, shift: false });

    state.overlay = { type: 'catalog', query: '', phase: 'input', results: [], selectedIndex: 0, error: null, topics: [], topicLabel: null };

    await handleOverlayKey(key('enter'), state, actions);
    expect(notify).toHaveBeenCalledWith('Ketik topik dulu', 'warn');
    expect(searchCatalog).not.toHaveBeenCalled();

    handleOverlayPaste('mlbb\ngaming', state, actions);
    expect(state.overlay?.type === 'catalog' && state.overlay.query).toBe('mlbb gaming');

    await handleOverlayKey(key('enter'), state, actions);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(state.overlay?.type === 'catalog' && state.overlay.phase).toBe('input');
    expect(state.overlay?.type === 'catalog' && state.overlay.error).toBe('jaringan putus');
    expect(notify).toHaveBeenCalledWith('jaringan putus', 'err');
  });

  it('catalog overlay: Esc during loading closes and late search does not reopen', async () => {
    const state = createInitialState({
      runtimeMode: 'embedded',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    let resolveSearch: ((v: unknown) => void) | null = null;
    const searchCatalog = vi.fn().mockImplementation(
      () =>
        new Promise((res) => {
          resolveSearch = res as (v: unknown) => void;
        })
    );
    const actions = {
      client: { searchCatalog },
      notify: vi.fn(),
      refreshAll: vi.fn().mockResolvedValue(undefined),
      requestRender: vi.fn(),
    } as unknown as TuiActions;
    const key = (name: string) => ({ type: 'key' as const, name, raw: name, ctrl: false, alt: false, shift: false });

    state.overlay = { type: 'catalog', query: 'mlbb', phase: 'input', results: [], selectedIndex: 0, error: null, topics: [], topicLabel: null };
    await handleOverlayKey(key('enter'), state, actions);
    expect(state.overlay?.type === 'catalog' && state.overlay.phase).toBe('loading');

    await handleOverlayKey(key('escape'), state, actions);
    expect(state.overlay).toBeNull();

    resolveSearch?.({ topic: null, recommendations: [], topics: [] });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(state.overlay).toBeNull();
  });

  it('sources view: c opens catalog search even with no sources, footer advertises it', async () => {
    const state = createInitialState({
      runtimeMode: 'embedded',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    state.activeTab = 'sources';
    const openCatalogSearch = vi.fn();
    const actions = { openCatalogSearch } as unknown as TuiActions;
    const handled = await sourcesView.handleKey(
      { type: 'key', name: 'c', raw: 'c', ctrl: false, alt: false, shift: false },
      state,
      actions
    );
    expect(handled).toBe(true);
    expect(openCatalogSearch).toHaveBeenCalledTimes(1);
    expect(sourcesView.footerHints).toContain('[c] Katalog');
  });

});
