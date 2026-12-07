import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/cli/tui/state.js';
import { renderShellFrame } from '../src/cli/tui/app.js';
import { createAllViews } from '../src/cli/tui/views/index.js';

function createFixtureState() {
  const state = createInitialState({
    runtimeMode: 'attached',
    serverUrl: 'http://127.0.0.1:3001',
    workspaceId: 'default',
  });
  state.overview = {
    whatsapp: { driver: 'baileys', status: 'CONNECTED', phone: '6281234567890', detail: 'Terhubung' },
    relayMode: 'autopilot',
    xAuth: { configured: true, mode: 'cookie' },
    counts: {
      sources: 3,
      activeSources: 2,
      destinations: 2,
      routes: 4,
      delivered24h: 18,
      pending: 1,
      failed: 2,
      drafts: 3,
    },
    recentDeliveries: [
      {
        id: 'del_001',
        routeId: 'rt_1',
        itemId: 'it_1',
        destinationId: 'dst_1',
        status: 'DELIVERED',
        attempts: 1,
        maxAttempts: 3,
        nextAttemptAt: new Date().toISOString(),
        externalMessageId: 'msg_1',
        renderedText: 'Node.js 24 LTS resmi dirilis dengan native SQLite.',
        lastError: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        sourceName: '@technews',
        destinationName: 'WA Utama',
      },
    ],
  };
  state.waAccounts = [
    {
      id: 'primary',
      workspaceId: 'default',
      label: 'WhatsApp Utama',
      driver: 'baileys',
      wahaSession: 'default',
      status: 'CONNECTED',
      phone: '6281234567890',
      detail: 'Terhubung',
      createdAt: new Date().toISOString(),
    },
  ];
  state.sources = [
    {
      id: 'src_1',
      workspaceId: 'default',
      type: 'x',
      name: '@technews',
      config: { username: 'technews' },
      pollIntervalSec: 90,
      enabled: true,
      seeded: true,
      lastPolledAt: new Date().toISOString(),
      lastError: null,
      createdAt: new Date().toISOString(),
    },
  ];
  state.destinations = [
    {
      id: 'dst_1',
      workspaceId: 'default',
      waAccountId: 'primary',
      type: 'whatsapp-channel',
      name: 'WA Utama',
      config: { channelJid: '120363999@newsletter' },
      watermarkMode: 'inherit',
      enabled: true,
      createdAt: new Date().toISOString(),
    },
  ];
  state.broadcasts = [
    {
      id: 'bc_1',
      workspaceId: 'default',
      title: 'Promo Harian',
      text: 'Update terbaru hari ini langsung dari RelayHub.',
      mediaUrl: null,
      mediaType: null,
      destinationIds: ['dst_1'],
      repeatEveryHours: 6,
      nextRunAt: '2026-12-08T06:00:00Z',
      lastRunAt: null,
      runCount: 2,
      enabled: true,
      lastError: null,
      createdAt: new Date().toISOString(),
    },
  ];
  return state;
}

describe('TUI Views 1-4 (Overview, Compose, Sources, Destinations)', () => {
  it('renders Overview with KPI metrics, 3-stage pipeline, WA/X status, and Privacy Mode masking', () => {
    const views = createAllViews();
    const state = createFixtureState();
    state.activeTab = 'overview';

    const frame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(frame).toContain('PIPELINE');
    expect(frame).toContain('18');
    expect(frame).toContain('@technews');
    expect(frame).toContain('WA Utama');
    expect(/\p{Extended_Pictographic}/u.test(frame)).toBe(false);

    state.privacyMode = true;
    const masked = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(masked).not.toContain('6281234567890');
  });

  it('renders Compose view with scheduled broadcasts list and per-platform character gauge', () => {
    const views = createAllViews();
    const state = createFixtureState();
    state.activeTab = 'compose';

    const frame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(frame).toContain('Promo Harian');
    expect(frame).toContain('tiap 6j');
    expect(frame).toContain('karakter');
  });

  it('renders Sources view and Post Preview Curator sub-mode', () => {
    const views = createAllViews();
    const state = createFixtureState();
    state.activeTab = 'sources';

    const frame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(frame).toContain('@technews');
    expect(frame).toContain('90d');

    state.sourcePreview = {
      sourceId: 'src_1',
      sourceName: '@technews',
      selectedIndex: 0,
      posts: [
        {
          externalId: 'p1',
          sourceType: 'x',
          authorHandle: 'technews',
          authorName: 'Tech News',
          text: 'Rilis terbaru hari ini',
          url: 'https://x.com/technews/status/1',
          publishedAt: new Date().toISOString(),
          media: [],
          metadata: {},
          alreadyPosted: false,
          deliveryStatus: null,
        },
      ],
    };
    const previewFrame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(previewFrame).toContain('PRATINJAU');
    expect(previewFrame).toContain('Belum dipost');
  });

  it('renders Destinations view with WA Account Pool and destination inspector', () => {
    const views = createAllViews();
    const state = createFixtureState();
    state.activeTab = 'destinations';

    const frame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(frame).toContain('WA Utama');
    expect(frame).toContain('WhatsApp Utama');
    expect(frame).toContain('inherit');
  });
});
