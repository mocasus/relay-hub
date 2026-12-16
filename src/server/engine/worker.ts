import { decodeHtmlEntities } from '../../shared/html-entities.js';
import type { DestinationType } from '../../shared/types.js';
import type { RelayRepository } from '../db/repositories.js';
import { getDestinationAdapter } from '../adapters/destinations/registry.js';
import type { DestinationAdapter } from '../adapters/destinations/types.js';
import { hubEvents } from './events.js';
import { sendSystemAlert } from './alerts.js';
import { prepareMediaWithWatermark } from './watermark.js';
import { logger } from '../logger.js';

const RETRY_BACKOFF_SECONDS = [30, 120, 600, 1800];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DeliveryWorker {
  private timer: NodeJS.Timeout | null = null;
  private processing = false;
  private readonly lastSentByDest = new Map<string, number>();

  constructor(
    private readonly repo: RelayRepository,
    private readonly dataDir: string,
    private readonly resolveAdapter: (type: DestinationType) => DestinationAdapter = getDestinationAdapter
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.processNext();
    }, 2_500);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async processNext(opts?: { skipDelay?: boolean }): Promise<boolean> {
    if (this.processing) return false;
    this.processing = true;

    try {
      const job = this.repo.claimNextPendingDelivery();
      if (!job) return false;

      const dest = this.repo.getDestination(job.destinationId);
      const item = job.item ?? this.repo.getItem(job.itemId);

      if (!dest || !item) {
        this.repo.markDeliveryFailed(job.id, 'Destination atau item sudah dihapus');
        return true;
      }

      const settings = this.repo.getSettings(dest.workspaceId);
      const effectiveWatermark = this.repo.getEffectiveWatermark(dest);

      if (!opts?.skipDelay && (dest.type === 'whatsapp-channel' || dest.type === 'whatsapp-group')) {
        const lastSent = this.lastSentByDest.get(dest.id) ?? 0;
        const minGap = Math.max(0, settings.minSendDelayMs);
        const maxJitter = Math.max(0, settings.maxSendJitterMs);
        const jitter = maxJitter > 0 ? Math.floor(Math.random() * maxJitter) : 0;
        const waitMs = lastSent + minGap + jitter - Date.now();
        if (lastSent > 0 && waitMs > 0) {
          await sleep(waitMs);
        }
      }

      try {
        const adapter = this.resolveAdapter(dest.type);
        const sourceRec = this.repo.getSource(item.sourceId);
        const preparedMedia = await prepareMediaWithWatermark(
          item.media,
          effectiveWatermark,
          this.dataDir,
          {
            context: {
              channelName: dest.name,
              sourceName: sourceRec?.name,
              authorHandle: item.authorHandle,
            },
          }
        );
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

        const result = await adapter.publish(
          dest,
          {
            text: decodeHtmlEntities(job.renderedText ?? item.text),
            media: preparedMedia,
            sourceUrl: item.url,
          },
          { settings: effectiveSettings, dataDir: this.dataDir }
        );

        this.lastSentByDest.set(dest.id, Date.now());
        this.repo.markDeliverySucceeded(job.id, result.externalMessageId);
        hubEvents.publish('delivery.updated', {
          deliveryId: job.id,
          status: 'DELIVERED',
          externalMessageId: result.externalMessageId,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error({ err: error, deliveryId: job.id, attempts: job.attempts }, 'Delivery failed');

        if (job.attempts < job.maxAttempts) {
          const delaySec =
            RETRY_BACKOFF_SECONDS[Math.min(job.attempts - 1, RETRY_BACKOFF_SECONDS.length - 1)] ?? 600;
          this.repo.markDeliveryFailed(job.id, msg, delaySec);
          hubEvents.publish('delivery.updated', { deliveryId: job.id, status: 'PENDING', error: msg });
        } else {
          this.repo.markDeliveryFailed(job.id, msg);
          hubEvents.publish('delivery.updated', { deliveryId: job.id, status: 'FAILED', error: msg });
          void sendSystemAlert({
            webhookUrl: settings.alertWebhookUrl,
            eventKey: `delivery.failed:${job.id}`,
            event: 'delivery.failed',
            content: `[RelayHub Alert] Pengiriman ke "${dest.name}" gagal permanen (${job.attempts}/${job.maxAttempts}): ${msg}`,
            meta: { destination: dest.name, error: msg },
            cooldownMs: 0,
          });
        }
      }

      return true;
    } finally {
      this.processing = false;
    }
  }
}
