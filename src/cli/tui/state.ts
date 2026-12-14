import type {
  AnalyticsResponse,
  AppSettings,
  DeliveryRecord,
  DeliveryStatus,
  DestinationRecord,
  DiagnosticsResponse,
  OverviewResponse,
  PreviewPostItem,
  RelayMode,
  RouteRecord,
  ScheduledPostRecord,
  SourceRecord,
  WhatsAppAccountRecord,
  WorkspaceRecord,
} from '../../shared/types.js';
import type { RelayHubClient } from '../client.js';
import type { CellBuffer } from './core/buffer.js';
import type { KeyEvent } from './core/input.js';
import type { CatalogRecommendation, TopicCluster } from '../../shared/catalog.js';

export type TuiTabKey =
  | 'overview'
  | 'compose'
  | 'sources'
  | 'destinations'
  | 'routes'
  | 'queue'
  | 'analytics'
  | 'settings';

export type FocusedPane = 'list' | 'inspector' | 'stream';
export type StreamLayoutMode = 'compact' | 'expanded' | 'hidden';
export type StreamFilter = 'ALL' | 'DELIVERY' | 'ERROR' | 'WA';

export const TUI_TABS: ReadonlyArray<{ key: TuiTabKey; num: string; label: string }> = [
  { key: 'overview', num: '1', label: 'Overview' },
  { key: 'compose', num: '2', label: 'Compose' },
  { key: 'sources', num: '3', label: 'Sources' },
  { key: 'destinations', num: '4', label: 'Dest' },
  { key: 'routes', num: '5', label: 'Routes' },
  { key: 'queue', num: '6', label: 'Queue' },
  { key: 'analytics', num: '7', label: 'Analytics' },
  { key: 'settings', num: '8', label: 'Settings' },
];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HitRegion {
  rect: Rect;
  kind: 'tab' | 'pane' | 'listRow' | 'streamToggle' | 'streamFilter';
  tab?: TuiTabKey;
  pane?: FocusedPane;
  rowIndex?: number;
  streamFilter?: StreamFilter;
}

export interface LiveEventEntry {
  at: string;
  tag: string;
  summary: string;
  level: 'live' | 'warn' | 'err' | 'muted';
  category?: 'delivery' | 'source' | 'wa' | 'settings';
}

export interface FormField {
  key: string;
  label: string;
  value: string;
  placeholder?: string;
  masked?: boolean;
  options?: string[];
  required?: boolean;
  hint?: string;
}

export interface PickerItem {
  id: string;
  label: string;
  detail?: string;
  badge?: string;
}

export type OverlayState =
  | null
  | { type: 'help' }
  | { type: 'command'; query: string; selectedIndex: number }
  | {
      type: 'catalog';
      query: string;
      phase: 'input' | 'loading' | 'results';
      results: CatalogRecommendation[];
      selectedIndex: number;
      error: string | null;
      topics: TopicCluster[];
      topicLabel: string | null;
    }
  | { type: 'workspace'; selectedIndex: number }
  | { type: 'mode'; selectedIndex: number }
  | { type: 'password'; value: string; error: string | null; submitting: boolean }
  | {
      type: 'qr';
      accountId: string;
      status: string;
      qrLines: string[];
      detail: string;
    }
  | {
      type: 'confirm';
      title: string;
      message: string;
      danger?: boolean;
      onConfirm: () => Promise<void>;
    }
  | {
      type: 'picker';
      title: string;
      subtitle?: string;
      items: PickerItem[];
      selectedIndex: number;
      onSelect: (item: PickerItem) => Promise<void>;
    }
  | {
      type: 'form';
      title: string;
      subtitle?: string;
      fields: FormField[];
      focusedIndex: number;
      error: string | null;
      submitting: boolean;
      onSubmit: (values: Record<string, string>) => Promise<void>;
    }
  | {
      type: 'editor';
      title: string;
      subtitle?: string;
      lines: string[];
      cursorRow: number;
      cursorCol: number;
      scrollTop: number;
      submitting: boolean;
      error: string | null;
      onSave: (text: string) => Promise<void>;
    };

export interface ToastNotice {
  text: string;
  level: 'live' | 'warn' | 'err';
  expiresAt: number;
}

export interface SourcePreviewState {
  sourceId: string;
  sourceName: string;
  posts: PreviewPostItem[];
  selectedIndex: number;
}

