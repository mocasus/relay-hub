/**
 * Shared rate-limit error + Retry-After parsing for destination adapters.
 *
 * Adapters throw `DestinationRateLimitError` when the platform replies 429 (or
 * an equivalent "too many requests" payload). The delivery worker uses
 * `retryAfterSec` to schedule the next attempt instead of burning a normal
 * retry slot, so a rate-limited destination recovers on the platform's own
 * schedule.
 */
export class DestinationRateLimitError extends Error {
  readonly retryAfterSec: number;

  constructor(message: string, retryAfterSec: number) {
    super(message);
    this.name = 'DestinationRateLimitError';
    this.retryAfterSec = normalizeRetryAfterSec(retryAfterSec);
  }
}

export const MIN_RETRY_AFTER_SEC = 1;
export const MAX_RETRY_AFTER_SEC = 6 * 60 * 60;

export function normalizeRetryAfterSec(value: unknown, fallbackSec = 30): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallbackSec;
  return Math.min(MAX_RETRY_AFTER_SEC, Math.max(MIN_RETRY_AFTER_SEC, Math.ceil(num)));
}

/** Parse an RFC 7231 Retry-After header (delta-seconds or HTTP-date). */
export function parseRetryAfterHeader(res: { headers?: { get?: (name: string) => string | null } }): number | null {
  const raw = res.headers?.get?.('retry-after');
  if (!raw) return null;
  const trimmed = raw.trim();
  const asNumber = Number(trimmed);
  if (Number.isFinite(asNumber)) return normalizeRetryAfterSec(asNumber);
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    const sec = Math.ceil((asDate - Date.now()) / 1000);
    return normalizeRetryAfterSec(sec);
  }
  return null;
}

export function isDestinationRateLimitError(err: unknown): err is DestinationRateLimitError {
  return err instanceof DestinationRateLimitError;
}
