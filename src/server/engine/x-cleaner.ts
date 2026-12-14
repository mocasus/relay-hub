import crypto from 'node:crypto';
import type {
  AppSettings,
  XTweetCleanupLogEntry,
  XTweetCleanupPinnedItem,
  XTweetCleanupPreview,
  XTweetCleanupSample,
  XTweetCleanupStatus,
} from '../../shared/types.js';
import {
  buildRettiwtApiKey,
  createRettiwtClient,
  formatXErrorMessage,
  withXRetry,
} from '../adapters/sources/x-rettiwt.js';
import { resolveXAccountProfile } from './x-health.js';
import { hubEvents } from './events.js';
import { logger } from '../logger.js';

export interface CleanerTweet {
  id: string;
  fullText?: string;
  createdAt?: string;
  replyTo?: string | null;
  retweetedTweet?: { id?: string; fullText?: string } | null;
  tweetBy?: { id?: string; userName?: string };
}

export interface CleanerUser {
  id: string;
  userName: string;
  fullName?: string;
  profileImage?: string;
  statusesCount?: number;
  pinnedTweets?: string[];
}

export interface CleanerCursoredTweets {
  list: CleanerTweet[];
  next?: string;
}

export interface XCleanerClient {
  getUserDetails(idOrUsername: string): Promise<CleanerUser | undefined>;
  getTweetDetails(id: string): Promise<CleanerTweet | undefined>;
  getTimeline(userId: string, count: number, cursor?: string): Promise<CleanerCursoredTweets>;
  getReplies(userId: string, count: number, cursor?: string): Promise<CleanerCursoredTweets>;
  unpost(id: string): Promise<boolean>;
  unretweet(sourceTweetId: string): Promise<boolean>;
}

export interface XCleanerDeps {
  createClient?: (apiKey: string, proxyUrl?: string) => XCleanerClient;
  resolveProfile?: typeof resolveXAccountProfile;
  sleep?: (ms: number) => Promise<void>;
  delayMs?: number;
  maxPasses?: number;
  maxPagesPerPass?: number;
}

const MAX_LOGS = 60;

function defaultCreateClient(apiKey: string, proxyUrl?: string): XCleanerClient {
  return {
    async getUserDetails(idOrUsername: string) {
      const details = await withXRetry((attempt) =>
        createRettiwtClient(apiKey, { useFetchAdapter: attempt > 0, proxyUrl }).user.details(idOrUsername)
      );
      if (!details) return undefined;
      return {
        id: String(details.id),
        userName: String(details.userName),
        fullName: details.fullName ? String(details.fullName) : undefined,
        profileImage: details.profileImage ? String(details.profileImage) : undefined,
        statusesCount: typeof details.statusesCount === 'number' ? details.statusesCount : undefined,
        pinnedTweets: Array.isArray(details.pinnedTweets)
          ? details.pinnedTweets.map((id) => String(id)).filter(Boolean)
          : [],
      };
    },
    async getTweetDetails(id: string) {
      const tweet = await withXRetry((attempt) =>
        createRettiwtClient(apiKey, { useFetchAdapter: attempt > 0, proxyUrl }).tweet.details(id)
      );
      if (!tweet) return undefined;
      return {
        id: String(tweet.id),
        fullText: tweet.fullText,
        createdAt: tweet.createdAt,
        replyTo: tweet.replyTo,
        retweetedTweet: tweet.retweetedTweet
          ? { id: String(tweet.retweetedTweet.id), fullText: tweet.retweetedTweet.fullText }
          : null,
        tweetBy: tweet.tweetBy
          ? { id: String(tweet.tweetBy.id), userName: tweet.tweetBy.userName }
          : undefined,
      };
    },
    async getTimeline(userId: string, count: number, cursor?: string) {
      const page = await withXRetry((attempt) =>
        createRettiwtClient(apiKey, { useFetchAdapter: attempt > 0, proxyUrl }).user.timeline(
          userId,
          count,
          cursor
        )
      );
      return {
        list: ((page?.list ?? []) as unknown as CleanerTweet[]).filter((t) => Boolean(t?.id)),
        next: page?.next ? String(page.next) : undefined,
      };
    },
    async getReplies(userId: string, count: number, cursor?: string) {
      const page = await withXRetry((attempt) =>
        createRettiwtClient(apiKey, { useFetchAdapter: attempt > 0, proxyUrl }).user.replies(
          userId,
          count,
          cursor
        )
      );
      return {
        list: ((page?.list ?? []) as unknown as CleanerTweet[]).filter((t) => Boolean(t?.id)),
        next: page?.next ? String(page.next) : undefined,
      };
    },
    async unpost(id: string) {
      return withXRetry(
        (attempt) =>
          createRettiwtClient(apiKey, { useFetchAdapter: attempt > 0, proxyUrl }).tweet.unpost(id),
        { maxAttempts: 2, baseDelayMs: 900 }
      );
    },
    async unretweet(sourceTweetId: string) {
      return withXRetry(
        (attempt) =>
          createRettiwtClient(apiKey, { useFetchAdapter: attempt > 0, proxyUrl }).tweet.unretweet(
            sourceTweetId
          ),
        { maxAttempts: 2, baseDelayMs: 900 }
      );
    },
  };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b429\b|rate.?limit|too many requests/i.test(msg);
}

