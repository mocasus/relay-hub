import type {
  AppSettings,
  DestinationRecord,
  DestinationType,
  MediaAttachment,
} from '../../../shared/types.js';

export interface PreparedMediaAttachment extends MediaAttachment {
  buffer?: Buffer;
}

export interface PublishPayload {
  text: string;
  media: PreparedMediaAttachment[];
  sourceUrl?: string;
}

export interface DestinationAdapterContext {
  settings: AppSettings;
  dataDir: string;
}

export interface DestinationAdapter {
  readonly type: DestinationType;
  readonly label: string;
  validateConfig(config: Record<string, unknown>): void;
  publish(
    destination: DestinationRecord,
    payload: PublishPayload,
    ctx: DestinationAdapterContext
  ): Promise<{ externalMessageId: string }>;
}
