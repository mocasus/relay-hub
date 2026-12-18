import crypto from 'node:crypto';
import type { AppSettings, XSessionEvent, XSessionEventType } from '../../shared/types.js';
import type { RelayRepository } from '../db/repositories.js';
import { sendSystemAlert } from './alerts.js';
import { hubEvents } from './events.js';
import { logger } from '../logger.js';

const X_WEB_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

const SETTING_SESSION_META_KEY = 'xSessionHealingMeta';
const SETTING_GRAPHQL_IDS_KEY = 'xGraphqlQueryIds';
const MAX_SESSION_EVENTS = 18;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 15 * 60 * 1000;
const RATE_LIMIT_JITTER_MS = 8_000;

export type XSessionSyncSource = 'manual' | 'clipboard' | 'extension' | 'auto_heal';

export interface StoredXSessionMeta {
  rateLimitResetAt: string | null;
  rateLimitRemaining: number | null;
  safetyFuseActive: boolean;
  safetyFuseReason: string | null;
  safetyFuseAt: string | null;
  ct0RefreshedAt: string | null;
  ct0RefreshCount: number;
  selfHealCount: number;
  lastSyncSource: XSessionSyncSource | null;
  recentEvents: XSessionEvent[];
}

const DEFAULT_SESSION_META: StoredXSessionMeta = {
  rateLimitResetAt: null,
  rateLimitRemaining: null,
  safetyFuseActive: false,
  safetyFuseReason: null,
  safetyFuseAt: null,
  ct0RefreshedAt: null,
  ct0RefreshCount: 0,
  selfHealCount: 0,
  lastSyncSource: null,
  recentEvents: [],
};

export function readXSessionMeta(repo: RelayRepository): StoredXSessionMeta {
  const raw = repo.getSettingRaw(SETTING_SESSION_META_KEY);
  if (!raw) return { ...DEFAULT_SESSION_META, recentEvents: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<StoredXSessionMeta>;
    return {
      rateLimitResetAt: typeof parsed.rateLimitResetAt === 'string' ? parsed.rateLimitResetAt : null,
      rateLimitRemaining:
        typeof parsed.rateLimitRemaining === 'number' && Number.isFinite(parsed.rateLimitRemaining)
          ? parsed.rateLimitRemaining
          : null,
      safetyFuseActive: Boolean(parsed.safetyFuseActive),
      safetyFuseReason: typeof parsed.safetyFuseReason === 'string' ? parsed.safetyFuseReason : null,
      safetyFuseAt: typeof parsed.safetyFuseAt === 'string' ? parsed.safetyFuseAt : null,
      ct0RefreshedAt: typeof parsed.ct0RefreshedAt === 'string' ? parsed.ct0RefreshedAt : null,
      ct0RefreshCount: Number(parsed.ct0RefreshCount) || 0,
      selfHealCount: Number(parsed.selfHealCount) || 0,
      lastSyncSource:
        parsed.lastSyncSource === 'manual' ||
        parsed.lastSyncSource === 'clipboard' ||
        parsed.lastSyncSource === 'extension' ||
        parsed.lastSyncSource === 'auto_heal'
          ? parsed.lastSyncSource
          : null,
      recentEvents: Array.isArray(parsed.recentEvents)
        ? parsed.recentEvents
            .filter(
              (e): e is XSessionEvent =>
                Boolean(e) &&
                typeof e === 'object' &&
                typeof (e as XSessionEvent).type === 'string' &&
                typeof (e as XSessionEvent).detail === 'string' &&
                typeof (e as XSessionEvent).at === 'string'
            )
            .slice(0, MAX_SESSION_EVENTS)
        : [],
    };
  } catch {
    return { ...DEFAULT_SESSION_META, recentEvents: [] };
  }
}

