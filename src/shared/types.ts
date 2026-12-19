export type SourceType =
  | 'x'
  | 'rss'
  | 'youtube'
  | 'webhook'
  | 'telegram-public'
  | 'bluesky'
  | 'instagram'
  | 'tiktok'
  | 'threads'
  | 'github-releases';
export type DestinationType =
  | 'whatsapp-channel'
  | 'whatsapp-group'
  | 'telegram'
  | 'discord'
  | 'webhook-out';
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
  thumbnailUrl?: string;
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

export interface InstagramSourceConfig {
  username: string;
  bridgeUrl?: string;
  sessionId?: string;
}

export interface TikTokSourceConfig {
  username: string;
  bridgeUrl?: string;
}

export interface ThreadsSourceConfig {
  username: string;
  bridgeUrl?: string;
}

export interface GitHubReleasesSourceConfig {
  repo: string;
  includePrereleases?: boolean;
}

export type SourceConfig =
  | XSourceConfig
  | RssSourceConfig
  | YoutubeSourceConfig
  | WebhookSourceConfig
  | TelegramPublicSourceConfig
  | BlueskySourceConfig
  | InstagramSourceConfig
  | TikTokSourceConfig
  | ThreadsSourceConfig
  | GitHubReleasesSourceConfig
  | Record<string, unknown>;

export interface WhatsAppChannelConfig {
  channelJid: string;
  channelName?: string;
}

