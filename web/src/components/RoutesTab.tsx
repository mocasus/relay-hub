import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import {
  ReducedMotionConfig,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Copy,
  Droplets,
  Edit3,
  FlaskConical,
  GitBranch,
  List,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DestinationRecord,
  HashtagMode,
  RouteFilters,
  RoutePreviewResponse,
  RouteRecord,
  SourceRecord,
  TextReplaceRule,
} from '../../../src/shared/types';
import { api } from '../api';
import { Drawer } from './Drawer';
import { PlatformIcon } from './PlatformIcon';
import { RichSelectDropdown, type RichSelectOption } from './RichSelectDropdown';

interface RoutesTabProps {
  routes: RouteRecord[];
  sources: SourceRecord[];
  destinations: DestinationRecord[];
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const DEFAULT_TEMPLATE = '{{text}}\n\nSumber: {{url}}';
const TEMPLATE_TOKENS = ['{{text}}', '{{authorName}}', '{{authorHandle}}', '{{url}}', '{{publishedAt}}'];

const TEMPLATE_PRESETS: Array<{ id: string; label: string; value: string }> = [
  { id: 'std', label: 'Standar + Link', value: '{{text}}\n\nSumber: {{url}}' },
  { id: 'clean', label: 'Teks Bersih', value: '{{text}}' },
  { id: 'author', label: 'Dengan Akun', value: '@{{authorHandle}}\n\n{{text}}\n\n{{url}}' },
  { id: 'info', label: 'Info Ringkas', value: '[{{authorName}}]\n{{text}}\n\nSelengkapnya: {{url}}' },
];

function serializeReplaceRules(rules?: TextReplaceRule[]): string {
  if (!rules || rules.length === 0) return '';
  return rules.map((r) => `${r.find} => ${r.replace}`).join('\n');
}

function parseReplaceRules(raw: string): TextReplaceRule[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf('=>');
      if (idx === -1) return null;
      const find = line.slice(0, idx).trim();
      const replace = line.slice(idx + 2).trim();
      return find ? { find, replace } : null;
    })
    .filter((item): item is TextReplaceRule => Boolean(item));
}


