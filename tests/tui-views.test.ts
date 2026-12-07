import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/cli/tui/state.js';
import { renderShellFrame } from '../src/cli/tui/app.js';
import { createAllViews } from '../src/cli/tui/views/index.js';
import { parseRouteEditorPayload } from '../src/cli/tui/views/routes.js';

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

describe('TUI Views 5-8 (Routes, Queue, Analytics, Settings)', () => {
  it('renders Routes view and validates $EDITOR JSON route filter payloads', () => {
    const views = createAllViews();
    const state = createFixtureState();
    state.routes = [
      {
        id: 'rt_1',
        workspaceId: 'default',
        sourceId: 'src_1',
        destinationId: 'dst_1',
        enabled: true,
        autoPublish: false,
        template: '{{text}}\n{{url}}',
        filters: {
          skipReplies: true,
          skipReposts: true,
          mediaOnly: false,
          includeKeywords: ['rilis'],
          excludeKeywords: [],
          quietHoursStart: '23:00',
          quietHoursEnd: '06:00',
        },
        createdAt: new Date().toISOString(),
      },
    ];
    state.activeTab = 'routes';

    const frame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(frame).toContain('@technews');
    expect(frame).toContain('WA Utama');
    expect(frame).toContain('DRAFT');
    expect(frame).toContain('23:00');
    expect(/\p{Extended_Pictographic}/u.test(frame)).toBe(false);

    // Review Focus #4: malformed JSON rejected cleanly with helpful error
    expect(() => parseRouteEditorPayload('{bad json')).toThrow(/JSON tidak valid/i);
    const parsed = parseRouteEditorPayload(
      JSON.stringify({ template: '{{text}}', filters: { mediaOnly: true, skipReplies: true, skipReposts: false, includeKeywords: [], excludeKeywords: [] } })
    );
    expect(parsed.template).toBe('{{text}}');
    expect(parsed.filters?.mediaOnly).toBe(true);
  });

  it('renders Queue view with status filter bar and full delivery inspector', () => {
    const views = createAllViews();
    const state = createFixtureState();
    state.deliveries = [
      {
        id: 'del_draft_1',
        routeId: 'rt_1',
        itemId: 'it_2',
        destinationId: 'dst_1',
        status: 'DRAFT',
        attempts: 0,
        maxAttempts: 3,
        nextAttemptAt: new Date().toISOString(),
        externalMessageId: null,
        renderedText: 'Draft kurasi menunggu persetujuan operator.',
        lastError: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        sourceName: '@technews',
        destinationName: 'WA Utama',
      },
    ];
    state.activeTab = 'queue';

    const frame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(frame).toContain('DRAFT');
    expect(frame).toContain('Draft kurasi menunggu persetujuan');
    expect(/\p{Extended_Pictographic}/u.test(frame)).toBe(false);
  });

  it('renders Analytics view with 7-day block bar charts and top sources/destinations', () => {
    const views = createAllViews();
    const state = createFixtureState();
    state.analytics = {
      summary: {
        totalDelivered: 42,
        totalFailed: 3,
        totalDrafts: 2,
        totalPending: 1,
        successRate: 93,
        avgPerDay: 6,
        activeBroadcasts: 1,
      },
      daily: [
        { date: '2026-12-01', label: '01 Des', delivered: 4, failed: 0 },
        { date: '2026-12-02', label: '02 Des', delivered: 12, failed: 1 },
        { date: '2026-12-03', label: '03 Des', delivered: 8, failed: 0 },
      ],
      topSources: [{ name: '@technews', type: 'x', count: 28 }],
      topDestinations: [{ name: 'WA Utama', type: 'whatsapp-channel', count: 35 }],
    };
    state.activeTab = 'analytics';

    const frame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(frame).toContain('93%');
    expect(frame).toContain('TOP SOURCES');
    expect(frame).toContain('@technews');
    expect(frame).toContain('WA Utama');
    expect(/\p{Extended_Pictographic}/u.test(frame)).toBe(false);
  });

  it('renders Settings view with categorized operational menu and inspector detail', () => {
    const views = createAllViews();
    const state = createFixtureState();
    state.settings = {
      waDriver: 'baileys',
      relayMode: 'autopilot',
      wahaBaseUrl: 'http://localhost:3000',
      wahaApiKey: '',
      wahaSession: 'default',
      xAuthToken: 'tok123',
      xCt0: 'ct0123',
      xProxyUrl: '',
      minSendDelayMs: 15000,
      maxSendJitterMs: 5000,
      maxDeliveryAttempts: 3,
      defaultPollIntervalSec: 90,
      retentionDays: 30,
      alertWebhookUrl: '',
      dedupEnabled: true,
      dedupWindowHours: 48,
      watermark: {
        enabled: true,
        mode: 'text',
        text: 'RelayHub',
        fontFamily: 'sans',
        position: 'bottom-right',
        opacity: 0.75,
        size: 4,
        color: '#FFFFFF',
        bgEnabled: true,
        padding: 18,
        rotation: 0,
      },
    };
    state.activeTab = 'settings';

    const frame = renderShellFrame(state, 120, 36, views).buffer.toPlainText();
    expect(frame).toContain('X Session');
    expect(frame).toContain('Watermark');
    expect(frame).toContain('Diagnostics');
    expect(/\p{Extended_Pictographic}/u.test(frame)).toBe(false);
  });
});