export interface WhatsAppGroupConfig {
  groupJid: string;
  groupName?: string;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

export interface DiscordConfig {
  webhookUrl: string;
}

export interface OutboundWebhookConfig {
  url: string;
  secretHeader?: string;
  secretValue?: string;
}

export type DestinationConfig =
  | WhatsAppChannelConfig
  | WhatsAppGroupConfig
  | TelegramConfig
  | DiscordConfig
  | OutboundWebhookConfig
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
  /** @deprecated compat — use hashtagMode; true resolves to 'remove' when hashtagMode unset */
  stripHashtags?: boolean;
  hashtagMode?: HashtagMode;
  hashtagAllowlist?: string[];
  replaceRules?: TextReplaceRule[];
  quietHoursStart?: string;
  quietHoursEnd?: string;
  /** Batch window (minutes) — 0/undefined disables digest mode. */
  digestWindowMin?: number;
  /** Flush early once this many pending items are collected (default 10). */
  digestMaxItems?: number;
  /** Optional header line for the digest message ({count} is replaced). */
  digestHeader?: string;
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

export type DestinationWatermarkMode = 'inherit' | 'custom' | 'off';

export type HashtagMode = 'keep' | 'remove' | 'unhash';

export type DestinationHashtagMode = 'inherit' | HashtagMode;

export function resolveHashtagMode(
  filters?: Pick<RouteFilters, 'hashtagMode' | 'stripHashtags'> | null
): HashtagMode {
  return filters?.hashtagMode ?? (filters?.stripHashtags ? 'remove' : 'keep');
}

export function normalizeHashtagAllowlist(allowlist?: string[] | null): string[] {
  if (!allowlist) return [];
  const seen = new Set<string>();
  for (const raw of allowlist) {
    const clean = String(raw).trim().replace(/^#+/, '').trim().toLowerCase();
    if (clean) seen.add(clean);
  }
  return [...seen];
}

export function resolveEffectiveHashtagFilters(
  routeFilters: RouteFilters,
  dest?: { hashtagMode?: DestinationHashtagMode; hashtagAllowlist?: string[] } | null
): RouteFilters {
  if (dest?.hashtagMode && dest.hashtagMode !== 'inherit') {
    return {
      ...routeFilters,
      hashtagMode: dest.hashtagMode,
      stripHashtags: dest.hashtagMode === 'remove',
      hashtagAllowlist: dest.hashtagAllowlist ?? [],
    };
  }
  return routeFilters;
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  relayMode: RelayMode;
  watermark: WatermarkConfig;
  createdAt: string;
}

export interface WhatsAppAccountRecord {
  id: string;
  workspaceId: string;
  label: string;
  driver: WhatsAppDriver;
  wahaSession: string;
  status: WhatsAppSessionStatus['status'];
  phone?: string;
  detail?: string;
  createdAt: string;
}

export interface WhatsAppGroupInfo {
  id: string;
  name: string;
  participantsCount?: number;
}

export interface MediaUploadRecord {
  id: string;
  workspaceId: string;
  kind: 'media' | 'logo';
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  createdAt: string;
}

export interface SourceRecord {
  id: string;
  workspaceId: string;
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
  workspaceId: string;
  waAccountId: string;
  type: DestinationType;
  name: string;
  config: DestinationConfig;
  watermarkMode: DestinationWatermarkMode;
  watermarkConfig?: WatermarkConfig | null;
  hashtagMode?: DestinationHashtagMode;
  hashtagAllowlist?: string[];
  enabled: boolean;
  createdAt: string;
}

export interface RouteRecord {
  id: string;
  workspaceId: string;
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

export interface DeliveryStatusCounts {
  all: number;
  delivered: number;
  pending: number;
  draft: number;
  failed: number;
  skipped: number;
}

export type DeliveryBatchAction = 'approve' | 'retry' | 'skip' | 'delete';

export type WatermarkPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center'
  | 'tile'
  | 'custom';

export type WatermarkBackdropStyle = 'none' | 'pill' | 'outline';

export type WatermarkFontFamily =
  | 'sans'
  | 'mono'
  | 'serif'
  | 'display'
  | 'rounded'
  | 'signature';

export type WatermarkMode = 'text' | 'logo' | 'logo-text';

export interface WatermarkConfig {
  enabled: boolean;
  applyToVideo?: boolean;
  mode: WatermarkMode;
  text: string;
  logoFilename?: string;
  logoScale?: number;
  fontFamily: WatermarkFontFamily;
  position: WatermarkPosition;
  customX?: number;
  customY?: number;
  opacity: number;
  size: number;
  color: string;
  bgEnabled: boolean;
  backdropStyle?: WatermarkBackdropStyle;
  pillColor?: string;
  shadowEnabled?: boolean;
  tileSpacing?: number;
  padding: number;
  rotation: number;
}

export interface WatermarkCapabilities {
  sharp: boolean;
  ffmpeg: boolean;
  ffprobe: boolean;
  videoWatermarkReady: boolean;
}

export interface XAccountProfile {
  id: string;
  userName: string;
  fullName: string;
  profileImage?: string;
  followersCount?: number;
  followingCount?: number;
  isVerified?: boolean;
  fetchedAt: string;
}

export type XCookieHealthStatus =
  | 'healthy'
  | 'rate_limited'
  | 'locked'
  | 'expired'
  | 'error'
  | 'guest'
  | 'unknown';

export type XSessionEventType =
  | 'ct0_refreshed'
  | 'self_healed'
  | 'rate_limited'
  | 'safety_fuse'
  | 'fuse_reset'
  | 'extension_synced'
  | 'clipboard_synced'
  | 'verified'
  | 'graphql_refreshed';

export interface XSessionEvent {
  id: string;
  type: XSessionEventType;
  detail: string;
  at: string;
}

export interface XCookieHealth {
  status: XCookieHealthStatus;
  configured: boolean;
  profile: XAccountProfile | null;
  lastVerifiedAt: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  pollsOk24h: number;
  pollsFailed24h: number;
  rateLimitResetAt?: string | null;
  rateLimitRemaining?: number | null;
  safetyFuseActive?: boolean;
  safetyFuseReason?: string | null;
  safetyFuseAt?: string | null;
  ct0RefreshedAt?: string | null;
  ct0RefreshCount?: number;
  selfHealCount?: number;
  lastSyncSource?: 'manual' | 'clipboard' | 'extension' | 'auto_heal' | null;
  recentEvents?: XSessionEvent[];
}

export interface AppSettings {
  waDriver: WhatsAppDriver;
  relayMode: RelayMode;
  wahaBaseUrl: string;
  wahaApiKey: string;
  wahaSession: string;
  xAuthToken: string;
  xCt0: string;
  xTwid?: string;
  xProxyUrl: string;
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
    profile?: XAccountProfile | null;
    health?: XCookieHealth;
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
  workspaceId: string;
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

export type AnalyticsRange = '24h' | '7d' | '30d';

export interface AnalyticsResponse {
  range: AnalyticsRange;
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
  platformBreakdown: Array<{
    type: DestinationType;
    delivered: number;
    failed: number;
  }>;
  topFailureReasons: Array<{
    reason: string;
    count: number;
    lastSeenAt: string;
  }>;
  hourlyHeatmap: Array<{
    hour: number;
    count: number;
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

export interface RoutePreviewRequest {
  sourceId?: string;
  destinationId?: string;
  template: string;
  filters?: Partial<RouteFilters>;
  customText?: string;
}

export interface RoutePreviewResponse {
  allowed: boolean;
  reason?: string;
  renderedText: string;
  sourcePost: {
    authorName: string;
    authorHandle: string;
    text: string;
    url: string;
    publishedAt: string;
    mediaCount: number;
    isFallback: boolean;
  };
}

export type XTweetCleanupMediaFilter = 'all' | 'with-media' | 'text-only';

export interface XTweetCleanupFilterOptions {
  includeTweets?: boolean;
  includeReplies?: boolean;
  includeRetweets?: boolean;
  olderThanDays?: number;
  minLikesProtect?: number;
  excludeKeywords?: string[];
  includeKeywords?: string[];
  mediaFilter?: XTweetCleanupMediaFilter;
  excludeIds?: string[];
  onlyIds?: string[];
}

export interface XTweetCleanupSample {
  id: string;
  text: string;
  createdAt?: string;
  kind: 'tweet' | 'reply' | 'retweet';
  isRetweet: boolean;
  isReply: boolean;
  isPinned: boolean;
  hasMedia: boolean;
  likeCount: number;
  retweetCount: number;
  willDelete: boolean;
  skipReason: string | null;
  url: string;
}

export interface XTweetCleanupPinnedItem {
  id: string;
  text: string;
  createdAt?: string;
  url: string;
}

export interface XTweetCleanupPreview {
  user: {
    id: string;
    userName: string;
    fullName: string;
    statusesCount: number;
    profileImage?: string;
  };
  pinnedTweetIds: string[];
  pinnedTweets: XTweetCleanupPinnedItem[];
  scannedCount: number;
  deletableCount: number;
  includeTweets: boolean;
  includeReplies: boolean;
  includeRetweets: boolean;
  breakdown: {
    totalScanned: number;
    tweetsCount: number;
    repliesCount: number;
    retweetsCount: number;
    pinnedCount: number;
    protectedCount: number;
    matchingDeleteCount: number;
  };
  sampleTargets: XTweetCleanupSample[];
  items: XTweetCleanupSample[];
}

export interface XTweetCleanupLogEntry {
  time: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface XTweetCleanupStatus {
  jobId: string | null;
  state: 'idle' | 'running' | 'completed' | 'cancelled' | 'failed';
  userName: string | null;
  pinnedTweetIds: string[];
  includeTweets: boolean;
  includeReplies: boolean;
  includeRetweets: boolean;
  scanned: number;
  deleted: number;
  unretweeted: number;
  skippedPinned: number;
  skippedFiltered: number;
  failed: number;
  rateLimited: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  lastError: string | null;
  recentLogs: XTweetCleanupLogEntry[];
}

export type PhoneTagCategory =
  | 'personal'
  | 'business'
  | 'courier'
  | 'vip'
  | 'spam'
  | 'scam'
  | 'other';

export interface PhoneTagRecord {
  id: string;
  workspaceId: string;
  normalizedPhone: string;
  label: string;
  category: PhoneTagCategory;
  note: string | null;
  source: 'manual' | 'wa_business' | 'system';
  createdAt: string;
}

export interface PhoneLookupHistoryRecord {
  id: string;
  workspaceId: string;
  normalizedPhone: string;
  displayPhone: string;
  countryName: string;
  carrierName: string;
  waRegistered: boolean | null;
  waBusinessName: string | null;
  tagCount: number;
  lastCheckedAt: string;
}

export interface WhatsAppBusinessProfileInfo {
  description?: string | null;
  category?: string | null;
  email?: string | null;
  website?: string[];
  address?: string | null;
}

export interface WhatsAppNumberLookup {
  checked: boolean;
  available: boolean;
  accountId: string;
  registered: boolean | null;
  jid: string | null;
  contactName?: string | null;
  pushName?: string | null;
  verifiedName?: string | null;
  sharedGroups?: string[];
  profilePicUrl: string | null;
  about: string | null;
  aboutSetAt: string | null;
  isBusiness: boolean;
  businessProfile: WhatsAppBusinessProfileInfo | null;
  error?: string;
}

export interface PhoneAutoTag {
  label: string;
  category: PhoneTagCategory;
  source: 'whatsapp_contact' | 'wa_business' | 'external_api' | 'public_directory' | 'wa_bio';
  sourceLabel: string;
}

export interface ExternalLookupIntel {
  providersUsed: string[];
  ownerName?: string | null;
  city?: string | null;
  region?: string | null;
  carrier?: string | null;
  fraudScore?: number | null;
  spammer?: boolean;
  recentAbuse?: boolean;
  voip?: boolean;
  active?: boolean | null;
  externalTags?: string[];
}

export interface PhoneOsintLink {
  id: string;
  label: string;
  url: string;
  desc: string;
}

export interface PhoneLookupProviderConfig {
  ipqsApiKey: string;
  abstractApiKey: string;
  customLookupUrl: string;
  customLookupHeaderName: string;
  customLookupHeaderValue: string;
}

export interface PhoneLookupProviderConfigPublic {
  hasIpqsKey: boolean;
  ipqsKeyPreview: string;
  hasAbstractKey: boolean;
  abstractKeyPreview: string;
  customLookupUrl: string;
  customLookupHeaderName: string;
  hasCustomHeaderValue: boolean;
  waCachedContacts: number;
}

export interface PhoneRiskAssessment {
  level: 'safe' | 'neutral' | 'caution' | 'danger';
  trustScore: number;
  signals: string[];
  externalSource?: string | null;
}

export interface PhoneLookupResult {
  input: string;
  valid: boolean;
  normalizedPhone: string;
  e164: string;
  formatted: string;
  nationalNumber: string;
  displayName?: string | null;
  country: {
    code: string;
    dialCode: string;
    name: string;
    timezone: string;
  };
  carrier: {
    brand: string;
    name: string;
    lineType: 'mobile' | 'landline' | 'toll_free' | 'unknown';
    prefix: string;
    region?: string;
  };
  whatsapp: WhatsAppNumberLookup;
  external?: ExternalLookupIntel | null;
  risk: PhoneRiskAssessment;
  autoTags: PhoneAutoTag[];
  tags: PhoneTagRecord[];
  tagSummary: Array<{ label: string; category: PhoneTagCategory; count: number }>;
  osintLinks: PhoneOsintLink[];
  checkedAt: string;
}

export interface WaBotUserEntry {
  phone: string;
  label?: string;
}

export interface WaBotGroupEntry {
  jid: string;
  name: string;
  allowAllMembers: boolean;
}

export interface WaBotModulesConfig {
  relayControl: boolean;
  downloader: boolean;
  stickers: boolean;
  phoneLookup: boolean;
  groupTools: boolean;
}

export interface WaBotConfig {
  enabled: boolean;
  accountId: string;
  prefix: string;
  ownerPhones: string[];
  allowSelfAccount: boolean;
  allowedUsers: WaBotUserEntry[];
  allowedGroups: WaBotGroupEntry[];
  postDestinationIds: string[];
  autoDownloadLinks: boolean;
  interactiveButtons: boolean;
  modules: WaBotModulesConfig;
  stickerPackName: string;
  stickerAuthor: string;
  sendReactions: boolean;
}

export interface WaBotLogRecord {
  id: string;
  workspaceId: string;
  senderPhone: string;
  senderRole: 'owner' | 'user' | 'group_member';
  chatType: 'dm' | 'self' | 'group';
  chatName: string;
  command: string;
  status: 'ok' | 'error';
  durationMs: number;
  error: string | null;
  createdAt: string;
}

export interface WaBotConfigResponse {
  config: WaBotConfig;
  whatsapp: WhatsAppSessionStatus;
  capabilities: {
    sharp: boolean;
    ffmpeg: boolean;
    ytDlp: boolean;
  };
}

export interface WaInboxMessageRecord {
  id: string;
  accountId: string;
  chatJid: string;
  chatType: 'dm' | 'group' | 'self';
  senderPhone: string | null;
  senderName: string;
  direction: 'in' | 'out';
  body: string;
  mediaType: 'image' | 'video' | 'audio' | 'sticker' | 'document' | null;
  isRead: boolean;
  createdAt: string;
}

export interface WaInboxChatSummary {
  accountId: string;
  chatJid: string;
  chatType: 'dm' | 'group' | 'self';
  senderPhone: string | null;
  senderName: string;
  lastMessage: string;
  lastDirection: 'in' | 'out';
  lastMediaType: WaInboxMessageRecord['mediaType'];
  lastAt: string;
  unreadCount: number;
  messageCount: number;
}

export interface XDmParticipant {
  id: string;
  screenName: string;
  name: string;
  avatarUrl: string | null;
  verified: boolean;
}

export interface XDmMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderHandle: string;
  isMine: boolean;
  text: string;
  mediaType: 'photo' | 'video' | 'gif' | 'tweet' | null;
  mediaUrl: string | null;
  createdAt: string;
}

export interface XDmConversation {
  conversationId: string;
  type: 'ONE_TO_ONE' | 'GROUP_DM';
  title: string;
  handle: string | null;
  avatarUrl: string | null;
  participants: XDmParticipant[];
  lastMessage: string;
  lastMessageId: string | null;
  lastSenderId: string | null;
  lastDirection: 'in' | 'out';
  lastAt: string;
  unread: boolean;
  trusted: boolean;
  isXChat?: boolean;
}

export interface XChatStatus {
  unlocked: boolean;
  pinSaved: boolean;
  selfHasXChatKeys: boolean;
  userId: string | null;
  lastError: string | null;
}

export interface XDmRateLimitInfo {
  limited: boolean;
  remaining: number | null;
  resetAt: string | null;
  cooldownSec: number;
}

export interface XDmInboxResponse {
  configured: boolean;
  selfUserId: string | null;
  selfHandle: string | null;
  selfName: string | null;
  conversations: XDmConversation[];
  unreadCount: number;
  fetchedAt: string;
  stale?: boolean;
  rateLimit?: XDmRateLimitInfo;
  xchat?: XChatStatus;
  error?: string;
}

export interface XDmBridgeConfig {
  enabled: boolean;
  recipientPhones: string[];
  includeRequests: boolean;
  includeGroups: boolean;
  forwardMedia: boolean;
  interactiveButtons: boolean;
  autoMarkReadOnReply: boolean;
  mutedHandles: string[];
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
}

export interface XDmBridgeStatusResponse {
  config: XDmBridgeConfig;
  stats: {
    activeReplyBindings: number;
    trackedConversations: number;
    effectiveRecipients: string[];
  };
}