export function updateXSessionMeta(
  repo: RelayRepository,
  updater: (prev: StoredXSessionMeta) => StoredXSessionMeta
): StoredXSessionMeta {
  const prev = readXSessionMeta(repo);
  const next = updater(prev);
  const trimmed: StoredXSessionMeta = {
    ...next,
    recentEvents: next.recentEvents.slice(0, MAX_SESSION_EVENTS),
  };
  repo.setSettingRaw(SETTING_SESSION_META_KEY, JSON.stringify(trimmed));
  return trimmed;
}

export function clearXSessionMeta(repo: RelayRepository): void {
  repo.setSettingRaw(SETTING_SESSION_META_KEY, null);
}

export function appendXSessionEvent(
  repo: RelayRepository,
  type: XSessionEventType,
  detail: string,
  patch?: Partial<Omit<StoredXSessionMeta, 'recentEvents'>>,
  nowIso = new Date().toISOString()
): StoredXSessionMeta {
  const evt: XSessionEvent = {
    id: crypto.randomUUID().slice(0, 8),
    type,
    detail,
    at: nowIso,
  };
  return updateXSessionMeta(repo, (prev) => ({
    ...prev,
    ...(patch ?? {}),
    recentEvents: [evt, ...prev.recentEvents].slice(0, MAX_SESSION_EVENTS),
  }));
}

export function extractSetCookiePairs(headers: Headers | Record<string, unknown> | undefined | null): {
  ct0?: string;
  authToken?: string;
  twid?: string;
} {
  if (!headers) return {};

  const rawCookies: string[] = [];
  if (typeof (headers as Headers).getSetCookie === 'function') {
    rawCookies.push(...(headers as Headers).getSetCookie());
  } else if (typeof (headers as Headers).get === 'function') {
    const combined = (headers as Headers).get('set-cookie');
    if (combined) rawCookies.push(combined);
  } else if (typeof headers === 'object') {
    const rec = headers as Record<string, unknown>;
    const sc = rec['set-cookie'] ?? rec['Set-Cookie'];
    if (Array.isArray(sc)) {
      for (const item of sc) {
        if (typeof item === 'string') rawCookies.push(item);
      }
    } else if (typeof sc === 'string') {
      rawCookies.push(sc);
    }
  }

  let ct0: string | undefined;
  let authToken: string | undefined;
  let twid: string | undefined;

  for (const line of rawCookies) {
    const ct0Match = line.match(/(?:^|[,\s;])ct0=([A-Za-z0-9._-]{20,256})(?:;|$)/i);
    if (ct0Match?.[1]) ct0 = ct0Match[1].trim();

    const authMatch = line.match(/(?:^|[,\s;])auth_token=([A-Za-z0-9._-]{20,256})(?:;|$)/i);
    if (authMatch?.[1]) authToken = authMatch[1].trim();

    const twidMatch = line.match(/(?:^|[,\s;])twid=([^;\s,]+)/i);
    if (twidMatch?.[1]) {
      const decoded = (() => {
        try {
          return decodeURIComponent(twidMatch[1]);
        } catch {
          return twidMatch[1];
        }
      })();
      const digits = decoded.match(/\d{4,25}/)?.[0];
      if (digits) twid = digits;
    }
  }

  return { ct0, authToken, twid };
}

function readHeaderValue(
  headers: Headers | Record<string, unknown> | undefined | null,
  name: string
): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name);
  }
  if (typeof headers === 'object') {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
      if (k.toLowerCase() === lower && v !== undefined && v !== null) {
        return Array.isArray(v) ? String(v[0] ?? '') : String(v);
      }
    }
  }
  return null;
}

