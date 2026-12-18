import type {
  AnalyticsRange,
  AnalyticsResponse,
  AppSettings,
  DeliveryBatchAction,
  DeliveryRecord,
  DeliveryStatus,
  DeliveryStatusCounts,
  DestinationConfig,
  DestinationRecord,
  DestinationType,
  DestinationWatermarkMode,
  DestinationHashtagMode,
  DiagnosticsResponse,
  MediaUploadRecord,
  NormalizedPost,
  OverviewResponse,
  PhoneLookupHistoryRecord,
  PhoneLookupProviderConfig,
  PhoneLookupProviderConfigPublic,
  PhoneLookupResult,
  PhoneTagCategory,
  PhoneTagRecord,
  PreviewPostItem,
  RelayMode,
  WaBotConfig,
  WaBotConfigResponse,
  WaBotLogRecord,
  WaInboxChatSummary,
  WaInboxMessageRecord,
  XChatStatus,
  XDmBridgeConfig,
  XDmBridgeStatusResponse,
  XDmInboxResponse,
  XDmMessage,
  XDmParticipant,
  RouteFilters,
  RoutePreviewRequest,
  RoutePreviewResponse,
  RouteRecord,
  ScheduledPostRecord,
  SourceConfig,
  SourceRecord,
  SourceType,
  WatermarkCapabilities,
  WatermarkConfig,
  WhatsAppAccountRecord,
  WhatsAppChannelInfo,
  WhatsAppDriver,
  WhatsAppGroupInfo,
  WhatsAppSessionStatus,
  WorkspaceRecord,
  XAccountProfile,
  XCookieHealth,
  XTweetCleanupFilterOptions,
  XTweetCleanupPreview,
  XTweetCleanupStatus,
} from '../../src/shared/types';
import type {
  CatalogRecommendation,
  CatalogSearchResult,
  TopicCluster,
} from '../../src/shared/catalog';

export type { CatalogRecommendation, CatalogSearchResult, TopicCluster };

export interface CatalogSearchResponse extends CatalogSearchResult {
  topics?: TopicCluster[];
}

export interface DiscoverResult {
  platform: SourceType;
  handle: string;
  displayName: string;
  description: string;
  avatar?: string;
  followersCount?: number;
  stars?: number;
  verified?: boolean;
  tags?: string[];
  catalogId?: string;
  configPreview: Record<string, string>;
}

const WORKSPACE_STORAGE_KEY = 'relayhub-workspace';

let activeWorkspaceId =
  typeof window !== 'undefined'
    ? window.localStorage.getItem(WORKSPACE_STORAGE_KEY) || 'default'
    : 'default';

export function getActiveWorkspaceId(): string {
  return activeWorkspaceId || 'default';
}

