import type { NormalizedPost, SourceType } from '../../shared/types.js';
import type { RelayRepository } from '../db/repositories.js';
import { getSourceAdapter } from '../adapters/sources/registry.js';
import type { SourceAdapter } from '../adapters/sources/types.js';
import { resolveEffectiveHashtagFilters } from '../../shared/types.js';
import { computeQuietHoursDelaySec, passesRouteFilters, renderTemplate } from './template.js';
import { combineSelfThreads } from './thread-combiner.js';
import { hubEvents } from './events.js';
import { isXAuthFailure, sendSystemAlert } from './alerts.js';
import {
  getXCookieHealth,
  recordXPollFailure,
  recordXPollSuccess,
  recordXVerificationSuccess,
  resolveXAccountProfile,
} from './x-health.js';
import {
  createXSessionFetch,
  getXRateLimitCooldownMs,
  isXSafetyFuseActive,
  withXSessionHealing,
} from './x-session.js';
import { logger } from '../logger.js';
import { computeContentFingerprint, computeMediaDHashes } from './dedup.js';

export function computeSourceBackoffSec(baseIntervalSec: number, consecutiveFailures: number): number {
  if (consecutiveFailures < 2) return baseIntervalSec;
  const exponential = 300 * 2 ** (consecutiveFailures - 2);
  return Math.min(1800, Math.max(baseIntervalSec, exponential));
}

export interface PollResult {
  sourceId: string;
  fetchedCount: number;
  newItemsCount: number;
  enqueuedCount: number;
  seededNow: boolean;
}

function quietHoursReason(delaySec: number): string | null {
  if (delaySec <= 0) return null;
  const humanize =
    delaySec >= 60 ? `${Math.round(delaySec / 60)} menit` : `${delaySec} detik`;
  return `Jam tenang: pengiriman ditunda ${humanize}`;
}

export class SourcePoller {
  private timer: NodeJS.Timeout | null = null;
  private readonly inFlight = new Set<string>();
  private readonly consecutiveFailures = new Map<string, number>();
  private readonly backoffUntil = new Map<string, number>();
  private lastXHeartbeatAt = 0;
  private xHeartbeatInFlight = false;

  constructor(
    private readonly repo: RelayRepository,
    private readonly resolveAdapter: (type: SourceType) => SourceAdapter = getSourceAdapter,
    private readonly alertFetch?: typeof fetch
  ) {}

  getSourceBackoff(sourceId: string): { consecutiveFailures: number; backoffUntil: number | null } {
    return {
      consecutiveFailures: this.consecutiveFailures.get(sourceId) ?? 0,
      backoffUntil: this.backoffUntil.get(sourceId) ?? null,
    };
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 5_000);
    void this.tick();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    const sources = this.repo.listSources().filter((s) => s.enabled && s.type !== 'webhook');
    const now = Date.now();
    // Serialize background X polls to 1 in-flight per tick to avoid concurrent socket resets
    let startedXThisTick = sources.some((s) => s.type === 'x' && this.inFlight.has(s.id));
    const xSafetyFuse = isXSafetyFuseActive(this.repo);
    const xCooldownMs = getXRateLimitCooldownMs(this.repo, now);

    // Lightweight background X session heartbeat every 6h to keep ct0 passively fresh
    if (
      !this.xHeartbeatInFlight &&
      !xSafetyFuse.active &&
      xCooldownMs === 0 &&
      now - this.lastXHeartbeatAt >= 6 * 60 * 60 * 1000
    ) {
      const settings = this.repo.getSettings();
      if (settings.xAuthToken.trim() && settings.xCt0.trim()) {
        const health = getXCookieHealth(this.repo);
        const lastCheckMs = health.lastVerifiedAt ? new Date(health.lastVerifiedAt).getTime() : 0;
        if (!lastCheckMs || now - lastCheckMs >= 4 * 60 * 60 * 1000) {
          this.lastXHeartbeatAt = now;
          this.xHeartbeatInFlight = true;
          void withXSessionHealing(
            this.repo,
            async (liveSettings) => {
              const profile = await resolveXAccountProfile({
                authToken: liveSettings.xAuthToken,
                ct0: liveSettings.xCt0,
                twid: liveSettings.xTwid,
                proxyUrl: liveSettings.xProxyUrl,
                repo: this.repo,
              });
              if (profile) recordXVerificationSuccess(this.repo, profile);
            },
            { context: 'heartbeat', alertFetch: this.alertFetch }
          )
            .catch(() => {
              // Background heartbeat failures are already tracked in x-session meta
            })
            .finally(() => {
              this.xHeartbeatInFlight = false;
            });
        } else {
          this.lastXHeartbeatAt = now;
        }
      }
    }