function isTweetOwnedByUser(tweet: CleanerTweet, userId: string, userName: string): boolean {
  if (tweet.tweetBy?.id && String(tweet.tweetBy.id) === String(userId)) {
    return true;
  }
  if (
    tweet.tweetBy?.userName &&
    tweet.tweetBy.userName.toLowerCase() === userName.toLowerCase()
  ) {
    return true;
  }
  // If tweetBy is absent on timeline items returned directly for the user, only trust non-retweet if id exists
  return !tweet.tweetBy?.id && !tweet.tweetBy?.userName;
}

export function validateDeleteConfirmationText(confirmText: string, userName: string): boolean {
  const normalized = confirmText.trim().replace(/\s+/g, ' ').toLowerCase();
  const handle = userName.trim().replace(/^@+/, '').toLowerCase();
  if (!handle) return false;
  return normalized === `hapus @${handle}` || normalized === `delete @${handle}`;
}

export class XTweetCleaner {
  private status: XTweetCleanupStatus = {
    jobId: null,
    state: 'idle',
    userName: null,
    pinnedTweetIds: [],
    includeReplies: true,
    includeRetweets: true,
    scanned: 0,
    deleted: 0,
    unretweeted: 0,
    skippedPinned: 0,
    failed: 0,
    rateLimited: false,
    startedAt: null,
    finishedAt: null,
    lastError: null,
    recentLogs: [],
  };

  private cancelRequested = false;
  private activePromise: Promise<void> | null = null;

  constructor(private readonly deps: XCleanerDeps = {}) {}

  getStatus(): XTweetCleanupStatus {
    return {
      ...this.status,
      pinnedTweetIds: [...this.status.pinnedTweetIds],
      recentLogs: [...this.status.recentLogs],
    };
  }

  private pushLog(level: XTweetCleanupLogEntry['level'], message: string): void {
    const entry: XTweetCleanupLogEntry = {
      time: new Date().toISOString(),
      level,
      message,
    };
    this.status.recentLogs = [...this.status.recentLogs.slice(-(MAX_LOGS - 1)), entry];
    hubEvents.publish('x-cleaner.updated', this.getStatus() as unknown as Record<string, unknown>);
  }

