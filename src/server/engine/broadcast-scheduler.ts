import type { DestinationType, MediaAttachment } from '../../shared/types.js';
import type { RelayRepository } from '../db/repositories.js';
import { getDestinationAdapter } from '../adapters/destinations/registry.js';
import type { DestinationAdapter } from '../adapters/destinations/types.js';
import { hubEvents } from './events.js';
import { prepareMediaWithWatermark } from './watermark.js';
import { logger } from '../logger.js';

export class BroadcastScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly repo: RelayRepository,
    private readonly dataDir: string,
    private readonly resolveAdapter: (type: DestinationType) => DestinationAdapter = getDestinationAdapter
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 15_000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      const due = this.repo.listDueScheduledPosts();
      for (const post of due) {
        if (this.repo.getWorkspaceRelayMode(post.workspaceId) === 'paused') continue;
        await this.runBroadcast(post.id).catch(() => {});
      }
    } finally {
      this.running = false;
    }
  }

  async runBroadcast(id: string): Promise<{ sentCount: number; errors: string[] }> {
    const post = this.repo.getScheduledPost(id);
    if (!post) throw new Error('Broadcast tidak ditemukan');

    const settings = this.repo.getSettings(post.workspaceId);
    const rawMedia: MediaAttachment[] =
      post.mediaUrl && post.mediaType
        ? [{ type: post.mediaType, url: post.mediaUrl }]
        : [];

    let sentCount = 0;
    const errors: string[] = [];
    const preparedMediaCache = new Map<
      string,
      Awaited<ReturnType<typeof prepareMediaWithWatermark>>
    >();

    for (const destId of post.destinationIds) {
      const dest = this.repo.getDestination(destId);
      if (!dest) {
        errors.push(`Tujuan ${destId} tidak ditemukan`);
        continue;
      }

      try {
        const adapter = this.resolveAdapter(dest.type);
        const wm = this.repo.getEffectiveWatermark(dest);
        const hasDynamicVars = wm.text.includes('{{');
        const wmKey = hasDynamicVars ? `${JSON.stringify(wm)}::${dest.name}` : JSON.stringify(wm);
        let media = preparedMediaCache.get(wmKey);
        if (!media) {
          media = await prepareMediaWithWatermark(rawMedia, wm, this.dataDir, {
            context: {
              channelName: dest.name,
              sourceName: 'Compose',
            },
          });
          preparedMediaCache.set(wmKey, media);
        }

        const waAcc =
          dest.type === 'whatsapp-channel' || dest.type === 'whatsapp-group'
            ? this.repo.getWaAccount(dest.waAccountId || 'primary')
            : null;
        const effectiveSettings = waAcc
          ? {
              ...settings,
              waDriver: waAcc.driver ?? settings.waDriver,
              wahaSession: waAcc.wahaSession || settings.wahaSession,
            }
          : settings;

        await adapter.publish(
          dest,
          { text: post.text, media },
          { settings: effectiveSettings, dataDir: this.dataDir }
        );
        sentCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error({ err, broadcastId: post.id, destId }, 'Scheduled broadcast publish failed');
        errors.push(`${dest.name}: ${msg}`);
      }
    }

    const now = new Date();
    const nextRunIso =
      post.repeatEveryHours > 0
        ? new Date(now.getTime() + post.repeatEveryHours * 3_600_000).toISOString()
        : post.nextRunAt;

    this.repo.updateScheduledPost(post.id, {
      lastRunAt: now.toISOString(),
      runCount: post.runCount + (sentCount > 0 ? 1 : 0),
      nextRunAt: nextRunIso,
      enabled: post.repeatEveryHours > 0 ? post.enabled : false,
      lastError: errors.length > 0 ? errors.join('; ') : null,
    });

    hubEvents.publish('delivery.updated', { broadcastId: post.id, sentCount });
    return { sentCount, errors };
  }
}
