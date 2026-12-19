import crypto from 'node:crypto';
import { decodeHtmlEntities } from '../../shared/html-entities.js';
import type { DatabaseSync } from 'node:sqlite';
import { resolveHashtagMode } from '../../shared/types.js';
import type {
  AnalyticsRange,
  AnalyticsResponse,
  AppSettings,
  DeliveryRecord,
  DeliveryStatus,
  DestinationConfig,
  DestinationHashtagMode,
  DestinationRecord,
  DestinationType,
  DestinationWatermarkMode,
  ItemRecord,
  MediaAttachment,
  MediaUploadRecord,
  NormalizedPost,
  PhoneLookupHistoryRecord,
  PhoneLookupProviderConfig,
  PhoneTagCategory,
  PhoneTagRecord,
  WaBotConfig,
  WaBotLogRecord,
  WaInboxChatSummary,
  WaInboxMessageRecord,
  RelayMode,
  RouteFilters,
  RouteRecord,
  ScheduledPostRecord,
  SourceConfig,
  SourceRecord,
  SourceType,
  WatermarkConfig,
  WhatsAppDriver,
  WorkspaceRecord,
} from '../../shared/types.js';
import { envConfig } from '../config.js';
import {
  areDHashesSimilar,
  computeContentFingerprint,
  hasLeadingPhraseMatch,
  isContentSimilar,
  isGenericAuthorFallback,
  isTextSimilar,
  textSimilarityPercent,
} from '../engine/dedup.js';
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
  stripHashtags: false,
  hashtagAllowlist: [],
  replaceRules: [],
  quietHoursStart: '',
  quietHoursEnd: '',
  digestWindowMin: 0,
  digestMaxItems: 10,
  digestHeader: '',
};

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapWorkspace(row: Record<string, unknown>): WorkspaceRecord {
  const modeRaw = String(row.relay_mode ?? 'autopilot');
  const relayMode: RelayMode =
    modeRaw === 'review' || modeRaw === 'paused' ? modeRaw : 'autopilot';
  return {
    id: String(row.id),
    name: String(row.name),
    relayMode,
    watermark: sanitizeWatermarkConfig(parseJson(row.watermark_json, DEFAULT_WATERMARK_CONFIG)),
    createdAt: String(row.created_at),
  };
}

function mapMediaUpload(row: Record<string, unknown>): MediaUploadRecord {
  const filename = String(row.filename);
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id ?? 'default'),
    kind: row.kind === 'logo' ? 'logo' : 'media',
    filename,
    originalName: String(row.original_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    url: `/api/uploads/file/${encodeURIComponent(filename)}`,
    createdAt: String(row.created_at),
  };
}

function mapSource(row: Record<string, unknown>): SourceRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id ?? 'default'),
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
  const wmModeRaw = String(row.watermark_mode ?? 'inherit');
  const watermarkMode: DestinationWatermarkMode =
    wmModeRaw === 'custom' || wmModeRaw === 'off' ? wmModeRaw : 'inherit';
  const rawWm = row.watermark_json ? parseJson<Partial<WatermarkConfig> | null>(row.watermark_json, null) : null;
  const htRaw = String(row.hashtag_mode ?? 'inherit');
  const hashtagMode: DestinationHashtagMode =
    htRaw === 'keep' || htRaw === 'remove' || htRaw === 'unhash' ? htRaw : 'inherit';
  const hashtagAllowlist = parseJson<string[]>(row.hashtag_allowlist_json, []);
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id ?? 'default'),
    waAccountId: String(row.wa_account_id ?? 'primary'),
    type: row.type as DestinationType,
    name: String(row.name),
    config: parseJson<DestinationConfig>(row.config_json, {}),
    watermarkMode,
    watermarkConfig: rawWm ? sanitizeWatermarkConfig(rawWm) : null,
    hashtagMode,
    hashtagAllowlist: Array.isArray(hashtagAllowlist) ? hashtagAllowlist : [],
    enabled: Boolean(row.enabled),
    createdAt: String(row.created_at),
  };
}

function mapRoute(row: Record<string, unknown>): RouteRecord {
  const parsed = parseJson<Partial<RouteFilters>>(row.filters_json, {});
  const merged: RouteFilters = { ...DEFAULT_FILTERS, ...parsed };
  merged.hashtagMode = resolveHashtagMode(merged);
  merged.stripHashtags = merged.hashtagMode === 'remove';
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id ?? 'default'),
    sourceId: String(row.source_id),
    destinationId: String(row.destination_id),
    enabled: Boolean(row.enabled),
    autoPublish: Boolean(row.auto_publish),
    template: String(row.template),
    filters: merged,
    createdAt: String(row.created_at),
  };
}