  private async resolveAuthenticatedAccount(settings: AppSettings): Promise<{
    client: XCleanerClient;
    user: CleanerUser;
    pinnedIds: string[];
  }> {
    const authToken = settings.xAuthToken.trim();
    const ct0 = settings.xCt0.trim();
    if (!authToken || !ct0) {
      throw new Error(
        'Cookie X belum dipasang. Simpan Cookie X (auth_token & ct0) di Settings terlebih dahulu.'
      );
    }

    const proxyUrl = settings.xProxyUrl?.trim() || undefined;
    const resolveProfile = this.deps.resolveProfile ?? resolveXAccountProfile;
    const profile = await resolveProfile({
      authToken,
      ct0,
      twid: settings.xTwid,
      proxyUrl,
    });

    const userId = profile?.id || (settings.xTwid ?? '').trim();
    const userName = profile?.userName || '';
    if (!userId && !userName) {
      throw new Error(
        'Gagal membaca profil akun X dari cookie. Pastikan Cookie X masih valid lalu klik Tes Koneksi X.'
      );
    }

    const apiKey = buildRettiwtApiKey(authToken, ct0, userId || undefined);
    if (!apiKey) {
      throw new Error('Cookie X tidak valid.');
    }

    const client = (this.deps.createClient ?? defaultCreateClient)(apiKey, proxyUrl);
    const details = await client.getUserDetails(userId || userName);
    if (!details?.id || !details?.userName) {
      throw new Error('Gagal memuat detail profil akun X dan daftar tweet yang di-pin.');
    }

    const pinnedIds = Array.from(
      new Set((details.pinnedTweets ?? []).map((id) => String(id).trim()).filter(Boolean))
    );

    return {
      client,
      user: {
        ...details,
        fullName: details.fullName || profile?.fullName || details.userName,
        profileImage: details.profileImage || profile?.profileImage,
      },
      pinnedIds,
    };
  }

  async preview(
    settings: AppSettings,
    opts?: { includeReplies?: boolean; includeRetweets?: boolean }
  ): Promise<XTweetCleanupPreview> {
    const includeReplies = opts?.includeReplies !== false;
    const includeRetweets = opts?.includeRetweets !== false;

    const { client, user, pinnedIds } = await this.resolveAuthenticatedAccount(settings);
    const pinnedSet = new Set(pinnedIds);

    const page = includeReplies
      ? await client.getReplies(user.id, 20)
      : await client.getTimeline(user.id, 20);

    const pinnedTweets: XTweetCleanupPinnedItem[] = [];
    for (const pinnedId of pinnedIds) {
      const fromPage = page.list.find((t) => String(t.id) === pinnedId);
      let text = fromPage?.fullText?.trim() ?? '';
      let createdAt = fromPage?.createdAt;
      if (!text) {
        try {
          const fetched = await client.getTweetDetails(pinnedId);
          text = fetched?.fullText?.trim() ?? '';
          createdAt = fetched?.createdAt;
        } catch {
          // Keep ID-only fallback if tweet details fetch fails
        }
      }
      pinnedTweets.push({
        id: pinnedId,
        text: text || `Pinned Tweet #${pinnedId}`,
        createdAt,
        url: `https://x.com/${user.userName}/status/${pinnedId}`,
      });
    }

    const targets: XTweetCleanupSample[] = [];
    let scannedCount = 0;

    for (const tweet of page.list) {
      const id = String(tweet.id);
      if (!id) continue;
      if (pinnedSet.has(id) || (tweet.retweetedTweet?.id && pinnedSet.has(String(tweet.retweetedTweet.id)))) {
        continue;
      }
      const isRetweet = Boolean(tweet.retweetedTweet);
      const isReply = Boolean(tweet.replyTo);
      if (isRetweet && !includeRetweets) continue;
      if (!isRetweet && !isTweetOwnedByUser(tweet, user.id, user.userName)) continue;
      if (!isRetweet && isReply && !includeReplies) continue;

      scannedCount += 1;
      if (targets.length < 6) {
        targets.push({
          id,
          text: (tweet.fullText || tweet.retweetedTweet?.fullText || '').trim().slice(0, 160),
          createdAt: tweet.createdAt,
          isRetweet,
          isReply,
          url: `https://x.com/${user.userName}/status/${id}`,
        });
      }
    }

    return {
      user: {
        id: user.id,
        userName: user.userName,
        fullName: user.fullName || user.userName,
        statusesCount: typeof user.statusesCount === 'number' ? user.statusesCount : scannedCount,
        profileImage: user.profileImage,
      },
      pinnedTweetIds: pinnedIds,
      pinnedTweets,
      scannedCount,
      deletableCount: Math.max(
        scannedCount,
        Math.max(0, (user.statusesCount ?? scannedCount) - pinnedIds.length)
      ),
      includeReplies,
      includeRetweets,
      sampleTargets: targets,
    };
  }