export function setActiveWorkspaceId(id: string): void {
  activeWorkspaceId = id.trim() || 'default';
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, activeWorkspaceId);
  }
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response | null = null;
  let lastNetworkErr: unknown = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await fetch(path, {
        headers: {
          'Content-Type': 'application/json',
          'X-Workspace-Id': getActiveWorkspaceId(),
          ...(init?.headers ?? {}),
        },
        signal: init?.signal ?? AbortSignal.timeout(30_000),
        ...init,
      });
      break;
    } catch (err) {
      lastNetworkErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
      }
    }
  }

  if (!res) {
    const rawMsg = lastNetworkErr instanceof Error ? lastNetworkErr.message : String(lastNetworkErr);
    if (rawMsg.toLowerCase().includes('abort') || rawMsg.toLowerCase().includes('timeout')) {
      throw new Error('Permintaan ke server timeout (>30 detik). Coba lagi sebentar lagi.');
    }
    throw new Error(
      'Tidak bisa terhubung ke server RelayHub. Pastikan server lokal sedang berjalan lalu coba lagi.'
    );
  }

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    authRequired?: boolean;
  };
  if (res.status === 401 && data.authRequired && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('relayhub:unauthorized'));
  }
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (${res.status})`);
  }
  return data;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function asStringRecord(value: unknown): Record<string, string> {
  const record = asRecord(value);
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (typeof entry === 'string') out[key] = entry;
  }
  return out;
}

function normalizeTopicCluster(raw: unknown): TopicCluster {
  const topic = asRecord(raw);
  return {
    id: asString(topic.id),
    label: asString(topic.label),
    aliases: asStringArray(topic.aliases),
    platforms: asStringArray(topic.platforms) as SourceType[],
    popular: topic.popular === true,
  };
}

function normalizeCatalogRecommendation(raw: unknown): CatalogRecommendation {
  const entry = asRecord(raw);
  return {
    catalogId: asString(entry.catalogId),
    platform: (asString(entry.platform) || 'rss') as SourceType,
    handle: asString(entry.handle),
    displayName: asString(entry.displayName),
    description: asString(entry.description),
    tags: asStringArray(entry.tags),
    verified: entry.verified === true,
    ...(typeof entry.locale === 'string' ? { locale: entry.locale } : {}),
    configPreview: asStringRecord(entry.configPreview),
  };
}

export function normalizeCatalogSearchResponse(raw: unknown): CatalogSearchResponse {
  const data = asRecord(raw);
  const topicRaw =
    data.topic !== null && typeof data.topic === 'object' && !Array.isArray(data.topic)
      ? asRecord(data.topic)
      : null;
  return {
    topic: topicRaw
      ? {
          id: asString(topicRaw.id),
          label: asString(topicRaw.label),
          matched: topicRaw.matched === true,
        }
      : null,
    recommendations: Array.isArray(data.recommendations)
      ? data.recommendations.map(normalizeCatalogRecommendation)
      : [],
    ...(Array.isArray(data.topics) ? { topics: data.topics.map(normalizeTopicCluster) } : {}),
  };
}

export function normalizeCatalogTopicsResponse(raw: unknown): { topics: TopicCluster[] } {
  const data = asRecord(raw);
  return {
    topics: Array.isArray(data.topics) ? data.topics.map(normalizeTopicCluster) : [],
  };
}

export function normalizeTopicQuery(raw: string): string {
  if (typeof raw !== 'string') return '';
  let value = raw;
  for (;;) {
    const stripped = value
      .trim()
      .replace(/^['"\u2018\u2019\u201c\u201d`.,!?:;]+/, '')
      .replace(/['"\u2018\u2019\u201c\u201d`.,!?:;]+$/, '');
    if (stripped === value) break;
    value = stripped;
  }
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeDiscoverResult(raw: unknown): DiscoverResult | null {
  const item = asRecord(raw);
  const platform = asString(item.platform);
  const handle = asString(item.handle);
  if (!platform || !handle) return null;
  return {
    platform: platform as SourceType,
    handle,
    displayName: asString(item.displayName) || handle,
    description: asString(item.description),
    ...(typeof item.avatar === 'string' && item.avatar ? { avatar: item.avatar } : {}),
    ...(typeof item.followersCount === 'number' ? { followersCount: item.followersCount } : {}),
    ...(typeof item.stars === 'number' ? { stars: item.stars } : {}),
    verified: item.verified === true,
    tags: asStringArray(item.tags),
    ...(typeof item.catalogId === 'string' && item.catalogId
      ? { catalogId: item.catalogId }
      : {}),
    configPreview: asStringRecord(item.configPreview),
  };
}

export function normalizeDiscoverResults(raw: unknown): DiscoverResult[] {
  const data = asRecord(raw);
  if (!Array.isArray(data.results)) return [];
  return data.results
    .map(normalizeDiscoverResult)
    .filter((item): item is DiscoverResult => item !== null);
}

export const api = {
  getAuthStatus: () =>
    apiRequest<{ enabled: boolean; authenticated: boolean; source: 'env' | 'settings' | 'none' }>(
      '/api/auth/status'
    ),
  login: (password: string) =>
    apiRequest<{ ok: boolean; enabled: boolean; source: 'env' | 'settings' | 'none' }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () =>
    apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  updateDashboardPassword: (payload: { password: string; currentPassword?: string }) =>
    apiRequest<{ ok: boolean; enabled: boolean; source: 'env' | 'settings' | 'none' }>(
      '/api/auth/password',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  getOverview: () => apiRequest<OverviewResponse>('/api/overview'),
  getAnalytics: (range: AnalyticsRange = '7d') =>
    apiRequest<AnalyticsResponse>(`/api/analytics?range=${encodeURIComponent(range)}`),
  getDiagnostics: () => apiRequest<DiagnosticsResponse>('/api/diagnostics'),
  getGithubStats: () =>
    apiRequest<{ stars: number | null; forks: number | null; repo: string; url: string }>(
      '/api/github/stats'
    ),

  // Workspaces
  listWorkspaces: () => apiRequest<{ workspaces: WorkspaceRecord[] }>('/api/workspaces'),
  createWorkspace: (name: string) =>
    apiRequest<{ workspace: WorkspaceRecord }>('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  updateWorkspace: (
    id: string,
    patch: Partial<{ name: string; relayMode: RelayMode; watermark: Partial<WatermarkConfig> }>
  ) =>
    apiRequest<{ workspace: WorkspaceRecord }>(`/api/workspaces/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteWorkspace: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/workspaces/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Multi-Account WhatsApp Pool
  listWaAccounts: () => apiRequest<{ accounts: WhatsAppAccountRecord[] }>('/api/wa-accounts'),
  createWaAccount: (payload: { label: string; driver?: WhatsAppDriver; wahaSession?: string }) =>
    apiRequest<{ account: WhatsAppAccountRecord }>('/api/wa-accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteWaAccount: (accountId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/wa-accounts/${encodeURIComponent(accountId)}`, {
      method: 'DELETE',
    }),
  connectWaAccount: (accountId = 'primary') =>
    apiRequest<WhatsAppSessionStatus>(
      `/api/wa-accounts/${encodeURIComponent(accountId)}/connect`,
      { method: 'POST' }
    ),
  disconnectWaAccount: (accountId = 'primary', wipeAuth = false) =>
    apiRequest<WhatsAppSessionStatus>(
      `/api/wa-accounts/${encodeURIComponent(accountId)}/disconnect`,
      { method: 'POST', body: JSON.stringify({ wipeAuth }) }
    ),
  getWaAccountQr: (accountId = 'primary') =>
    apiRequest<{ qrDataUrl: string | null }>(
      `/api/wa-accounts/${encodeURIComponent(accountId)}/qr`
    ),
  listWaAccountChannels: (accountId = 'primary') =>
    apiRequest<{ channels: WhatsAppChannelInfo[] }>(
      `/api/wa-accounts/${encodeURIComponent(accountId)}/channels`
    ),
  listWaAccountGroups: (accountId = 'primary') =>
    apiRequest<{ groups: WhatsAppGroupInfo[] }>(
      `/api/wa-accounts/${encodeURIComponent(accountId)}/groups`
    ),

  // Local Media & Logo Library
  listUploads: (kind?: 'media' | 'logo') =>
    apiRequest<{ uploads: MediaUploadRecord[] }>(
      `/api/uploads${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`
    ),
  uploadFile: async (file: File, kind: 'media' | 'logo' = 'media'): Promise<{ upload: MediaUploadRecord }> => {
    const res = await fetch(
      `/api/uploads?kind=${encodeURIComponent(kind)}&filename=${encodeURIComponent(file.name)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-Workspace-Id': getActiveWorkspaceId(),
        },
        body: file,
        signal: AbortSignal.timeout(60_000),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { upload?: MediaUploadRecord; error?: string };
    if (!res.ok || !data.upload) {
      throw new Error(data.error || `Upload gagal (${res.status})`);
    }
    return { upload: data.upload };
  },
  deleteUpload: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/uploads/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listBroadcasts: () => apiRequest<{ broadcasts: ScheduledPostRecord[] }>('/api/broadcasts'),
  createBroadcast: (payload: {
    title?: string;
    text: string;
    mediaUrl?: string;
    mediaType?: 'image' | 'video';
    destinationIds: string[];
    repeatEveryHours?: number;
    nextRunAt?: string;
    sendNow?: boolean;
  }) =>
    apiRequest<{
      broadcast: ScheduledPostRecord;
      runResult?: { sentCount: number; errors: string[] };
    }>('/api/broadcasts', { method: 'POST', body: JSON.stringify(payload) }),
  updateBroadcast: (
    id: string,
    patch: Partial<{ enabled: boolean; repeatEveryHours: number; nextRunAt: string }>
  ) =>
    apiRequest<{ broadcast: ScheduledPostRecord }>(`/api/broadcasts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  runBroadcastNow: (id: string) =>
    apiRequest<{ ok: boolean; sentCount: number; errors: string[]; broadcast: ScheduledPostRecord }>(
      `/api/broadcasts/${id}/run`,
      { method: 'POST' }
    ),
  deleteBroadcast: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/broadcasts/${id}`, { method: 'DELETE' }),

  getWhatsAppStatus: (accountId = 'primary') =>
    apiRequest<WhatsAppSessionStatus>(
      `/api/whatsapp/status?accountId=${encodeURIComponent(accountId)}`
    ),
  connectWhatsApp: (accountId = 'primary') =>
    apiRequest<WhatsAppSessionStatus>(
      `/api/whatsapp/connect?accountId=${encodeURIComponent(accountId)}`,
      { method: 'POST' }
    ),
  disconnectWhatsApp: (wipeAuth = false, accountId = 'primary') =>
    apiRequest<WhatsAppSessionStatus>(
      `/api/whatsapp/disconnect?accountId=${encodeURIComponent(accountId)}`,
      { method: 'POST', body: JSON.stringify({ wipeAuth }) }
    ),
  switchWhatsAppDriver: (driver: WhatsAppDriver) =>
    apiRequest<{ settings: AppSettings; whatsapp: WhatsAppSessionStatus }>(
      '/api/whatsapp/switch-driver',
      { method: 'POST', body: JSON.stringify({ driver }) }
    ),
  getWhatsAppQr: (accountId = 'primary') =>
    apiRequest<{ qrDataUrl: string | null }>(
      `/api/whatsapp/qr?accountId=${encodeURIComponent(accountId)}`
    ),
  listWhatsAppChannels: (accountId = 'primary') =>
    apiRequest<{ channels: WhatsAppChannelInfo[] }>(
      `/api/whatsapp/channels?accountId=${encodeURIComponent(accountId)}`
    ),
  listWhatsAppGroups: (accountId = 'primary') =>
    apiRequest<{ groups: WhatsAppGroupInfo[] }>(
      `/api/whatsapp/groups?accountId=${encodeURIComponent(accountId)}`
    ),
  resolveWhatsAppChannel: (ref: string, accountId = 'primary') =>
    apiRequest<{ channel: WhatsAppChannelInfo }>('/api/whatsapp/resolve-channel', {
      method: 'POST',
      body: JSON.stringify({ ref, accountId }),
    }),

  listSources: () => apiRequest<{ sources: SourceRecord[] }>('/api/sources'),
  searchCatalog: async (q: string, platforms?: string[]) => {
    const params = new URLSearchParams({ q });
    if (platforms && platforms.length > 0) params.set('platforms', platforms.join(','));
    const res = await apiRequest<unknown>(`/api/catalog/search?${params.toString()}`);
    return normalizeCatalogSearchResponse(res);
  },
  getCatalogTopics: async () => {
    const res = await apiRequest<unknown>('/api/catalog/topics');
    return normalizeCatalogTopicsResponse(res);
  },
  createSourceFromCatalog: (payload: {
    catalogId?: string;
    platform?: SourceType;
    handle?: string;
    displayName?: string;
    name?: string;
    pollIntervalSec?: number;
  }) =>
    apiRequest<{ source: SourceRecord }>('/api/sources/from-catalog', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  discoverBluesky: async (q: string) => ({
    results: normalizeDiscoverResults(
      await apiRequest<unknown>(`/api/discover/bluesky?q=${encodeURIComponent(q)}`)
    ),
  }),
  discoverGithub: async (q: string) => ({
    results: normalizeDiscoverResults(
      await apiRequest<unknown>(`/api/discover/github?q=${encodeURIComponent(q)}`)
    ),
  }),
  discoverX: async (q: string) => {
    const res = await apiRequest<unknown>(`/api/discover/x?q=${encodeURIComponent(q)}`);
    const raw = (res && typeof res === 'object' ? res : {}) as { unavailable?: unknown };
    return {
      results: normalizeDiscoverResults(res),
      unavailable: typeof raw.unavailable === 'string' ? raw.unavailable : undefined,
    };
  },
  createSource: (payload: {
    type: SourceType;
    name?: string;
    config: SourceConfig;
    pollIntervalSec?: number;
  }) => apiRequest<{ source: SourceRecord }>('/api/sources', { method: 'POST', body: JSON.stringify(payload) }),
  bulkCreateSources: (payload: {
    usernames: string[];
    pollIntervalSec?: number;
    destinationId?: string;
    autoPublish?: boolean;
    template?: string;
    filters?: Partial<RouteFilters>;
  }) =>
    apiRequest<{
      created: SourceRecord[];
      skipped: Array<{ input: string; reason: string }>;
      routesCreated: number;
    }>('/api/sources/bulk', { method: 'POST', body: JSON.stringify(payload) }),
  updateSource: (id: string, patch: Partial<{ name: string; pollIntervalSec: number; enabled: boolean }>) =>
    apiRequest<{ source: SourceRecord }>(`/api/sources/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteSource: (id: string) => apiRequest<{ deleted: boolean }>(`/api/sources/${id}`, { method: 'DELETE' }),
  syncSource: (id: string, forceEnqueueLatest = false) =>
    apiRequest<{
      result: { fetchedCount: number; newItemsCount: number; enqueuedCount: number; seededNow: boolean };
    }>(`/api/sources/${id}/sync`, { method: 'POST', body: JSON.stringify({ forceEnqueueLatest }) }),
  syncAllSources: () =>
    apiRequest<{
      total: number;
      succeeded: number;
      failed: number;
      fetchedCount: number;
      newItemsCount: number;
      enqueuedCount: number;
      results: Array<{
        sourceId: string;
        sourceName: string;
        ok: boolean;
        fetchedCount: number;
        newItemsCount: number;
        enqueuedCount: number;
        seededNow: boolean;
        error?: string;
      }>;
    }>('/api/sources/sync-all', { method: 'POST' }),
  testSource: (id: string) =>
    apiRequest<{ posts: PreviewPostItem[]; totalFetched: number }>(`/api/sources/${id}/test`, {
      method: 'POST',
    }),
  publishPreviewPost: (
    sourceId: string,
    payload: {
      post: NormalizedPost;
      destinationId?: string;
      customText?: string;
      asDraft?: boolean;
    }
  ) =>
    apiRequest<{ ok: boolean; enqueuedCount: number; status: DeliveryStatus }>(
      `/api/sources/${sourceId}/publish-post`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  listDestinations: () => apiRequest<{ destinations: DestinationRecord[] }>('/api/destinations'),
  createDestination: (payload: {
    type: DestinationType;
    name: string;
    config: DestinationConfig;
    waAccountId?: string;
    watermarkMode?: DestinationWatermarkMode;
    watermarkConfig?: Partial<WatermarkConfig> | null;
    hashtagMode?: DestinationHashtagMode;
    hashtagAllowlist?: string[];
  }) =>
    apiRequest<{ destination: DestinationRecord }>('/api/destinations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDestination: (
    id: string,
    patch: Partial<{
      name: string;
      config: DestinationConfig;
      waAccountId: string;
      watermarkMode: DestinationWatermarkMode;
      watermarkConfig: Partial<WatermarkConfig> | null;
      hashtagMode: DestinationHashtagMode;
      hashtagAllowlist: string[];
      enabled: boolean;
    }>
  ) =>
    apiRequest<{ destination: DestinationRecord }>(`/api/destinations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteDestination: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/destinations/${id}`, { method: 'DELETE' }),
  testDestination: (id: string, text?: string) =>
    apiRequest<{ ok: boolean; externalMessageId: string }>(`/api/destinations/${id}/test`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  listRoutes: () => apiRequest<{ routes: RouteRecord[] }>('/api/routes'),
  createRoute: (payload: {
    sourceId: string;
    destinationId: string;
    autoPublish?: boolean;
    template?: string;
    filters?: Partial<RouteFilters>;
  }) => apiRequest<{ route: RouteRecord }>('/api/routes', { method: 'POST', body: JSON.stringify(payload) }),
  batchCreateRoutes: (payload: {
    sourceIds: string[];
    destinationIds: string[];
    autoPublish?: boolean;
    template?: string;
    filters?: Partial<RouteFilters>;
  }) =>
    apiRequest<{ created: RouteRecord[]; skippedExisting: number }>('/api/routes/batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  previewRoute: (payload: RoutePreviewRequest) =>
    apiRequest<RoutePreviewResponse>('/api/routes/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRoute: (
    id: string,
    patch: Partial<{
      destinationId: string;
      enabled: boolean;
      autoPublish: boolean;
      template: string;
      filters: Partial<RouteFilters>;
    }>
  ) => apiRequest<{ route: RouteRecord }>(`/api/routes/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteRoute: (id: string) => apiRequest<{ deleted: boolean }>(`/api/routes/${id}`, { method: 'DELETE' }),

  listDeliveries: (status?: DeliveryStatus, limit = 100) =>
    apiRequest<{ deliveries: DeliveryRecord[]; counts?: DeliveryStatusCounts }>(
      `/api/deliveries?limit=${Math.min(200, Math.max(1, limit))}${status ? `&status=${encodeURIComponent(status)}` : ''}`
    ),
  retryDelivery: (id: string) =>
    apiRequest<{ delivery: DeliveryRecord }>(`/api/deliveries/${id}/retry`, { method: 'POST' }),
  sendDeliveryNow: (id: string) =>
    apiRequest<{ delivery: DeliveryRecord }>(`/api/deliveries/${id}/send-now`, { method: 'POST' }),
  approveDelivery: (id: string, renderedText?: string) =>
    apiRequest<{ delivery: DeliveryRecord }>(`/api/deliveries/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ renderedText }),
    }),
  skipDelivery: (id: string, reason?: string) =>
    apiRequest<{ delivery: DeliveryRecord }>(`/api/deliveries/${id}/skip`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  deleteDelivery: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/deliveries/${id}`, { method: 'DELETE' }),
  batchDeliveries: (ids: string[], action: DeliveryBatchAction) =>
    apiRequest<{ ok: boolean; count: number }>('/api/deliveries/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, action }),
    }),
  approveAllDrafts: () =>
    apiRequest<{ ok: boolean; count: number }>('/api/deliveries/approve-all', { method: 'POST' }),
  retryAllFailed: () =>
    apiRequest<{ ok: boolean; count: number }>('/api/deliveries/retry-failed', { method: 'POST' }),

  getSettings: () => apiRequest<{ settings: AppSettings }>('/api/settings'),
  getXHealth: (refresh = false) =>
    apiRequest<{ health: XCookieHealth }>(`/api/settings/x-health${refresh ? '?refresh=1' : ''}`),
  updateSettings: (
    patch: Partial<Omit<AppSettings, 'watermark'>> & {
      watermark?: Partial<WatermarkConfig>;
      xRawCookie?: string;
    }
  ) =>
    apiRequest<{ settings: AppSettings; xHealth?: XCookieHealth }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getWatermarkCapabilities: () =>
    apiRequest<{ capabilities: WatermarkCapabilities }>('/api/watermark/capabilities'),
  previewWatermark: (
    watermark: Partial<WatermarkConfig>,
    tone: 'dark' | 'light' = 'dark',
    aspect: '16:9' | '1:1' | '9:16' = '16:9'
  ) =>
    apiRequest<{ dataUrl: string }>('/api/watermark/preview', {
      method: 'POST',
      body: JSON.stringify({ watermark, tone, aspect }),
    }),
  previewWatermarkVideo: (
    watermark: Partial<WatermarkConfig>,
    tone: 'dark' | 'light' = 'dark',
    aspect: '16:9' | '1:1' | '9:16' = '16:9'
  ) =>
    apiRequest<{ dataUrl: string; sizeBytes: number }>('/api/watermark/preview-video', {
      method: 'POST',
      body: JSON.stringify({ watermark, tone, aspect }),
    }),
  testXConnection: (payload?: {
    xAuthToken?: string;
    xCt0?: string;
    xTwid?: string;
    xRawCookie?: string;
    xProxyUrl?: string;
  }) =>
    apiRequest<{
      ok: boolean;
      mode: string;
      detail: string;
      profile?: XAccountProfile | null;
      health?: XCookieHealth;
    }>('/api/settings/test-x', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  syncXCookie: (payload: {
    raw?: string;
    authToken?: string;
    ct0?: string;
    twid?: string;
    source?: 'manual' | 'clipboard' | 'extension';
    verify?: boolean;
  }) =>
    apiRequest<{
      ok: boolean;
      changed: boolean;
      ct0Bootstrapped: boolean;
      source: 'manual' | 'clipboard' | 'extension';
      settings: AppSettings;
      profile?: XAccountProfile | null;
      health: XCookieHealth;
    }>('/api/settings/x-cookie-sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  healXSession: (payload?: {
    resetFuse?: boolean;
    refreshCt0?: boolean;
    discoverGraphql?: boolean;
    verify?: boolean;
  }) =>
    apiRequest<{
      ok: boolean;
      ct0Result: { ok: boolean; ct0: string | null; changed: boolean; detail: string } | null;
      graphqlOpsCount: number;
      profile?: XAccountProfile | null;
      health: XCookieHealth;
    }>('/api/settings/x-session/heal', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  getXCleanerStatus: () =>
    apiRequest<{ status: XTweetCleanupStatus }>('/api/settings/x-cleaner/status'),
  previewXCleanup: (payload?: XTweetCleanupFilterOptions) =>
    apiRequest<{ preview: XTweetCleanupPreview; status: XTweetCleanupStatus }>(
      '/api/settings/x-cleaner/preview',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    ),
  startXCleanup: (payload: XTweetCleanupFilterOptions & { confirmText: string }) =>
    apiRequest<{ status: XTweetCleanupStatus }>('/api/settings/x-cleaner/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelXCleanup: () =>
    apiRequest<{ status: XTweetCleanupStatus }>('/api/settings/x-cleaner/cancel', {
      method: 'POST',
    }),
  testWahaConnection: (payload?: { wahaBaseUrl?: string; wahaApiKey?: string; wahaSession?: string }) =>
    apiRequest<{ ok: boolean; status: WhatsAppSessionStatus }>('/api/settings/test-waha', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  testAlertWebhook: (alertWebhookUrl?: string) =>
    apiRequest<{ ok: boolean; detail: string }>('/api/settings/test-alert', {
      method: 'POST',
      body: JSON.stringify({ alertWebhookUrl }),
    }),
  cleanupMaintenance: (payload: { olderThanDays?: number; includeFailed?: boolean }) =>
    apiRequest<{ ok: boolean; deletedDeliveries: number; deletedItems: number }>(
      '/api/maintenance/cleanup',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  exportConfig: () => apiRequest<Record<string, unknown>>('/api/config/export'),
  importConfig: (payload: Record<string, unknown>) =>
    apiRequest<{
      ok: boolean;
      importedSources: number;
      importedDestinations: number;
      importedRoutes: number;
    }>('/api/config/import', { method: 'POST', body: JSON.stringify(payload) }),
  triggerInboundWebhook: (
    sourceId: string,
    token: string,
    payload: { title?: string; text: string; url?: string; author?: string }
  ) =>
    apiRequest<{ ok: boolean; itemId: string; isNew: boolean; enqueuedCount: number }>(
      `/api/webhooks/in/${encodeURIComponent(sourceId)}?token=${encodeURIComponent(token)}`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  lookupPhoneNumber: (phone: string, accountId?: string) =>
    apiRequest<PhoneLookupResult>('/api/phone-lookup', {
      method: 'POST',
      body: JSON.stringify({ phone, accountId }),
    }),
  listPhoneLookupHistory: (limit = 25) =>
    apiRequest<{ history: PhoneLookupHistoryRecord[] }>(`/api/phone-lookup/history?limit=${limit}`),
  listPhoneTags: (opts?: { phone?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (opts?.phone) qs.set('phone', opts.phone);
    if (opts?.q) qs.set('q', opts.q);
    return apiRequest<{
      tags: PhoneTagRecord[];
      tagSummary?: Array<{ label: string; category: PhoneTagCategory; count: number }>;
    }>(`/api/phone-lookup/tags?${qs.toString()}`);
  },
  addPhoneTag: (payload: {
    phone: string;
    label: string;
    category?: PhoneTagCategory;
    note?: string;
  }) =>
    apiRequest<{
      tag: PhoneTagRecord;
      tags: PhoneTagRecord[];
      tagSummary: Array<{ label: string; category: PhoneTagCategory; count: number }>;
    }>('/api/phone-lookup/tags', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deletePhoneTag: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/phone-lookup/tags/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getPhoneLookupConfig: () =>
    apiRequest<{ config: PhoneLookupProviderConfigPublic }>('/api/phone-lookup/config'),
  updatePhoneLookupConfig: (patch: Partial<PhoneLookupProviderConfig>) =>
    apiRequest<{ ok: boolean; config: PhoneLookupProviderConfigPublic }>('/api/phone-lookup/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  getWaBotConfig: () => apiRequest<WaBotConfigResponse>('/api/wa-bot/config'),
  updateWaBotConfig: (patch: Partial<WaBotConfig>) =>
    apiRequest<{ ok: boolean } & WaBotConfigResponse>('/api/wa-bot/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  listWaBotLogs: (limit = 40) =>
    apiRequest<{ logs: WaBotLogRecord[] }>(`/api/wa-bot/logs?limit=${limit}`),
  clearWaBotLogs: () =>
    apiRequest<{ ok: boolean }>('/api/wa-bot/logs', { method: 'DELETE' }),

  listWaInboxChats: (type: 'all' | 'dm' | 'group' = 'all', limit = 50) =>
    apiRequest<{
      chats: WaInboxChatSummary[];
      unreadTotal: number;
      whatsapp: WhatsAppSessionStatus;
    }>(`/api/wa-inbox/chats?type=${type}&limit=${limit}`),
  listWaInboxMessages: (chatJid: string, limit = 80) =>
    apiRequest<{ messages: WaInboxMessageRecord[]; unreadTotal: number }>(
      `/api/wa-inbox/messages?chatJid=${encodeURIComponent(chatJid)}&limit=${limit}`
    ),
  replyWaInbox: (payload: {
    chatJid: string;
    text: string;
    accountId?: string;
    senderName?: string;
  }) =>
    apiRequest<{ ok: boolean; message: WaInboxMessageRecord; unreadTotal: number }>(
      '/api/wa-inbox/reply',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  clearWaInbox: () =>
    apiRequest<{ ok: boolean; unreadTotal: number }>('/api/wa-inbox/chats', {
      method: 'DELETE',
    }),

  getXDmInbox: (force = false) =>
    apiRequest<XDmInboxResponse>(`/api/x-dm/inbox${force ? '?force=1' : ''}`),
  resetXDmCooldown: () =>
    apiRequest<{ ok: boolean }>('/api/x-dm/reset-cooldown', { method: 'POST' }),
  getXDmConversation: (conversationId: string, force = false) =>
    apiRequest<{
      conversationId: string;
      selfUserId: string | null;
      messages: XDmMessage[];
      participants: XDmParticipant[];
      lastMessageId: string | null;
      xchatEncrypted?: boolean;
      xchatUnlocked?: boolean;
    }>(`/api/x-dm/conversation/${encodeURIComponent(conversationId)}${force ? '?force=1' : ''}`),
  sendXDmReply: (payload: {
    conversationId?: string;
    recipientHandle?: string;
    text: string;
  }) =>
    apiRequest<{
      ok: boolean;
      conversationId: string;
      recipientLabel: string;
      message: XDmMessage;
    }>('/api/x-dm/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getXDmXChatStatus: () => apiRequest<XChatStatus>('/api/x-dm/xchat/status'),
  unlockXDmXChat: (pin: string, persist = true) =>
    apiRequest<{ ok: boolean; status: XChatStatus }>('/api/x-dm/xchat/unlock', {
      method: 'POST',
      body: JSON.stringify({ pin, persist }),
    }),
  lockXDmXChat: (clearPin = true) =>
    apiRequest<{ ok: boolean; status: XChatStatus }>('/api/x-dm/xchat/lock', {
      method: 'POST',
      body: JSON.stringify({ clearPin }),
    }),
  getXDmBridge: () => apiRequest<XDmBridgeStatusResponse>('/api/x-dm/bridge'),
  updateXDmBridge: (patch: Partial<XDmBridgeConfig>) =>
    apiRequest<{ ok: boolean } & XDmBridgeStatusResponse>('/api/x-dm/bridge', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  testXDmBridge: () =>
    apiRequest<{ ok: boolean; delivered: number; recipients: string[] }>('/api/x-dm/bridge/test', {
      method: 'POST',
    }),
};

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return 'Belum pernah';
  const date = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Belum dicek';
  const date = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 15) return 'Baru saja';
  if (diffSec < 60) return `${diffSec}d lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}j lalu`;
  return formatTime(iso);
}

export function formatCountdown(iso: string | null | undefined, nowMs = Date.now()): string | null {
  if (!iso) return null;
  const date = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return null;
  const diffSec = Math.ceil((date.getTime() - nowMs) / 1000);
  if (diffSec <= 2) return null;
  if (diffSec < 60) return `dalam ${diffSec}d`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins < 60) return secs > 0 ? `dalam ${mins}m ${secs}d` : `dalam ${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `dalam ${hours}j ${remMins}m` : `dalam ${hours}j`;
}