function mapItem(row: Record<string, unknown>): ItemRecord {
  return {
    id: String(row.id),
    sourceId: String(row.source_id),
    externalId: String(row.external_id),
    authorHandle: String(row.author_handle),
    authorName: decodeHtmlEntities(String(row.author_name)),
    text: decodeHtmlEntities(String(row.text)),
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
    renderedText: row.rendered_text ? decodeHtmlEntities(String(row.rendered_text)) : null,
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
      authorName: decodeHtmlEntities(String(row.item_author_name)),
      text: decodeHtmlEntities(String(row.item_text)),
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
    workspaceId: String(row.workspace_id ?? 'default'),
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

  getSettings(workspaceId = 'default'): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const ws = this.getWorkspace(workspaceId) ?? this.getWorkspace('default');

    const driverRaw = map.get('waDriver') ?? envConfig.waDriver;
    const waDriver: WhatsAppDriver = driverRaw === 'baileys' ? 'baileys' : 'waha';
    const modeRaw = ws?.relayMode ?? map.get('relayMode');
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
      xTwid: (map.get('xTwid') ?? '').trim(),
      xProxyUrl: (map.get('xProxyUrl') ?? envConfig.xProxyUrl).trim(),
      minSendDelayMs: Number(map.get('minSendDelayMs') ?? envConfig.minSendDelayMs),
      maxSendJitterMs: Number(map.get('maxSendJitterMs') ?? 5000),
      maxDeliveryAttempts: Math.max(1, Math.min(10, Number(map.get('maxDeliveryAttempts') ?? 4))),
      defaultPollIntervalSec: Math.max(30, Number(map.get('defaultPollIntervalSec') ?? 90)),
      retentionDays: Math.max(1, Number(map.get('retentionDays') ?? 30)),
      alertWebhookUrl: map.get('alertWebhookUrl') ?? '',
      dedupEnabled: map.get('dedupEnabled') !== 'false',
      dedupWindowHours: Math.max(1, Math.min(168, Number(map.get('dedupWindowHours') ?? 48))),
      watermark:
        ws?.watermark ??
        sanitizeWatermarkConfig(parseJson(map.get('watermark'), DEFAULT_WATERMARK_CONFIG)),
    };
  }

  updateSettings(
    patch: Partial<Omit<AppSettings, 'watermark'>> & { watermark?: Partial<WatermarkConfig> },
    workspaceId = 'default'
  ): AppSettings {
    const stmt = this.db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `);

    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      if (key === 'relayMode') {
        const mode: RelayMode =
          value === 'review' || value === 'paused' ? value : 'autopilot';
        this.updateWorkspace(workspaceId, { relayMode: mode });
        if (workspaceId === 'default') stmt.run('relayMode', mode);
        continue;
      }
      if (key === 'watermark' && typeof value === 'object' && value !== null) {
        const current = this.getSettings(workspaceId).watermark;
        const merged = sanitizeWatermarkConfig({
          ...current,
          ...(value as Partial<AppSettings['watermark']>),
        });
        this.updateWorkspace(workspaceId, { watermark: merged });
        if (workspaceId === 'default') stmt.run('watermark', JSON.stringify(merged));
        continue;
      }
      if (key === 'waDriver') {
        const nextDriver: WhatsAppDriver = value === 'waha' ? 'waha' : 'baileys';
        stmt.run('waDriver', nextDriver);
        this.db.prepare('UPDATE wa_accounts SET driver = ?').run(nextDriver);
        continue;
      }
      if (key === 'wahaSession') {
        const nextSession = String(value).trim() || 'default';
        stmt.run('wahaSession', nextSession);
        this.db
          .prepare("UPDATE wa_accounts SET waha_session = ? WHERE id = 'primary'")
          .run(nextSession);
        continue;
      }
      stmt.run(key, String(value));
    }

    return this.getSettings(workspaceId);
  }

  getDashboardPasswordHash(): string {
    const row = this.db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('dashboardPasswordHash') as { value?: string } | undefined;
    return (row?.value ?? '').trim();
  }

  getSettingRaw(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get(key) as { value?: string } | undefined;
    return row?.value ?? null;
  }

  setSettingRaw(key: string, value: string | null): void {
    if (value === null) {
      this.db.prepare('DELETE FROM settings WHERE key = ?').run(key);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      )
      .run(key, value);
  }

  setDashboardPasswordHash(hash: string): void {
    const cleaned = hash.trim();
    if (!cleaned) {
      this.db.prepare('DELETE FROM settings WHERE key = ?').run('dashboardPasswordHash');
      return;
    }
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      )
      .run('dashboardPasswordHash', cleaned);
  }

  // Workspaces
  listWorkspaces(): WorkspaceRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM workspaces ORDER BY CASE WHEN id = 'default' THEN 0 ELSE 1 END, created_at ASC")
      .all() as Record<string, unknown>[];
    return rows.map(mapWorkspace);
  }

  getWorkspace(id: string): WorkspaceRecord | null {
    const row = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapWorkspace(row) : null;
  }

  getWorkspaceRelayMode(workspaceId = 'default'): RelayMode {
    return this.getWorkspace(workspaceId)?.relayMode ?? 'autopilot';
  }

  createWorkspace(name: string): WorkspaceRecord {
    const id = `ws-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO workspaces (id, name, relay_mode, watermark_json)
         VALUES (?, ?, 'autopilot', ?)`
      )
      .run(id, name.trim(), JSON.stringify(DEFAULT_WATERMARK_CONFIG));

    // Seed a fresh, isolated WhatsApp account for the new workspace so previous workspace sessions never leak
    const primaryWaId = `wa-${id}`;
    this.db
      .prepare(
        `INSERT OR IGNORE INTO wa_accounts (id, workspace_id, label, driver, waha_session)
         VALUES (?, ?, 'WhatsApp Utama', 'baileys', ?)`
      )
      .run(primaryWaId, id, primaryWaId);

    return this.getWorkspace(id)!;
  }

  updateWorkspace(
    id: string,
    patch: Partial<{ name: string; relayMode: RelayMode; watermark: Partial<WatermarkConfig> }>
  ): WorkspaceRecord | null {
    const current = this.getWorkspace(id);
    if (!current) return null;
    const mergedWm = patch.watermark
      ? sanitizeWatermarkConfig({ ...current.watermark, ...patch.watermark })
      : current.watermark;
    this.db
      .prepare('UPDATE workspaces SET name = ?, relay_mode = ?, watermark_json = ? WHERE id = ?')
      .run(
        patch.name?.trim() || current.name,
        patch.relayMode ?? current.relayMode,
        JSON.stringify(mergedWm),
        id
      );
    return this.getWorkspace(id);
  }

  deleteWorkspace(id: string): boolean {
    if (id === 'default') throw new Error('Default Workspace tidak dapat dihapus');
    this.db.prepare('DELETE FROM routes WHERE workspace_id = ?').run(id);
    this.db.prepare('DELETE FROM sources WHERE workspace_id = ?').run(id);
    this.db.prepare('DELETE FROM destinations WHERE workspace_id = ?').run(id);
    this.db.prepare('DELETE FROM scheduled_posts WHERE workspace_id = ?').run(id);
    this.db.prepare('DELETE FROM media_uploads WHERE workspace_id = ?').run(id);
    this.db.prepare('DELETE FROM wa_accounts WHERE workspace_id = ?').run(id);
    const res = this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  }

  // Multi-Account WhatsApp Pool (isolated per workspace)
  getPrimaryWaAccountId(workspaceId = 'default'): string {
    if (workspaceId === 'default') return 'primary';
    const existing = this.db
      .prepare(
        "SELECT id FROM wa_accounts WHERE workspace_id = ? ORDER BY CASE WHEN id = 'primary' THEN 0 ELSE 1 END, created_at ASC LIMIT 1"
      )
      .get(workspaceId) as { id: string } | undefined;
    if (existing?.id) return existing.id;

    const accId = `wa-${workspaceId}`;
    const currentSettings = this.getSettings();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO wa_accounts (id, workspace_id, label, driver, waha_session)
         VALUES (?, ?, 'WhatsApp Utama', ?, ?)`
      )
      .run(accId, workspaceId, currentSettings.waDriver, accId);
    return accId;
  }

  listWaAccounts(workspaceId?: string): Array<{
    id: string;
    workspaceId: string;
    label: string;
    driver: WhatsAppDriver;
    wahaSession: string;
    createdAt: string;
  }> {
    if (workspaceId) {
      this.getPrimaryWaAccountId(workspaceId);
    }
    const rows = (workspaceId
      ? this.db
          .prepare(
            "SELECT * FROM wa_accounts WHERE workspace_id = ? ORDER BY CASE WHEN id = 'primary' THEN 0 ELSE 1 END, created_at ASC"
          )
          .all(workspaceId)
      : this.db
          .prepare(
            "SELECT * FROM wa_accounts ORDER BY CASE WHEN id = 'primary' THEN 0 ELSE 1 END, created_at ASC"
          )
          .all()) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id ?? 'default'),
      label: String(r.label),
      driver: r.driver === 'waha' ? 'waha' : 'baileys',
      wahaSession: String(r.waha_session ?? 'default'),
      createdAt: String(r.created_at),
    }));
  }

  getWaAccount(id: string) {
    const row = this.db.prepare('SELECT * FROM wa_accounts WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id ?? 'default'),
      label: String(row.label),
      driver: (row.driver === 'waha' ? 'waha' : 'baileys') as WhatsAppDriver,
      wahaSession: String(row.waha_session ?? 'default'),
      createdAt: String(row.created_at),
    };
  }

  createWaAccount(input: {
    workspaceId?: string;
    label: string;
    driver?: WhatsAppDriver;
    wahaSession?: string;
  }) {
    const id = `wa-${crypto.randomUUID().slice(0, 8)}`;
    const workspaceId = input.workspaceId ?? 'default';
    const defaultDriver = this.getSettings().waDriver;
    const driver: WhatsAppDriver =
      input.driver === 'waha' ? 'waha' : input.driver === 'baileys' ? 'baileys' : defaultDriver;
    const wahaSession = input.wahaSession?.trim() || id;
    this.db
      .prepare(
        'INSERT INTO wa_accounts (id, workspace_id, label, driver, waha_session) VALUES (?, ?, ?, ?, ?)'
      )
      .run(id, workspaceId, input.label.trim(), driver, wahaSession);
    return this.getWaAccount(id)!;
  }

  deleteWaAccount(id: string): boolean {
    const acc = this.getWaAccount(id);
    if (!acc) return false;
    const primaryId = this.getPrimaryWaAccountId(acc.workspaceId);
    if (id === 'primary' || id === primaryId) {
      throw new Error('Akun WhatsApp Utama pada workspace ini tidak dapat dihapus');
    }
    this.db
      .prepare('UPDATE destinations SET wa_account_id = ? WHERE wa_account_id = ?')
      .run(primaryId, id);
    const res = this.db.prepare('DELETE FROM wa_accounts WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  }

  // Local Media Upload Library
  listMediaUploads(workspaceId = 'default', kind?: 'media' | 'logo'): MediaUploadRecord[] {
    const rows = (kind
      ? this.db
          .prepare(
            'SELECT * FROM media_uploads WHERE workspace_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 60'
          )
          .all(workspaceId, kind)
      : this.db
          .prepare('SELECT * FROM media_uploads WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 60')
          .all(workspaceId)) as Record<string, unknown>[];
    return rows.map(mapMediaUpload);
  }

  getMediaUpload(id: string): MediaUploadRecord | null {
    const row = this.db.prepare('SELECT * FROM media_uploads WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapMediaUpload(row) : null;
  }

  createMediaUpload(input: {
    workspaceId?: string;
    kind: 'media' | 'logo';
    filename: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
  }): MediaUploadRecord {
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO media_uploads (id, workspace_id, kind, filename, original_name, mime_type, size_bytes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId ?? 'default',
        input.kind,
        input.filename,
        input.originalName,
        input.mimeType,
        input.sizeBytes
      );
    return this.getMediaUpload(id)!;
  }

  deleteMediaUpload(id: string): MediaUploadRecord | null {
    const existing = this.getMediaUpload(id);
    if (!existing) return null;
    this.db.prepare('DELETE FROM media_uploads WHERE id = ?').run(id);
    return existing;
  }

  getEffectiveWatermark(destination: DestinationRecord): WatermarkConfig {
    if (destination.watermarkMode === 'off') {
      return { ...DEFAULT_WATERMARK_CONFIG, enabled: false };
    }
    if (destination.watermarkMode === 'custom' && destination.watermarkConfig) {
      return sanitizeWatermarkConfig({ ...destination.watermarkConfig, enabled: true });
    }
    return this.getSettings(destination.workspaceId).watermark;
  }

  listSources(workspaceId?: string): SourceRecord[] {
    const rows = (workspaceId
      ? this.db
          .prepare('SELECT * FROM sources WHERE workspace_id = ? ORDER BY created_at DESC')
          .all(workspaceId)
      : this.db.prepare('SELECT * FROM sources ORDER BY created_at DESC').all()) as Record<
      string,
      unknown
    >[];
    return rows.map(mapSource);
  }

  getSource(id: string): SourceRecord | null {
    const row = this.db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapSource(row) : null;
  }

  createSource(input: {
    workspaceId?: string;
    type: SourceType;
    name: string;
    config: SourceConfig;
    pollIntervalSec?: number;
    enabled?: boolean;
  }): SourceRecord {
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO sources (id, workspace_id, type, name, config_json, poll_interval_sec, enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId ?? 'default',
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

  listDestinations(workspaceId?: string): DestinationRecord[] {
    const rows = (workspaceId
      ? this.db
          .prepare('SELECT * FROM destinations WHERE workspace_id = ? ORDER BY created_at DESC')
          .all(workspaceId)
      : this.db.prepare('SELECT * FROM destinations ORDER BY created_at DESC').all()) as Record<
      string,
      unknown
    >[];
    return rows.map(mapDestination);
  }

  getDestination(id: string): DestinationRecord | null {
    const row = this.db.prepare('SELECT * FROM destinations WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapDestination(row) : null;
  }

  createDestination(input: {
    workspaceId?: string;
    waAccountId?: string;
    type: DestinationType;
    name: string;
    config: DestinationConfig;
    watermarkMode?: DestinationWatermarkMode;
    watermarkConfig?: Partial<WatermarkConfig> | null;
    hashtagMode?: DestinationHashtagMode;
    hashtagAllowlist?: string[];
    enabled?: boolean;
  }): DestinationRecord {
    const id = crypto.randomUUID();
    const wmMode: DestinationWatermarkMode =
      input.watermarkMode === 'custom' || input.watermarkMode === 'off'
        ? input.watermarkMode
        : 'inherit';
    const wmJson =
      wmMode === 'custom' && input.watermarkConfig
        ? JSON.stringify(sanitizeWatermarkConfig({ ...input.watermarkConfig, enabled: true }))
        : null;
    const htMode: DestinationHashtagMode =
      input.hashtagMode === 'keep' || input.hashtagMode === 'remove' || input.hashtagMode === 'unhash'
        ? input.hashtagMode
        : 'inherit';
    this.db
      .prepare(
        `INSERT INTO destinations (
           id, workspace_id, wa_account_id, type, name, config_json, watermark_mode, watermark_json, hashtag_mode, hashtag_allowlist_json, enabled
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId ?? 'default',
        input.waAccountId?.trim() || 'primary',
        input.type,
        input.name,
        JSON.stringify(input.config),
        wmMode,
        wmJson,
        htMode,
        JSON.stringify(input.hashtagAllowlist ?? []),
        input.enabled === false ? 0 : 1
      );
    return this.getDestination(id)!;
  }

  updateDestination(
    id: string,
    patch: Partial<{
      name: string;
      config: DestinationConfig;
      waAccountId: string;
      watermarkMode: DestinationWatermarkMode;
      watermarkConfig: Partial<WatermarkConfig> | null;
      hashtagMode: DestinationHashtagMode;
      hashtagAllowlist: string[];
      enabled: boolean;
    }>
  ): DestinationRecord | null {
    const current = this.getDestination(id);
    if (!current) return null;

    const nextWmMode = patch.watermarkMode ?? current.watermarkMode;
    let nextWmJson: string | null = current.watermarkConfig
      ? JSON.stringify(current.watermarkConfig)
      : null;
    if (patch.watermarkConfig !== undefined) {
      nextWmJson = patch.watermarkConfig
        ? JSON.stringify(
            sanitizeWatermarkConfig({
              ...(current.watermarkConfig ?? DEFAULT_WATERMARK_CONFIG),
              ...patch.watermarkConfig,
              enabled: true,
            })
          )
        : null;
    }

    const nextHtMode = patch.hashtagMode ?? current.hashtagMode ?? 'inherit';
    const nextHtAllowlist = patch.hashtagAllowlist ?? current.hashtagAllowlist ?? [];
    this.db
      .prepare(
        `UPDATE destinations
         SET name = ?, config_json = ?, wa_account_id = ?, watermark_mode = ?, watermark_json = ?, hashtag_mode = ?, hashtag_allowlist_json = ?, enabled = ?
         WHERE id = ?`
      )
      .run(
        patch.name ?? current.name,
        JSON.stringify(patch.config ?? current.config),
        patch.waAccountId?.trim() || current.waAccountId,
        nextWmMode,
        nextWmJson,
        nextHtMode,
        JSON.stringify(nextHtAllowlist),
        (patch.enabled ?? current.enabled) ? 1 : 0,
        id
      );
    return this.getDestination(id);
  }

  deleteDestination(id: string): boolean {
    const res = this.db.prepare('DELETE FROM destinations WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  listRoutes(workspaceId?: string): RouteRecord[] {
    const rows = (workspaceId
      ? this.db
          .prepare('SELECT * FROM routes WHERE workspace_id = ? ORDER BY created_at DESC')
          .all(workspaceId)
      : this.db.prepare('SELECT * FROM routes ORDER BY created_at DESC').all()) as Record<
      string,
      unknown
    >[];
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
    workspaceId?: string;
    sourceId: string;
    destinationId: string;
    enabled?: boolean;
    autoPublish?: boolean;
    template?: string;
    filters?: Partial<RouteFilters>;
  }): RouteRecord {
    const id = crypto.randomUUID();
    const filters: RouteFilters = { ...DEFAULT_FILTERS, ...(input.filters ?? {}) };
    const wsId =
      input.workspaceId ??
      this.getSource(input.sourceId)?.workspaceId ??
      this.getDestination(input.destinationId)?.workspaceId ??
      'default';
    this.db
      .prepare(
        `INSERT INTO routes (id, workspace_id, source_id, destination_id, enabled, auto_publish, template, filters_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        wsId,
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
      const mapped = mapItem(existing);
      const existingHasVideo = mapped.media.some((m) => m.type === 'video' || m.type === 'gif');
      const incomingHasVideo = post.media.some((m) => m.type === 'video' || m.type === 'gif');
      if (!existingHasVideo && incomingHasVideo) {
        this.db
          .prepare('UPDATE items SET media_json = ? WHERE id = ?')
          .run(JSON.stringify(post.media), mapped.id);
        return { item: { ...mapped, media: post.media }, isNew: false };
      }
      return { item: mapped, isNew: false };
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
    candidate: {
      text: string;
      url?: string;
      media?: MediaAttachment[] | Array<{ url: string }>;
      mediaHashes?: string[];
      excludeItemId?: string;
    },
    windowHours: number
  ): {
    isDuplicate: boolean;
    matchedReason?: string;
    matchedSourceName?: string | null;
    matchKind?: string;
  } {
    const hours = Math.max(1, Math.min(168, Math.floor(windowHours)));
    const candidateFp = computeContentFingerprint({
      text: candidate.text || '',
      url: candidate.url,
      media: candidate.media as Array<{ url: string }> | undefined,
    });
    const candidateMediaHashes = (candidate.mediaHashes ?? []).filter((h) => /^[0-9a-f]{16}$/i.test(h));
    const candidateUrls = Array.from(
      new Set([candidateFp.canonicalUrl, ...candidateFp.urlsInText].filter(Boolean) as string[])
    );
    const candidateGeneric = isGenericAuthorFallback(candidateFp.normalizedText);

    const excludeClause = candidate.excludeItemId ? ' AND d.item_id != ?' : '';
    const exactBaseParams: Array<string | number> = candidate.excludeItemId
      ? [destinationId, hours, candidate.excludeItemId]
      : [destinationId, hours];

    const runExact = (
      condition: string,
      conditionParams: Array<string | number>
    ): { source_name: string | null } | undefined => {
      return this.db
        .prepare(
          `SELECT s.name AS source_name
           FROM deliveries d
           LEFT JOIN items i ON i.id = d.item_id
           LEFT JOIN sources s ON s.id = i.source_id
           WHERE d.destination_id = ?
             AND d.status IN ('DELIVERED', 'PENDING', 'SENDING', 'DRAFT')
             AND d.created_at >= datetime('now', '-' || ? || ' hours')${excludeClause}
             AND ${condition}
           ORDER BY d.created_at DESC
           LIMIT 1`
        )
        .get(...exactBaseParams, ...conditionParams) as { source_name: string | null } | undefined;
    };

    if (candidateUrls.length) {
      const placeholders = candidateUrls.map(() => '?').join(', ');
      const hit = runExact(`d.canonical_url IN (${placeholders})`, candidateUrls);
      if (hit) {
        return {
          isDuplicate: true,
          matchedReason: 'URL sama',
          matchedSourceName: hit.source_name ?? null,
          matchKind: 'url',
        };
      }
    }

    if (candidateFp.titleHash && !candidateGeneric) {
      const hit = runExact('d.title_hash = ?', [candidateFp.titleHash]);
      if (hit) {
        return {
          isDuplicate: true,
          matchedReason: 'judul sama',
          matchedSourceName: hit.source_name ?? null,
          matchKind: 'title',
        };
      }
    }

    if (candidateFp.textHash && !candidateGeneric) {
      const hit = runExact('d.content_hash = ?', [candidateFp.textHash]);
      if (hit) {
        return {
          isDuplicate: true,
          matchedReason: 'teks sama',
          matchedSourceName: hit.source_name ?? null,
          matchKind: 'text',
        };
      }
    }

    const scanParams: Array<string | number> = candidate.excludeItemId
      ? [destinationId, hours, candidate.excludeItemId]
      : [destinationId, hours];
    const rows = this.db
      .prepare(
        `SELECT d.item_id AS item_id,
                i.text AS item_text,
                i.url AS item_url,
                i.media_json AS item_media_json,
                d.rendered_text AS rendered_text,
                d.content_hash AS content_hash,
                d.title_hash AS title_hash,
                d.canonical_url AS canonical_url,
                d.media_hashes AS media_hashes,
                s.name AS source_name
         FROM deliveries d
         LEFT JOIN items i ON i.id = d.item_id
         LEFT JOIN sources s ON s.id = i.source_id
         WHERE d.destination_id = ?
           AND d.status IN ('DELIVERED', 'PENDING', 'SENDING', 'DRAFT')
           AND d.created_at >= datetime('now', '-' || ? || ' hours')${excludeClause}
         ORDER BY d.created_at DESC
         LIMIT 500`
      )
      .all(...scanParams) as Array<{
      item_id: string;
      item_text: string | null;
      item_url: string | null;
      item_media_json: string | null;
      rendered_text: string | null;
      content_hash: string | null;
      title_hash: string | null;
      canonical_url: string | null;
      media_hashes: string | null;
      source_name: string | null;
    }>;

    type BestMatch = { rank: number; matchedReason: string; matchedSourceName: string | null; matchKind: string };
    const bestHolder: { best: BestMatch | null } = { best: null };
    const consider = (rank: number, matchedReason: string, matchKind: string, sourceName: string | null) => {
      if (!bestHolder.best || rank < bestHolder.best.rank) {
        bestHolder.best = { rank, matchedReason, matchKind, matchedSourceName: sourceName ?? null };
      }
    };

    for (const row of rows) {
      if (candidate.excludeItemId && row.item_id === candidate.excludeItemId) continue;

      let rowMedia: Array<{ url: string }> = [];
      try {
        const parsed = row.item_media_json ? JSON.parse(row.item_media_json) : [];
        if (Array.isArray(parsed)) {
          rowMedia = parsed.filter((m) => m && typeof m.url === 'string');
        }
      } catch {
        rowMedia = [];
      }

      let rowMediaHashes: string[] = [];
      if (row.media_hashes) {
        try {
          const parsed = JSON.parse(row.media_hashes);
          if (Array.isArray(parsed)) {
            rowMediaHashes = parsed.filter((h): h is string => typeof h === 'string' && /^[0-9a-f]{16}$/i.test(h));
          }
        } catch {
          rowMediaHashes = [];
        }
      }

      const rowRawText = row.item_text || row.rendered_text || '';
      const rowFp = computeContentFingerprint({
        text: rowRawText,
        url: row.item_url || undefined,
        media: rowMedia,
      });
      const rowGeneric = isGenericAuthorFallback(rowFp.normalizedText);
      const rowCanonical = row.canonical_url || rowFp.canonicalUrl;
      const rowTitleHash = row.title_hash || rowFp.titleHash;
      const rowTextHash = row.content_hash || rowFp.textHash;

      const rowUrls = new Set([rowCanonical, ...rowFp.urlsInText].filter(Boolean) as string[]);
      if (candidateUrls.some((u) => rowUrls.has(u))) {
        consider(0, 'URL sama', 'url', row.source_name);
      }

      if (
        !candidateGeneric &&
        !rowGeneric &&
        candidateFp.titleHash &&
        rowTitleHash &&
        candidateFp.titleHash === rowTitleHash
      ) {
        consider(1, 'judul sama', 'title', row.source_name);
      }

      if (
        !candidateGeneric &&
        !rowGeneric &&
        candidateFp.textHash &&
        rowTextHash &&
        candidateFp.textHash === rowTextHash
      ) {
        consider(2, 'teks sama', 'text', row.source_name);
      }

      if (
        candidateMediaHashes.length &&
        rowMediaHashes.length &&
        candidateMediaHashes.some((ch) => rowMediaHashes.some((rh) => areDHashesSimilar(ch, rh, 6)))
      ) {
        consider(2.5, 'gambar identik', 'image-dhash', row.source_name);
      }

      if (
        candidateFp.mediaKeys.length &&
        rowFp.mediaKeys.length &&
        candidateFp.mediaKeys.some((k) => rowFp.mediaKeys.includes(k))
      ) {
        consider(3, 'media sama', 'media', row.source_name);
      }

      if (!candidateGeneric && !rowGeneric && candidateFp.tokens.length && rowFp.tokens.length) {
        if (isTextSimilar(candidateFp.tokens, rowFp.tokens)) {
          const pct = textSimilarityPercent(candidateFp.tokens, rowFp.tokens);
          consider(4, `isi mirip ${pct}%`, 'similarity', row.source_name);
        } else if (isContentSimilar(candidateFp.contentTokens, rowFp.contentTokens)) {
          const pct = textSimilarityPercent(candidateFp.contentTokens, rowFp.contentTokens);
          consider(4.5, `topik mirip ${pct}%`, 'content-similarity', row.source_name);
        } else if (hasLeadingPhraseMatch(candidate.text || '', rowRawText, 4)) {
          consider(5, 'judul topik sama', 'leading-phrase', row.source_name);
        }
      }
    }

    if (bestHolder.best) {
      return {
        isDuplicate: true,
        matchedReason: bestHolder.best.matchedReason,
        matchedSourceName: bestHolder.best.matchedSourceName,
        matchKind: bestHolder.best.matchKind,
      };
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
    contentHash?: string | null;
    titleHash?: string | null;
    canonicalUrl?: string | null;
    mediaHashes?: string[] | null;
  }): DeliveryRecord | null {
    const delaySec = Math.max(0, Math.floor(input.delaySec ?? 0));
    const mediaHashesJson =
      input.mediaHashes && input.mediaHashes.length > 0 ? JSON.stringify(input.mediaHashes) : null;
    const existing = this.db
      .prepare('SELECT id FROM deliveries WHERE route_id = ? AND item_id = ?')
      .get(input.routeId, input.itemId) as { id: string } | undefined;

    if (existing) {
      if (!input.forceReset) return null;
      this.db
        .prepare(
          `UPDATE deliveries
           SET status = ?, attempts = 0, rendered_text = ?, last_error = ?,
               content_hash = COALESCE(?, content_hash),
               title_hash = COALESCE(?, title_hash),
               canonical_url = COALESCE(?, canonical_url),
               media_hashes = COALESCE(?, media_hashes),
               next_attempt_at = datetime('now', '+' || ? || ' seconds'), updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(
          input.status,
          input.renderedText,
          input.lastError ?? null,
          input.contentHash ?? null,
          input.titleHash ?? null,
          input.canonicalUrl ?? null,
          mediaHashesJson,
          delaySec,
          existing.id
        );
      return this.getDelivery(existing.id);
    }

    const id = crypto.randomUUID();
    const maxAttempts = this.getSettings().maxDeliveryAttempts;
    this.db
      .prepare(
        `INSERT INTO deliveries (
           id, route_id, item_id, destination_id, status, max_attempts, rendered_text, last_error, content_hash, title_hash, canonical_url, media_hashes, next_attempt_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+' || ? || ' seconds'))`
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
        input.contentHash ?? null,
        input.titleHash ?? null,
        input.canonicalUrl ?? null,
        mediaHashesJson,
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

  listDeliveries(limit = 50, status?: DeliveryStatus, workspaceId?: string): DeliveryRecord[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (status) {
      if (status === 'PENDING') {
        clauses.push("d.status IN ('PENDING', 'SENDING')");
      } else {
        clauses.push('d.status = ?');
        params.push(status);
      }
    }
    if (workspaceId) {
      clauses.push('dest.workspace_id = ?');
      params.push(workspaceId);
    }
    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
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

    params.push(limit);
    const rows = this.db.prepare(sql).all(...params) as Record<string, unknown>[];
    return rows.map(mapDelivery);
  }

  claimNextPendingDelivery(): DeliveryRecord | null {
    const row = this.db
      .prepare(
        `SELECT d.id FROM deliveries d
         LEFT JOIN destinations dest ON dest.id = d.destination_id
         LEFT JOIN workspaces w ON w.id = dest.workspace_id
         LEFT JOIN routes r ON r.id = d.route_id
         WHERE d.status = 'PENDING'
           AND datetime(d.next_attempt_at) <= datetime('now')
           AND COALESCE(w.relay_mode, 'autopilot') != 'paused'
           AND COALESCE(json_extract(r.filters_json, '$.digestWindowMin'), 0) <= 0
         ORDER BY d.created_at ASC, d.rowid ASC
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

  /** Mark several deliveries as delivered by the same digest message. */
  markDeliveriesSucceeded(ids: string[], externalMessageId: string): void {
    if (ids.length === 0) return;
    const stmt = this.db.prepare(
      `UPDATE deliveries
       SET status = 'DELIVERED', external_message_id = ?, last_error = NULL, updated_at = datetime('now')
       WHERE id = ?`
    );
    for (const id of ids) stmt.run(externalMessageId, id);
  }

  /**
   * Record a failed digest attempt: bump the attempt counter for each delivery
   * and reschedule with backoff, or mark FAILED once attempts are exhausted.
   */
  recordDigestFailure(id: string, errorMessage: string, retryDelaySec?: number): DeliveryRecord | null {
    const current = this.getDelivery(id);
    if (!current) return null;
    const attempts = current.attempts + 1;
    if (retryDelaySec !== undefined && attempts < current.maxAttempts) {
      this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'PENDING',
               attempts = ?,
               last_error = ?,
               next_attempt_at = datetime('now', '+' || ? || ' seconds'),
               updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(attempts, errorMessage, Math.max(1, Math.floor(retryDelaySec)), id);
    } else {
      this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'FAILED', attempts = ?, last_error = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(attempts, errorMessage, id);
    }
    return this.getDelivery(id);
  }

  /**
   * Pending deliveries belonging to digest-enabled routes, ordered oldest first
   * so the scheduler can batch them per route+destination.
   */
  listPendingDeliveriesForDigest(): DeliveryRecord[] {
    const rows = this.db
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
         JOIN routes r ON r.id = d.route_id
         LEFT JOIN items i ON i.id = d.item_id
         LEFT JOIN destinations dest ON dest.id = d.destination_id
         LEFT JOIN sources s ON s.id = i.source_id
         WHERE d.status = 'PENDING'
           AND r.enabled = 1
           AND COALESCE(json_extract(r.filters_json, '$.digestWindowMin'), 0) > 0
           AND datetime(d.next_attempt_at) <= datetime('now')
         ORDER BY d.created_at ASC, d.rowid ASC
         LIMIT 500`
      )
      .all() as Record<string, unknown>[];
    return rows.map(mapDelivery);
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

  /**
   * Reschedule a delivery that could not be attempted because the destination
   * is rate-limited. Does not consume a retry attempt — the platform, not the
   * destination config, owns the backoff.
   */
  rescheduleRateLimitedDelivery(
    id: string,
    errorMessage: string,
    retryDelaySec: number
  ): DeliveryRecord | null {
    const delaySec = Math.max(1, Math.floor(retryDelaySec));
    this.db
      .prepare(
        `UPDATE deliveries
         SET status = 'PENDING',
             attempts = CASE WHEN attempts > 0 THEN attempts - 1 ELSE 0 END,
             last_error = ?,
             next_attempt_at = datetime('now', '+' || ? || ' seconds'),
             updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(errorMessage, delaySec, id);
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

  sendDeliveryNow(id: string): DeliveryRecord | null {
    this.db
      .prepare(
        `UPDATE deliveries
         SET next_attempt_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ? AND status = 'PENDING'`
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

  updateDraftText(id: string, renderedText: string): DeliveryRecord | null {
    this.db
      .prepare(
        `UPDATE deliveries
         SET rendered_text = ?, updated_at = datetime('now')
         WHERE id = ? AND status = 'DRAFT'`
      )
      .run(renderedText, id);
    return this.getDelivery(id);
  }

  getDeliveryCounts(workspaceId?: string): {
    all: number;
    delivered: number;
    pending: number;
    draft: number;
    failed: number;
    skipped: number;
  } {
    const row = (workspaceId
      ? this.db
          .prepare(
            `SELECT
               COUNT(*) AS total,
               SUM(CASE WHEN d.status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
               SUM(CASE WHEN d.status IN ('PENDING', 'SENDING') THEN 1 ELSE 0 END) AS pending,
               SUM(CASE WHEN d.status = 'DRAFT' THEN 1 ELSE 0 END) AS draft,
               SUM(CASE WHEN d.status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN d.status = 'SKIPPED' THEN 1 ELSE 0 END) AS skipped
             FROM deliveries d
             LEFT JOIN destinations dest ON dest.id = d.destination_id
             WHERE dest.workspace_id = ?`
          )
          .get(workspaceId)
      : this.db
          .prepare(
            `SELECT
               COUNT(*) AS total,
               SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
               SUM(CASE WHEN status IN ('PENDING', 'SENDING') THEN 1 ELSE 0 END) AS pending,
               SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS draft,
               SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN status = 'SKIPPED' THEN 1 ELSE 0 END) AS skipped
             FROM deliveries`
          )
          .get()) as {
      total: number;
      delivered: number | null;
      pending: number | null;
      draft: number | null;
      failed: number | null;
      skipped: number | null;
    };

    return {
      all: Number(row?.total ?? 0),
      delivered: Number(row?.delivered ?? 0),
      pending: Number(row?.pending ?? 0),
      draft: Number(row?.draft ?? 0),
      failed: Number(row?.failed ?? 0),
      skipped: Number(row?.skipped ?? 0),
    };
  }

  skipDelivery(id: string, reason?: string): DeliveryRecord | null {
    const note = reason?.trim() || 'Ditolak / dilewati secara manual dari Queue';
    this.db
      .prepare(
        `UPDATE deliveries
         SET status = 'SKIPPED', last_error = ?, updated_at = datetime('now')
         WHERE id = ? AND status IN ('DRAFT', 'PENDING', 'FAILED')`
      )
      .run(note, id);
    return this.getDelivery(id);
  }

  deleteDelivery(id: string): boolean {
    const res = this.db.prepare('DELETE FROM deliveries WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  batchDeliveries(
    ids: string[],
    action: 'approve' | 'retry' | 'skip' | 'delete',
    workspaceId?: string
  ): number {
    const uniqueIds = Array.from(new Set(ids.filter((v) => typeof v === 'string' && v.trim())));
    if (uniqueIds.length === 0) return 0;

    const placeholders = uniqueIds.map(() => '?').join(', ');
    const wsClause = workspaceId
      ? ' AND destination_id IN (SELECT id FROM destinations WHERE workspace_id = ?)'
      : '';
    const params = workspaceId ? [...uniqueIds, workspaceId] : uniqueIds;

    if (action === 'approve') {
      const res = this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'PENDING', next_attempt_at = datetime('now'), updated_at = datetime('now')
           WHERE id IN (${placeholders}) AND status = 'DRAFT'${wsClause}`
        )
        .run(...params);
      return Number(res.changes);
    }

    if (action === 'retry') {
      const res = this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'PENDING', attempts = 0, last_error = NULL,
               next_attempt_at = datetime('now'), updated_at = datetime('now')
           WHERE id IN (${placeholders}) AND status IN ('FAILED', 'SKIPPED')${wsClause}`
        )
        .run(...params);
      return Number(res.changes);
    }

    if (action === 'skip') {
      const res = this.db
        .prepare(
          `UPDATE deliveries
           SET status = 'SKIPPED', last_error = 'Ditolak / dilewati secara massal dari Queue',
               updated_at = datetime('now')
           WHERE id IN (${placeholders}) AND status IN ('DRAFT', 'PENDING', 'FAILED')${wsClause}`
        )
        .run(...params);
      return Number(res.changes);
    }

    const res = this.db
      .prepare(`DELETE FROM deliveries WHERE id IN (${placeholders})${wsClause}`)
      .run(...params);
    return Number(res.changes);
  }

  getOverviewCounts(workspaceId?: string) {
    const sourcesRow = (workspaceId
      ? this.db
          .prepare(
            `SELECT COUNT(*) AS total, SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS active
             FROM sources WHERE workspace_id = ?`
          )
          .get(workspaceId)
      : this.db
          .prepare(
            `SELECT COUNT(*) AS total, SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS active FROM sources`
          )
          .get()) as { total: number; active: number | null };

    const destRow = (workspaceId
      ? this.db.prepare('SELECT COUNT(*) AS total FROM destinations WHERE workspace_id = ?').get(workspaceId)
      : this.db.prepare('SELECT COUNT(*) AS total FROM destinations').get()) as { total: number };
    const routesRow = (workspaceId
      ? this.db
          .prepare('SELECT COUNT(*) AS total FROM routes WHERE enabled = 1 AND workspace_id = ?')
          .get(workspaceId)
      : this.db.prepare('SELECT COUNT(*) AS total FROM routes WHERE enabled = 1').get()) as {
      total: number;
    };

    const delivRow = (workspaceId
      ? this.db
          .prepare(
            `SELECT
               SUM(CASE WHEN d.status = 'DELIVERED' AND datetime(d.updated_at) >= datetime('now', '-24 hours') THEN 1 ELSE 0 END) AS delivered24h,
               SUM(CASE WHEN d.status IN ('PENDING', 'SENDING') THEN 1 ELSE 0 END) AS pending,
               SUM(CASE WHEN d.status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN d.status = 'DRAFT' THEN 1 ELSE 0 END) AS drafts
             FROM deliveries d
             JOIN destinations dest ON dest.id = d.destination_id
             WHERE dest.workspace_id = ?`
          )
          .get(workspaceId)
      : this.db
          .prepare(
            `SELECT
               SUM(CASE WHEN status = 'DELIVERED' AND datetime(updated_at) >= datetime('now', '-24 hours') THEN 1 ELSE 0 END) AS delivered24h,
               SUM(CASE WHEN status IN ('PENDING', 'SENDING') THEN 1 ELSE 0 END) AS pending,
               SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS drafts
             FROM deliveries`
          )
          .get()) as {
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

  approveAllDrafts(workspaceId?: string): number {
    const res = workspaceId
      ? this.db
          .prepare(
            `UPDATE deliveries
             SET status = 'PENDING', next_attempt_at = datetime('now'), updated_at = datetime('now')
             WHERE status = 'DRAFT'
               AND destination_id IN (SELECT id FROM destinations WHERE workspace_id = ?)`
          )
          .run(workspaceId)
      : this.db
          .prepare(
            `UPDATE deliveries
             SET status = 'PENDING', next_attempt_at = datetime('now'), updated_at = datetime('now')
             WHERE status = 'DRAFT'`
          )
          .run();
    return Number(res.changes ?? 0);
  }

  retryAllFailed(workspaceId?: string): number {
    const res = workspaceId
      ? this.db
          .prepare(
            `UPDATE deliveries
             SET status = 'PENDING', attempts = 0, last_error = NULL,
                 next_attempt_at = datetime('now'), updated_at = datetime('now')
             WHERE status = 'FAILED'
               AND destination_id IN (SELECT id FROM destinations WHERE workspace_id = ?)`
          )
          .run(workspaceId)
      : this.db
          .prepare(
            `UPDATE deliveries
             SET status = 'PENDING', attempts = 0, last_error = NULL,
                 next_attempt_at = datetime('now'), updated_at = datetime('now')
             WHERE status = 'FAILED'`
          )
          .run();
    return Number(res.changes ?? 0);
  }

  listScheduledPosts(workspaceId?: string): ScheduledPostRecord[] {
    const rows = (workspaceId
      ? this.db
          .prepare('SELECT * FROM scheduled_posts WHERE workspace_id = ? ORDER BY created_at DESC')
          .all(workspaceId)
      : this.db
          .prepare('SELECT * FROM scheduled_posts ORDER BY created_at DESC')
          .all()) as Record<string, unknown>[];
    return rows.map(mapScheduledPost);
  }

  getScheduledPost(id: string): ScheduledPostRecord | null {
    const row = this.db.prepare('SELECT * FROM scheduled_posts WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapScheduledPost(row) : null;
  }

  createScheduledPost(input: {
    workspaceId?: string;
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
           id, workspace_id, title, text, media_url, media_type, destination_ids_json,
           repeat_every_hours, next_run_at, enabled
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId ?? 'default',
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

  getAnalytics(workspaceId?: string, range: AnalyticsRange = '7d'): AnalyticsResponse {
    const safeRange: AnalyticsRange =
      range === '24h' || range === '30d' ? range : '7d';
    const sinceIso =
      safeRange === '24h'
        ? new Date(Date.now() - 24 * 3_600_000).toISOString()
        : safeRange === '30d'
          ? new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10) + 'T00:00:00.000Z'
          : new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10) + 'T00:00:00.000Z';

    const totals = (workspaceId
      ? this.db
          .prepare(
            `SELECT
               SUM(CASE WHEN d.status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
               SUM(CASE WHEN d.status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN d.status = 'DRAFT' THEN 1 ELSE 0 END) AS drafts,
               SUM(CASE WHEN d.status IN ('PENDING', 'SENDING') THEN 1 ELSE 0 END) AS pending
             FROM deliveries d
             JOIN destinations dest ON dest.id = d.destination_id
             WHERE dest.workspace_id = ?
               AND datetime(d.updated_at) >= datetime(?)`
          )
          .get(workspaceId, sinceIso)
      : this.db
          .prepare(
            `SELECT
               SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
               SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS drafts,
               SUM(CASE WHEN status IN ('PENDING', 'SENDING') THEN 1 ELSE 0 END) AS pending
             FROM deliveries
             WHERE datetime(updated_at) >= datetime(?)`
          )
          .get(sinceIso)) as {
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

    const activeBroadcastsRow = (workspaceId
      ? this.db
          .prepare('SELECT COUNT(*) AS total FROM scheduled_posts WHERE enabled = 1 AND workspace_id = ?')
          .get(workspaceId)
      : this.db.prepare('SELECT COUNT(*) AS total FROM scheduled_posts WHERE enabled = 1').get()) as {
      total: number;
    };

    const daily: AnalyticsResponse['daily'] = [];
    let rangeDeliveredSum = 0;

    if (safeRange === '24h') {
      const hourRows = (workspaceId
        ? this.db
            .prepare(
              `SELECT
                 substr(replace(d.updated_at, ' ', 'T'), 1, 13) AS bucket,
                 SUM(CASE WHEN d.status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
                 SUM(CASE WHEN d.status = 'FAILED' THEN 1 ELSE 0 END) AS failed
               FROM deliveries d
               JOIN destinations dest ON dest.id = d.destination_id
               WHERE dest.workspace_id = ?
                 AND datetime(d.updated_at) >= datetime(?)
               GROUP BY bucket`
            )
            .all(workspaceId, sinceIso)
        : this.db
            .prepare(
              `SELECT
                 substr(replace(updated_at, ' ', 'T'), 1, 13) AS bucket,
                 SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
                 SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed
               FROM deliveries
               WHERE datetime(updated_at) >= datetime(?)
               GROUP BY bucket`
            )
            .all(sinceIso)) as Array<{ bucket: string; delivered: number | null; failed: number | null }>;

      const hourMap = new Map(
        hourRows.map((r) => [
          r.bucket,
          { delivered: Number(r.delivered ?? 0), failed: Number(r.failed ?? 0) },
        ])
      );
      const now = Date.now();
      for (let i = 23; i >= 0; i -= 1) {
        const d = new Date(now - i * 3_600_000);
        const key = d.toISOString().slice(0, 13);
        const bucket = hourMap.get(key) ?? { delivered: 0, failed: 0 };
        rangeDeliveredSum += bucket.delivered;
        const hh = String(d.getHours()).padStart(2, '0');
        daily.push({
          date: `${key}:00`,
          label: `${hh}:00`,
          delivered: bucket.delivered,
          failed: bucket.failed,
        });
      }
    } else {
      const daysCount = safeRange === '30d' ? 30 : 7;
      const dailyRows = (workspaceId
        ? this.db
            .prepare(
              `SELECT
                 substr(d.updated_at, 1, 10) AS day,
                 SUM(CASE WHEN d.status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
                 SUM(CASE WHEN d.status = 'FAILED' THEN 1 ELSE 0 END) AS failed
               FROM deliveries d
               JOIN destinations dest ON dest.id = d.destination_id
               WHERE dest.workspace_id = ?
                 AND datetime(d.updated_at) >= datetime(?)
               GROUP BY day`
            )
            .all(workspaceId, sinceIso)
        : this.db
            .prepare(
              `SELECT
                 substr(updated_at, 1, 10) AS day,
                 SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
                 SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed
               FROM deliveries
               WHERE datetime(updated_at) >= datetime(?)
               GROUP BY day`
            )
            .all(sinceIso)) as Array<{ day: string; delivered: number | null; failed: number | null }>;

      const dayMap = new Map(
        dailyRows.map((r) => [
          r.day,
          { delivered: Number(r.delivered ?? 0), failed: Number(r.failed ?? 0) },
        ])
      );

      const fmt =
        safeRange === '30d'
          ? new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short' })
          : new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit' });
      for (let i = daysCount - 1; i >= 0; i -= 1) {
        const d = new Date(Date.now() - i * 86_400_000);
        const isoDay = d.toISOString().slice(0, 10);
        const bucket = dayMap.get(isoDay) ?? { delivered: 0, failed: 0 };
        rangeDeliveredSum += bucket.delivered;
        daily.push({
          date: isoDay,
          label: fmt.format(d),
          delivered: bucket.delivered,
          failed: bucket.failed,
        });
      }
    }

    const platformRows = (workspaceId
      ? this.db
          .prepare(
            `SELECT
               dest.type AS type,
               SUM(CASE WHEN d.status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
               SUM(CASE WHEN d.status = 'FAILED' THEN 1 ELSE 0 END) AS failed
             FROM deliveries d
             JOIN destinations dest ON dest.id = d.destination_id
             WHERE dest.workspace_id = ?
               AND datetime(d.updated_at) >= datetime(?)
               AND d.status IN ('DELIVERED', 'FAILED')
             GROUP BY dest.type
             ORDER BY delivered DESC`
          )
          .all(workspaceId, sinceIso)
      : this.db
          .prepare(
            `SELECT
               dest.type AS type,
               SUM(CASE WHEN d.status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered,
               SUM(CASE WHEN d.status = 'FAILED' THEN 1 ELSE 0 END) AS failed
             FROM deliveries d
             JOIN destinations dest ON dest.id = d.destination_id
             WHERE datetime(d.updated_at) >= datetime(?)
               AND d.status IN ('DELIVERED', 'FAILED')
             GROUP BY dest.type
             ORDER BY delivered DESC`
          )
          .all(sinceIso)) as Array<{
      type: DestinationType;
      delivered: number | null;
      failed: number | null;
    }>;

    const failureRows = (workspaceId
      ? this.db
          .prepare(
            `SELECT
               COALESCE(NULLIF(TRIM(d.last_error), ''), 'Error pengiriman tidak diketahui') AS reason,
               COUNT(*) AS count,
               MAX(d.updated_at) AS last_seen_at
             FROM deliveries d
             JOIN destinations dest ON dest.id = d.destination_id
             WHERE dest.workspace_id = ?
               AND d.status = 'FAILED'
               AND datetime(d.updated_at) >= datetime(?)
             GROUP BY reason
             ORDER BY count DESC, last_seen_at DESC
             LIMIT 5`
          )
          .all(workspaceId, sinceIso)
      : this.db
          .prepare(
            `SELECT
               COALESCE(NULLIF(TRIM(last_error), ''), 'Error pengiriman tidak diketahui') AS reason,
               COUNT(*) AS count,
               MAX(updated_at) AS last_seen_at
             FROM deliveries
             WHERE status = 'FAILED'
               AND datetime(updated_at) >= datetime(?)
             GROUP BY reason
             ORDER BY count DESC, last_seen_at DESC
             LIMIT 5`
          )
          .all(sinceIso)) as Array<{ reason: string; count: number; last_seen_at: string }>;

    const heatmapRaw = (workspaceId
      ? this.db
          .prepare(
            `SELECT d.updated_at AS ts
             FROM deliveries d
             JOIN destinations dest ON dest.id = d.destination_id
             WHERE dest.workspace_id = ?
               AND d.status = 'DELIVERED'
               AND datetime(d.updated_at) >= datetime(?)`
          )
          .all(workspaceId, sinceIso)
      : this.db
          .prepare(
            `SELECT updated_at AS ts
             FROM deliveries
             WHERE status = 'DELIVERED'
               AND datetime(updated_at) >= datetime(?)`
          )
          .all(sinceIso)) as Array<{ ts: string }>;

    const hourCounts = new Array<number>(24).fill(0);
    for (const row of heatmapRaw) {
      const normalizedTs = row.ts.includes('T') ? row.ts : `${row.ts.replace(' ', 'T')}Z`;
      const parsed = new Date(normalizedTs);
      if (!Number.isNaN(parsed.getTime())) {
        hourCounts[parsed.getHours()] += 1;
      }
    }
    const hourlyHeatmap = hourCounts.map((count, hour) => ({ hour, count }));

    const topSourceRows = (workspaceId
      ? this.db
          .prepare(
            `SELECT s.name AS name, s.type AS type, COUNT(*) AS count
             FROM deliveries d
             JOIN items i ON i.id = d.item_id
             JOIN sources s ON s.id = i.source_id
             WHERE d.status = 'DELIVERED'
               AND s.workspace_id = ?
               AND datetime(d.updated_at) >= datetime(?)
             GROUP BY s.id
             ORDER BY count DESC
             LIMIT 5`
          )
          .all(workspaceId, sinceIso)
      : this.db
          .prepare(
            `SELECT s.name AS name, s.type AS type, COUNT(*) AS count
             FROM deliveries d
             JOIN items i ON i.id = d.item_id
             JOIN sources s ON s.id = i.source_id
             WHERE d.status = 'DELIVERED'
               AND datetime(d.updated_at) >= datetime(?)
             GROUP BY s.id
             ORDER BY count DESC
             LIMIT 5`
          )
          .all(sinceIso)) as Array<{ name: string; type: SourceType; count: number }>;

    const topDestRows = (workspaceId
      ? this.db
          .prepare(
            `SELECT dest.name AS name, dest.type AS type, COUNT(*) AS count
             FROM deliveries d
             JOIN destinations dest ON dest.id = d.destination_id
             WHERE d.status = 'DELIVERED'
               AND dest.workspace_id = ?
               AND datetime(d.updated_at) >= datetime(?)
             GROUP BY dest.id
             ORDER BY count DESC
             LIMIT 5`
          )
          .all(workspaceId, sinceIso)
      : this.db
          .prepare(
            `SELECT dest.name AS name, dest.type AS type, COUNT(*) AS count
             FROM deliveries d
             JOIN destinations dest ON dest.id = d.destination_id
             WHERE d.status = 'DELIVERED'
               AND datetime(d.updated_at) >= datetime(?)
             GROUP BY dest.id
             ORDER BY count DESC
             LIMIT 5`
          )
          .all(sinceIso)) as Array<{ name: string; type: DestinationType; count: number }>;

    const divisor = safeRange === '24h' ? 1 : safeRange === '30d' ? 30 : 7;

    return {
      range: safeRange,
      summary: {
        totalDelivered,
        totalFailed,
        totalDrafts,
        totalPending,
        successRate,
        avgPerDay: Number((rangeDeliveredSum / divisor).toFixed(1)),
        activeBroadcasts: Number(activeBroadcastsRow.total ?? 0),
      },
      daily,
      platformBreakdown: platformRows.map((r) => ({
        type: r.type,
        delivered: Number(r.delivered ?? 0),
        failed: Number(r.failed ?? 0),
      })),
      topFailureReasons: failureRows.map((r) => ({
        reason: String(r.reason),
        count: Number(r.count),
        lastSeenAt: String(r.last_seen_at),
      })),
      hourlyHeatmap,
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

  // Phone Lookup Tags & History
  listPhoneTags(normalizedPhone: string, workspaceId = 'default'): PhoneTagRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM phone_tags
         WHERE workspace_id = ? AND normalized_phone = ?
         ORDER BY created_at DESC`
      )
      .all(workspaceId, normalizedPhone) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      normalizedPhone: String(r.normalized_phone),
      label: String(r.label),
      category: String(r.category) as PhoneTagCategory,
      note: r.note ? String(r.note) : null,
      source: (r.source === 'wa_business' || r.source === 'system' ? r.source : 'manual') as PhoneTagRecord['source'],
      createdAt: String(r.created_at),
    }));
  }

  searchPhoneTags(query: string, workspaceId = 'default', limit = 50): PhoneTagRecord[] {
    const q = query.trim();
    const rows = (q
      ? this.db
          .prepare(
            `SELECT * FROM phone_tags
             WHERE workspace_id = ?
               AND (normalized_phone LIKE ? OR LOWER(label) LIKE LOWER(?) OR LOWER(COALESCE(note, '')) LIKE LOWER(?))
             ORDER BY created_at DESC
             LIMIT ?`
          )
          .all(workspaceId, `%${q}%`, `%${q}%`, `%${q}%`, limit)
      : this.db
          .prepare(
            `SELECT * FROM phone_tags
             WHERE workspace_id = ?
             ORDER BY created_at DESC
             LIMIT ?`
          )
          .all(workspaceId, limit)) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      normalizedPhone: String(r.normalized_phone),
      label: String(r.label),
      category: String(r.category) as PhoneTagCategory,
      note: r.note ? String(r.note) : null,
      source: (r.source === 'wa_business' || r.source === 'system' ? r.source : 'manual') as PhoneTagRecord['source'],
      createdAt: String(r.created_at),
    }));
  }

  addPhoneTag(input: {
    workspaceId?: string;
    normalizedPhone: string;
    label: string;
    category?: PhoneTagCategory;
    note?: string | null;
    source?: 'manual' | 'wa_business' | 'system';
  }): PhoneTagRecord {
    const id = crypto.randomUUID();
    const ws = input.workspaceId ?? 'default';
    const category = input.category ?? 'other';
    const source = input.source ?? 'manual';
    const note = input.note?.trim() || null;
    this.db
      .prepare(
        `INSERT INTO phone_tags (id, workspace_id, normalized_phone, label, category, note, source)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, ws, input.normalizedPhone, input.label.trim(), category, note, source);

    const row = this.db.prepare('SELECT * FROM phone_tags WHERE id = ?').get(id) as Record<string, unknown>;
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      normalizedPhone: String(row.normalized_phone),
      label: String(row.label),
      category: String(row.category) as PhoneTagCategory,
      note: row.note ? String(row.note) : null,
      source,
      createdAt: String(row.created_at),
    };
  }

  deletePhoneTag(id: string, workspaceId?: string): boolean {
    const res = workspaceId
      ? this.db.prepare('DELETE FROM phone_tags WHERE id = ? AND workspace_id = ?').run(id, workspaceId)
      : this.db.prepare('DELETE FROM phone_tags WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  recordPhoneLookupHistory(input: {
    workspaceId?: string;
    normalizedPhone: string;
    displayPhone: string;
    countryName: string;
    carrierName: string;
    waRegistered: boolean | null;
    waBusinessName?: string | null;
  }): void {
    const ws = input.workspaceId ?? 'default';
    const id = crypto.randomUUID();
    const waReg = input.waRegistered === null ? null : input.waRegistered ? 1 : 0;
    this.db
      .prepare(
        `INSERT INTO phone_lookup_history (
           id, workspace_id, normalized_phone, display_phone, country_name, carrier_name, wa_registered, wa_business_name, last_checked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(workspace_id, normalized_phone) DO UPDATE SET
           display_phone = excluded.display_phone,
           country_name = excluded.country_name,
           carrier_name = excluded.carrier_name,
           wa_registered = excluded.wa_registered,
           wa_business_name = excluded.wa_business_name,
           last_checked_at = datetime('now')`
      )
      .run(
        id,
        ws,
        input.normalizedPhone,
        input.displayPhone,
        input.countryName,
        input.carrierName,
        waReg,
        input.waBusinessName ?? null
      );
  }

  listPhoneLookupHistory(workspaceId = 'default', limit = 25): PhoneLookupHistoryRecord[] {
    const rows = this.db
      .prepare(
        `SELECT h.*,
                (SELECT COUNT(*) FROM phone_tags t
                 WHERE t.workspace_id = h.workspace_id AND t.normalized_phone = h.normalized_phone) AS tag_count
         FROM phone_lookup_history h
         WHERE h.workspace_id = ?
         ORDER BY h.last_checked_at DESC
         LIMIT ?`
      )
      .all(workspaceId, limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      normalizedPhone: String(r.normalized_phone),
      displayPhone: String(r.display_phone),
      countryName: String(r.country_name),
      carrierName: String(r.carrier_name),
      waRegistered: r.wa_registered === null || r.wa_registered === undefined ? null : Number(r.wa_registered) === 1,
      waBusinessName: r.wa_business_name ? String(r.wa_business_name) : null,
      tagCount: Number(r.tag_count ?? 0),
      lastCheckedAt: String(r.last_checked_at),
    }));
  }

  getPhoneLookupConfig(): PhoneLookupProviderConfig {
    const raw = this.getSettingRaw('phoneLookupProviders');
    const defaults: PhoneLookupProviderConfig = {
      ipqsApiKey: '',
      abstractApiKey: '',
      customLookupUrl: '',
      customLookupHeaderName: '',
      customLookupHeaderValue: '',
    };
    if (!raw) return defaults;
    try {
      const parsed = JSON.parse(raw) as Partial<PhoneLookupProviderConfig>;
      return {
        ipqsApiKey: typeof parsed.ipqsApiKey === 'string' ? parsed.ipqsApiKey : '',
        abstractApiKey: typeof parsed.abstractApiKey === 'string' ? parsed.abstractApiKey : '',
        customLookupUrl: typeof parsed.customLookupUrl === 'string' ? parsed.customLookupUrl : '',
        customLookupHeaderName:
          typeof parsed.customLookupHeaderName === 'string' ? parsed.customLookupHeaderName : '',
        customLookupHeaderValue:
          typeof parsed.customLookupHeaderValue === 'string' ? parsed.customLookupHeaderValue : '',
      };
    } catch {
      return defaults;
    }
  }

  savePhoneLookupConfig(patch: Partial<PhoneLookupProviderConfig>): PhoneLookupProviderConfig {
    const current = this.getPhoneLookupConfig();
    const next: PhoneLookupProviderConfig = {
      ipqsApiKey: patch.ipqsApiKey !== undefined ? patch.ipqsApiKey.trim() : current.ipqsApiKey,
      abstractApiKey: patch.abstractApiKey !== undefined ? patch.abstractApiKey.trim() : current.abstractApiKey,
      customLookupUrl: patch.customLookupUrl !== undefined ? patch.customLookupUrl.trim() : current.customLookupUrl,
      customLookupHeaderName:
        patch.customLookupHeaderName !== undefined
          ? patch.customLookupHeaderName.trim()
          : current.customLookupHeaderName,
      customLookupHeaderValue:
        patch.customLookupHeaderValue !== undefined
          ? patch.customLookupHeaderValue.trim()
          : current.customLookupHeaderValue,
    };
    this.setSettingRaw('phoneLookupProviders', JSON.stringify(next));
    return next;
  }

  getDefaultWaBotConfig(): WaBotConfig {
    return {
      enabled: true,
      accountId: 'primary',
      prefix: '.',
      ownerPhones: ['6285701530561', '6281389841713'],
      allowSelfAccount: true,
      allowedUsers: [],
      allowedGroups: [],
      postDestinationIds: [],
      autoDownloadLinks: true,
      interactiveButtons: true,
      modules: {
        relayControl: true,
        downloader: true,
        stickers: true,
        phoneLookup: true,
        groupTools: true,
      },
      stickerPackName: 'RelayHub',
      stickerAuthor: 'mocasus',
      sendReactions: true,
    };
  }

  getWaBotConfig(): WaBotConfig {
    const defaults = this.getDefaultWaBotConfig();
    const raw = this.getSettingRaw('waBotConfig');
    if (!raw) return defaults;
    try {
      const parsed = JSON.parse(raw) as Partial<WaBotConfig>;
      const ownerPhones = Array.isArray(parsed.ownerPhones)
        ? Array.from(
            new Set(
              parsed.ownerPhones
                .map((p) => String(p).replace(/\D/g, ''))
                .filter((d) => d.length >= 8)
            )
          )
        : defaults.ownerPhones;
      const allowedUsers = Array.isArray(parsed.allowedUsers)
        ? parsed.allowedUsers
            .map((u) => ({
              phone: String(u?.phone ?? '').replace(/\D/g, ''),
              label: typeof u?.label === 'string' && u.label.trim() ? u.label.trim().slice(0, 60) : undefined,
            }))
            .filter((u) => u.phone.length >= 8 && !ownerPhones.includes(u.phone))
        : defaults.allowedUsers;
      const allowedGroups = Array.isArray(parsed.allowedGroups)
        ? parsed.allowedGroups
            .map((g) => ({
              jid: String(g?.jid ?? '').trim(),
              name: typeof g?.name === 'string' && g.name.trim() ? g.name.trim().slice(0, 100) : String(g?.jid ?? ''),
              allowAllMembers: Boolean(g?.allowAllMembers),
            }))
            .filter((g) => g.jid.endsWith('@g.us'))
        : defaults.allowedGroups;
      const postDestinationIds = Array.isArray(parsed.postDestinationIds)
        ? Array.from(new Set(parsed.postDestinationIds.map((id) => String(id).trim()).filter(Boolean)))
        : defaults.postDestinationIds;
      const prefix =
        typeof parsed.prefix === 'string' && parsed.prefix.trim().length >= 1 && parsed.prefix.trim().length <= 2
          ? parsed.prefix.trim()
          : defaults.prefix;
      return {
        enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : defaults.enabled,
        accountId:
          typeof parsed.accountId === 'string' && parsed.accountId.trim()
            ? parsed.accountId.trim()
            : defaults.accountId,
        prefix,
        ownerPhones: ownerPhones.length > 0 ? ownerPhones : defaults.ownerPhones,
        allowSelfAccount:
          parsed.allowSelfAccount !== undefined ? Boolean(parsed.allowSelfAccount) : defaults.allowSelfAccount,
        allowedUsers,
        allowedGroups,
        postDestinationIds,
        autoDownloadLinks:
          parsed.autoDownloadLinks !== undefined ? Boolean(parsed.autoDownloadLinks) : defaults.autoDownloadLinks,
        interactiveButtons:
          parsed.interactiveButtons !== undefined ? Boolean(parsed.interactiveButtons) : defaults.interactiveButtons,
        modules: {
          relayControl:
            parsed.modules?.relayControl !== undefined
              ? Boolean(parsed.modules.relayControl)
              : defaults.modules.relayControl,
          downloader:
            parsed.modules?.downloader !== undefined
              ? Boolean(parsed.modules.downloader)
              : defaults.modules.downloader,
          stickers:
            parsed.modules?.stickers !== undefined
              ? Boolean(parsed.modules.stickers)
              : defaults.modules.stickers,
          phoneLookup:
            parsed.modules?.phoneLookup !== undefined
              ? Boolean(parsed.modules.phoneLookup)
              : defaults.modules.phoneLookup,
          groupTools:
            parsed.modules?.groupTools !== undefined
              ? Boolean(parsed.modules.groupTools)
              : defaults.modules.groupTools,
        },
        stickerPackName:
          typeof parsed.stickerPackName === 'string' && parsed.stickerPackName.trim()
            ? parsed.stickerPackName.trim().slice(0, 48)
            : defaults.stickerPackName,
        stickerAuthor:
          typeof parsed.stickerAuthor === 'string' && parsed.stickerAuthor.trim()
            ? parsed.stickerAuthor.trim().slice(0, 48)
            : defaults.stickerAuthor,
        sendReactions:
          parsed.sendReactions !== undefined ? Boolean(parsed.sendReactions) : defaults.sendReactions,
      };
    } catch {
      return defaults;
    }
  }

  saveWaBotConfig(patch: Partial<WaBotConfig>): WaBotConfig {
    const current = this.getWaBotConfig();
    const merged: WaBotConfig = {
      ...current,
      ...patch,
      modules: {
        ...current.modules,
        ...(patch.modules ?? {}),
      },
    };
    this.setSettingRaw('waBotConfig', JSON.stringify(merged));
    return this.getWaBotConfig();
  }

  recordWaBotLog(entry: {
    workspaceId?: string;
    senderPhone: string;
    senderRole: 'owner' | 'user' | 'group_member';
    chatType: 'dm' | 'self' | 'group';
    chatName: string;
    command: string;
    status: 'ok' | 'error';
    durationMs: number;
    error?: string | null;
  }): WaBotLogRecord {
    const id = crypto.randomUUID();
    const workspaceId = entry.workspaceId || 'default';
    this.db
      .prepare(
        `INSERT INTO wa_bot_logs (
           id, workspace_id, sender_phone, sender_role, chat_type, chat_name, command, status, duration_ms, error
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        workspaceId,
        entry.senderPhone,
        entry.senderRole,
        entry.chatType,
        entry.chatName.slice(0, 100),
        entry.command.slice(0, 200),
        entry.status,
        Math.max(0, Math.round(entry.durationMs)),
        entry.error ? entry.error.slice(0, 400) : null
      );
    // Keep table bounded to latest 200 entries
    this.db
      .prepare(
        `DELETE FROM wa_bot_logs
         WHERE id NOT IN (
           SELECT id FROM wa_bot_logs ORDER BY created_at DESC, rowid DESC LIMIT 200
         )`
      )
      .run();
    const row = this.db
      .prepare('SELECT * FROM wa_bot_logs WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      senderPhone: String(row.sender_phone),
      senderRole: String(row.sender_role) as WaBotLogRecord['senderRole'],
      chatType: String(row.chat_type) as WaBotLogRecord['chatType'],
      chatName: String(row.chat_name ?? ''),
      command: String(row.command),
      status: String(row.status) === 'error' ? 'error' : 'ok',
      durationMs: Number(row.duration_ms ?? 0),
      error: row.error ? String(row.error) : null,
      createdAt: String(row.created_at),
    };
  }

  listWaBotLogs(limit = 50): WaBotLogRecord[] {
    const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT * FROM wa_bot_logs ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(safeLimit) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      senderPhone: String(row.sender_phone),
      senderRole: String(row.sender_role) as WaBotLogRecord['senderRole'],
      chatType: String(row.chat_type) as WaBotLogRecord['chatType'],
      chatName: String(row.chat_name ?? ''),
      command: String(row.command),
      status: String(row.status) === 'error' ? 'error' : 'ok',
      durationMs: Number(row.duration_ms ?? 0),
      error: row.error ? String(row.error) : null,
      createdAt: String(row.created_at),
    }));
  }

  clearWaBotLogs(): void {
    this.db.prepare('DELETE FROM wa_bot_logs').run();
  }

  recordWaInboxMessage(entry: {
    id?: string;
    accountId?: string;
    chatJid: string;
    chatType: 'dm' | 'group' | 'self';
    senderPhone?: string | null;
    senderName?: string | null;
    direction: 'in' | 'out';
    body: string;
    mediaType?: WaInboxMessageRecord['mediaType'];
    isRead?: boolean;
  }): WaInboxMessageRecord {
    const id = entry.id?.trim() || crypto.randomUUID();
    const accountId = entry.accountId || 'primary';
    const isReadInt = entry.isRead || entry.direction === 'out' ? 1 : 0;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO wa_inbox_messages (
           id, account_id, chat_jid, chat_type, sender_phone, sender_name, direction, body, media_type, is_read
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        accountId,
        entry.chatJid,
        entry.chatType,
        entry.senderPhone ? entry.senderPhone.replace(/\D/g, '').slice(0, 24) : null,
        (entry.senderName ?? '').trim().slice(0, 100),
        entry.direction,
        entry.body.slice(0, 4000),
        entry.mediaType ?? null,
        isReadInt
      );
    // Keep inbox bounded to latest 1,500 messages
    this.db
      .prepare(
        `DELETE FROM wa_inbox_messages
         WHERE id NOT IN (
           SELECT id FROM wa_inbox_messages ORDER BY created_at DESC, rowid DESC LIMIT 1500
         )`
      )
      .run();
    const row = this.db
      .prepare('SELECT * FROM wa_inbox_messages WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return this.mapInboxRow(row);
  }

  private mapInboxRow(row: Record<string, unknown>): WaInboxMessageRecord {
    const mt = row.media_type ? String(row.media_type) : null;
    const validMt =
      mt === 'image' || mt === 'video' || mt === 'audio' || mt === 'sticker' || mt === 'document'
        ? mt
        : null;
    return {
      id: String(row.id),
      accountId: String(row.account_id ?? 'primary'),
      chatJid: String(row.chat_jid),
      chatType: (String(row.chat_type) === 'group'
        ? 'group'
        : String(row.chat_type) === 'self'
          ? 'self'
          : 'dm') as WaInboxMessageRecord['chatType'],
      senderPhone: row.sender_phone ? String(row.sender_phone) : null,
      senderName: String(row.sender_name ?? ''),
      direction: String(row.direction) === 'out' ? 'out' : 'in',
      body: String(row.body ?? ''),
      mediaType: validMt,
      isRead: Number(row.is_read ?? 0) === 1,
      createdAt: String(row.created_at),
    };
  }

  listWaInboxChats(opts?: { type?: 'all' | 'dm' | 'group'; limit?: number }): WaInboxChatSummary[] {
    const type = opts?.type ?? 'all';
    const limit = Math.min(100, Math.max(1, Math.floor(opts?.limit ?? 50)));
    const whereClause =
      type === 'dm'
        ? "WHERE chat_type = 'dm'"
        : type === 'group'
          ? "WHERE chat_type = 'group'"
          : "WHERE chat_type IN ('dm', 'group')";

    const rows = this.db
      .prepare(
        `SELECT * FROM wa_inbox_messages ${whereClause} ORDER BY created_at DESC, rowid DESC LIMIT 1500`
      )
      .all() as Array<Record<string, unknown>>;

    const byChat = new Map<string, WaInboxChatSummary>();
    for (const raw of rows) {
      const msg = this.mapInboxRow(raw);
      const existing = byChat.get(msg.chatJid);
      if (!existing) {
        byChat.set(msg.chatJid, {
          accountId: msg.accountId,
          chatJid: msg.chatJid,
          chatType: msg.chatType,
          senderPhone: msg.senderPhone,
          senderName: msg.senderName || msg.senderPhone || msg.chatJid.split('@')[0],
          lastMessage: msg.body || (msg.mediaType ? `[${msg.mediaType}]` : ''),
          lastDirection: msg.direction,
          lastMediaType: msg.mediaType,
          lastAt: msg.createdAt,
          unreadCount: msg.direction === 'in' && !msg.isRead ? 1 : 0,
          messageCount: 1,
        });
      } else {
        existing.messageCount += 1;
        if (msg.direction === 'in' && !msg.isRead) {
          existing.unreadCount += 1;
        }
        if (!existing.senderPhone && msg.senderPhone) {
          existing.senderPhone = msg.senderPhone;
        }
        if (
          msg.direction === 'in' &&
          msg.senderName &&
          (existing.senderName === existing.senderPhone || existing.senderName === existing.chatJid.split('@')[0])
        ) {
          existing.senderName = msg.senderName;
        }
      }
    }
    return Array.from(byChat.values()).slice(0, limit);
  }

  listWaInboxMessages(chatJid: string, limit = 80): WaInboxMessageRecord[] {
    const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
    const rows = this.db
      .prepare(
        `SELECT * FROM wa_inbox_messages
         WHERE chat_jid = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?`
      )
      .all(chatJid, safeLimit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapInboxRow(r)).reverse();
  }

  markWaInboxChatRead(chatJid: string): void {
    this.db
      .prepare("UPDATE wa_inbox_messages SET is_read = 1 WHERE chat_jid = ? AND direction = 'in' AND is_read = 0")
      .run(chatJid);
  }

  getWaInboxUnreadTotal(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM wa_inbox_messages WHERE direction = 'in' AND is_read = 0 AND chat_type IN ('dm', 'group')")
      .get() as { cnt?: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  clearWaInbox(): void {
    this.db.prepare('DELETE FROM wa_inbox_messages').run();
  }
}
