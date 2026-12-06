export type SourceType = 'x' | 'rss' | 'youtube' | 'webhook' | 'telegram-public' | 'bluesky';
export type DestinationType = 'whatsapp-channel' | 'telegram' | 'discord';
export type WhatsAppDriver = 'waha' | 'baileys';
export type RelayMode = 'autopilot' | 'review' | 'paused';
export type DeliveryStatus =
  | 'DRAFT'
  | 'PENDING'
  | 'SENDING'
  | 'DELIVERED'
  | 'FAILED'
  | 'SKIPPED';

export interface MediaAttachment {
  type: 'image' | 'video' | 'gif';
  url: string;
  mimeType?: string;
  filename?: string;
}

export interface NormalizedPost {
  externalId: string;
  sourceType: SourceType;
  authorHandle: string;
  authorName: string;
  text: string;
  url: string;
  publishedAt: string;
  media: MediaAttachment[];
  metadata: {
    isReply?: boolean;
    isRepost?: boolean;
    isQuote?: boolean;
    quotedText?: string;
    replyToId?: string;
    threadCount?: number;
  };
}

export interface PreviewPostItem extends NormalizedPost {
  alreadyPosted: boolean;
  deliveryStatus: DeliveryStatus | null;
}

export interface XSourceConfig {
  username: string;
  userId?: string;
}

export interface RssSourceConfig {
  feedUrl: string;
}

export interface YoutubeSourceConfig {
  channelInput: string;
  channelId?: string;
}

export interface WebhookSourceConfig {
  secret: string;
  defaultAuthor?: string;
}

export interface TelegramPublicSourceConfig {
  channelUsername: string;
}

export interface BlueskySourceConfig {
  handle: string;
}

export type SourceConfig =
  | XSourceConfig
  | RssSourceConfig
  | YoutubeSourceConfig
  | WebhookSourceConfig
  | TelegramPublicSourceConfig
  | BlueskySourceConfig
  | Record<string, unknown>;

export interface WhatsAppChannelConfig {
  channelJid: string;
  channelName?: string;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

export interface DiscordConfig {
  webhookUrl: string;
}

export type DestinationConfig =
  | WhatsAppChannelConfig
  | TelegramConfig
  | DiscordConfig
  | Record<string, unknown>;

export interface TextReplaceRule {
  find: string;
  replace: string;
}

export interface RouteFilters {
  skipReplies: boolean;
  skipReposts: boolean;
  skipQuotes?: boolean;
  combineThreads?: boolean;
  deduplicate?: boolean;
  stripRtPrefix?: boolean;
  mediaOnly: boolean;
  mediaTypes?: 'all' | 'image' | 'video';
  includeKeywords: string[];
  excludeKeywords: string[];
  regexInclude?: string;
  regexExclude?: string;
  minTextLength?: number;
  maxTextLength?: number;
  stripUrls?: boolean;
  replaceRules?: TextReplaceRule[];
  quietHoursStart?: string;
  quietHoursEnd?: string;
}

export interface DiagnosticsResponse {
  ok: boolean;
  nodeVersion: string;
  uptimeSec: number;
  relayMode: RelayMode;
  whatsapp: WhatsAppSessionStatus;
  xCookie: {
    configured: boolean;
    authTokenLength: number;
    ct0Length: number;
    looksValid: boolean;
    hint: string;
  };
  storage: {
    dbSizeKb: number;
    totalItems: number;
    totalDeliveries: number;
  };
  sourceErrors: Array<{ id: string; name: string; lastError: string }>;
}

export interface SourceRecord {
  id: string;
  type: SourceType;
  name: string;
  config: SourceConfig;
  pollIntervalSec: number;
  enabled: boolean;
  seeded: boolean;
  lastPolledAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface DestinationRecord {
  id: string;
  type: DestinationType;
  name: string;
  config: DestinationConfig;
  enabled: boolean;
  createdAt: string;
}

export interface RouteRecord {
  id: string;
  sourceId: string;
  destinationId: string;
  enabled: boolean;
  autoPublish: boolean;
  template: string;
  filters: RouteFilters;
  createdAt: string;
}

export interface ItemRecord {
  id: string;
  sourceId: string;
  externalId: string;
  authorHandle: string;
  authorName: string;
  text: string;
  url: string;
  media: MediaAttachment[];
  metadata: NormalizedPost['metadata'];
  publishedAt: string;
  fetchedAt: string;
}

export interface DeliveryRecord {
  id: string;
  routeId: string;
  itemId: string;
  destinationId: string;
  status: DeliveryStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  externalMessageId: string | null;
  renderedText: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  item?: ItemRecord;
  destinationName?: string;
  destinationType?: DestinationType;
  sourceName?: string;
}

export type WatermarkPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center'
  | 'tile';

export type WatermarkFontFamily =
  | 'sans'
  | 'mono'
  | 'serif'
  | 'display'
  | 'rounded'
  | 'signature';

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  fontFamily: WatermarkFontFamily;
  position: WatermarkPosition;
  opacity: number;
  size: number;
  color: string;
  bgEnabled: boolean;
  padding: number;
  rotation: number;
}

export interface AppSettings {
  waDriver: WhatsAppDriver;
  relayMode: RelayMode;
  wahaBaseUrl: string;
  wahaApiKey: string;
  wahaSession: string;
  xAuthToken: string;
  xCt0: string;
  minSendDelayMs: number;
  maxSendJitterMs: number;
  maxDeliveryAttempts: number;
  defaultPollIntervalSec: number;
  retentionDays: number;
  alertWebhookUrl: string;
  dedupEnabled: boolean;
  dedupWindowHours: number;
  watermark: WatermarkConfig;
}

export interface WhatsAppSessionStatus {
  driver: WhatsAppDriver;
  status: 'CONNECTED' | 'SCAN_QR' | 'CONNECTING' | 'DISCONNECTED' | 'ERROR';
  phone?: string;
  detail?: string;
}

export interface WhatsAppChannelInfo {
  id: string;
  name: string;
  role?: string;
  subscribersCount?: number;
}

export interface OverviewResponse {
  whatsapp: WhatsAppSessionStatus;
  relayMode: RelayMode;
  xAuth: {
    configured: boolean;
    mode: 'cookie' | 'guest';
  };
  counts: {
    sources: number;
    activeSources: number;
    destinations: number;
    routes: number;
    delivered24h: number;
    pending: number;
    failed: number;
    drafts: number;
  };
  recentDeliveries: DeliveryRecord[];
}

export interface ScheduledPostRecord {
  id: string;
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
  createdAt: string;
}

export interface AnalyticsResponse {
  summary: {
    totalDelivered: number;
    totalFailed: number;
    totalDrafts: number;
    totalPending: number;
    successRate: number;
    avgPerDay: number;
    activeBroadcasts: number;
  };
  daily: Array<{
    date: string;
    label: string;
    delivered: number;
    failed: number;
  }>;
  topSources: Array<{
    name: string;
    type: SourceType;
    count: number;
  }>;
  topDestinations: Array<{
    name: string;
    type: DestinationType;
    count: number;
  }>;
}