export interface TuiState {
  runtimeMode: 'attached' | 'embedded';
  serverUrl: string;
  workspaceId: string;
  activeTab: TuiTabKey;
  focusedPane: FocusedPane;
  streamMode: StreamLayoutMode;
  streamFilter: StreamFilter;
  privacyMode: boolean;
  sseConnected: boolean;
  sseLatencyMs: number | null;
  loading: boolean;

  // Domain data
  workspaces: WorkspaceRecord[];
  waAccounts: WhatsAppAccountRecord[];
  overview: OverviewResponse | null;
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  routes: RouteRecord[];
  deliveries: DeliveryRecord[];
  broadcasts: ScheduledPostRecord[];
  analytics: AnalyticsResponse | null;
  settings: AppSettings | null;
  diagnostics: DiagnosticsResponse | null;

  // View-local cursors & filters
  selectedIndex: Record<TuiTabKey, number>;
  scrollOffset: Record<TuiTabKey, number>;
  inspectorScroll: number;
  streamScroll: number;
  filterActive: boolean;
  filterQuery: string;
  queueStatusFilter: DeliveryStatus | 'ALL';
  sourcePreview: SourcePreviewState | null;

  // Live stream, overlay, toast
  liveEvents: LiveEventEntry[];
  overlay: OverlayState;
  toast: ToastNotice | null;
}

export function createInitialState(opts: {
  runtimeMode: 'attached' | 'embedded';
  serverUrl: string;
  workspaceId: string;
}): TuiState {
  const zeroTabs: Record<TuiTabKey, number> = {
    overview: 0,
    compose: 0,
    sources: 0,
    destinations: 0,
    routes: 0,
    queue: 0,
    analytics: 0,
    settings: 0,
  };

  return {
    runtimeMode: opts.runtimeMode,
    serverUrl: opts.serverUrl,
    workspaceId: opts.workspaceId,
    activeTab: 'overview',
    focusedPane: 'list',
    streamMode: 'compact',
    streamFilter: 'ALL',
    privacyMode: false,
    sseConnected: false,
    sseLatencyMs: null,
    loading: false,

    workspaces: [],
    waAccounts: [],
    overview: null,
    sources: [],
    destinations: [],
    routes: [],
    deliveries: [],
    broadcasts: [],
    analytics: null,
    settings: null,
    diagnostics: null,

    selectedIndex: { ...zeroTabs },
    scrollOffset: { ...zeroTabs },
    inspectorScroll: 0,
    streamScroll: 0,
    filterActive: false,
    filterQuery: '',
    queueStatusFilter: 'ALL',
    sourcePreview: null,

    liveEvents: [],
    overlay: null,
    toast: null,
  };
}

export interface TuiActions {
  client: RelayHubClient;
  refreshAll: (silent?: boolean) => Promise<void>;
  notify: (text: string, level?: 'live' | 'warn' | 'err') => void;
  setTab: (tab: TuiTabKey) => void;
  openQrModal: (accountId?: string) => Promise<void>;
  openForm: (opts: {
    title: string;
    subtitle?: string;
    fields: FormField[];
    onSubmit: (values: Record<string, string>) => Promise<void>;
  }) => void;
  openConfirm: (opts: {
    title: string;
    message: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  }) => void;
  openPicker: (opts: {
    title: string;
    subtitle?: string;
    items: PickerItem[];
    onSelect: (item: PickerItem) => Promise<void>;
  }) => void;
  openCatalogSearch: () => void;
  openInlineEditor: (opts: {
    title: string;
    subtitle?: string;
    initialText: string;
    onSave: (text: string) => Promise<void>;
  }) => void;
  editInExternalEditor: (initialText: string, ext?: string) => Promise<{
    text: string;
    changed: boolean;
    cancelled: boolean;
    error?: string;
  }>;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  switchRelayMode: (mode: RelayMode) => Promise<void>;
  requestRender: () => void;
  quit: () => void;
}

export interface ViewDefinition {
  title: string;
  footerHints: string;
  getItemCount?: (state: TuiState) => number;
  renderList: (buf: CellBuffer, rect: Rect, state: TuiState, hitRegions: HitRegion[]) => void;
  renderInspector: (buf: CellBuffer, rect: Rect, state: TuiState) => void;
  handleKey: (key: KeyEvent, state: TuiState, actions: TuiActions) => boolean | Promise<boolean>;
}