function parseHashtagAllowlist(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim().replace(/^#+/, '').trim())
    .filter(Boolean);
}

function countComplexRules(f: {
  mediaTypes: 'all' | 'image' | 'video';
  minTextLength: number;
  maxTextLength: number;
  regexInclude: string;
  regexExclude: string;
  quietHoursStart: string;
  quietHoursEnd: string;
  digestWindowMin: number;
  stripUrls: boolean;
  hashtagMode: HashtagMode;
  hashtagAllowlistCount: number;
  replaceCount: number;
}): number {
  let count = 0;
  if (f.mediaTypes !== 'all') count += 1;
  if (f.minTextLength > 0) count += 1;
  if (f.maxTextLength > 0) count += 1;
  if (f.regexInclude.trim()) count += 1;
  if (f.regexExclude.trim()) count += 1;
  if (f.quietHoursStart.trim() && f.quietHoursEnd.trim()) count += 1;
  if (f.digestWindowMin > 0) count += 1;
  if (f.stripUrls) count += 1;
  if (f.hashtagMode !== 'keep') count += 1;
  else if (f.hashtagAllowlistCount > 0) count += 1;
  if (f.replaceCount > 0) count += 1;
  return count;
}

function countActiveRouteRules(f: RouteFilters): number {
  let count = 0;
  if (f.skipReplies) count += 1;
  if (f.skipReposts) count += 1;
  if (f.skipQuotes) count += 1;
  if (f.combineThreads) count += 1;
  if (f.deduplicate !== false) count += 1;
  if (f.mediaOnly) count += 1;
  if (f.includeKeywords.length > 0) count += 1;
  if (f.excludeKeywords.length > 0) count += 1;

  const resolvedHashtagMode: HashtagMode = f.hashtagMode ?? (f.stripHashtags ? 'remove' : 'keep');
  count += countComplexRules({
    mediaTypes: f.mediaTypes ?? 'all',
    minTextLength: f.minTextLength ?? 0,
    maxTextLength: f.maxTextLength ?? 0,
    regexInclude: f.regexInclude ?? '',
    regexExclude: f.regexExclude ?? '',
    quietHoursStart: f.quietHoursStart ?? '',
    quietHoursEnd: f.quietHoursEnd ?? '',
    digestWindowMin: f.digestWindowMin ?? 0,
    stripUrls: Boolean(f.stripUrls),
    hashtagMode: resolvedHashtagMode,
    hashtagAllowlistCount: f.hashtagAllowlist?.length ?? 0,
    replaceCount: f.replaceRules?.length ?? 0,
  });
  return count;
}

export function RoutesTab({ routes, sources, destinations, onReload, onNotify }: RoutesTabProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();

  const [viewMode, setViewMode] = useState<'list' | 'flow'>('list');
  const [flowSourceFilter, setFlowSourceFilter] = useState<string | null>(null);
  const [flowDestFilter, setFlowDestFilter] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [sourceIds, setSourceIds] = useState<string[]>([]);
  const [destinationIds, setDestinationIds] = useState<string[]>([]);
  const [autoPublish, setAutoPublish] = useState(true);
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);

  // Live Template Sandbox state
  const [sandboxMode, setSandboxMode] = useState<'latest' | 'custom'>('latest');
  const [sandboxCustomText, setSandboxCustomText] = useState('');
  const [previewData, setPreviewData] = useState<RoutePreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [focusSandboxOnOpen, setFocusSandboxOnOpen] = useState(false);
  const [sandboxHighlight, setSandboxHighlight] = useState(false);
  const sandboxRef = useRef<HTMLDivElement | null>(null);

  // Basic filters
  const [skipReplies, setSkipReplies] = useState(true);
  const [skipReposts, setSkipReposts] = useState(true);
  const [skipQuotes, setSkipQuotes] = useState(false);
  const [combineThreads, setCombineThreads] = useState(false);
  const [deduplicate, setDeduplicate] = useState(true);
  const [stripRtPrefix, setStripRtPrefix] = useState(true);
  const [mediaOnly, setMediaOnly] = useState(false);
  const [mediaTypes, setMediaTypes] = useState<'all' | 'image' | 'video'>('all');
  const [includeRaw, setIncludeRaw] = useState('');
  const [excludeRaw, setExcludeRaw] = useState('');

  // Complex rules
  const [regexInclude, setRegexInclude] = useState('');
  const [regexExclude, setRegexExclude] = useState('');
  const [minTextLength, setMinTextLength] = useState(0);
  const [maxTextLength, setMaxTextLength] = useState(0);
  const [stripUrls, setStripUrls] = useState(false);
  const [hashtagMode, setHashtagMode] = useState<HashtagMode>('keep');
  const [hashtagAllowlistText, setHashtagAllowlistText] = useState('');
  const [replaceRaw, setReplaceRaw] = useState('');
  const [quietHoursStart, setQuietHoursStart] = useState('');
  const [quietHoursEnd, setQuietHoursEnd] = useState('');
  const [digestWindowMin, setDigestWindowMin] = useState(0);
  const [digestMaxItems, setDigestMaxItems] = useState(10);
  const [digestHeader, setDigestHeader] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const destMap = useMemo(() => new Map(destinations.map((d) => [d.id, d])), [destinations]);

  const sourceOptions = useMemo<RichSelectOption[]>(
    () =>
      sources.map((s) => ({
        value: s.id,
        label: s.name,
        badge: s.type === 'telegram-public' ? 'TG' : s.type.toUpperCase(),
        subtitle: s.enabled ? `Tiap ${s.pollIntervalSec}d` : 'Dijeda',
        platform: s.type,
        branded: s.type !== 'x',
      })),
    [sources]
  );

  const destOptions = useMemo<RichSelectOption[]>(
    () =>
      destinations.map((d) => ({
        value: d.id,
        label: d.name,
        badge:
          d.type === 'whatsapp-channel'
            ? 'Saluran WA'
            : d.type === 'whatsapp-group'
              ? 'Grup WA'
              : d.type === 'telegram'
                ? 'Telegram'
                : d.type === 'webhook-out'
                  ? 'Webhook'
                  : 'Discord',
        subtitle:
          d.type === 'whatsapp-channel'
            ? 'Saluran WhatsApp (@newsletter)'
            : d.type === 'whatsapp-group'
              ? 'Grup WhatsApp (@g.us)'
              : d.type === 'telegram'
                ? String((d.config as { chatId?: string }).chatId ?? 'Telegram Channel')
                : d.type === 'webhook-out'
                  ? String((d.config as { url?: string }).url ?? 'Custom Outbound Webhook')
                  : 'Discord Webhook',
        platform: d.type,
        branded: true,
      })),
    [destinations]
  );

  function populateFromRoute(route: RouteRecord, asClone: boolean, focusSandbox = false) {
    setEditingRouteId(asClone ? null : route.id);
    setSourceIds([route.sourceId]);
    setDestinationIds([route.destinationId]);
    setAutoPublish(route.autoPublish);
    setTemplate(route.template);
    setSkipReplies(route.filters.skipReplies);
    setSkipReposts(route.filters.skipReposts);
    setSkipQuotes(Boolean(route.filters.skipQuotes));
    setCombineThreads(Boolean(route.filters.combineThreads));
    setDeduplicate(route.filters.deduplicate !== false);
    setStripRtPrefix(route.filters.stripRtPrefix !== false);
    setMediaOnly(route.filters.mediaOnly);
    setMediaTypes(route.filters.mediaTypes ?? 'all');
    setIncludeRaw(route.filters.includeKeywords.join(', '));
    setExcludeRaw(route.filters.excludeKeywords.join(', '));
    setRegexInclude(route.filters.regexInclude ?? '');
    setRegexExclude(route.filters.regexExclude ?? '');
    setMinTextLength(route.filters.minTextLength ?? 0);
    setMaxTextLength(route.filters.maxTextLength ?? 0);
    setStripUrls(Boolean(route.filters.stripUrls));
    setHashtagMode(route.filters.hashtagMode ?? (route.filters.stripHashtags ? 'remove' : 'keep'));
    setHashtagAllowlistText((route.filters.hashtagAllowlist ?? []).join(', '));
    setReplaceRaw(serializeReplaceRules(route.filters.replaceRules));
    setQuietHoursStart(route.filters.quietHoursStart ?? '');
    setQuietHoursEnd(route.filters.quietHoursEnd ?? '');
    setDigestWindowMin(route.filters.digestWindowMin ?? 0);
    setDigestMaxItems(route.filters.digestMaxItems ?? 10);
    setDigestHeader(route.filters.digestHeader ?? '');
    setSandboxMode('latest');
    setSandboxCustomText('');
    setPreviewData(null);
    setPreviewError(null);
    setFocusSandboxOnOpen(focusSandbox);
    setDrawerOpen(true);
  }

  function openCreateDrawer() {
    setEditingRouteId(null);
    setSourceIds(sources[0] ? [sources[0].id] : []);
    setDestinationIds(destinations[0] ? [destinations[0].id] : []);
    setAutoPublish(true);
    setTemplate(DEFAULT_TEMPLATE);
    setSkipReplies(true);
    setSkipReposts(true);
    setSkipQuotes(false);
    setCombineThreads(false);
    setDeduplicate(true);
    setStripRtPrefix(true);
    setMediaOnly(false);
    setMediaTypes('all');
    setIncludeRaw('');
    setExcludeRaw('');
    setRegexInclude('');
    setRegexExclude('');
    setMinTextLength(0);
    setMaxTextLength(0);
    setStripUrls(false);
    setHashtagMode('keep');
    setHashtagAllowlistText('');
    setReplaceRaw('');
    setQuietHoursStart('');
    setQuietHoursEnd('');
    setDigestWindowMin(0);
    setDigestMaxItems(10);
    setDigestHeader('');
    setSandboxMode('latest');
    setSandboxCustomText('');
    setPreviewData(null);
    setPreviewError(null);
    setFocusSandboxOnOpen(false);
    setDrawerOpen(true);
  }

  const parsedReplaces = useMemo(() => parseReplaceRules(replaceRaw), [replaceRaw]);
  const activeComplexCount = countComplexRules({
    mediaTypes,
    minTextLength,
    maxTextLength,
    regexInclude,
    regexExclude,
    quietHoursStart,
    quietHoursEnd,
    digestWindowMin,
    stripUrls,
    hashtagMode,
    hashtagAllowlistCount: parseHashtagAllowlist(hashtagAllowlistText).length,
    replaceCount: parsedReplaces.length,
  });

  const currentFilters = useMemo<Partial<RouteFilters>>(() => {
    const splitKeywords = (raw: string) =>
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    return {
      skipReplies,
      skipReposts,
      skipQuotes,
      combineThreads,
      deduplicate,
      stripRtPrefix,
      mediaOnly,
      mediaTypes,
      includeKeywords: splitKeywords(includeRaw),
      excludeKeywords: splitKeywords(excludeRaw),
      regexInclude: regexInclude.trim(),
      regexExclude: regexExclude.trim(),
      minTextLength: Math.max(0, Number(minTextLength) || 0),
      maxTextLength: Math.max(0, Number(maxTextLength) || 0),
      stripUrls,
      hashtagMode,
      stripHashtags: hashtagMode === 'remove',
      hashtagAllowlist: parseHashtagAllowlist(hashtagAllowlistText),
      replaceRules: parsedReplaces,
      quietHoursStart: quietHoursStart.trim(),
      quietHoursEnd: quietHoursEnd.trim(),
      digestWindowMin: Math.max(0, Number(digestWindowMin) || 0),
      digestMaxItems: Math.min(50, Math.max(1, Number(digestMaxItems) || 10)),
      digestHeader: digestHeader.trim(),
    };
  }, [
    skipReplies,
    skipReposts,
    skipQuotes,
    combineThreads,
    deduplicate,
    stripRtPrefix,
    mediaOnly,
    mediaTypes,
    includeRaw,
    excludeRaw,
    regexInclude,
    regexExclude,
    minTextLength,
    maxTextLength,
    stripUrls,
    hashtagMode,
    hashtagAllowlistText,
    parsedReplaces,
    quietHoursStart,
    quietHoursEnd,
    digestWindowMin,
    digestMaxItems,
    digestHeader,
  ]);

  const selectedSourceId = sourceIds[0] || undefined;
  const selectedDestId = destinationIds[0] || undefined;

  useEffect(() => {
    if (!drawerOpen) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      setPreviewError(null);
      void api
        .previewRoute({
          sourceId: selectedSourceId,
          destinationId: selectedDestId,
          template,
          filters: currentFilters,
          customText: sandboxMode === 'custom' ? sandboxCustomText : undefined,
        })
        .then((res) => {
          if (cancelled) return;
          setPreviewData(res);
          setPreviewError(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setPreviewError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (cancelled) return;
          setPreviewLoading(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    drawerOpen,
    selectedSourceId,
    selectedDestId,
    template,
    currentFilters,
    sandboxMode,
    sandboxCustomText,
    previewNonce,
  ]);

  useEffect(() => {
    if (!drawerOpen || !focusSandboxOnOpen) return;
    const scrollTimer = window.setTimeout(() => {
      const el = sandboxRef.current;
      if (el) {
        el.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'center',
        });
        el.focus({ preventScroll: true });
      }
      setSandboxHighlight(true);
      setFocusSandboxOnOpen(false);
    }, prefersReducedMotion ? 40 : 180);

    return () => window.clearTimeout(scrollTimer);
  }, [drawerOpen, focusSandboxOnOpen, prefersReducedMotion]);

  useEffect(() => {
    if (!sandboxHighlight) return;
    const clearTimer = window.setTimeout(() => setSandboxHighlight(false), 1500);
    return () => window.clearTimeout(clearTimer);
  }, [sandboxHighlight]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editingRouteId && (sourceIds.length === 0 || destinationIds.length === 0)) {
      onNotify('Pilih minimal 1 Sumber dan 1 Tujuan terlebih dahulu.', true);
      return;
    }
    if (editingRouteId && destinationIds.length === 0) {
      onNotify('Pilih Tujuan pengiriman terlebih dahulu.', true);
      return;
    }

    const filters = currentFilters;

    setSubmitting(true);
    try {
      if (editingRouteId) {
        await api.updateRoute(editingRouteId, {
          destinationId: destinationIds[0],
          autoPublish,
          template,
          filters,
        });
        onNotify('Aturan route diperbarui.');
      } else if (sourceIds.length === 1 && destinationIds.length === 1) {
        await api.createRoute({
          sourceId: sourceIds[0],
          destinationId: destinationIds[0],
          autoPublish,
          template,
          filters,
        });
        onNotify('Route dibuat dan langsung aktif.');
      } else {
        const res = await api.batchCreateRoutes({
          sourceIds,
          destinationIds,
          autoPublish,
          template,
          filters,
        });
        const skipNote = res.skippedExisting > 0 ? ` (${res.skippedExisting} sudah ada dilewati)` : '';
        onNotify(`${res.created.length} route baru dibuat dan langsung aktif${skipNote}.`);
      }
      setDrawerOpen(false);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(route: RouteRecord) {
    setTogglingId(route.id);
    try {
      await api.updateRoute(route.id, { enabled: !route.enabled });
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete(route: RouteRecord) {
    if (!window.confirm('Hapus aturan route ini?')) return;
    try {
      await api.deleteRoute(route.id);
      onNotify('Route dihapus.');
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  const activeRoutesCount = routes.filter((r) => r.enabled).length;

  const connectedSources = useMemo(() => {
    const counts = new Map<string, { total: number; active: number }>();
    for (const r of routes) {
      const cur = counts.get(r.sourceId) ?? { total: 0, active: 0 };
      cur.total += 1;
      if (r.enabled) cur.active += 1;
      counts.set(r.sourceId, cur);
    }
    const orderedIds: string[] = [];
    for (const s of sources) {
      if (counts.has(s.id)) orderedIds.push(s.id);
    }
    for (const id of counts.keys()) {
      if (!orderedIds.includes(id)) orderedIds.push(id);
    }
    return orderedIds.map((id) => {
      const record = sourceMap.get(id);
      const stat = counts.get(id)!;
      return {
        id,
        record,
        name: record?.name || id,
        routeCount: stat.total,
        activeCount: stat.active,
      };
    });
  }, [routes, sources, sourceMap]);

  const connectedDestinations = useMemo(() => {
    const counts = new Map<string, { total: number; active: number }>();
    for (const r of routes) {
      const cur = counts.get(r.destinationId) ?? { total: 0, active: 0 };
      cur.total += 1;
      if (r.enabled) cur.active += 1;
      counts.set(r.destinationId, cur);
    }
    const orderedIds: string[] = [];
    for (const d of destinations) {
      if (counts.has(d.id)) orderedIds.push(d.id);
    }
    for (const id of counts.keys()) {
      if (!orderedIds.includes(id)) orderedIds.push(id);
    }
    return orderedIds.map((id) => {
      const record = destMap.get(id);
      const stat = counts.get(id)!;
      return {
        id,
        record,
        name: record?.name || id,
        routeCount: stat.total,
        activeCount: stat.active,
      };
    });
  }, [routes, destinations, destMap]);

  const effectiveFlowSourceFilter =
    flowSourceFilter && connectedSources.some((s) => s.id === flowSourceFilter)
      ? flowSourceFilter
      : null;
  const effectiveFlowDestFilter =
    flowDestFilter && connectedDestinations.some((d) => d.id === flowDestFilter)
      ? flowDestFilter
      : null;

  const filteredFlowRoutes = useMemo(
    () =>
      routes.filter((r) => {
        if (effectiveFlowSourceFilter && r.sourceId !== effectiveFlowSourceFilter) return false;
        if (effectiveFlowDestFilter && r.destinationId !== effectiveFlowDestFilter) return false;
        return true;
      }),
    [routes, effectiveFlowSourceFilter, effectiveFlowDestFilter]
  );

  const highlightedSourceIds = useMemo(() => {
    if (!effectiveFlowDestFilter) return null;
    return new Set(
      routes
        .filter((r) => r.destinationId === effectiveFlowDestFilter)
        .map((r) => r.sourceId)
    );
  }, [routes, effectiveFlowDestFilter]);

  const highlightedDestIds = useMemo(() => {
    if (!effectiveFlowSourceFilter) return null;
    return new Set(
      routes
        .filter((r) => r.sourceId === effectiveFlowSourceFilter)
        .map((r) => r.destinationId)
    );
  }, [routes, effectiveFlowSourceFilter]);

  const selectedSourceRecord = selectedSourceId ? sourceMap.get(selectedSourceId) : undefined;
  const selectedDestRecord = selectedDestId ? destMap.get(selectedDestId) : undefined;

  return (
    <ReducedMotionConfig>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Routes</h1>
              {routes.length > 0 && (
                <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                  {activeRoutesCount}/{routes.length} aktif
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-[var(--fg-secondary)]">
              Alur otomatis Source → Destination lengkap dengan filter media, regex, quiet hours, dan transformasi teks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            <div
              role="tablist"
              aria-label="Mode tampilan route"
              className="segmented-track"
            >
              {(
                [
                  { id: 'list', label: 'Daftar', icon: List },
                  { id: 'flow', label: 'Visual Flow', icon: GitBranch },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = viewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setViewMode(id)}
                    className={`relative inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-[0.375rem] px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'text-[var(--fg-primary)]'
                        : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="routes-view-pill"
                        transition={prefersReducedMotion ? transition.instant : spring.thumb}
                        aria-hidden="true"
                        className="segmented-thumb-motion"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                    <span className="relative z-10 whitespace-nowrap">{label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={openCreateDrawer}
              className="btn-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              Buat Route
            </button>
          </div>
        </div>

        {routes.length === 0 ? (
          <div className="surface-panel py-14 text-center">
            <p className="text-sm font-medium text-[var(--fg-primary)]">Belum ada route</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[var(--fg-secondary)]">
              Pastikan minimal 1 Source dan 1 Destination sudah ditambahkan, lalu klik &quot;Buat Route&quot; atau pakai Setup 1-Klik di Overview.
            </p>
            <button type="button" onClick={openCreateDrawer} className="btn-primary mt-4 !min-h-8 !text-xs">
              <Plus className="h-3.5 w-3.5" />
              Buat Route Pertama
            </button>
          </div>
        ) : viewMode === 'flow' ? (
          <section className="surface-panel space-y-5 p-5" aria-label="Peta alur visual route">
            {/* Flow Header & Legend */}
            <div className="flex flex-col gap-3 border-b border-[var(--border-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[var(--fg-primary)]">
                  Peta Alur Pipeline
                </h2>
                <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                  Klik node Sumber atau Tujuan untuk menyorot jalur yang terhubung. Klik lagi untuk melepas filter.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <div className="flex items-center gap-3 font-mono text-[var(--fg-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: 'var(--signal-live)' }}
                    />
                    Autopilot
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: 'var(--signal-warn)' }}
                    />
                    Draft
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[var(--border-strong)]" />
                    Dijeda
                  </span>
                </div>

                {(effectiveFlowSourceFilter || effectiveFlowDestFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFlowSourceFilter(null);
                      setFlowDestFilter(null);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--fg-primary)] transition-colors hover:border-[var(--fg-primary)]"
                  >
                    <X className="h-3 w-3" />
                    Reset ({filteredFlowRoutes.length}/{routes.length})
                  </button>
                )}
              </div>
            </div>

            {/* 3-Column Architectural Flow */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(195px,1fr)_minmax(340px,1.7fr)_minmax(195px,1fr)] lg:items-start">
              {/* Left Column: Connected Sources */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
                    Sumber Terhubung
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                    {connectedSources.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                  {connectedSources.map((node) => {
                    const isSelected = effectiveFlowSourceFilter === node.id;
                    const isRelated = !highlightedSourceIds || highlightedSourceIds.has(node.id);
                    const hasActiveRoute = node.activeCount > 0;
                    return (
                      <button
                        key={node.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          setFlowSourceFilter((prev) => (prev === node.id ? null : node.id))
                        }
                        style={
                          isSelected
                            ? {
                                borderColor: 'var(--signal-live-border)',
                                backgroundColor: 'var(--signal-live-bg)',
                              }
                            : undefined
                        }
                        className={`group relative flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? 'text-[var(--fg-primary)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                        } ${!isSelected && !isRelated ? 'opacity-40 hover:opacity-80' : ''}`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                            {node.record ? (
                              <PlatformIcon
                                platform={node.record.type}
                                size={14}
                                branded={node.record.type !== 'x'}
                              />
                            ) : (
                              <GitBranch className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[var(--fg-primary)]">
                              {node.name}
                            </p>
                            <p className="mt-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                              {node.record
                                ? node.record.enabled
                                  ? `Tiap ${node.record.pollIntervalSec}d`
                                  : 'Sumber dijeda'
                                : 'Sumber'}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                            {node.routeCount}
                          </span>
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full"
                            style={{
                              backgroundColor: isSelected || hasActiveRoute
                                ? 'var(--signal-live)'
                                : 'var(--border-strong)',
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Middle Column: Route Rule Pills */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
                    Jalur &amp; Aturan Route
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                    {filteredFlowRoutes.length} jalur
                  </span>
                </div>

                {filteredFlowRoutes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-8 text-center">
                    <p className="text-xs font-medium text-[var(--fg-primary)]">
                      Tidak ada route pada kombinasi filter ini
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--fg-secondary)]">
                      Sumber dan Tujuan yang dipilih belum terhubung satu sama lain.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setFlowSourceFilter(null);
                        setFlowDestFilter(null);
                      }}
                      className="btn-secondary mt-3 !min-h-7 !px-3 !text-xs"
                    >
                      Tampilkan Semua Jalur
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredFlowRoutes.map((r) => {
                      const src = sourceMap.get(r.sourceId);
                      const dst = destMap.get(r.destinationId);
                      const ruleCount = countActiveRouteRules(r.filters);
                      const railColor = !r.enabled
                        ? 'var(--border-strong)'
                        : r.autoPublish
                          ? 'var(--signal-live)'
                          : 'var(--signal-warn)';
                      const modeLabel = !r.enabled
                        ? 'Dijeda'
                        : r.autoPublish
                          ? 'Autopilot'
                          : 'Draft';

                      return (
                        <article
                          key={r.id}
                          className={`relative overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] transition-colors hover:border-[var(--border-strong)] ${
                            !r.enabled ? 'opacity-70' : ''
                          }`}
                        >
                          {/* Top Glowing Status Rail */}
                          <div
                            aria-hidden="true"
                            className="h-[2px] w-full"
                            style={{
                              background: r.enabled
                                ? `linear-gradient(90deg, transparent, ${railColor}, transparent)`
                                : railColor,
                            }}
                          />

                          <div className="space-y-2.5 p-3">
                            {/* Source → Rule → Destination Flow Row */}
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setFlowSourceFilter((prev) =>
                                    prev === r.sourceId ? null : r.sourceId
                                  )
                                }
                                title="Filter berdasarkan sumber ini"
                                className="inline-flex max-w-[140px] cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
                              >
                                {src && (
                                  <PlatformIcon
                                    platform={src.type}
                                    size={12}
                                    branded={src.type !== 'x'}
                                  />
                                )}
                                <span className="truncate">{src?.name || r.sourceId}</span>
                              </button>

                              {/* Left Connector */}
                              <div className="flex items-center gap-1" aria-hidden="true">
                                <span
                                  className="h-[2px] w-4 rounded-full sm:w-6"
                                  style={{ backgroundColor: railColor }}
                                />
                                <ArrowRight
                                  className="h-3 w-3 shrink-0"
                                  style={{ color: railColor }}
                                />
                              </div>

                              {/* Mode + Filter Count Rule Pill */}
                              <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1">
                                <span
                                  style={
                                    r.enabled
                                      ? r.autoPublish
                                        ? {
                                            color: 'var(--signal-live)',
                                            backgroundColor: 'var(--signal-live-bg)',
                                            borderColor: 'var(--signal-live-border)',
                                          }
                                        : {
                                            color: 'var(--signal-warn)',
                                            backgroundColor: 'var(--signal-warn-bg)',
                                            borderColor: 'var(--signal-warn-border)',
                                          }
                                      : undefined
                                  }
                                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium leading-none ${
                                    !r.enabled
                                      ? 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                                      : ''
                                  }`}
                                >
                                  {modeLabel}
                                </span>
                                <span className="font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                                  {ruleCount} aturan
                                </span>
                              </div>

                              {/* Right Connector */}
                              <div className="flex items-center gap-1" aria-hidden="true">
                                <span
                                  className="h-[2px] w-4 rounded-full sm:w-6"
                                  style={{ backgroundColor: railColor }}
                                />
                                <ArrowRight
                                  className="h-3 w-3 shrink-0"
                                  style={{ color: railColor }}
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  setFlowDestFilter((prev) =>
                                    prev === r.destinationId ? null : r.destinationId
                                  )
                                }
                                title="Filter berdasarkan tujuan ini"
                                className="inline-flex max-w-[155px] cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
                              >
                                {dst && <PlatformIcon platform={dst.type} size={12} branded />}
                                <span className="truncate">{dst?.name || r.destinationId}</span>
                              </button>
                            </div>

                            {/* Quick Controls Row */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2">
                              <span className="max-w-[200px] truncate font-mono text-[10px] text-[var(--fg-secondary)]">
                                {r.template.replace(/\n+/g, ' ↵ ')}
                              </span>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => populateFromRoute(r, false, true)}
                                  className="btn-secondary !min-h-7 !px-2 !text-[11px]"
                                  title="Buka Live Template Sandbox untuk route ini"
                                >
                                  <FlaskConical className="h-3 w-3 text-[var(--signal-live)]" />
                                  Dry-Run
                                </button>
                                <button
                                  type="button"
                                  onClick={() => populateFromRoute(r, false, false)}
                                  className="btn-ghost !min-h-7 !px-2 !text-[11px]"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={r.enabled}
                                  disabled={togglingId === r.id}
                                  data-checked={r.enabled}
                                  onClick={() => void handleToggle(r)}
                                  aria-label={r.enabled ? 'Jeda route ini' : 'Aktifkan route ini'}
                                  title={r.enabled ? 'Aktif — klik untuk jeda' : 'Dijeda — klik untuk aktifkan'}
                                  className="toggle-switch"
                                >
                                  <span className="toggle-switch-knob" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Column: Connected Destinations */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--fg-secondary)]">
                    Tujuan Terhubung
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                    {connectedDestinations.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                  {connectedDestinations.map((node) => {
                    const isSelected = effectiveFlowDestFilter === node.id;
                    const isRelated = !highlightedDestIds || highlightedDestIds.has(node.id);
                    const hasActiveRoute = node.activeCount > 0;
                    const wmMode = node.record?.watermarkMode;

                    return (
                      <button
                        key={node.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          setFlowDestFilter((prev) => (prev === node.id ? null : node.id))
                        }
                        style={
                          isSelected
                            ? {
                                borderColor: 'var(--signal-live-border)',
                                backgroundColor: 'var(--signal-live-bg)',
                              }
                            : undefined
                        }
                        className={`group relative flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? 'text-[var(--fg-primary)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                        } ${!isSelected && !isRelated ? 'opacity-40 hover:opacity-80' : ''}`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: isSelected || hasActiveRoute
                                ? 'var(--signal-live)'
                                : 'var(--border-strong)',
                            }}
                          />
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                            {node.record ? (
                              <PlatformIcon platform={node.record.type} size={14} branded />
                            ) : (
                              <GitBranch className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[var(--fg-primary)]">
                              {node.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              {wmMode === 'custom' && (
                                <span
                                  style={{
                                    color: 'var(--signal-live)',
                                    backgroundColor: 'var(--signal-live-bg)',
                                    borderColor: 'var(--signal-live-border)',
                                  }}
                                  className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] leading-none"
                                >
                                  <Droplets className="h-2.5 w-2.5" />
                                  WM Kustom
                                </span>
                              )}
                              {wmMode === 'off' && (
                                <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9px] leading-none text-[var(--fg-secondary)]">
                                  <Droplets className="h-2.5 w-2.5 opacity-60" />
                                  Tanpa WM
                                </span>
                              )}
                              {(!wmMode || wmMode === 'inherit') && (
                                <span className="font-mono text-[10px] text-[var(--fg-secondary)]">
                                  {node.activeCount}/{node.routeCount} aktif
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <span className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                          {node.routeCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <div className="space-y-3">
            {routes.map((r) => {
              const src = sourceMap.get(r.sourceId);
              const dst = destMap.get(r.destinationId);
              const f = r.filters;
              const replaceLen = f.replaceRules?.length ?? 0;

              return (
                <article
                  key={r.id}
                  className={`surface-panel overflow-hidden transition-colors hover:border-[var(--border-strong)] ${
                    !r.enabled ? 'opacity-75' : ''
                  }`}
                >
                  {/* Pipeline Header Row */}
                  <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
                      {/* Source Pill */}
                      <span className="inline-flex max-w-[200px] items-center gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--fg-primary)]">
                        {src && (
                          <PlatformIcon
                            platform={src.type}
                            size={13}
                            branded={src.type !== 'x'}
                          />
                        )}
                        <span className="truncate">{src?.name || r.sourceId}</span>
                      </span>

                      {/* Live Flow Connector */}
                      <div className="flex items-center gap-1.5">
                        <div className="pipeline-beam w-8 sm:w-12" aria-hidden="true">
                          {r.enabled && (
                            <div
                              className="pipeline-beam-runner"
                              style={{
                                background: r.autoPublish
                                  ? 'linear-gradient(90deg, transparent, var(--signal-live), transparent)'
                                  : 'linear-gradient(90deg, transparent, var(--signal-warn), transparent)',
                              }}
                            />
                          )}
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)]" />
                      </div>

                      {/* Destination Pill */}
                      <span className="inline-flex max-w-[220px] items-center gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--fg-primary)]">
                        {dst && <PlatformIcon platform={dst.type} size={13} branded />}
                        <span className="truncate">{dst?.name || r.destinationId}</span>
                      </span>

                      {/* Publish Mode Badge */}
                      <span
                        style={
                          r.enabled
                            ? r.autoPublish
                              ? {
                                  color: 'var(--signal-live)',
                                  backgroundColor: 'var(--signal-live-bg)',
                                  borderColor: 'var(--signal-live-border)',
                                }
                              : {
                                  color: 'var(--signal-warn)',
                                  backgroundColor: 'var(--signal-warn-bg)',
                                  borderColor: 'var(--signal-warn-border)',
                                }
                            : undefined
                        }
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                          !r.enabled
                            ? 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                            : ''
                        }`}
                      >
                        {!r.enabled ? 'Dijeda' : r.autoPublish ? 'Auto-Publish' : 'Draft Review'}
                      </span>
                    </div>

                    {/* Action Controls */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={r.enabled}
                        disabled={togglingId === r.id}
                        data-checked={r.enabled}
                        onClick={() => void handleToggle(r)}
                        aria-label={r.enabled ? 'Jeda route ini' : 'Aktifkan route ini'}
                        title={r.enabled ? 'Aktif — klik untuk jeda' : 'Dijeda — klik untuk aktifkan'}
                        className="toggle-switch"
                      >
                        <span className="toggle-switch-knob" />
                      </button>

                      <button
                        type="button"
                        onClick={() => populateFromRoute(r, false, true)}
                        className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                        title="Uji template & filter dengan post terbaru sumber"
                      >
                        <FlaskConical className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                        Dry-Run
                      </button>
                      <button
                        type="button"
                        onClick={() => populateFromRoute(r, false, false)}
                        className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => populateFromRoute(r, true, false)}
                        className="btn-ghost !min-h-8 !px-2"
                        aria-label="Duplikat aturan route"
                        title="Duplikat aturan route"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(r)}
                        className="btn-danger !min-h-8 !px-2"
                        aria-label="Hapus route"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Rule Chips & Template Footer */}
                  <div className="flex flex-col gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                        {f.skipReplies ? 'Skip reply' : 'Incl reply'}
                      </span>
                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                        {f.skipReposts ? 'Skip RT' : 'Incl RT'}
                      </span>
                      {f.skipQuotes && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          Skip quote
                        </span>
                      )}
                      {f.combineThreads && (
                        <span className="rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                          Auto-Thread
                        </span>
                      )}
                      {f.deduplicate !== false && (
                        <span className="inline-flex items-center gap-1 rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                          <ShieldCheck className="h-3 w-3" />
                          Anti-Duplikat
                        </span>
                      )}
                      {f.mediaOnly && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-primary)]">
                          Media only
                        </span>
                      )}
                      {f.mediaTypes && f.mediaTypes !== 'all' && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-primary)]">
                          {f.mediaTypes === 'image' ? 'Khusus foto' : 'Khusus video'}
                        </span>
                      )}
                      {f.minTextLength ? (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          Min {f.minTextLength}c
                        </span>
                      ) : null}
                      {f.maxTextLength ? (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          Max {f.maxTextLength}c
                        </span>
                      ) : null}
                      {f.stripUrls && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          Strip URL
                        </span>
                      )}
                      {(f.hashtagMode ?? (f.stripHashtags ? 'remove' : 'keep')) === 'remove' && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          Strip #tag
                        </span>
                      )}
                      {(f.hashtagMode ?? (f.stripHashtags ? 'remove' : 'keep')) === 'unhash' && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          Unhash #
                        </span>
                      )}
                      {(f.hashtagAllowlist?.length ?? 0) > 0 && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          #tag +{f.hashtagAllowlist!.length}
                        </span>
                      )}
                      {replaceLen > 0 && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          Replace x{replaceLen}
                        </span>
                      )}
                      {f.quietHoursStart && f.quietHoursEnd && (
                        <span className="rounded border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1.5 py-0.5 text-[var(--signal-warn)]">
                          Quiet {f.quietHoursStart}–{f.quietHoursEnd}
                        </span>
                      )}
                      {(f.digestWindowMin ?? 0) > 0 && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--fg-secondary)]">
                          Digest {f.digestWindowMin}m
                        </span>
                      )}
                      {f.regexInclude && (
                        <span className="rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                          /{f.regexInclude}/
                        </span>
                      )}
                      {f.regexExclude && (
                        <span className="rounded border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] px-1.5 py-0.5 text-[var(--signal-err)]">
                          !/{f.regexExclude}/
                        </span>
                      )}
                      {f.includeKeywords.length > 0 && (
                        <span className="rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                          +{f.includeKeywords.join(', ')}
                        </span>
                      )}
                      {f.excludeKeywords.length > 0 && (
                        <span className="rounded border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] px-1.5 py-0.5 text-[var(--signal-err)]">
                          -{f.excludeKeywords.join(', ')}
                        </span>
                      )}
                    </div>

                    <span className="max-w-xs truncate font-mono text-[11px] text-[var(--fg-secondary)]">
                      {r.template.replace(/\n+/g, ' ↵ ')}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingRouteId ? 'Edit Aturan Route' : 'Buat Route (Dukung Multi-Tujuan)'}
        subtitle="Hubungkan 1 atau banyak Sumber ke 1 atau banyak Tujuan sekaligus dengan filter anti-duplikat."
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {!editingRouteId ? (
            <div className="space-y-4">
              <RichSelectDropdown
                id="route-sources-picker"
                label="Dari Sumber (bisa pilih lebih dari 1)"
                placeholder="Pilih satu atau beberapa sumber..."
                searchPlaceholder="Cari akun X, YouTube, Telegram..."
                options={sourceOptions}
                values={sourceIds}
                multiple
                emptyText="Belum ada sumber. Tambahkan di tab Sources dulu."
                onChange={setSourceIds}
              />

              <RichSelectDropdown
                id="route-dests-picker"
                label="Ke Tujuan (bisa pilih lebih dari 1)"
                placeholder="Pilih satu atau beberapa tujuan..."
                searchPlaceholder="Cari Saluran WA, Telegram, Discord..."
                options={destOptions}
                values={destinationIds}
                multiple
                emptyText="Belum ada tujuan. Tambahkan di tab Destinations dulu."
                onChange={setDestinationIds}
              />

              {sourceIds.length * destinationIds.length > 1 && (
                <div
                  style={{
                    color: 'var(--signal-live)',
                    backgroundColor: 'var(--signal-live-bg)',
                    borderColor: 'var(--signal-live-border)',
                  }}
                  className="rounded-lg border px-3 py-2 font-mono text-xs"
                >
                  Batch fan-out: akan membuat hingga{' '}
                  <strong>{sourceIds.length * destinationIds.length} route</strong> ({sourceIds.length}{' '}
                  sumber × {destinationIds.length} tujuan). Pasangan yang sudah ada otomatis dilewati.
                </div>
              )}
            </div>
          ) : (
            <RichSelectDropdown
              id="route-edit-dest-picker"
              label="Tujuan Pengiriman"
              placeholder="Pilih tujuan..."
              searchPlaceholder="Cari tujuan..."
              options={destOptions}
              values={destinationIds}
              multiple={false}
              onChange={setDestinationIds}
            />
          )}

          <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="route-template" className="text-xs font-semibold text-[var(--fg-primary)]">
                Template Caption
              </label>
              <button
                type="button"
                disabled={!template.length}
                onClick={() => setTemplate('')}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] px-2 py-1 text-[11px] font-medium text-[var(--signal-err)] transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Trash2 className="h-3 w-3" />
                Hapus semua
              </button>
            </div>

            <div className="space-y-1.5">
              <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--fg-secondary)]">
                Preset Cepat
              </span>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setTemplate(preset.value)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      template === preset.value
                        ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--fg-secondary)]">
                Sisipkan Variabel
              </span>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_TOKENS.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() =>
                      setTemplate(
                        (prev) =>
                          `${prev}${prev.endsWith(' ') || prev.endsWith('\n') || !prev ? '' : ' '}${tok}`
                      )
                    }
                    className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                  >
                    +{tok}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              id="route-template"
              rows={3}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              placeholder="Ketik format caption atau klik Preset / Variabel di atas (kosong = kirim {{text}} bersih)..."
              className="field-input !bg-[var(--bg-surface)] font-mono text-xs"
            />
          </div>

          {/* Server-Side Live Template Sandbox */}
          <div
            ref={sandboxRef}
            tabIndex={-1}
            style={
              sandboxHighlight
                ? {
                    borderColor: 'var(--signal-live-border)',
                    boxShadow: '0 0 0 3px var(--signal-live-bg)',
                  }
                : undefined
            }
            className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 transition-colors outline-none"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                <span className="text-xs font-semibold text-[var(--fg-primary)]">
                  Live Template Sandbox
                </span>
                {previewLoading && (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--fg-secondary)]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Menguji...
                  </span>
                )}
              </div>

              <div
                role="tablist"
                aria-label="Sumber data sandbox"
                className="segmented-track !p-[2px]"
              >
                {(
                  [
                    { id: 'latest', label: 'Post Terbaru Sumber' },
                    { id: 'custom', label: 'Teks Uji Kustom' },
                  ] as const
                ).map((mode) => {
                  const active = sandboxMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSandboxMode(mode.id)}
                      className={`relative cursor-pointer rounded-[0.3125rem] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'text-[var(--fg-primary)]'
                          : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="routes-sandbox-mode-pill"
                          transition={prefersReducedMotion ? transition.instant : spring.thumb}
                          aria-hidden="true"
                          className="segmented-thumb-motion !rounded-[0.3125rem]"
                        />
                      )}
                      <span className="relative z-10 whitespace-nowrap">{mode.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {sandboxMode === 'custom' ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="route-sandbox-custom-text"
                    className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--fg-secondary)]"
                  >
                    Teks Uji Kustom (uji keyword, regex, #hashtag, URL)
                  </label>
                  {sandboxCustomText.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSandboxCustomText('')}
                      className="cursor-pointer font-mono text-[10px] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
                    >
                      Bersihkan
                    </button>
                  )}
                </div>
                <textarea
                  id="route-sandbox-custom-text"
                  rows={3}
                  value={sandboxCustomText}
                  onChange={(e) => setSandboxCustomText(e.target.value)}
                  placeholder="Contoh: Promo bakmi godog baru di Semarang! https://example.com #Kuliner #Semarang"
                  className="field-input !bg-[var(--bg-surface)] text-xs"
                />
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 text-[11px]">
                <div className="flex min-w-0 items-center gap-2">
                  {selectedSourceRecord && (
                    <PlatformIcon
                      platform={selectedSourceRecord.type}
                      size={12}
                      branded={selectedSourceRecord.type !== 'x'}
                    />
                  )}
                  <span className="truncate font-medium text-[var(--fg-primary)]">
                    {previewData?.sourcePost.authorHandle ||
                      selectedSourceRecord?.name ||
                      'Sumber terpilih'}
                  </span>
                  {previewData && previewData.sourcePost.mediaCount > 0 && (
                    <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                      {previewData.sourcePost.mediaCount} media
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10px] text-[var(--fg-secondary)]">
                  {previewData?.sourcePost.isFallback
                    ? 'Sumber belum tersinkron — pakai contoh bawaan'
                    : previewData
                      ? 'Post terbaru dari database'
                      : 'Memuat post terbaru...'}
                </span>
              </div>
            )}

            {/* Prominent Filter Evaluation Pill */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {previewError ? (
                <div
                  style={{
                    color: 'var(--signal-err)',
                    backgroundColor: 'var(--signal-err-bg)',
                    borderColor: 'var(--signal-err-border)',
                  }}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Gagal memuat pratinjau: {previewError}</span>
                  <button
                    type="button"
                    onClick={() => setPreviewNonce((n) => n + 1)}
                    className="ml-1 inline-flex shrink-0 cursor-pointer items-center gap-1 underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Coba lagi
                  </button>
                </div>
              ) : previewData ? (
                previewData.allowed ? (
                  <span
                    style={{
                      color: 'var(--signal-live)',
                      backgroundColor: 'var(--signal-live-bg)',
                      borderColor: 'var(--signal-live-border)',
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    Lolos Filter ✓
                  </span>
                ) : (
                  <span
                    style={{
                      color: 'var(--signal-err)',
                      backgroundColor: 'var(--signal-err-bg)',
                      borderColor: 'var(--signal-err-border)',
                    }}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span className="break-words">
                      Akan Dilewati: {previewData.reason || 'Tidak lolos filter route'}
                    </span>
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--fg-secondary)]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Mengevaluasi filter server...
                </span>
              )}

              {previewData && (
                <span className="font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                  {previewData.renderedText.length} karakter
                </span>
              )}
            </div>

            {/* Rendered Output Preview Box */}
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-[var(--fg-secondary)]">
                <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                  <PlatformIcon
                    platform={selectedDestRecord?.type ?? 'whatsapp-channel'}
                    size={13}
                    branded
                  />
                  <span className="truncate">
                    {selectedDestRecord?.name || 'Saluran Tujuan'}
                    {destinationIds.length > 1 ? ` (+${destinationIds.length - 1} lainnya)` : ''}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums">
                  {previewData ? 'Hasil Render Server' : 'Pratinjau'}
                </span>
              </div>

              {previewData ? (
                <div
                  className={`whitespace-pre-wrap break-words rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2.5 font-mono text-xs leading-relaxed text-[var(--fg-primary)] ${
                    !previewData.allowed ? 'opacity-65' : ''
                  }`}
                >
                  {previewData.renderedText || (
                    <span className="italic text-[var(--fg-secondary)]">(Teks kosong)</span>
                  )}
                </div>
              ) : previewError ? (
                <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2.5 text-xs text-[var(--fg-secondary)]">
                  Pratinjau server sementara tidak tersedia. Periksa koneksi server lokal lalu klik &quot;Coba lagi&quot;.
                </div>
              ) : (
                <div className="space-y-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2.5">
                  <div className="h-3 w-4/5 rounded bg-[var(--bg-elevated)]" />
                  <div className="h-3 w-3/5 rounded bg-[var(--bg-elevated)]" />
                </div>
              )}
            </div>
          </div>

          <fieldset className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
            <legend className="text-xs font-medium text-[var(--fg-secondary)]">Filter Dasar</legend>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={autoPublish}
                onChange={(e) => setAutoPublish(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Langsung auto-publish (matikan untuk Draft Review)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={skipReplies}
                onChange={(e) => setSkipReplies(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Lewati reply
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={skipReposts}
                onChange={(e) => setSkipReposts(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Lewati retweet / repost
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={stripRtPrefix}
                onChange={(e) => setStripRtPrefix(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Hapus awalan &quot;RT @username:&quot; otomatis (teks benar-benar bersih)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={skipQuotes}
                onChange={(e) => setSkipQuotes(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Lewati quote tweet
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={combineThreads}
                onChange={(e) => setCombineThreads(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Gabungkan utas (Auto-Thread X) menjadi satu caption rapi
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={deduplicate}
                onChange={(e) => setDeduplicate(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Anti double post — cegah URL, judul, media, atau isi teks mirip terkirim ulang ke destination yang sama (lintas sumber)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
              <input
                type="checkbox"
                checked={mediaOnly}
                onChange={(e) => setMediaOnly(e.target.checked)}
                className="h-4 w-4 accent-[var(--fg-primary)]"
              />
              Hanya post dengan media
            </label>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="route-include" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Keyword Wajib (koma)
              </label>
              <input
                id="route-include"
                type="text"
                value={includeRaw}
                onChange={(e) => setIncludeRaw(e.target.value)}
                placeholder="kuliner, promo"
                className="field-input text-xs"
              />
            </div>
            <div>
              <label htmlFor="route-exclude" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Keyword Blokir (koma)
              </label>
              <input
                id="route-exclude"
                type="text"
                value={excludeRaw}
                onChange={(e) => setExcludeRaw(e.target.value)}
                placeholder="giveaway, iklan"
                className="field-input text-xs"
              />
            </div>
          </div>

          {/* Complex Rules Accordion */}
          <details
            open={activeComplexCount > 0}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-[var(--fg-primary)]">
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                <span>Aturan Kompleks</span>
                {activeComplexCount > 0 && (
                  <span className="rounded-full border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--signal-live)]">
                    {activeComplexCount} aktif
                  </span>
                )}
              </span>
              <ChevronDown className="details-chevron h-3.5 w-3.5 text-[var(--fg-secondary)]" />
            </summary>

            <div className="space-y-4 border-t border-[var(--border-hairline)] p-3.5">
              <div>
                <p className="mb-1.5 text-xs font-medium text-[var(--fg-secondary)]">Filter Jenis Media</p>
                <div className="segmented-track w-full">
                  {(['all', 'image', 'video'] as const).map((mt) => (
                    <button
                      key={mt}
                      type="button"
                      data-active={mediaTypes === mt}
                      onClick={() => setMediaTypes(mt)}
                      className="segmented-item flex-1 justify-center !text-xs"
                    >
                      {mt === 'all' ? 'Semua' : mt === 'image' ? 'Khusus Foto' : 'Khusus Video'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="route-min-len" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Min Karakter (0 = bebas)
                  </label>
                  <input
                    id="route-min-len"
                    type="number"
                    min={0}
                    max={5000}
                    value={minTextLength}
                    onChange={(e) => setMinTextLength(Number(e.target.value))}
                    className="field-input font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="route-max-len" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Max Karakter (0 = bebas)
                  </label>
                  <input
                    id="route-max-len"
                    type="number"
                    min={0}
                    max={5000}
                    value={maxTextLength}
                    onChange={(e) => setMaxTextLength(Number(e.target.value))}
                    className="field-input font-mono text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="route-regex-inc" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Regex Wajib
                  </label>
                  <input
                    id="route-regex-inc"
                    type="text"
                    value={regexInclude}
                    onChange={(e) => setRegexInclude(e.target.value)}
                    placeholder="kuliner|bakso|kopi"
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="route-regex-exc" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Regex Blokir
                  </label>
                  <input
                    id="route-regex-exc"
                    type="text"
                    value={regexExclude}
                    onChange={(e) => setRegexExclude(e.target.value)}
                    placeholder="slot|gacor|open bo"
                    className="field-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="route-quiet-start" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Quiet Hours Mulai (HH:MM)
                  </label>
                  <input
                    id="route-quiet-start"
                    type="time"
                    value={quietHoursStart}
                    onChange={(e) => setQuietHoursStart(e.target.value)}
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="route-quiet-end" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Quiet Hours Selesai (HH:MM)
                  </label>
                  <input
                    id="route-quiet-end"
                    type="time"
                    value={quietHoursEnd}
                    onChange={(e) => setQuietHoursEnd(e.target.value)}
                    className="field-input font-mono text-xs"
                  />
                </div>
              </div>
              <p className="-mt-2 text-[11px] text-[var(--fg-secondary)]">
                Post yang masuk pada jam tenang (misal 23:00–06:00) otomatis ditahan dan terkirim saat jam selesai.
              </p>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="route-digest-window" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Digest Window (menit)
                  </label>
                  <input
                    id="route-digest-window"
                    type="number"
                    min={0}
                    max={1440}
                    step={5}
                    value={digestWindowMin}
                    onChange={(e) => setDigestWindowMin(Number(e.target.value) || 0)}
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="route-digest-max" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Maks Item per Digest
                  </label>
                  <input
                    id="route-digest-max"
                    type="number"
                    min={1}
                    max={50}
                    value={digestMaxItems}
                    onChange={(e) => setDigestMaxItems(Number(e.target.value) || 10)}
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="route-digest-header" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                    Header Digest ({'{{count}}'})
                  </label>
                  <input
                    id="route-digest-header"
                    type="text"
                    value={digestHeader}
                    onChange={(e) => setDigestHeader(e.target.value)}
                    placeholder="📰 {{count}} update terbaru"
                    className="field-input text-xs"
                  />
                </div>
              </div>
              <p className="-mt-2 text-[11px] text-[var(--fg-secondary)]">
                Digest 0 = nonaktif. Bila {'>'} 0, beberapa item digabung jadi satu pesan setiap window (atau saat batas item tercapai).
              </p>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--fg-primary)]">
                <input
                  type="checkbox"
                  checked={stripUrls}
                  onChange={(e) => setStripUrls(e.target.checked)}
                  className="h-4 w-4 accent-[var(--fg-primary)]"
                />
                Hapus tautan URL di dalam teks post (variabel {'{{url}}'} tetap berfungsi)
              </label>

              <div className="space-y-2">
                <label htmlFor="route-hashtag-mode" className="block text-xs text-[var(--fg-primary)]">
                  Hashtag
                </label>
                <select
                  id="route-hashtag-mode"
                  value={hashtagMode}
                  onChange={(e) => setHashtagMode(e.target.value as HashtagMode)}
                  className="field-input text-xs"
                >
                  <option value="keep">Biarkan</option>
                  <option value="remove">Hapus #tag</option>
                  <option value="unhash">Hapus tanda # saja</option>
                </select>
                {hashtagMode !== 'keep' && (
                  <div>
                    <label htmlFor="route-hashtag-allow" className="mb-1 block text-[11px] text-[var(--fg-secondary)]">
                      Hashtag yang tetap dipertahankan (koma)
                    </label>
                    <input
                      id="route-hashtag-allow"
                      type="text"
                      value={hashtagAllowlistText}
                      onChange={(e) => setHashtagAllowlistText(e.target.value)}
                      placeholder="Kuliner, Semarang"
                      className="field-input text-xs"
                    />
                    <p className="mt-1 text-[11px] text-[var(--fg-secondary)]">
                      Tag dalam daftar ini tidak diubah (tanda # tetap ada), tag lain diproses sesuai mode di atas.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="route-replace" className="mb-1 block text-xs text-[var(--fg-secondary)]">
                  Find & Replace Teks (format: <code className="font-mono">lama =&gt; baru</code> per baris)
                </label>
                <textarea
                  id="route-replace"
                  rows={3}
                  value={replaceRaw}
                  onChange={(e) => setReplaceRaw(e.target.value)}
                  placeholder={'@akunlama => @eaterygunpat\n#iklan =>'}
                  className="field-input font-mono text-xs"
                />
              </div>
            </div>
          </details>

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting
                ? 'Menyimpan...'
                : editingRouteId
                  ? 'Simpan Perubahan'
                  : sourceIds.length * destinationIds.length > 1
                    ? `Buat ${sourceIds.length * destinationIds.length} Route`
                    : 'Buat Route'}
            </button>
          </div>
        </form>
      </Drawer>
      </div>
    </ReducedMotionConfig>
  );
}
