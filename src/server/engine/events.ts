import { EventEmitter } from 'node:events';

export interface HubEvent {
  type:
    | 'source.polled'
    | 'delivery.updated'
    | 'whatsapp.updated'
    | 'settings.updated'
    | 'x-cleaner.updated'
    | 'wa_inbox.updated'
    | 'x_dm.updated';
  payload: Record<string, unknown>;
  at: string;
}

class HubEventBus extends EventEmitter {
  publish(type: HubEvent['type'], payload: Record<string, unknown>) {
    const event: HubEvent = { type, payload, at: new Date().toISOString() };
    this.emit('event', event);
  }
}

export const hubEvents = new HubEventBus();
