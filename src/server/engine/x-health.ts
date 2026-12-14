import type { XAccountProfile, XCookieHealth, XCookieHealthStatus } from '../../shared/types.js';
import type { RelayRepository } from '../db/repositories.js';
import {
  buildRettiwtApiKey,
  createRettiwtClient,
  withXRetry,
} from '../adapters/sources/x-rettiwt.js';
import { isXAuthFailure } from './alerts.js';
import {
  clearXSessionMeta,
  createXSessionFetch,
  getXRateLimitCooldownMs,
  readXSessionMeta,
} from './x-session.js';

const X_WEB_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

const SETTING_PROFILE_KEY = 'xAccountProfile';
const SETTING_HEALTH_META_KEY = 'xHealthMeta';
const SETTING_HEALTH_SAMPLES_KEY = 'xHealthSamples';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_STORED_SAMPLES = 1000;

interface StoredHealthMeta {
  status: XCookieHealthStatus;
  lastVerifiedAt: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
}

type CompactPollSample = [number, 0 | 1];

function readStoredSamples(repo: RelayRepository, now = Date.now()): CompactPollSample[] {
  const raw = repo.getSettingRaw(SETTING_HEALTH_SAMPLES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const cutoff = now - DAY_MS;
    const valid: CompactPollSample[] = [];
    for (const entry of parsed) {
      if (
        Array.isArray(entry) &&
        typeof entry[0] === 'number' &&
        entry[0] >= cutoff &&
        (entry[1] === 0 || entry[1] === 1)
      ) {
        valid.push([entry[0], entry[1]]);
      }
    }
    return valid.slice(-MAX_STORED_SAMPLES);
  } catch {
    return [];
  }
}

function appendSample(repo: RelayRepository, ok: boolean, now = Date.now()): void {
  const samples = readStoredSamples(repo, now);
  samples.push([now, ok ? 1 : 0]);
  const trimmed = samples.slice(-MAX_STORED_SAMPLES);
  repo.setSettingRaw(SETTING_HEALTH_SAMPLES_KEY, JSON.stringify(trimmed));
}

export function resetXHealthSamples(repo?: RelayRepository): void {
  if (repo) {
    repo.setSettingRaw(SETTING_HEALTH_SAMPLES_KEY, null);
  }
}

export function classifyXErrorStatus(message: string): XCookieHealthStatus {
  if (
    /\bcode["']?\s*[:=]\s*(326|64)\b/i.test(message) ||
    /account is temporarily locked|account.*suspended|arkose|challenge_required|safety fuse/i.test(message)
  ) {
    return 'locked';
  }
  if (isXAuthFailure(message)) return 'expired';
  if (/\b429\b|rate.?limit|too many requests/i.test(message)) return 'rate_limited';
  return 'error';
}

function upgradeAvatarUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  return url.replace(/_normal(\.[a-zA-Z0-9]+)$/, '_bigger$1');
}

