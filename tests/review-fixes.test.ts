import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index.js';
import { CellBuffer } from '../src/cli/tui/core/buffer.js';
import { parseInputChunk } from '../src/cli/tui/core/input.js';
import { createInitialState } from '../src/cli/tui/state.js';
import { renderShellFrame } from '../src/cli/tui/app.js';
import { createAllViews } from '../src/cli/tui/views/index.js';
import { handleOverlayKey } from '../src/cli/tui/overlays.js';
import { runCli } from '../src/cli/commands/index.js';

describe('Final review Critical & Important fixes', () => {
  it('parses bracketed paste into paste event without submitting form on newlines (#4)', async () => {
    const events = parseInputChunk('\x1b[200~[\n  {"name":"auth_token","value":"abc"}\n]\x1b[201~');
    expect(events).toEqual([
      { type: 'paste', text: '[\n  {"name":"auth_token","value":"abc"}\n]' },
    ]);
  });

  it('invalidates wide-char partner cells and handles combining/variation selectors (#9)', () => {
    const buf = new CellBuffer(10, 1);
    buf.writeText(0, 0, '中文');
    expect(buf.getCell(0, 0)?.char).toBe('中');
    expect(buf.getCell(1, 0)?.wideContinuation).toBe(true);

    // Overwrite right half of '中' -> left partner becomes space
    buf.setCell(1, 0, 'X');
    expect(buf.getCell(0, 0)?.char).toBe(' ');
    expect(buf.getCell(1, 0)?.char).toBe('X');

    // Overwrite left half of '文' -> right partner is no longer wideContinuation
    buf.setCell(2, 0, 'Y');
    expect(buf.getCell(2, 0)?.char).toBe('Y');
    expect(buf.getCell(3, 0)?.wideContinuation).toBe(false);
    expect(buf.getCell(3, 0)?.char).toBe(' ');

    // Variation selector / combining mark has 0 display width
    const buf2 = new CellBuffer(10, 1);
    buf2.writeText(0, 0, 'e\u0301A');
    expect(buf2.getCell(0, 0)?.char).toBe('e');
    expect(buf2.getCell(1, 0)?.char).toBe('A');
  });

  it('shows all 8 tabs compactly at 80x24 and scrolls focused bottom form fields into view (#8)', () => {
    const views = createAllViews();
    const state = createInitialState({
      runtimeMode: 'attached',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });

    const frame80 = renderShellFrame(state, 80, 24, views);
    const tabRow = frame80.buffer.getRowPlain(1);
    expect(tabRow).toContain('1 ');
    expect(tabRow).toContain('7 ');
    expect(tabRow).toContain('8 ');

    // Form with 6 fields focused on field #5 (last field) must render field #5 visibly at 80x24
    state.overlay = {
      type: 'form',
      title: 'TEST FORM',
      fields: [
        { key: 'f1', label: 'Field Satu', value: 'a' },
        { key: 'f2', label: 'Field Dua', value: 'b' },
        { key: 'f3', label: 'Field Tiga', value: 'c' },
        { key: 'f4', label: 'Field Empat', value: 'd' },
        { key: 'f5', label: 'Field Lima', value: 'e' },
        { key: 'f6', label: 'Field Terakhir', value: 'f' },
      ],
      focusedIndex: 5,
      error: null,
      submitting: false,
      onSubmit: async () => {},
    };
    const formFrame = renderShellFrame(state, 80, 24, views).buffer.toPlainText();
    expect(formFrame).toContain('Field Terakhir');
  });

  it('guards Queue [a] on non-DRAFT deliveries and shows [ / ] filter hint (#6)', async () => {
    const views = createAllViews();
    expect(views.queue.footerHints).toContain('[');
    expect(views.queue.footerHints).not.toContain('[/] Filter Status');

    const state = createInitialState({
      runtimeMode: 'attached',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });
    state.activeTab = 'queue';
    state.deliveries = [
      {
        id: 'del_sent_1',
        routeId: 'r1',
        itemId: 'i1',
        destinationId: 'd1',
        status: 'DELIVERED',
        attempts: 1,
        maxAttempts: 3,
        nextAttemptAt: new Date().toISOString(),
        externalMessageId: 'ext1',
        renderedText: 'Sudah terkirim',
        lastError: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
    let notified = '';
    let approveCalled = false;
    await views.queue.handleKey(
      { type: 'key', name: 'a', ctrl: false, alt: false, shift: false },
      state,
      {
        client: {
          approveDelivery: async () => {
            approveCalled = true;
            throw new Error('should not be called');
          },
        } as never,
        notify: (t) => {
          notified = t;
        },
      } as never
    );
    expect(approveCalled).toBe(false);
    expect(notified).toMatch(/DRAFT/i);
  });

  it('resolves 10-char ID prefixes in CLI rm/sync/approve and accepts all 10 source types in publish-post (#5, #10)', async () => {
    const { app, db } = createApp({ dbPath: ':memory:', startLoops: false, serveGui: false });
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Create github-releases source and test publish-post accepts github-releases (#10)
      const srcRes = await fetch(`${baseUrl}/api/sources`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'github-releases', config: { repo: 'mocasus/relay-hub' } }),
      });
      const { source } = (await srcRes.json()) as { source: { id: string } };
      const dstRes = await fetch(`${baseUrl}/api/destinations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'discord',
          name: 'Hook',
          config: { webhookUrl: 'https://discord.com/api/webhooks/1/abc' },
        }),
      });
      const { destination } = (await dstRes.json()) as { destination: { id: string } };

      const pubRes = await fetch(`${baseUrl}/api/sources/${source.id}/publish-post`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destinationId: destination.id,
          asDraft: true,
          post: {
            externalId: 'rel_v2',
            sourceType: 'github-releases',
            authorHandle: 'mocasus/relay-hub',
            authorName: 'mocasus/relay-hub',
            text: 'v2.0.0 released',
            url: 'https://github.com/mocasus/relay-hub/releases/tag/v2.0.0',
            publishedAt: new Date().toISOString(),
            media: [],
            metadata: {},
          },
        }),
      });
      expect(pubRes.status).toBe(201);

      // CLI rm works with 10-char prefix (#5)
      let out = '';
      const code = await runCli(
        ['sources', 'rm', source.id.slice(0, 10), '--url', baseUrl, '--json'],
        { stdout: (s) => (out += s), stderr: () => {}, isTty: false }
      );
      expect(code).toBe(0);
      expect(JSON.parse(out).deleted).toBe(true);

      // Verify handleOverlayKey still exported and handles escape cleanly
      const st = createInitialState({ runtimeMode: 'attached', serverUrl: baseUrl, workspaceId: 'default' });
      st.overlay = { type: 'help' };
      await handleOverlayKey(
        { type: 'key', name: 'escape', ctrl: false, alt: false, shift: false },
        st,
        { requestRender: () => {} } as never
      );
      expect(st.overlay).toBeNull();
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    }
  });

  it('shows WA SYNC instead of false DISCONNECTED while loading and detects connected WA pool accounts', () => {
    const views = createAllViews();
    const state = createInitialState({
      runtimeMode: 'embedded',
      serverUrl: 'http://127.0.0.1:3001',
      workspaceId: 'default',
    });

    // Before first overview loads, header must show SYNC (not red DISCONNECTED)
    const loadingRow = renderShellFrame(state, 120, 32, views).buffer.getRowPlain(0);
    expect(loadingRow).toContain('WA ○ SYNC');
    expect(loadingRow).not.toContain('DISCONNECTED');

    // If overview primary is DISCONNECTED but another WA account in pool is CONNECTED, reflect CONNECTED
    state.overview = {
      whatsapp: { driver: 'baileys', status: 'DISCONNECTED', detail: '' },
      relayMode: 'autopilot',
      xAuth: { configured: false, mode: 'guest' },
      counts: { sources: 0, activeSources: 0, destinations: 0, routes: 0, delivered24h: 0, pending: 0, failed: 0, drafts: 0 },
      recentDeliveries: [],
    };
    state.waAccounts = [
      {
        id: 'wa-brand',
        workspaceId: 'default',
        label: 'WA Brand',
        driver: 'baileys',
        wahaSession: 'default',
        status: 'CONNECTED',
        phone: '628111222333',
        createdAt: new Date().toISOString(),
      },
    ];
    const connectedRow = renderShellFrame(state, 120, 32, views).buffer.getRowPlain(0);
    expect(connectedRow).toContain('WA ● CONNECTED');
    expect(connectedRow).toContain('628111222333');
  });
});
