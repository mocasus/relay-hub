import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AnalyticsResponse,
  AppSettings,
  DeliveryRecord,
  DeliveryStatus,
  DestinationConfig,
  DestinationRecord,
  DestinationType,
  ItemRecord,
  MediaAttachment,
  NormalizedPost,
  RelayMode,
  RouteFilters,
  RouteRecord,
  ScheduledPostRecord,
  SourceConfig,
  SourceRecord,
  SourceType,
  WatermarkConfig,
  WhatsAppDriver,
} from '../../shared/types.js';
import { envConfig } from '../config.js';
import { computeContentFingerprint } from '../engine/dedup.js';
import { DEFAULT_WATERMARK_CONFIG, sanitizeWatermarkConfig } from '../engine/watermark.js';

export const DEFAULT_FILTERS: RouteFilters = {
  skipReplies: true,
  skipReposts: true,
  skipQuotes: false,
  combineThreads: false,
  deduplicate: true,
  stripRtPrefix: true,
  mediaOnly: false,
  mediaTypes: 'all',
  includeKeywords: [],
  excludeKeywords: [],
  regexInclude: '',
  regexExclude: '',
  minTextLength: 0,
  maxTextLength: 0,
  stripUrls: false,
  replaceRules: [],
  quietHoursStart: '',
  quietHoursEnd: '',
};

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapSource(row: Record<string, unknown>): SourceRecord {
  return {
    id: String(row.id),
    type: row.type as SourceType,
    name: String(row.name),
    config: parseJson<SourceConfig>(row.config_json, {}),
    pollIntervalSec: Number(row.poll_interval_sec),
    enabled: Boolean(row.enabled),
    seeded: Boolean(row.seeded),
    lastPolledAt: row.last_polled_at ? String(row.last_polled_at) : null,
    lastError: row.last_error ? String(row.last_error) : null,
    createdAt: String(row.created_at),
  };
}

function mapDestination(row: Record<string, unknown>): DestinationRecord {
  return {
    id: String(row.id),
    type: row.type as DestinationType,
    name: String(row.name),
    config: parseJson<DestinationConfig>(row.config_json, {}),
    enabled: Boolean(row.enabled),
    createdAt: String(row.created_at),
  };
}

function mapRoute(row: Record<string, unknown>): RouteRecord {
  const parsed = parseJson<Partial<RouteFilters>>(row.filters_json, {});
  return {
    id: String(row.id),
    sourceId: String(row.source_id),
    destinationId: String(row.destination_id),
    enabled: Boolean(row.enabled),
    autoPublish: Boolean(row.auto_publish),
    template: String(row.template),
    filters: { ...DEFAULT_FILTERS, ...parsed },
    createdAt: String(row.created_at),
  };
}

function mapItem(row: Record<string, unknown>): ItemRecord {
  return {
    id: String(row.id),
    sourceId: String(row.source_id),
    externalId: String(row.external_id),
    authorHandle: String(row.author_handle),
    authorName: String(row.author_name),
    text: String(row.text),
    url: String(row.url),
    media: parseJson<MediaAttachment[]>(row.media_json, []),
    metadata: parseJson<NormalizedPost['metadata']>(row.metadata_json, {}),
    publishedAt: String(row.published_at),
    fetchedAt: String(row.fetched_at),
  };
}

function mapDelivery(row: Record<string, unknown>): DeliveryRecord {
  const base: DeliveryRecord = {
    id: String(row.id),
    routeId: String(row.route_id),
    itemId: String(row.item_id),
    destinationId: String(row.destination_id),
    status: row.status as DeliveryStatus,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    nextAttemptAt: String(row.next_attempt_at),
    externalMessageId: row.external_message_id ? String(row.external_message_id) : null,
    renderedText: row.rendered_text ? String(row.rendered_text) : null,
    lastError: row.last_error ? String(row.last_error) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };

  if (row.item_external_id) {
    base.item = {
      id: String(row.item_id),
      sourceId: String(row.item_source_id),
      externalId: String(row.item_external_id),
      authorHandle: String(row.item_author_handle),
      authorName: String(row.item_author_name),
      text: String(row.item_text),
      url: String(row.item_url),
      media: parseJson<MediaAttachment[]>(row.item_media_json, []),
      metadata: parseJson<NormalizedPost['metadata']>(row.item_metadata_json, {}),
      publishedAt: String(row.item_published_at),
      fetchedAt: String(row.item_fetched_at),
    };
  }
  if (row.destination_name) base.destinationName = String(row.destination_name);
  if (row.destination_type) base.destinationType = row.destination_type as DestinationType;
  if (row.source_name) base.sourceName = String(row.source_name);

  return base;
}

