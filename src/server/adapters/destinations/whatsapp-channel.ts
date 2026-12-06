import type { DestinationRecord, WhatsAppChannelConfig } from '../../../shared/types.js';
import type { DestinationAdapter, DestinationAdapterContext, PublishPayload } from './types.js';
import { WahaClient } from './whatsapp-waha.js';
import { localBaileys } from './whatsapp-baileys.js';

export const whatsappChannelAdapter: DestinationAdapter = {
  type: 'whatsapp-channel',
  label: 'Saluran WhatsApp (@newsletter)',

  validateConfig(config) {
    const channelJid = String(config.channelJid ?? '').trim();
    if (!channelJid) {
      throw new Error('ID Saluran WA (@newsletter) atau link undangan saluran wajib diisi');
    }
  },

  async publish(
    destination: DestinationRecord,
    payload: PublishPayload,
    ctx: DestinationAdapterContext
  ): Promise<{ externalMessageId: string }> {
    const cfg = destination.config as WhatsAppChannelConfig;
    const channelJid = cfg.channelJid?.trim();
    if (!channelJid) {
      throw new Error(`Destination ${destination.name} belum memiliki ID Saluran WA`);
    }

    if (ctx.settings.waDriver === 'baileys') {
      return localBaileys.publish(channelJid, payload, destination.waAccountId || 'primary');
    }

    const waha = WahaClient.fromSettings(ctx.settings);
    return waha.publish(channelJid, payload);
  },
};
