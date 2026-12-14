import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import { createApp } from '../src/server/index.js';
import { getXCookieHealth } from '../src/server/engine/x-health.js';
import {
  classifyXSessionError,
  discoverXGraphqlQueryIds,
  extractSetCookiePairs,
  getXRateLimitCooldownMs,
  harvestXResponseHeaders,
  healXCt0FromAuthToken,
  isXSafetyFuseActive,
  parseRateLimitHeaders,
  parseXGraphqlOperationsFromJs,
  resetXSafetyFuse,
  tripXSafetyFuse,
  withXSessionHealing,
} from '../src/server/engine/x-session.js';
import { SourcePoller } from '../src/server/engine/poller.js';

describe('X Session Self-Healing Engine', () => {
  const closers: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop();
      await fn?.();
    }
  });

  function createTestRepo() {
    const db = createDatabase(':memory:');
    closers.push(() => db.close());
    return new RelayRepository(db);
  }

  it('harvests rotated ct0 & twid passively from set-cookie headers and persists to SQLite', () => {
    const repo = createTestRepo();
    repo.updateSettings({
      xAuthToken: 'auth_token_initial_1234567890abcdef',
      xCt0: 'ct0_old_value_1234567890abcdef1234',
    });

    const headers = new Headers();
    headers.append(
      'set-cookie',
      'ct0=ct0_rotated_fresh_9876543210abcdef; Path=/; Domain=.x.com; Secure'
    );
    headers.append('set-cookie', 'twid=u%3D1234567890123456789; Path=/; Domain=.x.com');

    const parsed = extractSetCookiePairs(headers);
    expect(parsed.ct0).toBe('ct0_rotated_fresh_9876543210abcdef');
    expect(parsed.twid).toBe('1234567890123456789');

    const res = harvestXResponseHeaders(repo, headers, { context: 'poll:@demo' });
    expect(res.ct0Updated).toBe(true);

    const updated = repo.getSettings();
    expect(updated.xCt0).toBe('ct0_rotated_fresh_9876543210abcdef');
    expect(updated.xTwid).toBe('1234567890123456789');

    const health = getXCookieHealth(repo);
    expect(health.ct0RefreshCount).toBe(1);
    expect(health.lastSyncSource).toBe('auto_heal');
    expect(health.recentEvents?.[0]?.type).toBe('ct0_refreshed');
  });

  it('parses exact x-rate-limit-reset headers and activates smart cooldown', () => {
    const repo = createTestRepo();
    repo.updateSettings({
      xAuthToken: 'auth_token_initial_1234567890abcdef',
      xCt0: 'ct0_initial_1234567890abcdef1234',
    });

    const nowMs = Date.now();
    const resetEpochSec = Math.floor((nowMs + 180_000) / 1000);
    const headers = new Headers({
      'x-rate-limit-remaining': '0',
      'x-rate-limit-reset': String(resetEpochSec),
    });

    const rl = parseRateLimitHeaders(headers, nowMs);
    expect(rl.remaining).toBe(0);
    expect(rl.resetAtMs).toBeGreaterThan(nowMs + 175_000);

    harvestXResponseHeaders(repo, headers, { statusCode: 429, nowMs });
    const cooldownMs = getXRateLimitCooldownMs(repo, nowMs);
    expect(cooldownMs).toBeGreaterThan(170_000);

    const health = getXCookieHealth(repo);
    expect(health.status).toBe('rate_limited');
    expect(health.rateLimitResetAt).toBeTruthy();
  });

  it('auto-heals ct0 on 403 CSRF error and transparently retries the operation once', async () => {
    const repo = createTestRepo();
    repo.updateSettings({
      xAuthToken: 'auth_token_valid_1234567890abcdef',
      xCt0: 'ct0_stale_1234567890abcdef12345678',
    });

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{}', {
        status: 200,
        headers: {
          'set-cookie': 'ct0=ct0_healed_fresh_0000111122223333; Path=/; Domain=.x.com; Secure',
        },
      })
    );

    const seenCt0s: string[] = [];
    const result = await withXSessionHealing(
      repo,
      async (settings, attempt) => {
        seenCt0s.push(settings.xCt0);
        if (attempt === 0) {
          const err = Object.assign(new Error('HTTP 403: Bad CSRF token (code: 353)'), { status: 403 });
          throw err;
        }
        return { ok: true, ct0Used: settings.xCt0 };
      },
      { context: 'unit-test', fetchImpl: mockFetch }
    );

    expect(result).toEqual({ ok: true, ct0Used: 'ct0_healed_fresh_0000111122223333' });
    expect(seenCt0s).toEqual([
      'ct0_stale_1234567890abcdef12345678',
      'ct0_healed_fresh_0000111122223333',
    ]);
    expect(repo.getSettings().xCt0).toBe('ct0_healed_fresh_0000111122223333');

    const health = getXCookieHealth(repo);
    expect(health.selfHealCount).toBe(1);
    expect(health.ct0RefreshCount).toBe(1);
  });

  it('trips Safety Fuse on X code 326 (Account Locked), fires alert webhook, and pauses X poller', async () => {
    const repo = createTestRepo();
    repo.updateSettings({
      xAuthToken: 'auth_token_valid_1234567890abcdef',
      xCt0: 'ct0_valid_1234567890abcdef12345678',
      alertWebhookUrl: 'https://discord.com/api/webhooks/test/alert',
    });

    const alertFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response('ok', { status: 200 }));
    const err326 = new Error('TwitterError: Your account is temporarily locked (code: 326)');
    expect(classifyXSessionError(err326).kind).toBe('account_locked');

    await expect(
      withXSessionHealing(
        repo,
        async () => {
          throw err326;
        },
        { alertFetch }
      )
    ).rejects.toThrow(/326/);

    expect(isXSafetyFuseActive(repo).active).toBe(true);
    expect(getXCookieHealth(repo).status).toBe('locked');
    expect(alertFetch).toHaveBeenCalledTimes(1);

    // Poller tick must skip X sources cleanly while Safety Fuse is active
    const fetchSpy = vi.fn().mockResolvedValue([]);
    repo.createSource({
      type: 'x',
      name: '@lockedcheck',
      config: { username: 'lockedcheck' },
      pollIntervalSec: 60,
      enabled: true,
    });
    const poller = new SourcePoller(repo, () => ({
      type: 'x',
      label: 'X',
      validateConfig: () => {},
      fetchLatest: fetchSpy,
    }));
    await poller.tick();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Resetting Safety Fuse clears locked status cleanly
    resetXSafetyFuse(repo);
    expect(isXSafetyFuseActive(repo).active).toBe(false);
  });

  it('parses and caches X GraphQL operation queryIds from JS bundle source', async () => {
    const repo = createTestRepo();
    const fakeBundle =
      'a={queryId:"AbCdEfGhIjKlMnOpQrStUv",operationName:"UserTweets"},b={queryId:"ZyXwVuTsRqPoNmLkJiHgFe",operationName:"DeleteTweet"}';

    const parsed = parseXGraphqlOperationsFromJs(fakeBundle);
    expect(parsed.UserTweets).toBe('AbCdEfGhIjKlMnOpQrStUv');
    expect(parsed.DeleteTweet).toBe('ZyXwVuTsRqPoNmLkJiHgFe');

    const mockFetch = vi.fn<typeof fetch>(async (url) => {
      const s = String(url);
      if (s === 'https://x.com/') {
        return new Response(
          '<script src="https://abs.twimg.com/responsive-web/client-web/main.abc123.js"></script>',
          { status: 200 }
        );
      }
      return new Response(fakeBundle, { status: 200 });
    });

    const discovered = await discoverXGraphqlQueryIds(repo, { fetchImpl: mockFetch, force: true });
    expect(discovered.operations.UserTweets).toBe('AbCdEfGhIjKlMnOpQrStUv');
    expect(discovered.operations.DeleteTweet).toBe('ZyXwVuTsRqPoNmLkJiHgFe');
  });

  it('exposes /api/settings/x-cookie-sync and /api/settings/x-session/heal endpoints', async () => {
    const { app, db, repo } = createApp({
      dbPath: ':memory:',
      startLoops: false,
      serveGui: false,
      autoSeedOnCreate: false,
    });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    closers.push(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    });

    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Trip fuse first so we can prove x-cookie-sync clears it automatically
    await tripXSafetyFuse(repo, 'Test locked account');
    expect(isXSafetyFuseActive(repo).active).toBe(true);

    const syncRes = await fetch(`${baseUrl}/api/settings/x-cookie-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authToken: 'auth_ext_sync_1234567890abcdef1234',
        ct0: 'ct0_ext_sync_1234567890abcdef12345',
        source: 'extension',
        verify: false,
      }),
    });
    expect(syncRes.status).toBe(200);
    const syncData = (await syncRes.json()) as {
      ok: boolean;
      source: string;
      health: { safetyFuseActive?: boolean; lastSyncSource?: string };
    };
    expect(syncData.ok).toBe(true);
    expect(syncData.source).toBe('extension');
    expect(syncData.health.safetyFuseActive).toBe(false);
    expect(syncData.health.lastSyncSource).toBe('extension');

    // Heal endpoint resets fuse cleanly when refreshCt0=false & verify=false
    await tripXSafetyFuse(repo, 'Second lock');
    const healRes = await fetch(`${baseUrl}/api/settings/x-session/heal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetFuse: true, refreshCt0: false, verify: false }),
    });
    expect(healRes.status).toBe(200);
    const healData = (await healRes.json()) as {
      ok: boolean;
      health: { safetyFuseActive?: boolean };
    };
    expect(healData.ok).toBe(true);
    expect(healData.health.safetyFuseActive).toBe(false);

    // Direct helper check when authToken missing
    const emptyRepo = createTestRepo();
    const missingRes = await healXCt0FromAuthToken(emptyRepo);
    expect(missingRes.ok).toBe(false);
  });
});
