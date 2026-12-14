import { useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, ChevronDown, Copy, Edit3, Plus, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-react';
import type {
  DestinationRecord,
  HashtagMode,
  RouteFilters,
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
  if (f.stripUrls) count += 1;
  if (f.hashtagMode !== 'keep') count += 1;
  else if (f.hashtagAllowlistCount > 0) count += 1;
  if (f.replaceCount > 0) count += 1;
  return count;
}

export function RoutesTab({ routes, sources, destinations, onReload, onNotify }: RoutesTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [sourceIds, setSourceIds] = useState<string[]>([]);
  const [destinationIds, setDestinationIds] = useState<string[]>([]);
  const [autoPublish, setAutoPublish] = useState(true);
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);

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

  function populateFromRoute(route: RouteRecord, asClone: boolean) {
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
    setDrawerOpen(true);
  }

  const parsedReplaces = parseReplaceRules(replaceRaw);
  const activeComplexCount = countComplexRules({
    mediaTypes,
    minTextLength,
    maxTextLength,
    regexInclude,
    regexExclude,
    quietHoursStart,
    quietHoursEnd,
    stripUrls,
    hashtagMode,
    hashtagAllowlistCount: parseHashtagAllowlist(hashtagAllowlistText).length,
    replaceCount: parsedReplaces.length,
  });

  let sampleBody = 'RT @kulinersemarang: Rekomendasi ayam bakar baru dekat gerbang kampus https://t.co/demo123 mantap! #Kuliner #Semarang';
  if (stripRtPrefix) {
    sampleBody = sampleBody.replace(/^\s*RT\s+@[\w.-]+:\s*/i, '');
  }
  if (stripUrls) {
    sampleBody = sampleBody.replace(/https?:\/\/\S+/gi, '').replace(/[ \t]{2,}/g, ' ').trim();
  }
  if (hashtagMode !== 'keep') {
    const previewAllow = new Set(parseHashtagAllowlist(hashtagAllowlistText).map((s) => s.toLowerCase()));
    if (hashtagMode === 'remove') {
      sampleBody = sampleBody
        .replace(/(^|\s)#([\p{L}\p{N}_]+)/gu, (full, boundary: string, tag: string) =>
          previewAllow.has(tag.toLowerCase()) ? full : boundary
        )
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
    } else {
      sampleBody = sampleBody.replace(/(^|\s)#([\p{L}\p{N}_]+)/gu, (full, boundary: string, tag: string) =>
        previewAllow.has(tag.toLowerCase()) ? full : `${boundary}${tag}`
      );
    }
  }
  for (const rule of parsedReplaces) {
    const escaped = rule.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    sampleBody = sampleBody.replace(new RegExp(escaped, 'gi'), rule.replace);
  }

  const livePreview = template
    .replace(/\{\{\s*text\s*\}\}/gi, sampleBody)
    .replace(/\{\{\s*authorName\s*\}\}/gi, 'Kuliner Semarang')
    .replace(/\{\{\s*authorHandle\s*\}\}/gi, 'kulinersemarang')
    .replace(/\{\{\s*url\s*\}\}/gi, 'https://x.com/kulinersemarang/status/1900123456789')
    .replace(/\{\{\s*publishedAt\s*\}\}/gi, '2026-12-06T14:20:00Z');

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

    const splitKeywords = (raw: string) =>
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    const filters: Partial<RouteFilters> = {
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
    };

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

  return (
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

        <button
          type="button"
          onClick={openCreateDrawer}
          className="btn-primary self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Buat Route
        </button>
      </div>

      {routes.length === 0 ? (
        <div className="surface-panel py-14 text-center">
          <p className="text-sm font-medium text-[var(--fg-primary)]">Belum ada route</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[var(--fg-secondary)]">
            Pastikan minimal 1 Source dan 1 Destination sudah ditambahkan, lalu klik "Buat Route" atau pakai Setup 1-Klik di Overview.
          </p>
          <button type="button" onClick={openCreateDrawer} className="btn-primary mt-4 !min-h-8 !text-xs">
            <Plus className="h-3.5 w-3.5" />
            Buat Route Pertama
          </button>
        </div>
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
                  <div className="flex shrink-0 items-center gap-2">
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
                      onClick={() => populateFromRoute(r, false)}
                      className="btn-secondary !min-h-8 !px-2.5 !text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => populateFromRoute(r, true)}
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

          {/* Realistic Channel Preview Bubble */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-xs font-medium text-[var(--fg-secondary)]">Pratinjau Saluran</p>
              <span className="font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                {livePreview.length} karakter
              </span>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--fg-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                  <PlatformIcon
                    platform={destMap.get(destinationIds[0])?.type ?? 'whatsapp-channel'}
                    size={13}
                    branded
                  />
                  {destMap.get(destinationIds[0])?.name || 'Saluran Tujuan'}
                  {destinationIds.length > 1 ? ` (+${destinationIds.length - 1} lainnya)` : ''}
                </span>
                <span className="font-mono text-[10px] tabular-nums">14:20</span>
              </div>
              <div className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--fg-primary)]">
                {livePreview}
              </div>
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
  );
}