  async startCleanup(
    settings: AppSettings,
    opts: {
      confirmText: string;
      includeReplies?: boolean;
      includeRetweets?: boolean;
    }
  ): Promise<XTweetCleanupStatus> {
    if (this.status.state === 'running') {
      throw new Error('Proses penghapusan tweet X masih sedang berjalan.');
    }

    const includeReplies = opts.includeReplies !== false;
    const includeRetweets = opts.includeRetweets !== false;

    const { client, user, pinnedIds } = await this.resolveAuthenticatedAccount(settings);

    if (!validateDeleteConfirmationText(opts.confirmText, user.userName)) {
      throw new Error(`Konfirmasi tidak cocok. Ketik persis: HAPUS @${user.userName}`);
    }

    this.cancelRequested = false;
    this.status = {
      jobId: crypto.randomUUID(),
      state: 'running',
      userName: user.userName,
      pinnedTweetIds: pinnedIds,
      includeReplies,
      includeRetweets,
      scanned: 0,
      deleted: 0,
      unretweeted: 0,
      skippedPinned: 0,
      failed: 0,
      rateLimited: false,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      lastError: null,
      recentLogs: [],
    };

    this.pushLog(
      'info',
      pinnedIds.length > 0
        ? `Memulai pembersihan @${user.userName}. Tweet yang di-pin (${pinnedIds.join(', ')}) dilindungi.`
        : `Memulai pembersihan @${user.userName}. Tidak ada tweet yang di-pin.`
    );

    this.activePromise = this.runLoop(client, user, new Set(pinnedIds), includeReplies, includeRetweets);
    return this.getStatus();
  }

  cancel(): XTweetCleanupStatus {
    if (this.status.state === 'running') {
      this.cancelRequested = true;
      this.pushLog('warn', 'Permintaan pembatalan diterima. Menghentikan proses setelah aksi saat ini...');
    }
    return this.getStatus();
  }

  async waitForCompletion(): Promise<XTweetCleanupStatus> {
    if (this.activePromise) {
      await this.activePromise;
    }
    return this.getStatus();
  }

