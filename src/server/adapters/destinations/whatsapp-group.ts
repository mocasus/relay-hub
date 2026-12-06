import type { DestinationRecord, WhatsAppGroupConfig } from '../../../shared/types.js';
import type { DestinationAdapter, DestinationAdapterContext, PublishPayload } from './types.js';
import { WahaClient } from './whatsapp-waha.js';
import { localBaileys } from './whatsapp-baileys.js';

export const whatsappGroupAdapter: DestinationAdapter = {
  type: 'whatsapp-group',
  label: 'Grup WhatsApp (@g.us)',

  validateConfig(config) {
    const groupJid = String(config.groupJid ?? '').trim();
    if (!groupJid || !groupJid.endsWith('@g.us')) {
      throw new Error('ID Grup WhatsApp wajib berakhiran @g.us (gunakan tombol Pindai Grup WA)');
    }
  },

  async publish(
    destination: DestinationRecord,
    payload: PublishPayload,
    ctx: DestinationAdapterContext
  ): Promise<{ externalMessageId: string }> {
    const cfg = destination.config as WhatsAppGroupConfig;
    const groupJid = cfg.groupJid?.trim();
    if (!groupJid) {
      throw new Error(`Destination ${destination.name} belum memiliki ID Grup WA (@g.us)`);
    }

    if (ctx.settings.waDriver === 'baileys') {
      return localBaileys.publish(groupJid, payload, destination.waAccountId || 'primary');
    }

    const waha = WahaClient.fromSettings(ctx.settings);
    return waha.publish(groupJid, payload);
  },
};
