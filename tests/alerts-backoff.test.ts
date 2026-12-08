import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import { SourcePoller, computeSourceBackoffSec } from '../src/server/engine/poller.js';
import {
  attachSystemAlertListeners,
  isXAuthFailure,
  resetAlertCooldowns,
} from '../src/server/engine/alerts.js';
import { hubEvents } from '../src/server/engine/events.js';

describe('Auto-Alerts & Per-Source Exponential Auto-Backoff', () => {
  let tmpDir: string;
  let db: ReturnType<typeof createDatabase>;
  let repo: RelayRepository;

  beforeEach(() => {
    resetAlertCooldowns();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-alert-'));
    db = createDatabase(path.join(tmpDir, 'test.db'));
    repo = new RelayRepository(db);
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('computes capped exponential backoff after 2+ consecutive failures', () => {
    expect(computeSourceBackoffSec(60, 1)).toBe(60);
    expect(computeSourceBackoffSec(60, 2)).toBe(300);
    expect(computeSourceBackoffSec(60, 3)).toBe(600);
    expect(computeSourceBackoffSec(60, 4)).toBe(1200);
    expect(computeSourceBackoffSec(60, 5)).toBe(1800);
    expect(computeSourceBackoffSec(60, 9)).toBe(1800);
  });

  it('skips due polls during source backoff and resets immediately on success', async () => {
    let shouldFail = true;
    let fetchCalls = 0;
    const poller = new SourcePoller(repo, () => ({
      type: 'rss',
      label: 'Mock RSS',
      validateConfig: () => {},
      fetchLatest: async () => {
        fetchCalls += 1;
        if (shouldFail) throw new Error('503 Upstream unavailable');
        return [
          {
            externalId: 'post-1',
            sourceType: 'rss',
            authorName: 'Feed',
            authorHandle: 'feed',
            text: 'Recovered post',
            url: 'https://example.com/1',
            publishedAt: new Date().toISOString(),
            media: [],
            metadata: {},
          },
        ];
      },
    }));

    const source = repo.createSource({
      type: 'rss',
      name: 'Flaky Feed',
      config: { feedUrl: 'https://example.com/rss' },
      pollIntervalSec: 1,
    });

    await expect(poller.pollSource(source.id)).rejects.toThrow('503');
    expect(poller.getSourceBackoff(source.id).consecutiveFailures).toBe(1);
    expect(poller.getSourceBackoff(source.id).backoffUntil).toBeNull();

    await expect(poller.pollSource(source.id)).rejects.toThrow('503');
    const info = poller.getSourceBackoff(source.id);
    expect(info.consecutiveFailures).toBe(2);
    expect(info.backoffUntil).toBeGreaterThan(Date.now());
    expect(repo.getSource(source.id)?.lastError).toContain('auto-backoff 5m');

    // tick() skips this source while backoff is active even if lastPolledAt is old
    repo.updateSource(source.id, { lastPolledAt: new Date(Date.now() - 60_000).toISOString() });
    const callsBeforeTick = fetchCalls;
    await poller.tick();
    expect(fetchCalls).toBe(callsBeforeTick);

    // Manual poll succeeding resets backoff & clears lastError
    shouldFail = false;
    await poller.pollSource(source.id);
    expect(poller.getSourceBackoff(source.id)).toEqual({ consecutiveFailures: 0, backoffUntil: null });
    expect(repo.getSource(source.id)?.lastError).toBeNull();
  });

  it('fires throttled webhook alert on X cookie 401/403 failure', async () => {
    expect(isXAuthFailure('Request failed with status 401 Unauthorized')).toBe(true);
    expect(isXAuthFailure('Cookie expired or invalid auth_token')).toBe(true);
    expect(isXAuthFailure('ECONNRESET socket hang up')).toBe(false);

    repo.updateSettings({
      alertWebhookUrl: 'https://hooks.example.test/alert',
      xAuthToken: 'token_abc',
      xCt0: 'ct0_xyz',
    });

    const mockFetch = vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch;
    const poller = new SourcePoller(
      repo,
      () => ({
        type: 'x',
        label: 'Mock X',
        validateConfig: () => {},
        fetchLatest: async () => {
          throw new Error('401 Unauthorized: cookie expired');
        },
      }),
      mockFetch
    );

    const src = repo.createSource({
      type: 'x',
      name: '@news',
      config: { handle: 'news' },
    });

    await expect(poller.pollSource(src.id)).rejects.toThrow('401');
    await expect(poller.pollSource(src.id)).rejects.toThrow('401');

    // Cooldown prevents spamming webhook on 2nd consecutive auth error
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const call = (mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[0]).toBe('https://hooks.example.test/alert');
    const body = JSON.parse(String(call[1].body));
    expect(body.event).toBe('x.cookie_expired');
    expect(body.content).toContain('Cookie X');
  });

  it('fires webhook alert when WhatsApp logs out from phone and ignores normal reconnects', async () => {
    repo.updateSettings({ alertWebhookUrl: 'https://hooks.example.test/wa' });
    const mockFetch = vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch;
    const detach = attachSystemAlertListeners(repo, { fetchImpl: mockFetch });

    try {
      hubEvents.publish('whatsapp.updated', {
        accountId: 'primary',
        status: 'CONNECTING',
        reason: 'reconnecting',
      });
      expect(mockFetch).toHaveBeenCalledTimes(0);

      hubEvents.publish('whatsapp.updated', {
        accountId: 'primary',
        status: 'DISCONNECTED',
        reason: 'logged_out',
      });
      await new Promise((r) => setTimeout(r, 20));
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(String((mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body));
      expect(body.event).toBe('whatsapp.logged_out');
      expect(body.content).toContain('WhatsApp');
    } finally {
      detach();
    }
  });
});
