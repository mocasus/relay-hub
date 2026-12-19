import fs from 'node:fs';
import path from 'node:path';
import type {
  AnalyticsResponse,
  AppSettings,
  DeliveryRecord,
  DeliveryStatus,
  DestinationConfig,
  DestinationRecord,
  DestinationType,
  DestinationWatermarkMode,
  DiagnosticsResponse,
  MediaUploadRecord,
  NormalizedPost,
  OverviewResponse,
  PhoneLookupHistoryRecord,
  PhoneLookupResult,
  PhoneTagCategory,
  PhoneTagRecord,
  PreviewPostItem,
  RelayMode,
  RouteFilters,
  RouteRecord,
  ScheduledPostRecord,
  SourceConfig,
  SourceRecord,
  SourceType,
  WatermarkConfig,
  WhatsAppAccountRecord,
  WhatsAppChannelInfo,
  WhatsAppDriver,
  WhatsAppGroupInfo,
  WhatsAppSessionStatus,
  WorkspaceRecord,
} from '../shared/types.js';
import type {
  CatalogSearchResult,
  TopicCluster,
} from '../shared/catalog.js';
import type { HubEvent } from '../server/engine/events.js';

export interface HealthResponse {
  ok: boolean;
  time: string;
  version?: string;
  guiEnabled?: boolean;
}

export interface AuthStatusResponse {
  enabled: boolean;
  authenticated: boolean;
  source: 'env' | 'settings' | 'none';
}

export interface QrResponse {
  qrDataUrl: string | null;
  qrText: string | null;
}

export interface SseStatus {
  connected: boolean;
  latencyMs: number | null;
  error?: string;
}

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

export class RelayHubApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly authRequired = false
  ) {
    super(message);
    this.name = 'RelayHubApiError';
  }
}

export class RelayHubClient {
  private baseUrl: string;
  private workspaceId: string;
  private token: string;

  constructor(opts: { baseUrl: string; workspaceId?: string; token?: string }) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.workspaceId = opts.workspaceId?.trim() || 'default';
    this.token = opts.token?.trim() || '';
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  getWorkspaceId(): string {
    return this.workspaceId;
  }

  setWorkspaceId(id: string): void {
    this.workspaceId = id.trim() || 'default';
  }

  getToken(): string {
    return this.token;
  }

  setToken(token: string): void {
    this.token = token.trim();
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Workspace-Id': this.workspaceId,
      ...(extra ?? {}),
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    return headers;
  }

  private async request<T>(apiPath: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
    const timeoutMs = init?.timeoutMs ?? 30_000;
    const res = await fetch(`${this.baseUrl}${apiPath}`, {
      ...init,
      headers: this.buildHeaders(init?.headers as Record<string, string> | undefined),
      signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
    });

    const data = (await res.json().catch(() => ({}))) as T & {
      error?: string;
      authRequired?: boolean;
    };

    if (!res.ok) {
      throw new RelayHubApiError(
        data.error || `Permintaan gagal (${res.status})`,
        res.status,
        Boolean(res.status === 401 && data.authRequired)
      );
    }

    return data;
  }

  getHealth(timeoutMs = 1500): Promise<HealthResponse> {
    return this.request<HealthResponse>('/api/health', { timeoutMs });
  }

  getAuthStatus(): Promise<AuthStatusResponse> {
    return this.request<AuthStatusResponse>('/api/auth/status');
  }

  login(password: string): Promise<{ ok: boolean; enabled: boolean; source: 'env' | 'settings' | 'none' }> {
    return this.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  }

