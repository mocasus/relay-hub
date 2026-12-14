import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index.js';
import { parseCliArgs } from '../src/cli/args.js';
import { formatTable } from '../src/cli/format.js';
import { runCli } from '../src/cli/commands/index.js';

function createCaptureIo() {
  let stdout = '';
  let stderr = '';
  return {
    io: {
      stdout: (text: string) => {
        stdout += text;
      },
      stderr: (text: string) => {
        stderr += text;
      },
      isTty: false,
    },
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

describe('CLI arg parser, formatter, and subcommands', () => {
  const { app, db } = createApp({ dbPath: ':memory:', startLoops: false, serveGui: false });
  const server = app.listen(0, '127.0.0.1');
  let baseUrl = '';

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      if (server.listening) return resolve();
      server.once('listening', () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('parses positional args, global flags, short flags, and equals syntax', () => {
    const parsed = parseCliArgs([
      'queue',
      'list',
      '--status',
      'DRAFT',
      '-w',
      'brand-a',
      '--url=http://127.0.0.1:3001',
      '--json',
    ]);
    expect(parsed.positionals).toEqual(['queue', 'list']);
    expect(parsed.flags.status).toBe('DRAFT');
    expect(parsed.flags.workspace).toBe('brand-a');
    expect(parsed.flags.url).toBe('http://127.0.0.1:3001');
    expect(parsed.flags.json).toBe(true);
  });

  it('formats aligned tables with hairline borders and zero emojis', () => {
    const table = formatTable(
      ['ID', 'NAME', 'STATUS'],
      [
        ['src_1', '@technews', '● AKTIF'],
        ['src_2', '@releases', '○ JEDA'],
      ],
      { color: false }
    );
    expect(table).toContain('ID');
    expect(table).toContain('─');
    expect(table).toContain('@technews');
    // Zero emoji check (Extended_Pictographic)
    expect(/\p{Extended_Pictographic}/u.test(table)).toBe(false);
  });

  it('runs status, mode, sources, dest, routes, queue, analytics, settings, and workspace subcommands with --json', async () => {
    const run = async (args: string[]) => {
      const cap = createCaptureIo();
      const code = await runCli([...args, '--url', baseUrl, '--no-color'], cap.io);
      return { code, stdout: cap.getStdout(), stderr: cap.getStderr() };
    };

    // status --json
    const st = await run(['status', '--json']);
    expect(st.code).toBe(0);
    const stJson = JSON.parse(st.stdout) as { relayMode: string; counts: { sources: number } };
    expect(stJson.relayMode).toBe('autopilot');
    expect(stJson.counts.sources).toBe(0);

    // mode switch
    const mSet = await run(['mode', 'review', '--json']);
    expect(mSet.code).toBe(0);
    const mGet = await run(['mode', '--json']);
    expect(JSON.parse(mGet.stdout).relayMode).toBe('review');

    // sources lifecycle
    const sAdd = await run(['sources', 'add', '--type', 'x', '--target', '@demo_cli', '--json']);
    expect(sAdd.code).toBe(0);
    const sourceId = (JSON.parse(sAdd.stdout) as { source: { id: string } }).source.id;

    const sList = await run(['sources', 'list', '--json']);
    expect(sList.code).toBe(0);
    expect((JSON.parse(sList.stdout) as { sources: unknown[] }).sources.length).toBe(1);

    const sToggle = await run(['sources', 'toggle', sourceId, '--json']);
    expect(sToggle.code).toBe(0);
    expect((JSON.parse(sToggle.stdout) as { source: { enabled: boolean } }).source.enabled).toBe(false);

    // dest lifecycle
    const dAdd = await run([
      'dest',
      'add',
      '--type',
      'discord',
      '--name',
      'Discord CLI',
      '--target',
      'https://discord.com/api/webhooks/123456/tokenabc',
      '--json',
    ]);
    expect(dAdd.code).toBe(0);
    const destId = (JSON.parse(dAdd.stdout) as { destination: { id: string } }).destination.id;

    // routes lifecycle
    const rAdd = await run(['routes', 'add', '--source', sourceId, '--dest', destId, '--json']);
    expect(rAdd.code).toBe(0);
    const routeId = (JSON.parse(rAdd.stdout) as { route: { id: string } }).route.id;

    const rList = await run(['routes', 'list', '--json']);
    expect(rList.code).toBe(0);
    expect((JSON.parse(rList.stdout) as { routes: unknown[] }).routes.length).toBe(1);

    const sCatalog = await run([
      'sources',
      'add-from-catalog',
      'mlbb-x-esports',
      '--dest',
      destId,
      '--json',
    ]);
    expect(sCatalog.code).toBe(0);
    const catalogJson = JSON.parse(sCatalog.stdout) as {
      source: { id: string };
      routes: { created: unknown[]; skippedExisting: number };
    };
    expect(catalogJson.source.id).toBeTruthy();
    expect(catalogJson.routes.created).toHaveLength(1);
    expect(catalogJson.routes.skippedExisting).toBe(0);
    const catalogSourceId = catalogJson.source.id;

    const rListAfterCatalog = await run(['routes', 'list', '--json']);
    expect((JSON.parse(rListAfterCatalog.stdout) as { routes: unknown[] }).routes.length).toBe(2);

    const sCatalogNoRoute = await run([
      'sources',
      'add-from-catalog',
      'mlbb-x-esports',
      '--dest',
      destId,
      '--no-route',
      '--json',
    ]);
    expect(sCatalogNoRoute.code).toBe(0);
    const catalogNoRouteJson = JSON.parse(sCatalogNoRoute.stdout) as {
      source: { id: string };
      routes?: unknown;
    };
    expect(catalogNoRouteJson.routes).toBeUndefined();
    const rListAfterNoRoute = await run(['routes', 'list', '--json']);
    expect((JSON.parse(rListAfterNoRoute.stdout) as { routes: unknown[] }).routes.length).toBe(2);

    const catalogRoutes = (
      JSON.parse(rListAfterCatalog.stdout) as { routes: Array<{ id: string; sourceId: string }> }
    ).routes;
    const catalogRoute = catalogRoutes.find((r) => r.sourceId === catalogSourceId);
    if (catalogRoute) {
      expect((await run(['routes', 'rm', catalogRoute.id, '--json'])).code).toBe(0);
    }
    expect((await run(['sources', 'rm', catalogSourceId, '--json'])).code).toBe(0);
    expect((await run(['sources', 'rm', catalogNoRouteJson.source.id, '--json'])).code).toBe(0);

    // queue, analytics, settings, workspace
    expect((await run(['queue', 'list', '--json'])).code).toBe(0);
    expect((await run(['analytics', '--json'])).code).toBe(0);
    expect((await run(['settings', 'get', '--json'])).code).toBe(0);
    expect((await run(['workspace', 'list', '--json'])).code).toBe(0);

    // human table output has zero emojis
    const humanSources = await run(['sources', 'list']);
    expect(humanSources.code).toBe(0);
    expect(/\p{Extended_Pictographic}/u.test(humanSources.stdout)).toBe(false);

    // cleanup
    expect((await run(['routes', 'rm', routeId, '--json'])).code).toBe(0);
    expect((await run(['dest', 'rm', destId, '--json'])).code).toBe(0);
    expect((await run(['sources', 'rm', sourceId, '--json'])).code).toBe(0);

    // unknown subcommand -> exit code 2
    const bad = await run(['nonexistent-cmd']);
    expect(bad.code).toBe(2);
  });
});
