import type { DestinationType } from '../../../shared/types.js';
import type { DestinationAdapter } from './types.js';
import { whatsappChannelAdapter } from './whatsapp-channel.js';
import { whatsappGroupAdapter } from './whatsapp-group.js';
import { telegramAdapter } from './telegram.js';
import { discordAdapter } from './discord.js';
import { outboundWebhookAdapter } from './webhook-out.js';

const registry = new Map<DestinationType, DestinationAdapter>([
  [whatsappChannelAdapter.type, whatsappChannelAdapter],
  [whatsappGroupAdapter.type, whatsappGroupAdapter],
  [telegramAdapter.type, telegramAdapter],
  [discordAdapter.type, discordAdapter],
  [outboundWebhookAdapter.type, outboundWebhookAdapter],
]);

export function getDestinationAdapter(type: DestinationType): DestinationAdapter {
  const adapter = registry.get(type);
  if (!adapter) {
    throw new Error(`Destination adapter tidak dikenal: ${type}`);
  }
  return adapter;
}

export function listDestinationAdapters(): Array<{ type: DestinationType; label: string }> {
  return Array.from(registry.values()).map((a) => ({ type: a.type, label: a.label }));
}