  updateDashboardPassword(payload: {
    password: string;
    currentPassword?: string;
  }): Promise<{ ok: boolean; enabled: boolean; source: 'env' | 'settings' | 'none' }> {
    return this.request('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  getOverview(): Promise<OverviewResponse> {
    return this.request<OverviewResponse>('/api/overview');
  }

  getAnalytics(): Promise<AnalyticsResponse> {
    return this.request<AnalyticsResponse>('/api/analytics');
  }

  getDiagnostics(): Promise<DiagnosticsResponse> {
    return this.request<DiagnosticsResponse>('/api/diagnostics');
  }

  // Workspaces
  listWorkspaces(): Promise<{ workspaces: WorkspaceRecord[] }> {
    return this.request('/api/workspaces');
  }

  createWorkspace(name: string): Promise<{ workspace: WorkspaceRecord }> {
    return this.request('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  updateWorkspace(
    id: string,
    patch: Partial<{ name: string; relayMode: RelayMode; watermark: Partial<WatermarkConfig> }>
  ): Promise<{ workspace: WorkspaceRecord }> {
    return this.request(`/api/workspaces/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  deleteWorkspace(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/api/workspaces/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  // WhatsApp accounts & ops
  listWaAccounts(): Promise<{ accounts: WhatsAppAccountRecord[] }> {
    return this.request('/api/wa-accounts');
  }

  createWaAccount(payload: {
    label: string;
    driver?: WhatsAppDriver;
    wahaSession?: string;
  }): Promise<{ account: WhatsAppAccountRecord }> {
    return this.request('/api/wa-accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  deleteWaAccount(accountId: string): Promise<{ deleted: boolean }> {
    return this.request(`/api/wa-accounts/${encodeURIComponent(accountId)}`, {
      method: 'DELETE',
    });
  }

  getWhatsAppStatus(accountId = 'primary'): Promise<WhatsAppSessionStatus> {
    return this.request(`/api/whatsapp/status?accountId=${encodeURIComponent(accountId)}`);
  }

  connectWaAccount(accountId = 'primary'): Promise<WhatsAppSessionStatus> {
    return this.request(`/api/wa-accounts/${encodeURIComponent(accountId)}/connect`, {
      method: 'POST',
    });
  }

  disconnectWaAccount(accountId = 'primary', wipeAuth = false): Promise<WhatsAppSessionStatus> {
    return this.request(`/api/wa-accounts/${encodeURIComponent(accountId)}/disconnect`, {
      method: 'POST',
      body: JSON.stringify({ wipeAuth }),
    });
  }

  getWaAccountQr(accountId = 'primary'): Promise<QrResponse> {
    return this.request(`/api/wa-accounts/${encodeURIComponent(accountId)}/qr`);
  }

  listWaAccountChannels(accountId = 'primary'): Promise<{ channels: WhatsAppChannelInfo[] }> {
    return this.request(`/api/wa-accounts/${encodeURIComponent(accountId)}/channels`);
  }

  listWaAccountGroups(accountId = 'primary'): Promise<{ groups: WhatsAppGroupInfo[] }> {
    return this.request(`/api/wa-accounts/${encodeURIComponent(accountId)}/groups`);
  }

  resolveWhatsAppChannel(ref: string, accountId = 'primary'): Promise<{ channel: WhatsAppChannelInfo }> {
    return this.request('/api/whatsapp/resolve-channel', {
      method: 'POST',
      body: JSON.stringify({ ref, accountId }),
    });
  }

  switchWhatsAppDriver(driver: WhatsAppDriver): Promise<{ settings: AppSettings; whatsapp: WhatsAppSessionStatus }> {
    return this.request('/api/whatsapp/switch-driver', {
      method: 'POST',
      body: JSON.stringify({ driver }),
    });
  }

  // Sources
  listSources(): Promise<{ sources: SourceRecord[] }> {
    return this.request('/api/sources');
  }

  createSource(payload: {
    type: SourceType;
    name?: string;
    config: SourceConfig;
    pollIntervalSec?: number;
  }): Promise<{ source: SourceRecord }> {
    return this.request('/api/sources', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  searchCatalog(
    q: string,
    platforms?: string[],
    limit = 20
  ): Promise<CatalogSearchResult & { topics?: TopicCluster[] }> {
    const params = new URLSearchParams({ q, limit: String(limit) });
    if (platforms && platforms.length > 0) params.set('platforms', platforms.join(','));
    return this.request(`/api/catalog/search?${params.toString()}`);
  }

  getCatalogTopics(): Promise<{ topics: TopicCluster[] }> {
    return this.request('/api/catalog/topics');
  }

  createSourceFromCatalog(payload: {
    catalogId?: string;
    platform?: SourceType;
    handle?: string;
    displayName?: string;
    name?: string;
    pollIntervalSec?: number;
  }): Promise<{ source: SourceRecord }> {
    return this.request('/api/sources/from-catalog', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  bulkCreateSources(payload: {
    usernames: string[];
    pollIntervalSec?: number;
    destinationId?: string;
    autoPublish?: boolean;
    template?: string;
    filters?: Partial<RouteFilters>;
  }): Promise<{
    created: SourceRecord[];
    skipped: Array<{ input: string; reason: string }>;
    routesCreated: number;
  }> {
    return this.request('/api/sources/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateSource(
    id: string,
    patch: Partial<{ name: string; pollIntervalSec: number; enabled: boolean; config: SourceConfig }>
  ): Promise<{ source: SourceRecord }> {
    return this.request(`/api/sources/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  deleteSource(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/api/sources/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  syncSource(
    id: string,
    forceEnqueueLatest = false
  ): Promise<{
    result: { fetchedCount: number; newItemsCount: number; enqueuedCount: number; seededNow: boolean };
  }> {
    return this.request(`/api/sources/${encodeURIComponent(id)}/sync`, {
      method: 'POST',
      body: JSON.stringify({ forceEnqueueLatest }),
    });
  }

  testSource(id: string): Promise<{ posts: PreviewPostItem[]; totalFetched: number }> {
    return this.request(`/api/sources/${encodeURIComponent(id)}/test`, { method: 'POST' });
  }

  publishPreviewPost(
    sourceId: string,
    payload: {
      post: NormalizedPost;
      destinationId?: string;
      customText?: string;
      asDraft?: boolean;
    }
  ): Promise<{ ok: boolean; enqueuedCount: number; status: DeliveryStatus }> {
    return this.request(`/api/sources/${encodeURIComponent(sourceId)}/publish-post`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Destinations
  listDestinations(): Promise<{ destinations: DestinationRecord[] }> {
    return this.request('/api/destinations');
  }

  createDestination(payload: {
    type: DestinationType;
    name: string;
    config: DestinationConfig;
    waAccountId?: string;
    watermarkMode?: DestinationWatermarkMode;
    watermarkConfig?: Partial<WatermarkConfig> | null;
  }): Promise<{ destination: DestinationRecord }> {
    return this.request('/api/destinations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateDestination(
    id: string,
    patch: Partial<{
      name: string;
      config: DestinationConfig;
      waAccountId: string;
      watermarkMode: DestinationWatermarkMode;
      watermarkConfig: Partial<WatermarkConfig> | null;
      enabled: boolean;
    }>
  ): Promise<{ destination: DestinationRecord }> {
    return this.request(`/api/destinations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  deleteDestination(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/api/destinations/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  testDestination(id: string, text?: string): Promise<{ ok: boolean; externalMessageId: string }> {
    return this.request(`/api/destinations/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  }

  // Routes
  listRoutes(): Promise<{ routes: RouteRecord[] }> {
    return this.request('/api/routes');
  }

  createRoute(payload: {
    sourceId: string;
    destinationId: string;
    autoPublish?: boolean;
    template?: string;
    filters?: Partial<RouteFilters>;
  }): Promise<{ route: RouteRecord }> {
    return this.request('/api/routes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  batchCreateRoutes(payload: {
    sourceIds: string[];
    destinationIds: string[];
    autoPublish?: boolean;
    template?: string;
    filters?: Partial<RouteFilters>;
  }): Promise<{ created: RouteRecord[]; skippedExisting: number }> {
    return this.request('/api/routes/batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateRoute(
    id: string,
    patch: Partial<{
      destinationId: string;
      enabled: boolean;
      autoPublish: boolean;
      template: string;
      filters: Partial<RouteFilters>;
    }>
  ): Promise<{ route: RouteRecord }> {
    return this.request(`/api/routes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  deleteRoute(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/api/routes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // Queue / Deliveries
  listDeliveries(status?: DeliveryStatus, limit = 100): Promise<{ deliveries: DeliveryRecord[] }> {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (status) qs.set('status', status);
    return this.request(`/api/deliveries?${qs.toString()}`);
  }

  approveDelivery(id: string, renderedText?: string): Promise<{ delivery: DeliveryRecord }> {
    return this.request(`/api/deliveries/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ renderedText }),
    });
  }

  approveAllDrafts(): Promise<{ ok: boolean; count: number }> {
    return this.request('/api/deliveries/approve-all', { method: 'POST' });
  }

  retryDelivery(id: string): Promise<{ delivery: DeliveryRecord }> {
    return this.request(`/api/deliveries/${encodeURIComponent(id)}/retry`, { method: 'POST' });
  }

  retryAllFailed(): Promise<{ ok: boolean; count: number }> {
    return this.request('/api/deliveries/retry-failed', { method: 'POST' });
  }

  sendDeliveryNow(id: string): Promise<{ delivery: DeliveryRecord }> {
    return this.request(`/api/deliveries/${encodeURIComponent(id)}/send-now`, { method: 'POST' });
  }

  // Broadcasts & local uploads
  listBroadcasts(): Promise<{ broadcasts: ScheduledPostRecord[] }> {
    return this.request('/api/broadcasts');
  }

  createBroadcast(payload: {
    title?: string;
    text: string;
    mediaUrl?: string;
    mediaType?: 'image' | 'video';
    destinationIds: string[];
    repeatEveryHours?: number;
    nextRunAt?: string;
    sendNow?: boolean;
  }): Promise<{
    broadcast: ScheduledPostRecord;
    runResult?: { sentCount: number; errors: string[] };
  }> {
    return this.request('/api/broadcasts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateBroadcast(
    id: string,
    patch: Partial<{ enabled: boolean; repeatEveryHours: number; nextRunAt: string }>
  ): Promise<{ broadcast: ScheduledPostRecord }> {
    return this.request(`/api/broadcasts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  runBroadcastNow(id: string): Promise<{
    ok: boolean;
    sentCount: number;
    errors: string[];
    broadcast: ScheduledPostRecord;
  }> {
    return this.request(`/api/broadcasts/${encodeURIComponent(id)}/run`, { method: 'POST' });
  }

  deleteBroadcast(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/api/broadcasts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async uploadLocalFile(
    filePath: string,
    kind: 'media' | 'logo' = 'media'
  ): Promise<{ upload: MediaUploadRecord }> {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`File tidak ditemukan: ${resolved}`);
    }
    const ext = path.extname(resolved).toLowerCase();
    const mimeType = EXT_TO_MIME[ext] ?? 'application/octet-stream';
    const buf = fs.readFileSync(resolved);
    const filename = path.basename(resolved);
    const headers: Record<string, string> = {
      'Content-Type': mimeType,
      'X-Workspace-Id': this.workspaceId,
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    const res = await fetch(
      `${this.baseUrl}/api/uploads?kind=${encodeURIComponent(kind)}&filename=${encodeURIComponent(filename)}`,
      {
        method: 'POST',
        headers,
        body: buf,
        signal: AbortSignal.timeout(60_000),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { upload?: MediaUploadRecord; error?: string };
    if (!res.ok || !data.upload) {
      throw new RelayHubApiError(data.error || `Upload gagal (${res.status})`, res.status);
    }
    return { upload: data.upload };
  }

  // Settings & Maintenance
  getSettings(): Promise<{ settings: AppSettings }> {
    return this.request('/api/settings');
  }

  updateSettings(
    patch: Partial<Omit<AppSettings, 'watermark'>> & {
      watermark?: Partial<WatermarkConfig>;
      xRawCookie?: string;
    }
  ): Promise<{ settings: AppSettings }> {
    return this.request('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }

  testXConnection(payload?: {
    xAuthToken?: string;
    xCt0?: string;
    xRawCookie?: string;
    xProxyUrl?: string;
  }): Promise<{ ok: boolean; mode: string; detail: string }> {
    return this.request('/api/settings/test-x', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  }

  testWahaConnection(payload?: {
    wahaBaseUrl?: string;
    wahaApiKey?: string;
    wahaSession?: string;
  }): Promise<{ ok: boolean; status: WhatsAppSessionStatus }> {
    return this.request('/api/settings/test-waha', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  }

  testAlertWebhook(alertWebhookUrl?: string): Promise<{ ok: boolean; detail: string }> {
    return this.request('/api/settings/test-alert', {
      method: 'POST',
      body: JSON.stringify({ alertWebhookUrl }),
    });
  }

  cleanupMaintenance(payload: {
    olderThanDays?: number;
    includeFailed?: boolean;
  }): Promise<{ ok: boolean; deletedDeliveries: number; deletedItems: number }> {
    return this.request('/api/maintenance/cleanup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  listBackups(): Promise<{
    backups: Array<{ filename: string; sizeBytes: number; createdAt: string }>;
  }> {
    return this.request('/api/maintenance/backups');
  }

  createBackup(keep?: number): Promise<{
    ok: boolean;
    backup: { filename: string; sizeBytes: number; createdAt: string };
    removed: string[];
    backups: Array<{ filename: string; sizeBytes: number; createdAt: string }>;
  }> {
    return this.request('/api/maintenance/backups', {
      method: 'POST',
      body: JSON.stringify(keep !== undefined ? { keep } : {}),
    });
  }

  deleteBackup(filename: string): Promise<{
    ok: boolean;
    deleted: string;
    backups: Array<{ filename: string; sizeBytes: number; createdAt: string }>;
  }> {
    return this.request(`/api/maintenance/backups/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    });
  }

  exportConfig(): Promise<Record<string, unknown>> {
    return this.request('/api/config/export');
  }

  importConfig(payload: Record<string, unknown>): Promise<{
    ok: boolean;
    importedSources: number;
    importedDestinations: number;
    importedRoutes: number;
  }> {
    return this.request('/api/config/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Phone Lookup (GetContact-style)
  lookupPhoneNumber(phone: string, accountId?: string): Promise<PhoneLookupResult> {
    return this.request('/api/phone-lookup', {
      method: 'POST',
      body: JSON.stringify({ phone, accountId }),
    });
  }

  listPhoneLookupHistory(limit = 25): Promise<{ history: PhoneLookupHistoryRecord[] }> {
    return this.request(`/api/phone-lookup/history?limit=${encodeURIComponent(String(limit))}`);
  }

  listPhoneTags(opts?: { phone?: string; q?: string }): Promise<{
    tags: PhoneTagRecord[];
    tagSummary?: Array<{ label: string; category: PhoneTagCategory; count: number }>;
  }> {
    const qs = new URLSearchParams();
    if (opts?.phone) qs.set('phone', opts.phone);
    if (opts?.q) qs.set('q', opts.q);
    return this.request(`/api/phone-lookup/tags?${qs.toString()}`);
  }

  addPhoneTag(payload: {
    phone: string;
    label: string;
    category?: PhoneTagCategory;
    note?: string;
  }): Promise<{
    tag: PhoneTagRecord;
    tags: PhoneTagRecord[];
    tagSummary: Array<{ label: string; category: PhoneTagCategory; count: number }>;
  }> {
    return this.request('/api/phone-lookup/tags', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  deletePhoneTag(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/api/phone-lookup/tags/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  subscribeEvents(
    onEvent: (event: HubEvent) => void,
    onStatus?: (status: SseStatus) => void
  ): { close: () => void } {
    let closed = false;
    let currentAbort: AbortController | null = null;
    let reconnectTimer: NodeJS.Timeout | null = null;
    let attempt = 0;

    const connectLoop = async () => {
      if (closed) return;
      const startedAt = Date.now();
      currentAbort = new AbortController();
      try {
        const headers: Record<string, string> = {
          Accept: 'text/event-stream',
          'X-Workspace-Id': this.workspaceId,
        };
        if (this.token) {
          headers.Authorization = `Bearer ${this.token}`;
        }
        const res = await fetch(`${this.baseUrl}/api/events`, {
          headers,
          signal: currentAbort.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`SSE status ${res.status}`);
        }
        attempt = 0;
        onStatus?.({ connected: true, latencyMs: Math.max(1, Date.now() - startedAt) });

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const lines = frame.split(/\r?\n/);
            for (const line of lines) {
              if (line.startsWith('data:')) {
                const jsonStr = line.slice(5).trim();
                if (!jsonStr) continue;
                try {
                  const parsed = JSON.parse(jsonStr) as HubEvent;
                  onEvent(parsed);
                } catch {
                  // ignore malformed event frames
                }
              }
            }
          }
        }
      } catch (err) {
        if (closed) return;
        const msg = err instanceof Error ? err.message : String(err);
        onStatus?.({ connected: false, latencyMs: null, error: msg });
      }

      if (!closed) {
        const delayMs = attempt === 0 ? 1000 : attempt === 1 ? 2000 : 5000;
        attempt += 1;
        reconnectTimer = setTimeout(() => {
          void connectLoop();
        }, delayMs);
      }
    };

    void connectLoop();

    return {
      close: () => {
        closed = true;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        currentAbort?.abort();
      },
    };
  }
}
