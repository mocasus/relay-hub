import type { DestinationRecord, DestinationType, RouteRecord } from '../../shared/types.js';
import type { RelayRepository } from '../db/repositories.js';
import { getDestinationAdapter } from '../adapters/destinations/registry.js';
import type { DestinationAdapter } from '../adapters/destinations/types.js';
import { isDestinationRateLimitError } from '../adapters/destinations/rate-limit.js';
import { hubEvents } from './events.js';
import { logger } from '../logger.js';

export const DEFAULT_DIGEST_MAX_ITEMS = 10;
export const DIGEST_MAX_CHARS = 3900;
const DIGEST_RETRY_BACKOFF_SECONDS = [30, 120, 600, 1800];

export interface DigestComposeEntry {
  text: string;
}

function singleLine(text: string, maxLen = 220): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLen) return flat;
  return `${flat.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Compose one digest message from a batch of queued items.
 * Pure function so it can be unit-tested and previewed.
 */
export function composeDigestMessage(
  items: DigestComposeEntry[],
  opts: { header?: string; maxChars?: number } = {}
): string {
  const maxChars = Math.max(200, opts.maxChars ?? DIGEST_MAX_CHARS);
  const headerTemplate = opts.header?.trim() || '📰 {{count}} update terbaru';

  const lines: string[] = [];
  let used = 0;
  let included = 0;
  for (let i = 0; i < items.length; i += 1) {
    const line = `${i + 1}. ${singleLine(items[i].text)}`;
    if (included > 0 && used + line.length + 2 > maxChars - 40) break;
    lines.push(line);
    used += line.length + 2;
    included += 1;
  }

  const header = headerTemplate.replace(/\{\{\s*count\s*\}\}/gi, String(included));
  const omitted = items.length - included;
  const body = lines.join('\n');
  if (omitted > 0) return `${header}\n\n${body}\n…+${omitted} lainnya`;
  return `${header}\n\n${body}`;
}

function parseSqliteUtc(value: string): number {
  const trimmed = value.trim();
  // SQLite datetime('now') yields "YYYY-MM-DD HH:MM:SS" in UTC (no timezone).
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return Date.parse(`${trimmed.replace(' ', 'T')}Z`);
  }
  return Date.parse(trimmed);
}

export class DigestScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly repo: RelayRepository,
    private readonly dataDir: string,
    private readonly resolveAdapter: (type: DestinationType) => DestinationAdapter = getDestinationAdapter
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** One pass over every digest-enabled route group that is due to flush. */
  async tick(nowMs: number = Date.now()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let flushed = 0;
    try {
      const pending = this.repo.listPendingDeliveriesForDigest();
      const groups = new Map<string, typeof pending>();
      for (const delivery of pending) {
        const key = `${delivery.routeId}::${delivery.destinationId}`;
        const bucket = groups.get(key) ?? [];
        bucket.push(delivery);
        groups.set(key, bucket);
      }

      for (const bucket of groups.values()) {
        const first = bucket[0];
        const route = this.repo.getRoute(first.routeId);
        if (!route) continue;
        const windowMin = Number(route.filters.digestWindowMin ?? 0);
        if (!Number.isFinite(windowMin) || windowMin <= 0) continue;

        const maxItems = Math.min(
          50,
          Math.max(1, Math.floor(Number(route.filters.digestMaxItems ?? DEFAULT_DIGEST_MAX_ITEMS)))
        );
        const dest = this.repo.getDestination(first.destinationId);
        if (!dest || !dest.enabled) continue;
        if (this.repo.getWorkspaceRelayMode(dest.workspaceId) === 'paused') continue;

        const oldestMs = Math.min(...bucket.map((d) => parseSqliteUtc(d.createdAt)));
        const dueByCount = bucket.length >= maxItems;
        const dueByWindow = nowMs - oldestMs >= windowMin * 60_000;
        if (!dueByCount && !dueByWindow) continue;

        const batch = bucket.slice(0, maxItems);
        if (await this.flush(route, dest, batch)) flushed += 1;
      }
    } finally {
      this.running = false;
    }
    return flushed;
  }

  private async flush(
    route: RouteRecord,
    dest: DestinationRecord,
    batch: Array<{ id: string; renderedText: string | null; item?: { text: string } }>
  ): Promise<boolean> {
    const settings = this.repo.getSettings(dest.workspaceId);
    const text = composeDigestMessage(
      batch.map((d) => ({ text: d.renderedText ?? d.item?.text ?? '' })),
      { header: route.filters.digestHeader }
    );

    try {
      const adapter = this.resolveAdapter(dest.type);
      const result = await adapter.publish(
        dest,
        { text, media: [] },
        { settings, dataDir: this.dataDir }
      );
      this.repo.markDeliveriesSucceeded(
        batch.map((d) => d.id),
        result.externalMessageId
      );
      hubEvents.publish('delivery.updated', {
        digest: true,
        count: batch.length,
        status: 'DELIVERED',
        externalMessageId: result.externalMessageId,
      });
      return true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error({ err: error, routeId: route.id, size: batch.length }, 'Digest flush failed');
      if (isDestinationRateLimitError(error)) {
        for (const d of batch) {
          this.repo.rescheduleRateLimitedDelivery(d.id, msg, error.retryAfterSec);
        }
        return false;
      }
      for (let i = 0; i < batch.length; i += 1) {
        const d = batch[i];
        const attempts = this.repo.getDelivery(d.id)?.attempts ?? 0;
        const delaySec =
          DIGEST_RETRY_BACKOFF_SECONDS[Math.min(attempts, DIGEST_RETRY_BACKOFF_SECONDS.length - 1)] ?? 600;
        this.repo.recordDigestFailure(d.id, msg, delaySec);
      }
      hubEvents.publish('delivery.updated', { digest: true, count: batch.length, error: msg });
      return false;
    }
  }
}
