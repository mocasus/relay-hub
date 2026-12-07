import pino from 'pino';

export const logger = pino({
  level: process.env.RELAYHUB_SILENT_LOGS === '1' ? 'silent' : (process.env.LOG_LEVEL ?? 'info'),
  base: { service: 'relay-hub' },
});
