import { describe, expect, it, afterAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server/index.js';

describe('HTTP API smoke tests', () => {
  const { app, db } = createApp({ dbPath: ':memory:', startLoops: false });
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('serves health, settings, and full source->destination->route lifecycle', async () => {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    expect(health.ok).toBe(true);

    const srcRes = await fetch(`${baseUrl}/api/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'x', config: { username: '@tech_updates' } }),
    });
    expect(srcRes.status).toBe(201);
    const { source } = (await srcRes.json()) as { source: { id: string; name: string } };
    expect(source.name).toBe('@tech_updates');

    const dstRes = await fetch(`${baseUrl}/api/destinations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'whatsapp-channel',
        name: 'Saluran Utama',
        config: { channelJid: '120363999999@newsletter' },
      }),
    });
    expect(dstRes.status).toBe(201);
    const { destination } = (await dstRes.json()) as { destination: { id: string } };

    const routeRes = await fetch(`${baseUrl}/api/routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceId: source.id,
        destinationId: destination.id,
        autoPublish: true,
        template: '{{text}}',
      }),
    });
    expect(routeRes.status).toBe(201);

    const overview = await fetch(`${baseUrl}/api/overview`).then((r) => r.json());
    expect(overview.counts.sources).toBe(1);
    expect(overview.counts.destinations).toBe(1);
    expect(overview.counts.routes).toBe(1);
  });
});