export function parseRateLimitHeaders(
  headers: Headers | Record<string, unknown> | undefined | null,
  nowMs = Date.now()
): { remaining: number | null; resetAtMs: number | null } {
  const remRaw = readHeaderValue(headers, 'x-rate-limit-remaining');
  const resetRaw = readHeaderValue(headers, 'x-rate-limit-reset');

  const remaining =
    remRaw !== null && remRaw.trim() !== '' && Number.isFinite(Number(remRaw))
      ? Math.max(0, Math.floor(Number(remRaw)))
      : null;

  let resetAtMs: number | null = null;
  if (resetRaw !== null && resetRaw.trim() !== '' && Number.isFinite(Number(resetRaw))) {
    const parsed = Number(resetRaw);
    // X sends Unix epoch seconds (10 digits), normalize to ms
    const asMs = parsed > 1_000_000_000_000 ? parsed : parsed * 1000;
    if (asMs > nowMs && asMs - nowMs <= 6 * 60 * 60 * 1000) {
      resetAtMs = asMs + RATE_LIMIT_JITTER_MS;
    }
  }

  return { remaining, resetAtMs };
}

export function harvestXResponseHeaders(
  repo: RelayRepository,
  headers: Headers | Record<string, unknown> | undefined | null,
  opts?: { statusCode?: number; context?: string; nowMs?: number }
): { ct0Updated: boolean; authTokenUpdated: boolean; rateLimitResetAt: string | null } {
  const nowMs = opts?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cookies = extractSetCookiePairs(headers);
  const current = repo.getSettings();

  let ct0Updated = false;
  let authTokenUpdated = false;
  const settingsPatch: Partial<AppSettings> = {};

  if (cookies.ct0 && current.xAuthToken.trim() && cookies.ct0 !== current.xCt0.trim()) {
    settingsPatch.xCt0 = cookies.ct0;
    ct0Updated = true;
  }
  if (cookies.authToken && current.xAuthToken.trim() && cookies.authToken !== current.xAuthToken.trim()) {
    settingsPatch.xAuthToken = cookies.authToken;
    authTokenUpdated = true;
  }
  if (cookies.twid && cookies.twid !== (current.xTwid ?? '').trim()) {
    settingsPatch.xTwid = cookies.twid;
  }

  if (Object.keys(settingsPatch).length > 0) {
    repo.updateSettings(settingsPatch);
    if (ct0Updated) {
      const ctxLabel = opts?.context ? ` (${opts.context})` : '';
      updateXSessionMeta(repo, (prev) => ({
        ...prev,
        ct0RefreshedAt: nowIso,
        ct0RefreshCount: prev.ct0RefreshCount + 1,
        lastSyncSource: 'auto_heal',
        recentEvents: [
          {
            id: crypto.randomUUID().slice(0, 8),
            type: 'ct0_refreshed' as const,
            detail: `Token ct0 otomatis diperbarui dari header X${ctxLabel}.`,
            at: nowIso,
          },
          ...prev.recentEvents,
        ].slice(0, MAX_SESSION_EVENTS),
      }));
      logger.info({ context: opts?.context }, 'Auto-harvested rotated X ct0 token from response headers');
      hubEvents.publish('settings.updated', { xCt0Refreshed: true });
    }
  }

  const rl = parseRateLimitHeaders(headers, nowMs);
  let rateLimitResetAt: string | null = null;

  if (opts?.statusCode === 429) {
    const resetMs = rl.resetAtMs ?? nowMs + DEFAULT_RATE_LIMIT_COOLDOWN_MS;
    rateLimitResetAt = new Date(resetMs).toISOString();
    const waitMin = Math.max(1, Math.ceil((resetMs - nowMs) / 60_000));
    appendXSessionEvent(
      repo,
      'rate_limited',
      `Rate-limit X (429${opts?.context ? ` · ${opts.context}` : ''}) — jeda otomatis ~${waitMin} menit hingga reset.`,
      {
        rateLimitResetAt,
        rateLimitRemaining: rl.remaining ?? 0,
      },
      nowIso
    );
    hubEvents.publish('settings.updated', { xRateLimited: true, rateLimitResetAt });
  } else if (rl.remaining !== null) {
    updateXSessionMeta(repo, (prev) => ({
      ...prev,
      rateLimitRemaining: rl.remaining,
      ...(rl.remaining !== null && rl.remaining > 0 && prev.rateLimitResetAt
        ? { rateLimitResetAt: null }
        : {}),
    }));
  }

  return { ct0Updated, authTokenUpdated, rateLimitResetAt };
}

