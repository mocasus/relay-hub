import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { computeContentFingerprint } from '../engine/dedup.js';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  relay_mode TEXT NOT NULL DEFAULT 'autopilot',
  watermark_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wa_accounts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  label TEXT NOT NULL,
  driver TEXT NOT NULL DEFAULT 'baileys',
  waha_session TEXT NOT NULL DEFAULT 'default',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS media_uploads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  kind TEXT NOT NULL DEFAULT 'media',
  filename TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL,
  poll_interval_sec INTEGER NOT NULL DEFAULT 90,
  enabled INTEGER NOT NULL DEFAULT 1,
  seeded INTEGER NOT NULL DEFAULT 0,
  last_polled_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS destinations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  wa_account_id TEXT NOT NULL DEFAULT 'primary',
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL,
  watermark_mode TEXT NOT NULL DEFAULT 'inherit',
  watermark_json TEXT,
  hashtag_mode TEXT NOT NULL DEFAULT 'inherit',
  hashtag_allowlist_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS routes (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  destination_id TEXT NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  auto_publish INTEGER NOT NULL DEFAULT 1,
  template TEXT NOT NULL DEFAULT '{{text}}',
  filters_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  author_handle TEXT NOT NULL,
  author_name TEXT NOT NULL,
  text TEXT NOT NULL,
  url TEXT NOT NULL,
  media_json TEXT NOT NULL DEFAULT '[]',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  published_at TEXT NOT NULL,
  fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(source_id, external_id)
);

CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY,
  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  destination_id TEXT NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4,
  next_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
  external_message_id TEXT,
  rendered_text TEXT,
  last_error TEXT,
  content_hash TEXT,
  title_hash TEXT,
  canonical_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(route_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_deliveries_queue
  ON deliveries(status, next_attempt_at);

CREATE INDEX IF NOT EXISTS idx_items_source_published
  ON items(source_id, published_at DESC);


CREATE TABLE IF NOT EXISTS scheduled_posts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  media_url TEXT,
  media_type TEXT,
  destination_ids_json TEXT NOT NULL DEFAULT '[]',
  repeat_every_hours INTEGER NOT NULL DEFAULT 0,
  next_run_at TEXT NOT NULL,
  last_run_at TEXT,
  run_count INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS phone_tags (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  normalized_phone TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  note TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS phone_lookup_history (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  normalized_phone TEXT NOT NULL,
  display_phone TEXT NOT NULL,
  country_name TEXT NOT NULL,
  carrier_name TEXT NOT NULL,
  wa_registered INTEGER,
  wa_business_name TEXT,
  last_checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(workspace_id, normalized_phone)
);

CREATE TABLE IF NOT EXISTS wa_bot_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  sender_phone TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  chat_type TEXT NOT NULL,
  chat_name TEXT NOT NULL DEFAULT '',
  command TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ok',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wa_bot_logs_created
  ON wa_bot_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS wa_inbox_messages (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'primary',
  chat_jid TEXT NOT NULL,
  chat_type TEXT NOT NULL DEFAULT 'dm',
  sender_phone TEXT,
  sender_name TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'in',
  body TEXT NOT NULL DEFAULT '',
  media_type TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wa_inbox_chat_created
  ON wa_inbox_messages(chat_jid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wa_inbox_type_created
  ON wa_inbox_messages(chat_type, created_at DESC);
`;

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

function runV2Migrations(db: DatabaseSync): void {
  ensureColumn(db, 'wa_accounts', 'workspace_id', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn(db, 'sources', 'workspace_id', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn(db, 'destinations', 'workspace_id', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn(db, 'destinations', 'wa_account_id', "TEXT NOT NULL DEFAULT 'primary'");
  ensureColumn(db, 'destinations', 'watermark_mode', "TEXT NOT NULL DEFAULT 'inherit'");
  ensureColumn(db, 'destinations', 'watermark_json', 'TEXT');
  ensureColumn(db, 'destinations', 'hashtag_mode', "TEXT NOT NULL DEFAULT 'inherit'");
  ensureColumn(db, 'destinations', 'hashtag_allowlist_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'routes', 'workspace_id', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn(db, 'scheduled_posts', 'workspace_id', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn(db, 'deliveries', 'content_hash', 'TEXT');
  ensureColumn(db, 'deliveries', 'title_hash', 'TEXT');
  ensureColumn(db, 'deliveries', 'canonical_url', 'TEXT');
  ensureColumn(db, 'deliveries', 'media_hashes', 'TEXT');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_wa_accounts_workspace ON wa_accounts(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_sources_workspace ON sources(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_destinations_workspace ON destinations(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_routes_workspace ON routes(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_uploads_workspace ON media_uploads(workspace_id, kind);
    CREATE INDEX IF NOT EXISTS idx_deliveries_dest_content_hash ON deliveries(destination_id, content_hash);
    CREATE INDEX IF NOT EXISTS idx_deliveries_dest_canonical_url ON deliveries(destination_id, canonical_url);
    CREATE INDEX IF NOT EXISTS idx_deliveries_dest_title_hash ON deliveries(destination_id, title_hash);
    CREATE INDEX IF NOT EXISTS idx_deliveries_dest_created_at ON deliveries(destination_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_phone_tags_ws_phone ON phone_tags(workspace_id, normalized_phone);
    CREATE INDEX IF NOT EXISTS idx_phone_lookup_history_ws ON phone_lookup_history(workspace_id, last_checked_at DESC);
  `);

  // Backfill smart-dedup fingerprints for legacy deliveries (bounded, idempotent)
  const legacyRows = db
    .prepare(
      `SELECT d.id AS id, i.text AS item_text, i.url AS item_url, i.media_json AS item_media_json
       FROM deliveries d
       JOIN items i ON i.id = d.item_id
       WHERE d.content_hash IS NULL
       LIMIT 1000`
    )
    .all() as Array<{ id: string; item_text: string | null; item_url: string | null; item_media_json: string | null }>;
  if (legacyRows.length) {
    const updateFp = db.prepare(
      'UPDATE deliveries SET content_hash = ?, title_hash = ?, canonical_url = ? WHERE id = ?'
    );
    for (const row of legacyRows) {
      let media: Array<{ url: string }> = [];
      try {
        const parsed = row.item_media_json ? JSON.parse(row.item_media_json) : [];
        if (Array.isArray(parsed)) {
          media = parsed.filter((m) => m && typeof m.url === 'string');
        }
      } catch {
        media = [];
      }
      const fp = computeContentFingerprint({
        text: row.item_text || '',
        url: row.item_url || undefined,
        media,
      });
      updateFp.run(fp.textHash, fp.titleHash, fp.canonicalUrl, row.id);
    }
  }

  // Auto-seed Default Workspace inheriting legacy global relayMode & watermark
  const existingDefaultWs = db
    .prepare("SELECT id FROM workspaces WHERE id = 'default'")
    .get() as { id: string } | undefined;
  if (!existingDefaultWs) {
    const modeRow = db.prepare("SELECT value FROM settings WHERE key = 'relayMode'").get() as
      | { value: string }
      | undefined;
    const wmRow = db.prepare("SELECT value FROM settings WHERE key = 'watermark'").get() as
      | { value: string }
      | undefined;
    const initialMode =
      modeRow?.value === 'review' || modeRow?.value === 'paused' ? modeRow.value : 'autopilot';
    db.prepare(
      `INSERT INTO workspaces (id, name, relay_mode, watermark_json)
       VALUES ('default', 'Default Workspace', ?, ?)`
    ).run(initialMode, wmRow?.value ?? null);
  }

  // Auto-seed Primary WhatsApp Account preserving legacy data/baileys-auth session
  const existingPrimaryWa = db
    .prepare("SELECT id FROM wa_accounts WHERE id = 'primary'")
    .get() as { id: string } | undefined;
  if (!existingPrimaryWa) {
    const driverRow = db.prepare("SELECT value FROM settings WHERE key = 'waDriver'").get() as
      | { value: string }
      | undefined;
    const sessionRow = db.prepare("SELECT value FROM settings WHERE key = 'wahaSession'").get() as
      | { value: string }
      | undefined;
    const driver = driverRow?.value === 'waha' ? 'waha' : 'baileys';
    const wahaSession = sessionRow?.value || 'default';
    db.prepare(
      `INSERT INTO wa_accounts (id, workspace_id, label, driver, waha_session)
       VALUES ('primary', 'default', 'WhatsApp Utama', ?, ?)`
    ).run(driver, wahaSession);
  }

  // Ensure every non-default workspace has its own isolated primary WA account
  const customWorkspaces = db
    .prepare("SELECT id FROM workspaces WHERE id != 'default'")
    .all() as Array<{ id: string }>;
  for (const ws of customWorkspaces) {
    const existingAcc = db
      .prepare('SELECT id FROM wa_accounts WHERE workspace_id = ? LIMIT 1')
      .get(ws.id) as { id: string } | undefined;
    if (!existingAcc) {
      const accId = `wa-${ws.id}`;
      db.prepare(
        `INSERT OR IGNORE INTO wa_accounts (id, workspace_id, label, driver, waha_session)
         VALUES (?, ?, 'WhatsApp Utama', 'baileys', ?)`
      ).run(accId, ws.id, accId);
    }
  }
}

export function createDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  runV2Migrations(db);

  // Reset jobs left mid-flight if the previous process crashed unexpectedly
  db.exec(`
    UPDATE deliveries
    SET status = 'PENDING', updated_at = datetime('now')
    WHERE status = 'SENDING';
  `);

  return db;
}
