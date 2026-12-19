import 'dotenv/config';
import path from 'node:path';
import type { WhatsAppDriver } from '../shared/types.js';

export const envConfig = {
  port: Number(process.env.PORT ?? 3001),
  dataDir: path.resolve(process.env.DATA_DIR ?? './data'),
  waDriver: (process.env.WA_DRIVER === 'waha' ? 'waha' : 'baileys') as WhatsAppDriver,
  wahaBaseUrl: (process.env.WAHA_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, ''),
  wahaApiKey: process.env.WAHA_API_KEY ?? '',
  wahaSession: process.env.WAHA_SESSION ?? 'default',
  xAuthToken: process.env.X_COOKIE_AUTH_TOKEN ?? '',
  xCt0: process.env.X_COOKIE_CT0 ?? '',
  xProxyUrl: (process.env.X_PROXY_URL ?? '').trim(),
  dashboardPassword: (process.env.DASHBOARD_PASSWORD ?? '').trim(),
  minSendDelayMs: Number(process.env.MIN_SEND_DELAY_MS ?? 15000),
  backupIntervalHours: Number(process.env.BACKUP_INTERVAL_HOURS ?? 24),
  backupKeep: Number(process.env.BACKUP_KEEP ?? 7),
};
