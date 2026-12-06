import type { NormalizedPost, SourceRecord } from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';

export const webhookAdapter: SourceAdapter = {
  type: 'webhook',
  label: 'Custom Inbound Webhook',

  validateConfig(config) {
    const secret = String(config.secret ?? '').trim();
    if (!secret || secret.length < 8) {
      throw new Error('Token rahasia webhook minimal 8 karakter.');
    }
  },

  // Webhook sources are push-driven via POST /api/webhooks/in/:sourceId
  async fetchLatest(_source: SourceRecord): Promise<NormalizedPost[]> {
    return [];
  },
};
