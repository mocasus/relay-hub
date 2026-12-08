import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseXCookieInput } from '../src/shared/x-cookie.js';
import { createDatabase } from '../src/server/db/client.js';
import { RelayRepository } from '../src/server/db/repositories.js';
import {
  classifyXErrorStatus,
  clearXAccountState,
  getXCookieHealth,
  recordXPollFailure,
  recordXPollSuccess,
  recordXVerificationSuccess,
  resetXHealthSamples,
  resolveXAccountProfile,
} from '../src/server/engine/x-health.js';

describe('X Cookie Profile & Health Inspector', () => {
  let tmpDir: string;
  let db: ReturnType<typeof createDatabase>;
  let repo: RelayRepository;

  beforeEach(() => {
    resetXHealthSamples();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-xhealth-'));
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

  it('extracts auth_token, ct0, and twid across JSON, header, and Base64 cookie formats', () => {
    const json = JSON.stringify([
      { name: 'auth_token', value: 'token_1234567890abcdef' },
      { name: 'ct0', value: 'csrf_1234567890abcdef' },
      { name: 'twid', value: 'u%3D17492837492' },
    ]);
    expect(parseXCookieInput(json)).toEqual({
      authToken: 'token_1234567890abcdef',
      ct0: 'csrf_1234567890abcdef',
      twid: '17492837492',
      format: 'json',
    });

    const header = 'auth_token=token_1234567890abcdef; ct0=csrf_1234567890abcdef; twid=u%3D9988776655';
    expect(parseXCookieInput(header)).toEqual({
      authToken: 'token_1234567890abcdef',
      ct0: 'csrf_1234567890abcdef',
      twid: '9988776655',
      format: 'header',
    });
  });

  it('resolves logged-in X profile via multi/list.json even without twid and upgrades avatar size', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          users: [
            {
              user_id: '17492837492',
              screen_name: 'relay_bot',
              name: 'Relay Bot',
              avatar_image_url: 'https://pbs.twimg.com/profile_images/123/pic_normal.jpg',
              is_verified: true,
              is_auth_valid: true,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const profile = await resolveXAccountProfile({
      authToken: 'token_1234567890',
      ct0: 'csrf_1234567890',
      fetchImpl: mockFetch,
    });

    expect(profile).not.toBeNull();
    expect(profile?.id).toBe('17492837492');
    expect(profile?.userName).toBe('relay_bot');
    expect(profile?.fullName).toBe('Relay Bot');
    expect(profile?.profileImage).toBe('https://pbs.twimg.com/profile_images/123/pic_bigger.jpg');
    expect(profile?.isVerified).toBe(true);
  });

  it('tracks health status transitions, 24h poll counts, persisted profile, and clean reset', () => {
    expect(getXCookieHealth(repo).status).toBe('guest');
    expect(classifyXErrorStatus('401 Unauthorized')).toBe('expired');
    expect(classifyXErrorStatus('HTTP 429 Too Many Requests')).toBe('rate_limited');
    expect(classifyXErrorStatus('ECONNRESET')).toBe('error');

    repo.updateSettings({ xAuthToken: 'token_1234567890', xCt0: 'csrf_1234567890' });
    const verified = recordXVerificationSuccess(repo, {
      id: '17492837492',
      userName: 'relay_bot',
      fullName: 'Relay Bot',
      profileImage: 'https://pbs.twimg.com/profile_images/123/pic_bigger.jpg',
      followersCount: 420,
      fetchedAt: new Date().toISOString(),
    });
    expect(verified.status).toBe('healthy');
    expect(verified.profile?.userName).toBe('relay_bot');
    expect(repo.getSettings().xTwid).toBe('17492837492');

    recordXPollSuccess(repo);
    recordXPollSuccess(repo);
    recordXPollFailure(repo, '429 Rate limit exceeded');

    const health = getXCookieHealth(repo);
    expect(health.status).toBe('rate_limited');
    expect(health.pollsOk24h).toBe(2);
    expect(health.pollsFailed24h).toBe(1);
    expect(health.lastError).toContain('429');

    // Simulate server/daemon restart: in-memory cache cleared, fresh repo reads persisted 24h samples from SQLite
    resetXHealthSamples();
    const afterRestartRepo = new RelayRepository(db);
    const afterRestartHealth = getXCookieHealth(afterRestartRepo);
    expect(afterRestartHealth.pollsOk24h).toBe(2);
    expect(afterRestartHealth.pollsFailed24h).toBe(1);

    clearXAccountState(repo);
    repo.updateSettings({ xAuthToken: '', xCt0: '' });
    const cleared = getXCookieHealth(repo);
    expect(cleared.status).toBe('guest');
    expect(cleared.profile).toBeNull();
    expect(cleared.pollsOk24h).toBe(0);
  });
});