function readStoredProfile(repo: RelayRepository): XAccountProfile | null {
  const raw = repo.getSettingRaw(SETTING_PROFILE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<XAccountProfile>;
    if (!parsed.userName) return null;
    return {
      id: String(parsed.id ?? ''),
      userName: String(parsed.userName),
      fullName: String(parsed.fullName ?? parsed.userName),
      profileImage: parsed.profileImage ? String(parsed.profileImage) : undefined,
      followersCount: typeof parsed.followersCount === 'number' ? parsed.followersCount : undefined,
      followingCount: typeof parsed.followingCount === 'number' ? parsed.followingCount : undefined,
      isVerified: Boolean(parsed.isVerified),
      fetchedAt: String(parsed.fetchedAt ?? new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

function readStoredHealthMeta(repo: RelayRepository): StoredHealthMeta {
  const raw = repo.getSettingRaw(SETTING_HEALTH_META_KEY);
  if (!raw) {
    return {
      status: 'unknown',
      lastVerifiedAt: null,
      lastSuccessAt: null,
      lastErrorAt: null,
      lastError: null,
    };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredHealthMeta>;
    return {
      status: parsed.status ?? 'unknown',
      lastVerifiedAt: parsed.lastVerifiedAt ?? null,
      lastSuccessAt: parsed.lastSuccessAt ?? null,
      lastErrorAt: parsed.lastErrorAt ?? null,
      lastError: parsed.lastError ?? null,
    };
  } catch {
    return {
      status: 'unknown',
      lastVerifiedAt: null,
      lastSuccessAt: null,
      lastErrorAt: null,
      lastError: null,
    };
  }
}

function saveHealthMeta(repo: RelayRepository, patch: Partial<StoredHealthMeta>): StoredHealthMeta {
  const next: StoredHealthMeta = {
    ...readStoredHealthMeta(repo),
    ...patch,
  };
  repo.setSettingRaw(SETTING_HEALTH_META_KEY, JSON.stringify(next));
  return next;
}

export function saveXAccountProfile(repo: RelayRepository, profile: XAccountProfile | null): void {
  if (!profile) {
    repo.setSettingRaw(SETTING_PROFILE_KEY, null);
    return;
  }
  repo.setSettingRaw(SETTING_PROFILE_KEY, JSON.stringify(profile));
  if (profile.id && /^\d+$/.test(profile.id)) {
    repo.setSettingRaw('xTwid', profile.id);
  }
}

export function clearXAccountState(repo: RelayRepository): void {
  repo.setSettingRaw(SETTING_PROFILE_KEY, null);
  repo.setSettingRaw(SETTING_HEALTH_META_KEY, null);
  repo.setSettingRaw(SETTING_HEALTH_SAMPLES_KEY, null);
  repo.setSettingRaw('xTwid', null);
  clearXSessionMeta(repo);
}

export function recordXPollSuccess(repo: RelayRepository): void {
  const now = Date.now();
  appendSample(repo, true, now);
  saveHealthMeta(repo, {
    status: 'healthy',
    lastSuccessAt: new Date(now).toISOString(),
    lastError: null,
  });
}

export function recordXPollFailure(repo: RelayRepository, message: string): void {
  const now = Date.now();
  appendSample(repo, false, now);
  saveHealthMeta(repo, {
    status: classifyXErrorStatus(message),
    lastErrorAt: new Date(now).toISOString(),
    lastError: message,
  });
}

export function recordXVerificationSuccess(
  repo: RelayRepository,
  profile: XAccountProfile | null
): XCookieHealth {
  const nowIso = new Date().toISOString();
  if (profile) {
    saveXAccountProfile(repo, profile);
  }
  saveHealthMeta(repo, {
    status: 'healthy',
    lastVerifiedAt: nowIso,
    lastSuccessAt: nowIso,
    lastError: null,
  });
  return getXCookieHealth(repo);
}

export function recordXVerificationFailure(repo: RelayRepository, message: string): XCookieHealth {
  const nowIso = new Date().toISOString();
  saveHealthMeta(repo, {
    status: classifyXErrorStatus(message),
    lastErrorAt: nowIso,
    lastError: message,
  });
  return getXCookieHealth(repo);
}

export function getXCookieHealth(repo: RelayRepository): XCookieHealth {
  const settings = repo.getSettings();
  const configured = Boolean(settings.xAuthToken.trim() && settings.xCt0.trim());
  const samples = readStoredSamples(repo);
  const pollsOk24h = samples.filter((s) => s[1] === 1).length;
  const pollsFailed24h = samples.length - pollsOk24h;
  const sessionMeta = readXSessionMeta(repo);

  if (!configured) {
    return {
      status: 'guest',
      configured: false,
      profile: null,
      lastVerifiedAt: null,
      lastSuccessAt: null,
      lastErrorAt: null,
      lastError: null,
      pollsOk24h,
      pollsFailed24h,
      rateLimitResetAt: null,
      rateLimitRemaining: null,
      safetyFuseActive: false,
      safetyFuseReason: null,
      safetyFuseAt: null,
      ct0RefreshedAt: sessionMeta.ct0RefreshedAt,
      ct0RefreshCount: sessionMeta.ct0RefreshCount,
      selfHealCount: sessionMeta.selfHealCount,
      lastSyncSource: sessionMeta.lastSyncSource,
      recentEvents: sessionMeta.recentEvents,
    };
  }

  const meta = readStoredHealthMeta(repo);
  const profile = readStoredProfile(repo);
  const cooldownMs = getXRateLimitCooldownMs(repo);
  const liveSessionMeta = readXSessionMeta(repo);

  let effectiveStatus: XCookieHealthStatus = meta.status === 'guest' ? 'unknown' : meta.status;
  if (liveSessionMeta.safetyFuseActive) {
    effectiveStatus = 'locked';
  } else if (cooldownMs > 0) {
    effectiveStatus = 'rate_limited';
  }

  return {
    status: effectiveStatus,
    configured: true,
    profile,
    lastVerifiedAt: meta.lastVerifiedAt,
    lastSuccessAt: meta.lastSuccessAt,
    lastErrorAt: meta.lastErrorAt,
    lastError: meta.lastError,
    pollsOk24h,
    pollsFailed24h,
    rateLimitResetAt: cooldownMs > 0 ? liveSessionMeta.rateLimitResetAt : null,
    rateLimitRemaining: liveSessionMeta.rateLimitRemaining,
    safetyFuseActive: liveSessionMeta.safetyFuseActive,
    safetyFuseReason: liveSessionMeta.safetyFuseReason,
    safetyFuseAt: liveSessionMeta.safetyFuseAt,
    ct0RefreshedAt: liveSessionMeta.ct0RefreshedAt,
    ct0RefreshCount: liveSessionMeta.ct0RefreshCount,
    selfHealCount: liveSessionMeta.selfHealCount,
    lastSyncSource: liveSessionMeta.lastSyncSource,
    recentEvents: liveSessionMeta.recentEvents,
  };
}

interface RawMultiListAccount {
  user_id?: string | number;
  user_id_str?: string;
  screen_name?: string;
  name?: string;
  avatar_image_url?: string;
  is_verified?: boolean;
  is_suspended?: boolean;
  is_auth_valid?: boolean;
}

interface RawMultiListResponse {
  users?: RawMultiListAccount[];
}

export async function resolveXAccountProfile(opts: {
  authToken: string;
  ct0: string;
  twid?: string;
  proxyUrl?: string;
  fetchImpl?: typeof fetch;
  repo?: RelayRepository;
}): Promise<XAccountProfile | null> {
  const authToken = opts.authToken.trim();
  const ct0 = opts.ct0.trim();
  if (!authToken || !ct0) return null;

  const baseFetch = opts.fetchImpl ?? fetch;
  const doFetch = opts.repo ? createXSessionFetch(opts.repo, 'profile', baseFetch) : baseFetch;
  const twidDigits = opts.twid?.match(/\d{4,25}/)?.[0];

  // Strategy 1: X live web session account list (`multi/list.json` — works even without `twid` cookie!)
  if (!opts.proxyUrl?.trim()) {
    const cookieHeader = twidDigits
      ? `auth_token=${authToken}; ct0=${ct0}; twid=u%3D${twidDigits}`
      : `auth_token=${authToken}; ct0=${ct0}`;
    try {
      const res = await doFetch('https://x.com/i/api/1.1/account/multi/list.json', {
        headers: {
          authorization: `Bearer ${X_WEB_BEARER}`,
          cookie: cookieHeader,
          'x-csrf-token': ct0,
          'x-twitter-auth-type': 'OAuth2Session',
          'x-twitter-active-user': 'yes',
          referer: 'https://x.com/home',
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const data = (await res.json()) as RawMultiListResponse;
        const primary =
          data?.users?.find((u) => u.is_auth_valid !== false && u.screen_name) ??
          data?.users?.find((u) => Boolean(u.screen_name));
        if (primary?.screen_name) {
          const userId = String(primary.user_id_str ?? primary.user_id ?? twidDigits ?? '');
          const baseProfile: XAccountProfile = {
            id: userId,
            userName: String(primary.screen_name),
            fullName: String(primary.name || primary.screen_name),
            profileImage: upgradeAvatarUrl(primary.avatar_image_url),
            isVerified: Boolean(primary.is_verified),
            fetchedAt: new Date().toISOString(),
          };

          // Best-effort enrichment for followers/following counts via Rettiwt
          if (!opts.fetchImpl) {
            try {
              const apiKey = buildRettiwtApiKey(authToken, ct0, userId || undefined);
              const details = await createRettiwtClient(apiKey, { useFetchAdapter: true }).user.details(
                baseProfile.userName
              );
              if (details) {
                baseProfile.followersCount =
                  typeof details.followersCount === 'number' ? details.followersCount : baseProfile.followersCount;
                baseProfile.followingCount =
                  typeof details.followingsCount === 'number' ? details.followingsCount : baseProfile.followingCount;
                baseProfile.isVerified = Boolean(details.isVerified || baseProfile.isVerified);
                if (details.profileImage) {
                  baseProfile.profileImage = upgradeAvatarUrl(details.profileImage);
                }
              }
            } catch {
              // Keep base profile from multi/list.json
            }
          }

          return baseProfile;
        }
      }
    } catch {
      // fall through to Strategy 2
    }
  }

  // Strategy 2: Rettiwt self details when `twid` is available (also supports xProxyUrl)
  if (twidDigits) {
    try {
      const apiKey = buildRettiwtApiKey(authToken, ct0, twidDigits);
      const user = await withXRetry((attempt) =>
        createRettiwtClient(apiKey, {
          useFetchAdapter: attempt > 0,
          proxyUrl: opts.proxyUrl?.trim() || undefined,
        }).user.details(twidDigits)
      );
      if (user?.userName) {
        return {
          id: String(user.id ?? twidDigits),
          userName: String(user.userName),
          fullName: String(user.fullName || user.userName),
          profileImage: upgradeAvatarUrl(user.profileImage),
          followersCount: typeof user.followersCount === 'number' ? user.followersCount : undefined,
          followingCount: typeof user.followingsCount === 'number' ? user.followingsCount : undefined,
          isVerified: Boolean(user.isVerified),
          fetchedAt: new Date().toISOString(),
        };
      }
    } catch {
      // fall through
    }
  }

  return null;
}