function mapScheduledPost(row: Record<string, unknown>): ScheduledPostRecord {
  const mediaTypeRaw = row.media_type ? String(row.media_type) : null;
  return {
    id: String(row.id),
    title: String(row.title),
    text: String(row.text),
    mediaUrl: row.media_url ? String(row.media_url) : null,
    mediaType: mediaTypeRaw === 'image' || mediaTypeRaw === 'video' ? mediaTypeRaw : null,
    destinationIds: parseJson<string[]>(row.destination_ids_json, []),
    repeatEveryHours: Number(row.repeat_every_hours ?? 0),
    nextRunAt: String(row.next_run_at),
    lastRunAt: row.last_run_at ? String(row.last_run_at) : null,
    runCount: Number(row.run_count ?? 0),
    enabled: Boolean(row.enabled),
    lastError: row.last_error ? String(row.last_error) : null,
    createdAt: String(row.created_at),
  };
}

export class RelayRepository {
  constructor(private readonly db: DatabaseSync) {}

  getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));

    const driverRaw = map.get('waDriver') ?? envConfig.waDriver;
    const waDriver: WhatsAppDriver = driverRaw === 'baileys' ? 'baileys' : 'waha';
    const modeRaw = map.get('relayMode');
    const relayMode: RelayMode =
      modeRaw === 'review' || modeRaw === 'paused' ? modeRaw : 'autopilot';

    return {
      waDriver,
      relayMode,
      wahaBaseUrl: (map.get('wahaBaseUrl') ?? envConfig.wahaBaseUrl).replace(/\/+$/, ''),
      wahaApiKey: map.get('wahaApiKey') ?? envConfig.wahaApiKey,
      wahaSession: map.get('wahaSession') ?? envConfig.wahaSession,
      xAuthToken: map.get('xAuthToken') ?? envConfig.xAuthToken,
      xCt0: map.get('xCt0') ?? envConfig.xCt0,
      minSendDelayMs: Number(map.get('minSendDelayMs') ?? envConfig.minSendDelayMs),
      maxSendJitterMs: Number(map.get('maxSendJitterMs') ?? 5000),
      maxDeliveryAttempts: Math.max(1, Math.min(10, Number(map.get('maxDeliveryAttempts') ?? 4))),
      defaultPollIntervalSec: Math.max(30, Number(map.get('defaultPollIntervalSec') ?? 90)),
      retentionDays: Math.max(1, Number(map.get('retentionDays') ?? 30)),
      alertWebhookUrl: map.get('alertWebhookUrl') ?? '',
      dedupEnabled: map.get('dedupEnabled') !== 'false',
      dedupWindowHours: Math.max(1, Math.min(168, Number(map.get('dedupWindowHours') ?? 48))),
      watermark: sanitizeWatermarkConfig(parseJson(map.get('watermark'), DEFAULT_WATERMARK_CONFIG)),
    };
  }

  updateSettings(
    patch: Partial<Omit<AppSettings, 'watermark'>> & { watermark?: Partial<WatermarkConfig> }
  ): AppSettings {
    const stmt = this.db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `);

    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      if (key === 'watermark' && typeof value === 'object' && value !== null) {
        const current = this.getSettings().watermark;
        const merged = sanitizeWatermarkConfig({ ...current, ...(value as Partial<AppSettings['watermark']>) });
        stmt.run('watermark', JSON.stringify(merged));
        continue;
      }
      stmt.run(key, String(value));
    }

    return this.getSettings();
  }

  listSources(): SourceRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM sources ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map(mapSource);
  }

  getSource(id: string): SourceRecord | null {
    const row = this.db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapSource(row) : null;
  }

  createSource(input: {
    type: SourceType;
    name: string;
    config: SourceConfig;
    pollIntervalSec?: number;
    enabled?: boolean;
  }): SourceRecord {
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO sources (id, type, name, config_json, poll_interval_sec, enabled)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.type,
        input.name,
        JSON.stringify(input.config),
        input.pollIntervalSec ?? 90,
        input.enabled === false ? 0 : 1
      );
    return this.getSource(id)!;
  }

  updateSource(
    id: string,
    patch: Partial<{
      name: string;
      config: SourceConfig;
      pollIntervalSec: number;
      enabled: boolean;
      seeded: boolean;
      lastPolledAt: string | null;
      lastError: string | null;
    }>
  ): SourceRecord | null {
    const current = this.getSource(id);
    if (!current) return null;

    this.db
      .prepare(
        `UPDATE sources
         SET name = ?, config_json = ?, poll_interval_sec = ?, enabled = ?, seeded = ?, last_polled_at = ?, last_error = ?
         WHERE id = ?`
      )
      .run(
        patch.name ?? current.name,
        JSON.stringify(patch.config ?? current.config),
        patch.pollIntervalSec ?? current.pollIntervalSec,
        (patch.enabled ?? current.enabled) ? 1 : 0,
        (patch.seeded ?? current.seeded) ? 1 : 0,
        patch.lastPolledAt !== undefined ? patch.lastPolledAt : current.lastPolledAt,
        patch.lastError !== undefined ? patch.lastError : current.lastError,
        id
      );

    return this.getSource(id);
  }

  deleteSource(id: string): boolean {
    const res = this.db.prepare('DELETE FROM sources WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  listDestinations(): DestinationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM destinations ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map(mapDestination);
  }

  getDestination(id: string): DestinationRecord | null {
    const row = this.db.prepare('SELECT * FROM destinations WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapDestination(row) : null;
  }

  createDestination(input: {
    type: DestinationType;
    name: string;
    config: DestinationConfig;
    enabled?: boolean;
  }): DestinationRecord {
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO destinations (id, type, name, config_json, enabled)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.type,
        input.name,
        JSON.stringify(input.config),
        input.enabled === false ? 0 : 1
      );
    return this.getDestination(id)!;
  }

  updateDestination(
    id: string,
    patch: Partial<{ name: string; config: DestinationConfig; enabled: boolean }>
  ): DestinationRecord | null {
    const current = this.getDestination(id);
    if (!current) return null;

    this.db
      .prepare('UPDATE destinations SET name = ?, config_json = ?, enabled = ? WHERE id = ?')
      .run(
        patch.name ?? current.name,
        JSON.stringify(patch.config ?? current.config),
        (patch.enabled ?? current.enabled) ? 1 : 0,
        id
      );
    return this.getDestination(id);
  }

  deleteDestination(id: string): boolean {
    const res = this.db.prepare('DELETE FROM destinations WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  listRoutes(): RouteRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM routes ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map(mapRoute);
  }

  listRoutesForSource(sourceId: string): RouteRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM routes WHERE source_id = ? AND enabled = 1')
      .all(sourceId) as Record<string, unknown>[];
    return rows.map(mapRoute);
  }

  findRouteByPair(sourceId: string, destinationId: string): RouteRecord | null {
    const row = this.db
      .prepare('SELECT * FROM routes WHERE source_id = ? AND destination_id = ? LIMIT 1')
      .get(sourceId, destinationId) as Record<string, unknown> | undefined;
    return row ? mapRoute(row) : null;
  }

  getRoute(id: string): RouteRecord | null {
    const row = this.db.prepare('SELECT * FROM routes WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapRoute(row) : null;
  }

  createRoute(input: {
    sourceId: string;
    destinationId: string;
    enabled?: boolean;
    autoPublish?: boolean;
    template?: string;
    filters?: Partial<RouteFilters>;
  }): RouteRecord {
    const id = crypto.randomUUID();
    const filters: RouteFilters = { ...DEFAULT_FILTERS, ...(input.filters ?? {}) };
    this.db
      .prepare(
        `INSERT INTO routes (id, source_id, destination_id, enabled, auto_publish, template, filters_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.sourceId,
        input.destinationId,
        input.enabled === false ? 0 : 1,
        input.autoPublish === false ? 0 : 1,
        input.template ?? '{{text}}',
        JSON.stringify(filters)
      );
    return this.getRoute(id)!;
  }

  updateRoute(
    id: string,
    patch: Partial<{
      destinationId: string;
      enabled: boolean;
      autoPublish: boolean;
      template: string;
      filters: Partial<RouteFilters>;
    }>
  ): RouteRecord | null {
    const current = this.getRoute(id);
    if (!current) return null;

    const mergedFilters: RouteFilters = { ...current.filters, ...(patch.filters ?? {}) };
    this.db
      .prepare(
        `UPDATE routes
         SET destination_id = ?, enabled = ?, auto_publish = ?, template = ?, filters_json = ?
         WHERE id = ?`
      )
      .run(
        patch.destinationId ?? current.destinationId,
        (patch.enabled ?? current.enabled) ? 1 : 0,
        (patch.autoPublish ?? current.autoPublish) ? 1 : 0,
        patch.template ?? current.template,
        JSON.stringify(mergedFilters),
        id
      );
    return this.getRoute(id);
  }

  deleteRoute(id: string): boolean {
    const res = this.db.prepare('DELETE FROM routes WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  insertItemIfNew(sourceId: string, post: NormalizedPost): { item: ItemRecord; isNew: boolean } {
    const existing = this.db
      .prepare('SELECT * FROM items WHERE source_id = ? AND external_id = ?')
      .get(sourceId, post.externalId) as Record<string, unknown> | undefined;

    if (existing) {
      return { item: mapItem(existing), isNew: false };
    }

    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO items (
           id, source_id, external_id, author_handle, author_name,
           text, url, media_json, metadata_json, published_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        sourceId,
        post.externalId,
        post.authorHandle,
        post.authorName,
        post.text,
        post.url,
        JSON.stringify(post.media),
        JSON.stringify(post.metadata),
        post.publishedAt
      );

    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    return { item: mapItem(row), isNew: true };
  }

  listItemsBySource(sourceId: string, limit = 20): ItemRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM items WHERE source_id = ? ORDER BY published_at DESC LIMIT ?')
      .all(sourceId, limit) as Record<string, unknown>[];
    return rows.map(mapItem);
  }

  getItem(id: string): ItemRecord | null {
    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapItem(row) : null;
  }

  getDeliveryStatusByExternalIds(
    sourceId: string,
    externalIds: string[]
  ): Map<string, DeliveryStatus> {
    const map = new Map<string, DeliveryStatus>();
    if (externalIds.length === 0) return map;

    const priority: Record<DeliveryStatus, number> = {
      DELIVERED: 6,
      SENDING: 5,
      PENDING: 4,
      DRAFT: 3,
      FAILED: 2,
      SKIPPED: 1,
    };

    const placeholders = externalIds.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT i.external_id AS external_id, d.status AS status
         FROM items i
         JOIN deliveries d ON d.item_id = i.id
         WHERE i.source_id = ? AND i.external_id IN (${placeholders})`
      )
      .all(sourceId, ...externalIds) as Array<{ external_id: string; status: DeliveryStatus }>;

    for (const row of rows) {
      const existing = map.get(row.external_id);
      if (!existing || priority[row.status] > priority[existing]) {
        map.set(row.external_id, row.status);
      }
    }

    return map;
  }

  hasRecentDuplicateForDestination(
    destinationId: string,
    candidate: { text: string; url?: string; excludeItemId?: string },
    windowHours: number
  ): { isDuplicate: boolean; matchedReason?: string } {
    const targetFp = computeContentFingerprint({ text: candidate.text, url: candidate.url });
    if (!targetFp.textHash && !targetFp.canonicalUrl) {
      return { isDuplicate: false };
    }

    const hours = Math.max(1, Math.min(168, Math.floor(windowHours)));
    const rows = this.db
      .prepare(
        `SELECT d.item_id AS item_id, i.text AS item_text, i.url AS item_url, d.rendered_text AS rendered_text
         FROM deliveries d
         LEFT JOIN items i ON i.id = d.item_id
         WHERE d.destination_id = ?
           AND d.status IN ('DELIVERED', 'PENDING', 'SENDING', 'DRAFT')
           AND datetime(d.created_at) >= datetime('now', '-' || ? || ' hours')
         ORDER BY d.created_at DESC
         LIMIT 250`
      )
      .all(destinationId, hours) as Array<{
      item_id: string;
      item_text: string | null;
      item_url: string | null;
      rendered_text: string | null;
    }>;

    for (const row of rows) {
      if (candidate.excludeItemId && row.item_id === candidate.excludeItemId) continue;

      const existingFp = computeContentFingerprint({
        text: row.item_text || row.rendered_text || '',
        url: row.item_url || undefined,
      });

      if (targetFp.canonicalUrl && existingFp.canonicalUrl && targetFp.canonicalUrl === existingFp.canonicalUrl) {
        return { isDuplicate: true, matchedReason: 'URL post yang sama sudah pernah dikirim' };
      }

      if (targetFp.textHash && existingFp.textHash && targetFp.textHash === existingFp.textHash) {
        return { isDuplicate: true, matchedReason: 'Konten teks yang sama sudah pernah dikirim' };
      }
    }

    return { isDuplicate: false };
  }

  enqueueDelivery(input: {
    routeId: string;
    itemId: string;
    destinationId: string;
    status: 'PENDING' | 'DRAFT' | 'SKIPPED';
    renderedText: string;
    lastError?: string | null;
    forceReset?: boolean;
    delaySec?: number;
  }): DeliveryRecord | null {
    const delaySec = Math.max(0, Math.floor(input.delaySec ?? 0));
    const existing = this.db
      .prepare('SELECT id FROM deliveries WHERE route_id = ? AND item_id = ?')
      .get(input.routeId, input.itemId) as { id: string } | undefined;

    if (existing) {
      if (!input.forceReset) return null;
      this.db
        .prepare(
          `UPDATE deliveries
           SET status = ?, attempts = 0, rendered_text = ?, last_error = ?,
               next_attempt_at = datetime('now', '+' || ? || ' seconds'), updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(input.status, input.renderedText, input.lastError ?? null, delaySec, existing.id);
      return this.getDelivery(existing.id);
    }

    const id = crypto.randomUUID();
    const maxAttempts = this.getSettings().maxDeliveryAttempts;
    this.db
      .prepare(
        `INSERT INTO deliveries (
           id, route_id, item_id, destination_id, status, max_attempts, rendered_text, last_error, next_attempt_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+' || ? || ' seconds'))`
      )
      .run(
        id,
        input.routeId,
        input.itemId,
        input.destinationId,
        input.status,
        maxAttempts,
        input.renderedText,
        input.lastError ?? null,
        delaySec
      );

    return this.getDelivery(id);
  }

  getDelivery(id: string): DeliveryRecord | null {
    const row = this.db
      .prepare(
        `SELECT d.*,
                i.source_id AS item_source_id,
                i.external_id AS item_external_id,
                i.author_handle AS item_author_handle,
                i.author_name AS item_author_name,
                i.text AS item_text,
                i.url AS item_url,
                i.media_json AS item_media_json,
                i.metadata_json AS item_metadata_json,
                i.published_at AS item_published_at,
                i.fetched_at AS item_fetched_at,
                dest.name AS destination_name,
                dest.type AS destination_type,
                s.name AS source_name
         FROM deliveries d
         LEFT JOIN items i ON i.id = d.item_id
         LEFT JOIN destinations dest ON dest.id = d.destination_id
         LEFT JOIN sources s ON s.id = i.source_id
         WHERE d.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapDelivery(row) : null;
  }

  listDeliveries(limit = 50, status?: DeliveryStatus): DeliveryRecord[] {
    const whereClause = status ? 'WHERE d.status = ?' : '';
    const sql = `
      SELECT d.*,
             i.source_id AS item_source_id,
             i.external_id AS item_external_id,
             i.author_handle AS item_author_handle,
             i.author_name AS item_author_name,
             i.text AS item_text,
             i.url AS item_url,
             i.media_json AS item_media_json,
             i.metadata_json AS item_metadata_json,
             i.published_at AS item_published_at,
             i.fetched_at AS item_fetched_at,
             dest.name AS destination_name,
             dest.type AS destination_type,
             s.name AS source_name
      FROM deliveries d
      LEFT JOIN items i ON i.id = d.item_id
      LEFT JOIN destinations dest ON dest.id = d.destination_id
      LEFT JOIN sources s ON s.id = i.source_id
      ${whereClause}
      ORDER BY d.created_at DESC
      LIMIT ?
    `;

    const rows = (status
      ? this.db.prepare(sql).all(status, limit)
      : this.db.prepare(sql).all(limit)) as Record<string, unknown>[];
    return rows.map(mapDelivery);
  }

  claimNextPendingDelivery(): DeliveryRecord | null {
    const row = this.db
      .prepare(
        `SELECT id FROM deliveries
         WHERE status = 'PENDING' AND datetime(next_attempt_at) <= datetime('now')
         ORDER BY created_at ASC
         LIMIT 1`
      )
      .get() as { id: string } | undefined;

    if (!row) return null;

    const updated = this.db
      .prepare(
        `UPDATE deliveries
         SET status = 'SENDING', attempts = attempts + 1, updated_at = datetime('now')
         WHERE id = ? AND status = 'PENDING'`
      )
      .run(row.id);

    if (Number(updated.changes) === 0) return null;
    return this.getDelivery(row.id);
  }

  markDeliverySucceeded(id: string, externalMessageId: string): DeliveryRecord | null {
    this.db
      .prepare(
        `UPDATE deliveries
         SET status = 'DELIVERED', external_message_id = ?, last_error = NULL, updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(externalMessageId, id);
    return this.getDelivery(id);
  }

  markDeliveryFailed(id: string, errorMessage: string, retryDelaySec?: number): DeliveryRecord | null {
    if (retryDelaySec !== undefined) {
      this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'PENDING',
               last_error = ?,
               next_attempt_at = datetime('now', '+' || ? || ' seconds'),
               updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(errorMessage, retryDelaySec, id);
    } else {
      this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'FAILED', last_error = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(errorMessage, id);
    }
    return this.getDelivery(id);
  }

  retryDelivery(id: string): DeliveryRecord | null {
    this.db
      .prepare(
        `UPDATE deliveries
         SET status = 'PENDING', attempts = 0, last_error = NULL,
             next_attempt_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(id);
    return this.getDelivery(id);
  }

  approveDraftDelivery(id: string, renderedText?: string): DeliveryRecord | null {
    if (renderedText !== undefined) {
      this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'PENDING', rendered_text = ?, next_attempt_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ? AND status = 'DRAFT'`
        )
        .run(renderedText, id);
    } else {
      this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'PENDING', next_attempt_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ? AND status = 'DRAFT'`
        )
        .run(id);
    }
    return this.getDelivery(id);
  }

  getOverviewCounts() {
    const sourcesRow = this.db
      .prepare(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS active FROM sources`
      )
      .get() as { total: number; active: number | null };

    const destRow = this.db.prepare('SELECT COUNT(*) AS total FROM destinations').get() as {
      total: number;
    };
    const routesRow = this.db
      .prepare('SELECT COUNT(*) AS total FROM routes WHERE enabled = 1')
      .get() as { total: number };

    const delivRow = this.db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'DELIVERED' AND datetime(updated_at) >= datetime('now', '-24 hours') THEN 1 ELSE 0 END) AS delivered24h,
           SUM(CASE WHEN status IN ('PENDING', 'SENDING') THEN 1 ELSE 0 END) AS pending,
           SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
           SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS drafts
         FROM deliveries`
      )
      .get() as {
      delivered24h: number | null;
      pending: number | null;
      failed: number | null;
      drafts: number | null;
    };

    return {
      sources: Number(sourcesRow.total ?? 0),
      activeSources: Number(sourcesRow.active ?? 0),
      destinations: Number(destRow.total ?? 0),
      routes: Number(routesRow.total ?? 0),
      delivered24h: Number(delivRow.delivered24h ?? 0),
      pending: Number(delivRow.pending ?? 0),
      failed: Number(delivRow.failed ?? 0),
      drafts: Number(delivRow.drafts ?? 0),
    };
  }

  getStorageStats(): { totalItems: number; totalDeliveries: number } {
    const itemsRow = this.db.prepare('SELECT COUNT(*) AS total FROM items').get() as { total: number };
    const delivRow = this.db.prepare('SELECT COUNT(*) AS total FROM deliveries').get() as { total: number };
    return {
      totalItems: Number(itemsRow.total ?? 0),
      totalDeliveries: Number(delivRow.total ?? 0),
    };
  }

  cleanupOldRecords(opts: { olderThanDays: number; includeFailed?: boolean }): {
    deletedDeliveries: number;
    deletedItems: number;
  } {
    const days = Math.max(0, Math.floor(opts.olderThanDays));
    const statuses = opts.includeFailed
      ? `('DELIVERED', 'SKIPPED', 'FAILED')`
      : `('DELIVERED', 'SKIPPED')`;

    const delDeliv =
      days === 0
        ? this.db.prepare(`DELETE FROM deliveries WHERE status IN ${statuses}`).run()
        : this.db
            .prepare(
              `DELETE FROM deliveries
               WHERE status IN ${statuses}
                 AND datetime(updated_at) <= datetime('now', '-' || ? || ' days')`
            )
            .run(days);

    // Keep items that are still referenced by deliveries or recent source baselines
    const delItems =
      days === 0
        ? this.db
            .prepare(
              `DELETE FROM items
               WHERE id NOT IN (SELECT item_id FROM deliveries)
                 AND datetime(fetched_at) <= datetime('now', '-7 days')`
            )
            .run()
        : this.db
            .prepare(
              `DELETE FROM items
               WHERE id NOT IN (SELECT item_id FROM deliveries)
                 AND datetime(fetched_at) <= datetime('now', '-' || ? || ' days')`
            )
            .run(days);

    return {
      deletedDeliveries: Number(delDeliv.changes ?? 0),
      deletedItems: Number(delItems.changes ?? 0),
    };
  }

  approveAllDrafts(): number {
    const res = this.db
      .prepare(
        `UPDATE deliveries
         SET status = 'PENDING', next_attempt_at = datetime('now'), updated_at = datetime('now')
         WHERE status = 'DRAFT'`
      )
      .run();
    return Number(res.changes ?? 0);
  }

  retryAllFailed(): number {
    const res = this.db
      .prepare(
        `UPDATE deliveries
         SET status = 'PENDING', attempts = 0, last_error = NULL,
             next_attempt_at = datetime('now'), updated_at = datetime('now')
         WHERE status = 'FAILED'`
      )
      .run();
    return Number(res.changes ?? 0);
  }

  listScheduledPosts(): ScheduledPostRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM scheduled_posts ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map(mapScheduledPost);
  }

  getScheduledPost(id: string): ScheduledPostRecord | null {
    const row = this.db.prepare('SELECT * FROM scheduled_posts WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapScheduledPost(row) : null;
  }

  createScheduledPost(input: {
    title: string;
    text: string;
    mediaUrl?: string | null;
    mediaType?: 'image' | 'video' | null;
    destinationIds: string[];
    repeatEveryHours?: number;
    nextRunAt: string;
    enabled?: boolean;
  }): ScheduledPostRecord {
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO scheduled_posts (
           id, title, text, media_url, media_type, destination_ids_json,
           repeat_every_hours, next_run_at, enabled
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.title,
        input.text,
        input.mediaUrl ?? null,
        input.mediaType ?? null,
        JSON.stringify(input.destinationIds),
        Math.max(0, Math.floor(input.repeatEveryHours ?? 0)),
        input.nextRunAt,
        input.enabled === false ? 0 : 1
      );
    return this.getScheduledPost(id)!;
  }

  updateScheduledPost(
    id: string,
    patch: Partial<{
      title: string;
      text: string;
      mediaUrl: string | null;
      mediaType: 'image' | 'video' | null;
      destinationIds: string[];
      repeatEveryHours: number;
      nextRunAt: string;
      lastRunAt: string | null;
      runCount: number;
      enabled: boolean;
      lastError: string | null;
    }>
  ): ScheduledPostRecord | null {
    const current = this.getScheduledPost(id);
    if (!current) return null;

    this.db
      .prepare(
        `UPDATE scheduled_posts
         SET title = ?, text = ?, media_url = ?, media_type = ?, destination_ids_json = ?,
             repeat_every_hours = ?, next_run_at = ?, last_run_at = ?, run_count = ?,
             enabled = ?, last_error = ?
         WHERE id = ?`
      )
      .run(
        patch.title ?? current.title,
        patch.text ?? current.text,
        patch.mediaUrl !== undefined ? patch.mediaUrl : current.mediaUrl,
        patch.mediaType !== undefined ? patch.mediaType : current.mediaType,
        JSON.stringify(patch.destinationIds ?? current.destinationIds),
        patch.repeatEveryHours !== undefined ? patch.repeatEveryHours : current.repeatEveryHours,
        patch.nextRunAt ?? current.nextRunAt,
        patch.lastRunAt !== undefined ? patch.lastRunAt : current.lastRunAt,
        patch.runCount !== undefined ? patch.runCount : current.runCount,
        (patch.enabled ?? current.enabled) ? 1 : 0,
        patch.lastError !== undefined ? patch.lastError : current.lastError,
        id
      );

    return this.getScheduledPost(id);
  }

  deleteScheduledPost(id: string): boolean {
    const res = this.db.prepare('DELETE FROM scheduled_posts WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  }

  listDueScheduledPosts(): ScheduledPostRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM scheduled_posts
         WHERE enabled = 1 AND datetime(next_run_at) <= datetime('now')
         ORDER BY next_run_at ASC`
      )
      .all() as Record<string, unknown>[];
    return rows.map(mapScheduledPost);
  }

  getAnalytics(): AnalyticsResponse {
    const totals = this.db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
           SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
           SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS drafts,
           SUM(CASE WHEN status IN ('PENDING', 'SENDING') THEN 1 ELSE 0 END) AS pending
         FROM deliveries`
      )
      .get() as {
      delivered: number | null;
      failed: number | null;
      drafts: number | null;
      pending: number | null;
    };

    const totalDelivered = Number(totals.delivered ?? 0);
    const totalFailed = Number(totals.failed ?? 0);
    const totalDrafts = Number(totals.drafts ?? 0);
    const totalPending = Number(totals.pending ?? 0);
    const completed = totalDelivered + totalFailed;
    const successRate = completed > 0 ? Math.round((totalDelivered / completed) * 100) : 100;

    const activeBroadcastsRow = this.db
      .prepare('SELECT COUNT(*) AS total FROM scheduled_posts WHERE enabled = 1')
      .get() as { total: number };

    const dailyRows = this.db
      .prepare(
        `SELECT
           substr(updated_at, 1, 10) AS day,
           SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
           SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed
         FROM deliveries
         WHERE datetime(updated_at) >= datetime('now', '-6 days', 'start of day')
         GROUP BY day`
      )
      .all() as Array<{ day: string; delivered: number | null; failed: number | null }>;

    const dayMap = new Map(
      dailyRows.map((r) => [
        r.day,
        { delivered: Number(r.delivered ?? 0), failed: Number(r.failed ?? 0) },
      ])
    );

    const daily: AnalyticsResponse['daily'] = [];
    let sevenDaySum = 0;
    const fmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit' });
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 86_400_000);
      const isoDay = d.toISOString().slice(0, 10);
      const bucket = dayMap.get(isoDay) ?? { delivered: 0, failed: 0 };
      sevenDaySum += bucket.delivered;
      daily.push({
        date: isoDay,
        label: fmt.format(d),
        delivered: bucket.delivered,
        failed: bucket.failed,
      });
    }

    const topSourceRows = this.db
      .prepare(
        `SELECT s.name AS name, s.type AS type, COUNT(*) AS count
         FROM deliveries d
         JOIN items i ON i.id = d.item_id
         JOIN sources s ON s.id = i.source_id
         WHERE d.status = 'DELIVERED'
         GROUP BY s.id
         ORDER BY count DESC
         LIMIT 5`
      )
      .all() as Array<{ name: string; type: SourceType; count: number }>;

    const topDestRows = this.db
      .prepare(
        `SELECT dest.name AS name, dest.type AS type, COUNT(*) AS count
         FROM deliveries d
         JOIN destinations dest ON dest.id = d.destination_id
         WHERE d.status = 'DELIVERED'
         GROUP BY dest.id
         ORDER BY count DESC
         LIMIT 5`
      )
      .all() as Array<{ name: string; type: DestinationType; count: number }>;

    return {
      summary: {
        totalDelivered,
        totalFailed,
        totalDrafts,
        totalPending,
        successRate,
        avgPerDay: Number((sevenDaySum / 7).toFixed(1)),
        activeBroadcasts: Number(activeBroadcastsRow.total ?? 0),
      },
      daily,
      topSources: topSourceRows.map((r) => ({
        name: String(r.name),
        type: r.type,
        count: Number(r.count),
      })),
      topDestinations: topDestRows.map((r) => ({
        name: String(r.name),
        type: r.type,
        count: Number(r.count),
      })),
    };
  }
}