export type XSessionErrorKind =
  | 'csrf_mismatch'
  | 'rate_limited'
  | 'account_locked'
  | 'auth_expired'
  | 'graphql_drift'
  | 'network'
  | 'unknown';

export interface ClassifiedXSessionError {
  kind: XSessionErrorKind;
  message: string;
  statusCode?: number;
  rateLimitResetMs?: number | null;
}

export function classifyXSessionError(err: unknown, nowMs = Date.now()): ClassifiedXSessionError {
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const rec = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
  const statusCode =
    typeof rec.status === 'number'
      ? rec.status
      : typeof (rec.response as Record<string, unknown> | undefined)?.status === 'number'
        ? Number((rec.response as Record<string, unknown>).status)
        : undefined;

  const responseHeaders =
    (rec.response as { headers?: Headers | Record<string, unknown> } | undefined)?.headers ??
    (rec.headers as Headers | Record<string, unknown> | undefined);
  const rl = parseRateLimitHeaders(responseHeaders, nowMs);

  const detailsStr = (() => {
    try {
      if (rec.details) return JSON.stringify(rec.details);
      if ((rec.response as Record<string, unknown> | undefined)?.data) {
        return JSON.stringify((rec.response as Record<string, unknown>).data);
      }
    } catch {
      // Ignore serialization issues
    }
    return '';
  })();
  const combined = `${message} ${detailsStr}`;

  // 1. Account Locked / Challenge / Suspended -> Safety Fuse
  if (
    /\bcode["']?\s*[:=]\s*(326|64)\b/i.test(combined) ||
    /account is temporarily locked|to protect our users from spam|account.*suspended|arkose|challenge_required|unlock your account/i.test(
      combined
    )
  ) {
    return { kind: 'account_locked', message, statusCode };
  }

  // 2. CSRF / ct0 mismatch -> Auto-healable!
  if (
    /\bcode["']?\s*[:=]\s*353\b/i.test(combined) ||
    /csrf|ct0|must include a matching csrf|x-csrf-token|could not authenticate you.*csrf/i.test(combined) ||
    (statusCode === 403 && /forbidden|csrf|cookie/i.test(combined))
  ) {
    return { kind: 'csrf_mismatch', message, statusCode };
  }

  // 3. Rate-limit 429 / code 88
  if (
    statusCode === 429 ||
    /\b429\b|\bcode["']?\s*[:=]\s*88\b|rate.?limit|too many requests/i.test(combined)
  ) {
    return {
      kind: 'rate_limited',
      message,
      statusCode: statusCode ?? 429,
      rateLimitResetMs: rl.resetAtMs,
    };
  }

  // 4. Expired / revoked auth_token
  if (
    statusCode === 401 ||
    /\b401\b|\bcode["']?\s*[:=]\s*(32|89|239)\b|unauthorized|invalid or expired token|bad authentication data|cookie.*expired|not authenticated/i.test(
      combined
    )
  ) {
    return { kind: 'auth_expired', message, statusCode: statusCode ?? 401 };
  }

  // 5. GraphQL 404 schema/queryId drift
  if (statusCode === 404 || /\b404\b|not found/i.test(combined)) {
    return { kind: 'graphql_drift', message, statusCode: statusCode ?? 404 };
  }

  // 6. Network transient
  if (
    /\b(econnreset|etimedout|enotfound|eai_again|econnrefused|socket hang up|fetch failed|network error|timeout|502|503|504)\b/i.test(
      combined
    )
  ) {
    return { kind: 'network', message, statusCode };
  }

  return { kind: 'unknown', message, statusCode };
}

export function isXSafetyFuseActive(repo: RelayRepository): { active: boolean; reason: string | null } {
  const meta = readXSessionMeta(repo);
  return { active: meta.safetyFuseActive, reason: meta.safetyFuseReason };
}

export function getXRateLimitCooldownMs(repo: RelayRepository, nowMs = Date.now()): number {
  const meta = readXSessionMeta(repo);
  if (!meta.rateLimitResetAt) return 0;
  const resetMs = new Date(meta.rateLimitResetAt).getTime();
  if (!Number.isFinite(resetMs) || resetMs <= nowMs) {
    // Expired cooldown — clear cleanly
    updateXSessionMeta(repo, (prev) => ({
      ...prev,
      rateLimitResetAt: null,
    }));
    return 0;
  }
  return resetMs - nowMs;
}

export async function tripXSafetyFuse(
  repo: RelayRepository,
  reason: string,
  opts?: { alertFetch?: typeof fetch; nowMs?: number }
): Promise<StoredXSessionMeta> {
  const nowIso = new Date(opts?.nowMs ?? Date.now()).toISOString();
  const next = appendXSessionEvent(
    repo,
    'safety_fuse',
    `Safety Fuse aktif — polling X dijeda otomatis karena akun terkunci/challenge: ${reason}`,
    {
      safetyFuseActive: true,
      safetyFuseReason: reason,
      safetyFuseAt: nowIso,
    },
    nowIso
  );

  hubEvents.publish('settings.updated', { xSafetyFuse: true, reason });

  const settings = repo.getSettings();
  if (settings.alertWebhookUrl.trim()) {
    void sendSystemAlert({
      webhookUrl: settings.alertWebhookUrl,
      eventKey: 'x.safety_fuse',
      event: 'x.safety_fuse',
      content: `[RelayHub Safety Fuse] Akun X terdeteksi terkunci / challenge (${reason}). Polling X dijeda otomatis untuk melindungi akun. Buka x.com untuk verifikasi, lalu klik "Reset Safety Fuse" di Settings.`,
      meta: { reason, at: nowIso },
      fetchImpl: opts?.alertFetch,
    });
  }

  return next;
}

export function resetXSafetyFuse(
  repo: RelayRepository,
  detail = 'Safety Fuse direset — polling X diaktifkan kembali.',
  nowMs = Date.now()
): StoredXSessionMeta {
  const nowIso = new Date(nowMs).toISOString();
  const next = appendXSessionEvent(
    repo,
    'fuse_reset',
    detail,
    {
      safetyFuseActive: false,
      safetyFuseReason: null,
      safetyFuseAt: null,
      rateLimitResetAt: null,
    },
    nowIso
  );
  hubEvents.publish('settings.updated', { xSafetyFuse: false });
  return next;
}

export function clearXRateLimitCooldown(
  repo: RelayRepository,
  detail = 'Cooldown rate-limit X direset manual.',
  nowMs = Date.now()
): StoredXSessionMeta {
  const nowIso = new Date(nowMs).toISOString();
  const next = appendXSessionEvent(
    repo,
    'fuse_reset',
    detail,
    {
      rateLimitResetAt: null,
      rateLimitRemaining: null,
    },
    nowIso
  );
  hubEvents.publish('settings.updated', { xRateLimited: false, rateLimitResetAt: null });
  return next;
}

export function recordXRateLimitCooldown(
  repo: RelayRepository,
  resetAtMs?: number | null,
  detail?: string,
  nowMs = Date.now()
): string {
  const targetMs =
    typeof resetAtMs === 'number' && resetAtMs > nowMs
      ? resetAtMs
      : nowMs + DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  const resetIso = new Date(targetMs).toISOString();
  const waitMin = Math.max(1, Math.ceil((targetMs - nowMs) / 60_000));
  appendXSessionEvent(
    repo,
    'rate_limited',
    detail ?? `Rate-limit X (429) — menunggu ~${waitMin} menit hingga jendela reset.`,
    {
      rateLimitResetAt: resetIso,
      rateLimitRemaining: 0,
    },
    new Date(nowMs).toISOString()
  );
  hubEvents.publish('settings.updated', { xRateLimited: true, rateLimitResetAt: resetIso });
  return resetIso;
}

const inFlightCt0Heals = new WeakMap<RelayRepository, Promise<HealCt0Result>>();

export interface HealCt0Result {
  ok: boolean;
  ct0: string | null;
  changed: boolean;
  detail: string;
}

export async function healXCt0FromAuthToken(
  repo: RelayRepository,
  opts?: {
    authToken?: string;
    twid?: string;
    fetchImpl?: typeof fetch;
    persist?: boolean;
    reason?: string;
  }
): Promise<HealCt0Result> {
  const settings = repo.getSettings();
  const authToken = (opts?.authToken ?? settings.xAuthToken).trim();
  const currentCt0 = settings.xCt0.trim();
  const persist = opts?.persist !== false;

  if (!authToken) {
    return {
      ok: false,
      ct0: null,
      changed: false,
      detail: 'auth_token belum tersedia untuk auto-refresh ct0.',
    };
  }

  // Deduplicate concurrent handshakes for the same repo when using saved settings
  if (!opts?.authToken && persist) {
    const existing = inFlightCt0Heals.get(repo);
    if (existing) return existing;
  }

  const run = async (): Promise<HealCt0Result> => {
    const doFetch = opts?.fetchImpl ?? fetch;
    const twidDigits = (opts?.twid ?? settings.xTwid ?? '').match(/\d{4,25}/)?.[0];
    const baseCookie = twidDigits
      ? `auth_token=${authToken}; twid=u%3D${twidDigits}`
      : `auth_token=${authToken}`;

    const probeUrls = [
      'https://x.com/i/api/1.1/account/settings.json',
      'https://x.com/home',
    ];

    for (const url of probeUrls) {
      try {
        const res = await doFetch(url, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            authorization: `Bearer ${X_WEB_BEARER}`,
            cookie: baseCookie,
            'x-twitter-auth-type': 'OAuth2Session',
            'x-twitter-active-user': 'yes',
            referer: 'https://x.com/home',
            'user-agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          },
          signal: AbortSignal.timeout(10_000),
        });

        const extracted = extractSetCookiePairs(res.headers);
        if (extracted.ct0) {
          const changed = extracted.ct0 !== currentCt0;
          if (persist) {
            const patch: Partial<AppSettings> = { xCt0: extracted.ct0 };
            if (extracted.authToken && extracted.authToken !== authToken) {
              patch.xAuthToken = extracted.authToken;
            }
            if (extracted.twid) {
              patch.xTwid = extracted.twid;
            }
            repo.updateSettings(patch);

            const nowIso = new Date().toISOString();
            updateXSessionMeta(repo, (prev) => ({
              ...prev,
              ct0RefreshedAt: nowIso,
              ct0RefreshCount: prev.ct0RefreshCount + 1,
              lastSyncSource: 'auto_heal',
              recentEvents: [
                {
                  id: crypto.randomUUID().slice(0, 8),
                  type: 'ct0_refreshed' as const,
                  detail: opts?.reason
                    ? `Token ct0 baru berhasil diambil otomatis (${opts.reason}).`
                    : 'Token ct0 baru berhasil diambil otomatis dari sesi auth_token.',
                  at: nowIso,
                },
                ...prev.recentEvents,
              ].slice(0, MAX_SESSION_EVENTS),
            }));
            hubEvents.publish('settings.updated', { xCt0Refreshed: true });
          }

          return {
            ok: true,
            ct0: extracted.ct0,
            changed,
            detail: changed
              ? 'Token ct0 baru berhasil diambil dan disimpan otomatis.'
              : 'Token ct0 terverifikasi masih sama dan aktif.',
          };
        }
      } catch (err) {
        logger.debug({ err, url }, 'X ct0 handshake probe failed, trying fallback');
      }
    }

    return {
      ok: false,
      ct0: null,
      changed: false,
      detail: 'Server X tidak mengembalikan token ct0 baru. Pastikan auth_token masih valid atau login ulang di x.com.',
    };
  };

  const promise = run();
  if (!opts?.authToken && persist) {
    inFlightCt0Heals.set(repo, promise);
    void promise.finally(() => {
      if (inFlightCt0Heals.get(repo) === promise) {
        inFlightCt0Heals.delete(repo);
      }
    });
  }
  return promise;
}

export function createXSessionFetch(
  repo: RelayRepository,
  context: string,
  baseFetch: typeof fetch = fetch
): typeof fetch {
  return async (input, init) => {
    const res = await baseFetch(input, init);
    try {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (/^https?:\/\/([a-z0-9-]+\.)?(x|twitter)\.com\//i.test(urlStr)) {
        harvestXResponseHeaders(repo, res.headers, {
          statusCode: res.status,
          context,
        });
      }
    } catch {
      // Never break caller on header harvest error
    }
    return res;
  };
}

export async function withXSessionHealing<T>(
  repo: RelayRepository,
  operation: (settings: AppSettings, attempt: number) => Promise<T>,
  opts?: {
    context?: string;
    fetchImpl?: typeof fetch;
    alertFetch?: typeof fetch;
    bypassGuards?: boolean;
  }
): Promise<T> {
  if (!opts?.bypassGuards) {
    const fuse = isXSafetyFuseActive(repo);
    if (fuse.active) {
      throw new Error(
        `Safety Fuse X aktif (${fuse.reason || 'akun terkunci/challenge'}). Reset Safety Fuse di Settings setelah verifikasi di x.com.`
      );
    }
    const cooldownMs = getXRateLimitCooldownMs(repo);
    if (cooldownMs > 0) {
      const waitSec = Math.ceil(cooldownMs / 1000);
      const label = waitSec >= 60 ? `${Math.ceil(waitSec / 60)} menit` : `${waitSec} detik`;
      throw new Error(`Rate-limit X sedang cooldown — otomatis lanjut dalam ${label}.`);
    }
  }

  let settings = repo.getSettings();
  // Auto-bootstrap missing ct0 when user only supplied auth_token
  if (settings.xAuthToken.trim() && !settings.xCt0.trim()) {
    const healed = await healXCt0FromAuthToken(repo, {
      fetchImpl: opts?.fetchImpl,
      reason: 'bootstrap ct0 kosong',
    });
    if (healed.ok) {
      settings = repo.getSettings();
    }
  }

  try {
    return await operation(settings, 0);
  } catch (err) {
    const classified = classifyXSessionError(err);

    if (classified.kind === 'csrf_mismatch' && settings.xAuthToken.trim()) {
      const healed = await healXCt0FromAuthToken(repo, {
        fetchImpl: opts?.fetchImpl,
        reason: `auto-retry 403 CSRF${opts?.context ? ` · ${opts.context}` : ''}`,
      });
      if (healed.ok && healed.ct0) {
        const freshSettings = repo.getSettings();
        const result = await operation(freshSettings, 1);
        updateXSessionMeta(repo, (prev) => ({
          ...prev,
          selfHealCount: prev.selfHealCount + 1,
          recentEvents: [
            {
              id: crypto.randomUUID().slice(0, 8),
              type: 'self_healed' as const,
              detail: `Request X sembuh otomatis setelah refresh ct0${opts?.context ? ` (${opts.context})` : ''}.`,
              at: new Date().toISOString(),
            },
            ...prev.recentEvents,
          ].slice(0, MAX_SESSION_EVENTS),
        }));
        return result;
      }
    }

    if (classified.kind === 'rate_limited') {
      recordXRateLimitCooldown(repo, classified.rateLimitResetMs);
    } else if (classified.kind === 'account_locked') {
      await tripXSafetyFuse(repo, classified.message, { alertFetch: opts?.alertFetch });
    }

    throw err;
  }
}

// ============================================================================
// GraphQL queryId Auto-Discovery Cache (Resilience against X 404 schema drift)
// ============================================================================

export interface StoredGraphqlQueryIds {
  updatedAt: string;
  operations: Record<string, string>;
}

const KNOWN_GRAPHQL_OPERATIONS = [
  'UserByScreenName',
  'UserByRestId',
  'UserTweets',
  'UserTweetsAndReplies',
  'TweetDetail',
  'DeleteTweet',
  'DeleteRetweet',
  'CreateTweet',
  'Bookmarks',
  'SearchTimeline',
] as const;

export function parseXGraphqlOperationsFromJs(jsSource: string): Record<string, string> {
  const found: Record<string, string> = {};
  const regex =
    /queryId\s*:\s*["']([A-Za-z0-9_-]{16,32})["']\s*,\s*operationName\s*:\s*["']([A-Za-z0-9_]+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(jsSource)) !== null) {
    const queryId = match[1];
    const opName = match[2];
    if (queryId && opName) {
      found[opName] = queryId;
    }
  }
  return found;
}

export function getCachedXGraphqlQueryIds(repo: RelayRepository): StoredGraphqlQueryIds | null {
  const raw = repo.getSettingRaw(SETTING_GRAPHQL_IDS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredGraphqlQueryIds>;
    if (!parsed.updatedAt || !parsed.operations || typeof parsed.operations !== 'object') return null;
    return {
      updatedAt: String(parsed.updatedAt),
      operations: parsed.operations as Record<string, string>,
    };
  } catch {
    return null;
  }
}

export async function discoverXGraphqlQueryIds(
  repo: RelayRepository,
  opts?: { fetchImpl?: typeof fetch; force?: boolean; ttlMs?: number }
): Promise<StoredGraphqlQueryIds> {
  const ttlMs = opts?.ttlMs ?? 6 * 60 * 60 * 1000;
  const cached = getCachedXGraphqlQueryIds(repo);
  if (
    !opts?.force &&
    cached &&
    Date.now() - new Date(cached.updatedAt).getTime() < ttlMs &&
    Object.keys(cached.operations).length > 0
  ) {
    return cached;
  }

  const doFetch = opts?.fetchImpl ?? fetch;
  const operations: Record<string, string> = { ...(cached?.operations ?? {}) };

  try {
    const htmlRes = await doFetch('https://x.com/', {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(10_000),
    });
    const html = await htmlRes.text();
    const scriptMatches = Array.from(
      html.matchAll(/https:\/\/abs\.twimg\.com\/responsive-web\/client-web\/main\.[A-Za-z0-9._-]+\.js/g)
    ).map((m) => m[0]);

    const mainBundleUrl = scriptMatches[0];
    if (mainBundleUrl) {
      const jsRes = await doFetch(mainBundleUrl, {
        headers: {
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (jsRes.ok) {
        const jsText = await jsRes.text();
        const discovered = parseXGraphqlOperationsFromJs(jsText);
        for (const op of KNOWN_GRAPHQL_OPERATIONS) {
          if (discovered[op]) {
            operations[op] = discovered[op];
          }
        }
      }
    }
  } catch (err) {
    logger.debug({ err }, 'GraphQL queryId auto-discovery skipped due to network error');
  }

  const stored: StoredGraphqlQueryIds = {
    updatedAt: new Date().toISOString(),
    operations,
  };
  if (Object.keys(operations).length > 0) {
    repo.setSettingRaw(SETTING_GRAPHQL_IDS_KEY, JSON.stringify(stored));
    appendXSessionEvent(
      repo,
      'graphql_refreshed',
      `Auto-discovery GraphQL memperbarui ${Object.keys(operations).length} operation ID X.`
    );
  }
  return stored;
}