    for (const source of sources) {
      if (this.repo.getWorkspaceRelayMode(source.workspaceId) === 'paused') continue;
      if (this.inFlight.has(source.id)) continue;

      if (source.type === 'x' && (xSafetyFuse.active || xCooldownMs > 0)) {
        continue;
      }

      const backoffTs = this.backoffUntil.get(source.id) ?? 0;
      if (backoffTs > now) continue;

      const lastMs = source.lastPolledAt ? new Date(source.lastPolledAt).getTime() : 0;
      const due = !lastMs || now - lastMs >= source.pollIntervalSec * 1000;
      if (!due) continue;

      if (source.type === 'x') {
        if (startedXThisTick) continue;
        startedXThisTick = true;
      }

      void this.pollSource(source.id).catch(() => {
        // Error is already logged and persisted to source.lastError inside pollSource
      });
    }
  }

  async testFetch(sourceId: string): Promise<NormalizedPost[]> {
    const source = this.repo.getSource(sourceId);
    if (!source) throw new Error('Source tidak ditemukan');

    const adapter = this.resolveAdapter(source.type);
    const settings = this.repo.getSettings();
    return adapter.fetchLatest(source, {
      settings,
      updateSourceConfig: (patch) => {
        this.repo.updateSource(source.id, { config: { ...source.config, ...patch } });
      },
    });
  }

  async ingestExternalPost(
    sourceId: string,
    post: NormalizedPost
  ): Promise<{ itemId: string; isNew: boolean; enqueuedCount: number }> {
    const source = this.repo.getSource(sourceId);
    if (!source) {
      throw new Error('Source tidak ditemukan');
    }

    const { item, isNew } = this.repo.insertItemIfNew(source.id, post);
    const settings = this.repo.getSettings(source.workspaceId);
    const routes = this.repo.listRoutesForSource(source.id);
    let enqueuedCount = 0;

    if (isNew) {
      const postMediaHashes =
        settings.dedupEnabled && post.media.length > 0
          ? await computeMediaDHashes(post.media, { fetchImpl: this.alertFetch ?? fetch })
          : [];
      for (const route of routes) {
        const dest = this.repo.getDestination(route.destinationId);
        if (!dest || !dest.enabled) continue;

        const verdict = passesRouteFilters(post, route.filters);
        const renderedText = renderTemplate(route.template, post, resolveEffectiveHashtagFilters(route.filters, dest));

        if (!verdict.allowed) {
          this.repo.enqueueDelivery({
            routeId: route.id,
            itemId: item.id,
            destinationId: dest.id,
            status: 'SKIPPED',
            renderedText,
            lastError: verdict.reason ?? null,
          });
          continue;
        }

        const postFingerprint = computeContentFingerprint({
          text: post.text,
          url: post.url,
          media: post.media,
        });

        if (settings.dedupEnabled && route.filters.deduplicate !== false) {
          const dup = this.repo.hasRecentDuplicateForDestination(
            dest.id,
            {
              text: post.text,
              url: post.url,
              media: post.media,
              mediaHashes: postMediaHashes,
              excludeItemId: item.id,
            },
            settings.dedupWindowHours
          );
          if (dup.isDuplicate) {
            this.repo.enqueueDelivery({
              routeId: route.id,
              itemId: item.id,
              destinationId: dest.id,
              status: 'SKIPPED',
              renderedText,
              lastError: `Auto-Dedup: duplikat dari ${dup.matchedSourceName ?? 'sumber lain'} — ${dup.matchedReason ?? 'teks sama'} (${settings.dedupWindowHours}j terakhir)`,
              contentHash: postFingerprint.textHash,
              titleHash: postFingerprint.titleHash,
              canonicalUrl: postFingerprint.canonicalUrl,
              mediaHashes: postMediaHashes,
            });
            continue;
          }
        }

        const wsMode = this.repo.getWorkspaceRelayMode(source.workspaceId);
        const shouldAutoPublish = wsMode !== 'review' && route.autoPublish;
        const quietDelaySec = computeQuietHoursDelaySec(
          route.filters.quietHoursStart,
          route.filters.quietHoursEnd
        );

        const created = this.repo.enqueueDelivery({
          routeId: route.id,
          itemId: item.id,
          destinationId: dest.id,
          status: shouldAutoPublish ? 'PENDING' : 'DRAFT',
          renderedText,
          lastError: quietHoursReason(quietDelaySec),
          delaySec: quietDelaySec,
          contentHash: postFingerprint.textHash,
          titleHash: postFingerprint.titleHash,
          canonicalUrl: postFingerprint.canonicalUrl,
          mediaHashes: postMediaHashes,
        });

        if (created) {
          enqueuedCount += 1;
          hubEvents.publish('delivery.updated', { deliveryId: created.id, status: created.status });
        }
      }
    }

    this.repo.updateSource(source.id, {
      seeded: true,
      lastPolledAt: new Date().toISOString(),
      lastError: null,
    });

    hubEvents.publish('source.polled', {
      sourceId: source.id,
      fetchedCount: 1,
      newItemsCount: isNew ? 1 : 0,
      enqueuedCount,
    });

    return { itemId: item.id, isNew, enqueuedCount };
  }

  async pollSource(
    sourceId: string,
    options?: { forceEnqueueLatest?: boolean }
  ): Promise<PollResult> {
    if (this.inFlight.has(sourceId)) {
      return { sourceId, fetchedCount: 0, newItemsCount: 0, enqueuedCount: 0, seededNow: false };
    }

    const source = this.repo.getSource(sourceId);
    if (!source) {
      throw new Error('Source tidak ditemukan');
    }

    this.inFlight.add(sourceId);

    try {
      const adapter = this.resolveAdapter(source.type);
      const settings = this.repo.getSettings(source.workspaceId);
      const updateConfig = (patch: Partial<typeof source.config>) => {
        this.repo.updateSource(source.id, { config: { ...source.config, ...patch } });
      };

      const posts =
        source.type === 'x'
          ? await withXSessionHealing(
              this.repo,
              (liveSettings) =>
                adapter.fetchLatest(source, {
                  settings: liveSettings,
                  updateSourceConfig: updateConfig,
                  fetchImpl: createXSessionFetch(this.repo, `poll:${source.name}`),
                }),
              {
                context: `poll:${source.name}`,
                alertFetch: this.alertFetch,
                bypassGuards: Boolean(options?.forceEnqueueLatest),
              }
            )
          : await adapter.fetchLatest(source, {
              settings,
              updateSourceConfig: updateConfig,
            });

      const allItems = [];
      const newItems = [];
      for (const post of posts) {
        const { item, isNew } = this.repo.insertItemIfNew(source.id, post);
        allItems.push({ item, post });
        if (isNew) {
          newItems.push({ item, post });
        }
      }

      const nowIso = new Date().toISOString();

      // Baseline seed on the first successful poll with items so old posts are never blasted to channels
      if (!source.seeded && !options?.forceEnqueueLatest) {
        this.consecutiveFailures.delete(source.id);
        this.backoffUntil.delete(source.id);
        if (source.type === 'x') recordXPollSuccess(this.repo);
        const shouldMarkSeeded = posts.length > 0;
        this.repo.updateSource(source.id, {
          seeded: shouldMarkSeeded,
          lastPolledAt: nowIso,
          lastError: null,
        });

        hubEvents.publish('source.polled', {
          sourceId: source.id,
          seededNow: shouldMarkSeeded,
          fetchedCount: posts.length,
        });

        return {
          sourceId: source.id,
          fetchedCount: posts.length,
          newItemsCount: newItems.length,
          enqueuedCount: 0,
          seededNow: shouldMarkSeeded,
        };
      }

      const routes = this.repo.listRoutesForSource(source.id);
      if (options?.forceEnqueueLatest && routes.length === 0) {
        throw new Error('Belum ada Route aktif untuk sumber ini. Buat Route dulu di menu Routes.');
      }
      if (options?.forceEnqueueLatest && allItems.length === 0) {
        throw new Error(
          source.type === 'x'
            ? 'Tidak ada postingan yang dikembalikan dari X. Pastikan cookie X aktif di Settings.'
            : 'Tidak ada postingan ditemukan di feed ini.'
        );
      }

      let enqueuedCount = 0;

      const rawItemsToProcess = options?.forceEnqueueLatest
        ? [allItems.at(-1)!]
        : newItems;
      const combinedItemsToProcess = combineSelfThreads(rawItemsToProcess);
      const mediaHashCache = new Map<string, string[]>();
      const getMediaHashes = async (itemId: string, media: NormalizedPost['media']): Promise<string[]> => {
        if (!settings.dedupEnabled || media.length === 0) return [];
        const cached = mediaHashCache.get(itemId);
        if (cached) return cached;
        const computed = await computeMediaDHashes(media, { fetchImpl: this.alertFetch ?? fetch });
        mediaHashCache.set(itemId, computed);
        return computed;
      };

      for (const route of routes) {
        const dest = this.repo.getDestination(route.destinationId);
        if (!dest || !dest.enabled) continue;

        const routeEntries = route.filters.combineThreads
          ? combinedItemsToProcess
          : rawItemsToProcess;

        for (const { item, post } of routeEntries) {
          const verdict = passesRouteFilters(post, route.filters);
          const renderedText = renderTemplate(route.template, post, resolveEffectiveHashtagFilters(route.filters, dest));

          if (!verdict.allowed && !options?.forceEnqueueLatest) {
            this.repo.enqueueDelivery({
              routeId: route.id,
              itemId: item.id,
              destinationId: dest.id,
              status: 'SKIPPED',
              renderedText,
              lastError: verdict.reason ?? null,
            });
            continue;
          }

          const postFingerprint = computeContentFingerprint({
            text: post.text,
            url: post.url,
            media: post.media,
          });
          const postMediaHashes = await getMediaHashes(item.id, post.media);

          if (!options?.forceEnqueueLatest && settings.dedupEnabled && route.filters.deduplicate !== false) {
            const dup = this.repo.hasRecentDuplicateForDestination(
              dest.id,
              {
                text: post.text,
                url: post.url,
                media: post.media,
                mediaHashes: postMediaHashes,
                excludeItemId: item.id,
              },
              settings.dedupWindowHours
            );
            if (dup.isDuplicate) {
              this.repo.enqueueDelivery({
                routeId: route.id,
                itemId: item.id,
                destinationId: dest.id,
                status: 'SKIPPED',
                renderedText,
                lastError: `Auto-Dedup: duplikat dari ${dup.matchedSourceName ?? 'sumber lain'} — ${dup.matchedReason ?? 'teks sama'} (${settings.dedupWindowHours}j terakhir)`,
                contentHash: postFingerprint.textHash,
                titleHash: postFingerprint.titleHash,
                canonicalUrl: postFingerprint.canonicalUrl,
                mediaHashes: postMediaHashes,
              });
              continue;
            }
          }

          const wsMode = this.repo.getWorkspaceRelayMode(source.workspaceId);
          const shouldAutoPublish = wsMode !== 'review' && route.autoPublish;
          const quietDelaySec = options?.forceEnqueueLatest
            ? 0
            : computeQuietHoursDelaySec(route.filters.quietHoursStart, route.filters.quietHoursEnd);

          const created = this.repo.enqueueDelivery({
            routeId: route.id,
            itemId: item.id,
            destinationId: dest.id,
            status: shouldAutoPublish ? 'PENDING' : 'DRAFT',
            renderedText,
            lastError: quietHoursReason(quietDelaySec),
            forceReset: Boolean(options?.forceEnqueueLatest),
            delaySec: quietDelaySec,
            contentHash: postFingerprint.textHash,
            titleHash: postFingerprint.titleHash,
            canonicalUrl: postFingerprint.canonicalUrl,
            mediaHashes: postMediaHashes,
          });

          if (created) {
            enqueuedCount += 1;
            hubEvents.publish('delivery.updated', { deliveryId: created.id, status: created.status });
          }
        }
      }

      this.consecutiveFailures.delete(source.id);
      this.backoffUntil.delete(source.id);
      if (source.type === 'x') recordXPollSuccess(this.repo);
      this.repo.updateSource(source.id, {
        seeded: true,
        lastPolledAt: nowIso,
        lastError: null,
      });

      hubEvents.publish('source.polled', {
        sourceId: source.id,
        fetchedCount: posts.length,
        newItemsCount: newItems.length,
        enqueuedCount,
      });

      return {
        sourceId: source.id,
        fetchedCount: posts.length,
        newItemsCount: newItems.length,
        enqueuedCount,
        seededNow: false,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const failures = (this.consecutiveFailures.get(source.id) ?? 0) + 1;
      this.consecutiveFailures.set(source.id, failures);
      const backoffSec = computeSourceBackoffSec(source.pollIntervalSec, failures);
      if (failures >= 2) {
        this.backoffUntil.set(source.id, Date.now() + backoffSec * 1000);
      }

      const persistedError =
        failures >= 2 ? `${msg} (auto-backoff ${Math.round(backoffSec / 60)}m)` : msg;
      logger.error({ err: error, sourceId, failures, backoffSec }, 'Source polling failed');
      this.repo.updateSource(source.id, {
        lastPolledAt: new Date().toISOString(),
        lastError: persistedError,
      });

      const settings = this.repo.getSettings();
      if (source.type === 'x') recordXPollFailure(this.repo, msg);
      const xCookieExpired =
        source.type === 'x' && Boolean(settings.xAuthToken.trim()) && isXAuthFailure(msg);
      if (xCookieExpired) {
        void sendSystemAlert({
          webhookUrl: settings.alertWebhookUrl,
          eventKey: 'x.cookie_expired',
          event: 'x.cookie_expired',
          content: `[RelayHub Alert] Cookie X (auth_token/ct0) kemungkinan kedaluwarsa saat polling "${source.name}": ${msg}. Perbarui cookie di Settings agar auto-post X tetap berjalan.`,
          meta: { sourceId: source.id, sourceName: source.name, error: msg },
          fetchImpl: this.alertFetch,
        });
      }

      hubEvents.publish('source.polled', {
        sourceId: source.id,
        error: persistedError,
        authExpired: xCookieExpired,
        backoffSec: failures >= 2 ? backoffSec : 0,
      });
      throw error;
    } finally {
      this.inFlight.delete(sourceId);
    }
  }
}