  private async runLoop(
    client: XCleanerClient,
    user: CleanerUser,
    pinnedSet: Set<string>,
    includeReplies: boolean,
    includeRetweets: boolean
  ): Promise<void> {
    const sleepFn = this.deps.sleep ?? defaultSleep;
    const baseDelayMs = this.deps.delayMs ?? 1200;
    const maxPasses = this.deps.maxPasses ?? 5;
    const maxPagesPerPass = this.deps.maxPagesPerPass ?? 100;

    const processedIds = new Set<string>();
    const countedPinnedIds = new Set<string>();

    try {
      for (let pass = 0; pass < maxPasses; pass += 1) {
        if (this.cancelRequested) break;

        let cursor: string | undefined;
        const seenCursors = new Set<string>();
        let removedThisPass = 0;

        for (let pageIndex = 0; pageIndex < maxPagesPerPass; pageIndex += 1) {
          if (this.cancelRequested) break;

          const page = includeReplies
            ? await client.getReplies(user.id, 20, cursor)
            : await client.getTimeline(user.id, 20, cursor);

          if (!page.list || page.list.length === 0) break;

          for (const tweet of page.list) {
            if (this.cancelRequested) break;
            const id = String(tweet.id);
            if (!id) continue;

            // Absolute protection for pinned tweet(s)
            const rtSourceId = tweet.retweetedTweet?.id ? String(tweet.retweetedTweet.id) : null;
            if (pinnedSet.has(id) || (rtSourceId && pinnedSet.has(rtSourceId))) {
              if (!countedPinnedIds.has(id)) {
                countedPinnedIds.add(id);
                this.status.skippedPinned += 1;
                this.pushLog('info', `Melewati tweet yang di-pin (#${id}).`);
              }
              continue;
            }

            if (processedIds.has(id)) continue;
            processedIds.add(id);
            this.status.scanned += 1;

            const isRetweet = Boolean(tweet.retweetedTweet);
            const isReply = Boolean(tweet.replyTo);

            if (isRetweet && !includeRetweets) continue;
            if (!isRetweet && !isTweetOwnedByUser(tweet, user.id, user.userName)) continue;
            if (!isRetweet && isReply && !includeReplies) continue;

            try {
              if (isRetweet) {
                const ok = rtSourceId
                  ? await client.unretweet(rtSourceId)
                  : await client.unpost(id);
                if (ok) {
                  this.status.unretweeted += 1;
                  removedThisPass += 1;
                  this.pushLog('info', `Batalkan repost #${rtSourceId ?? id}`);
                } else {
                  this.status.failed += 1;
                  this.pushLog('warn', `Gagal membatalkan repost #${rtSourceId ?? id}`);
                }
              } else {
                const ok = await client.unpost(id);
                if (ok) {
                  this.status.deleted += 1;
                  removedThisPass += 1;
                  const snippet = (tweet.fullText ?? '').replace(/\s+/g, ' ').trim().slice(0, 48);
                  this.pushLog('info', `Hapus tweet #${id}${snippet ? ` — "${snippet}"` : ''}`);
                } else {
                  this.status.failed += 1;
                  this.pushLog('warn', `X menolak penghapusan tweet #${id}`);
                }
              }
            } catch (err) {
              if (isRateLimitError(err)) {
                this.status.rateLimited = true;
                const msg = 'Terkena batas rate-limit X (HTTP 429). Proses dihentikan sementara agar akun aman — jalankan lagi nanti untuk melanjutkannya.';
                this.status.lastError = msg;
                this.pushLog('error', msg);
                this.cancelRequested = true;
                break;
              }
              this.status.failed += 1;
              this.pushLog('error', `Gagal hapus #${id}: ${formatXErrorMessage(err)}`);
            }

            if (baseDelayMs > 0 && !this.cancelRequested) {
              const jitter = Math.floor(Math.random() * Math.min(450, baseDelayMs));
              await sleepFn(baseDelayMs + jitter);
            }
          }

          if (!page.next || seenCursors.has(page.next)) break;
          seenCursors.add(page.next);
          cursor = page.next;
        }

        if (removedThisPass === 0 || this.cancelRequested) {
          break;
        }
      }

      if (this.status.rateLimited) {
        this.status.state = 'failed';
      } else if (this.cancelRequested) {
        this.status.state = 'cancelled';
        this.pushLog(
          'warn',
          `Dihentikan oleh pengguna. Total terhapus: ${this.status.deleted} tweet, ${this.status.unretweeted} repost, ${this.status.skippedPinned} pin dilindungi.`
        );
      } else {
        this.status.state = 'completed';
        this.pushLog(
          'info',
          `Selesai! Terhapus: ${this.status.deleted} tweet, ${this.status.unretweeted} repost. Tweet di-pin dilindungi: ${this.status.skippedPinned}.`
        );
      }
    } catch (err) {
      const msg = formatXErrorMessage(err);
      logger.error({ err }, 'X tweet cleanup failed');
      this.status.state = 'failed';
      this.status.lastError = msg;
      this.pushLog('error', `Pembersihan gagal: ${msg}`);
    } finally {
      this.status.finishedAt = new Date().toISOString();
      hubEvents.publish('x-cleaner.updated', this.getStatus() as unknown as Record<string, unknown>);
      this.activePromise = null;
    }
  }
}
