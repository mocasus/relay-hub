import crypto from 'node:crypto';
import type {
  AppSettings,
  XTweetCleanupFilterOptions,
  XTweetCleanupLogEntry,
  XTweetCleanupMediaFilter,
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
  likeCount?: number;
  retweetCount?: number;
  media?: Array<{ type?: string; url?: string }>;
  retweetedTweet?: {
    id?: string;
    fullText?: string;
    likeCount?: number;
    retweetCount?: number;
    media?: Array<{ type?: string; url?: string }>;
  } | null;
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
  previewMaxPages?: number;
  now?: () => number;
}

export interface NormalizedCleanupFilters {
  includeTweets: boolean;
  includeReplies: boolean;
  includeRetweets: boolean;
  olderThanDays: number;
  minLikesProtect: number;
  excludeKeywords: string[];
  includeKeywords: string[];
  mediaFilter: XTweetCleanupMediaFilter;
  excludeIds: Set<string>;
  onlyIds: Set<string> | null;
}

const MAX_LOGS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export function normalizeCleanupFilters(
  input?: XTweetCleanupFilterOptions
): NormalizedCleanupFilters {
  const cleanKeywords = (list?: string[]): string[] =>
    (list ?? [])
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 40);

  const rawOnlyIds = (input?.onlyIds ?? []).map((id) => String(id).trim()).filter(Boolean);
  const mediaFilter: XTweetCleanupMediaFilter =
    input?.mediaFilter === 'with-media' || input?.mediaFilter === 'text-only'
      ? input.mediaFilter
      : 'all';

  return {
    includeTweets: input?.includeTweets !== false,
    includeReplies: input?.includeReplies ?? false,
    includeRetweets: input?.includeRetweets ?? false,
    olderThanDays: Math.max(0, Math.min(3650, Math.floor(Number(input?.olderThanDays ?? 0) || 0))),
    minLikesProtect: Math.max(0, Math.floor(Number(input?.minLikesProtect ?? 0) || 0)),
    excludeKeywords: cleanKeywords(input?.excludeKeywords),
    includeKeywords: cleanKeywords(input?.includeKeywords),
    mediaFilter,
    excludeIds: new Set((input?.excludeIds ?? []).map((id) => String(id).trim()).filter(Boolean)),
    onlyIds: rawOnlyIds.length > 0 ? new Set(rawOnlyIds) : null,
  };
}

export function evaluateTweetAgainstFilters(
  tweet: CleanerTweet,
  user: { id: string; userName: string },
  pinnedSet: Set<string>,
  filters: NormalizedCleanupFilters,
  nowMs: number
): {
  kind: 'tweet' | 'reply' | 'retweet';
  isPinned: boolean;
  isForeign: boolean;
  hasMedia: boolean;
  likeCount: number;
  retweetCount: number;
  willDelete: boolean;
  skipReason: string | null;
} {
  const id = String(tweet.id);
  const rtSourceId = tweet.retweetedTweet?.id ? String(tweet.retweetedTweet.id) : null;
  const isRetweet = Boolean(tweet.retweetedTweet);
  const isReply = !isRetweet && Boolean(tweet.replyTo);
  const kind: 'tweet' | 'reply' | 'retweet' = isRetweet ? 'retweet' : isReply ? 'reply' : 'tweet';
  const isPinned = pinnedSet.has(id) || Boolean(rtSourceId && pinnedSet.has(rtSourceId));
  const isForeign = !isRetweet && !isTweetOwnedByUser(tweet, user.id, user.userName);

  const mediaList = isRetweet ? tweet.retweetedTweet?.media ?? tweet.media : tweet.media;
  const hasMedia = Array.isArray(mediaList) && mediaList.length > 0;
  const likeCount = Number(
    (isRetweet ? tweet.retweetedTweet?.likeCount : tweet.likeCount) ?? tweet.likeCount ?? 0
  ) || 0;
  const retweetCount = Number(
    (isRetweet ? tweet.retweetedTweet?.retweetCount : tweet.retweetCount) ?? tweet.retweetCount ?? 0
  ) || 0;
  const textLower = (tweet.fullText || tweet.retweetedTweet?.fullText || '').toLowerCase();

  if (isPinned) {
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Di-pin (dilindungi)' };
  }
  if (isForeign) {
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Bukan milik akun ini' };
  }
  if (filters.excludeIds.has(id) || (rtSourceId && filters.excludeIds.has(rtSourceId))) {
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Ditandai aman' };
  }
  if (filters.onlyIds) {
    if (!filters.onlyIds.has(id)) {
      return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Tidak dipilih' };
    }
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: true, skipReason: null };
  }

  if (kind === 'tweet' && !filters.includeTweets) {
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Tweet asli dilindungi' };
  }
  if (kind === 'reply' && !filters.includeReplies) {
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Reply dilindungi' };
  }
  if (kind === 'retweet' && !filters.includeRetweets) {
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Repost dilindungi' };
  }

  if (filters.olderThanDays > 0 && tweet.createdAt) {
    const createdMs = new Date(tweet.createdAt).getTime();
    if (!Number.isNaN(createdMs)) {
      const cutoff = nowMs - filters.olderThanDays * DAY_MS;
      if (createdMs > cutoff) {
        return {
          kind,
          isPinned,
          isForeign,
          hasMedia,
          likeCount,
          retweetCount,
          willDelete: false,
          skipReason: `Lebih baru dari ${filters.olderThanDays} hari`,
        };
      }
    }
  }

  if (filters.minLikesProtect > 0 && likeCount >= filters.minLikesProtect) {
    return {
      kind,
      isPinned,
      isForeign,
      hasMedia,
      likeCount,
      retweetCount,
      willDelete: false,
      skipReason: `Likes ≥ ${filters.minLikesProtect}`,
    };
  }

  if (filters.mediaFilter === 'with-media' && !hasMedia) {
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Hanya teks (dilindungi)' };
  }
  if (filters.mediaFilter === 'text-only' && hasMedia) {
    return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: false, skipReason: 'Ada media (dilindungi)' };
  }

  if (filters.excludeKeywords.length > 0) {
    const matched = filters.excludeKeywords.find((kw) => textLower.includes(kw));
    if (matched) {
      return {
        kind,
        isPinned,
        isForeign,
        hasMedia,
        likeCount,
        retweetCount,
        willDelete: false,
        skipReason: `Kata dilindungi: "${matched}"`,
      };
    }
  }

  if (filters.includeKeywords.length > 0) {
    const matched = filters.includeKeywords.some((kw) => textLower.includes(kw));
    if (!matched) {
      return {
        kind,
        isPinned,
        isForeign,
        hasMedia,
        likeCount,
        retweetCount,
        willDelete: false,
        skipReason: 'Tidak cocok filter kata',
      };
    }
  }

  return { kind, isPinned, isForeign, hasMedia, likeCount, retweetCount, willDelete: true, skipReason: null };
}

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
        likeCount: tweet.likeCount,
        retweetCount: tweet.retweetCount,
        media: tweet.media,
        retweetedTweet: tweet.retweetedTweet
          ? {
              id: String(tweet.retweetedTweet.id),
              fullText: tweet.retweetedTweet.fullText,
              likeCount: tweet.retweetedTweet.likeCount,
              retweetCount: tweet.retweetedTweet.retweetCount,
              media: tweet.retweetedTweet.media,
            }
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
    includeTweets: true,
    includeReplies: false,
    includeRetweets: false,
    scanned: 0,
    deleted: 0,
    unretweeted: 0,
    skippedPinned: 0,
    skippedFiltered: 0,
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
    opts?: XTweetCleanupFilterOptions
  ): Promise<XTweetCleanupPreview> {
    const filters = normalizeCleanupFilters(opts);
    const nowMs = (this.deps.now ?? Date.now)();
    const maxPages = this.deps.previewMaxPages ?? 3;

    const { client, user, pinnedIds } = await this.resolveAuthenticatedAccount(settings);
    const pinnedSet = new Set(pinnedIds);

    // Always scan replies feed in preview so user can inspect Tweets, Replies, and Reposts together
    const collected: CleanerTweet[] = [];
    const seenIds = new Set<string>();
    const seenCursors = new Set<string>();
    let cursor: string | undefined;

    for (let pageIdx = 0; pageIdx < maxPages; pageIdx += 1) {
      const page = await client.getReplies(user.id, 20, cursor);
      if (!page.list || page.list.length === 0) break;
      for (const t of page.list) {
        const id = String(t.id);
        if (!id || seenIds.has(id)) continue;
        seenIds.add(id);
        collected.push(t);
      }
      if (!page.next || seenCursors.has(page.next)) break;
      seenCursors.add(page.next);
      cursor = page.next;
    }

    const pinnedTweets: XTweetCleanupPinnedItem[] = [];
    for (const pinnedId of pinnedIds) {
      const fromPage = collected.find((t) => String(t.id) === pinnedId);
      let text = fromPage?.fullText?.trim() ?? '';
      let createdAt = fromPage?.createdAt;
      if (!text) {
        try {
          const fetched = await client.getTweetDetails(pinnedId);
          text = fetched?.fullText?.trim() ?? '';
          createdAt = fetched?.createdAt;
        } catch {
          // Keep ID-only fallback
        }
      }
      pinnedTweets.push({
        id: pinnedId,
        text: text || `Pinned Tweet #${pinnedId}`,
        createdAt,
        url: `https://x.com/${user.userName}/status/${pinnedId}`,
      });
    }

    const items: XTweetCleanupSample[] = [];
    let tweetsCount = 0;
    let repliesCount = 0;
    let retweetsCount = 0;
    let pinnedCount = 0;
    let protectedCount = 0;
    let matchingDeleteCount = 0;

    for (const tweet of collected) {
      const id = String(tweet.id);
      const verdict = evaluateTweetAgainstFilters(tweet, user, pinnedSet, filters, nowMs);
      if (verdict.isForeign) continue;

      if (verdict.kind === 'tweet') tweetsCount += 1;
      else if (verdict.kind === 'reply') repliesCount += 1;
      else retweetsCount += 1;

      if (verdict.isPinned) pinnedCount += 1;
      if (verdict.willDelete) matchingDeleteCount += 1;
      else protectedCount += 1;

      items.push({
        id,
        text: (tweet.fullText || tweet.retweetedTweet?.fullText || '').trim().slice(0, 220),
        createdAt: tweet.createdAt,
        kind: verdict.kind,
        isRetweet: verdict.kind === 'retweet',
        isReply: verdict.kind === 'reply',
        isPinned: verdict.isPinned,
        hasMedia: verdict.hasMedia,
        likeCount: verdict.likeCount,
        retweetCount: verdict.retweetCount,
        willDelete: verdict.willDelete,
        skipReason: verdict.skipReason,
        url: `https://x.com/${user.userName}/status/${id}`,
      });
    }

    const sampleTargets = items.filter((it) => it.willDelete).slice(0, 6);

    return {
      user: {
        id: user.id,
        userName: user.userName,
        fullName: user.fullName || user.userName,
        statusesCount: typeof user.statusesCount === 'number' ? user.statusesCount : items.length,
        profileImage: user.profileImage,
      },
      pinnedTweetIds: pinnedIds,
      pinnedTweets,
      scannedCount: items.length,
      deletableCount: filters.onlyIds ? matchingDeleteCount : matchingDeleteCount,
      includeTweets: filters.includeTweets,
      includeReplies: filters.includeReplies,
      includeRetweets: filters.includeRetweets,
      breakdown: {
        totalScanned: items.length,
        tweetsCount,
        repliesCount,
        retweetsCount,
        pinnedCount: Math.max(pinnedCount, pinnedIds.length),
        protectedCount,
        matchingDeleteCount,
      },
      sampleTargets,
      items,
    };
  }

  async startCleanup(
    settings: AppSettings,
    opts: XTweetCleanupFilterOptions & {
      confirmText: string;
    }
  ): Promise<XTweetCleanupStatus> {
    if (this.status.state === 'running') {
      throw new Error('Proses penghapusan tweet X masih sedang berjalan.');
    }

    const filters = normalizeCleanupFilters(opts);
    if (!filters.onlyIds && !filters.includeTweets && !filters.includeReplies && !filters.includeRetweets) {
      throw new Error('Pilih minimal satu jenis postingan (Tweet Asli, Replies, atau Repost) untuk dihapus.');
    }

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
      includeTweets: filters.includeTweets,
      includeReplies: filters.includeReplies,
      includeRetweets: filters.includeRetweets,
      scanned: 0,
      deleted: 0,
      unretweeted: 0,
      skippedPinned: 0,
      skippedFiltered: 0,
      failed: 0,
      rateLimited: false,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      lastError: null,
      recentLogs: [],
    };

    const scopeParts: string[] = [];
    if (filters.onlyIds) {
      scopeParts.push(`${filters.onlyIds.size} tweet pilihan manual`);
    } else {
      if (filters.includeTweets) scopeParts.push('Tweet Asli');
      if (filters.includeReplies) scopeParts.push('Replies');
      if (filters.includeRetweets) scopeParts.push('Repost');
    }

    this.pushLog(
      'info',
      pinnedIds.length > 0
        ? `Memulai pembersihan @${user.userName} [${scopeParts.join(' + ')}]. Tweet di-pin (${pinnedIds.join(', ')}) dilindungi.`
        : `Memulai pembersihan @${user.userName} [${scopeParts.join(' + ')}].`
    );

    this.activePromise = this.runLoop(client, user, new Set(pinnedIds), filters);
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
    filters: NormalizedCleanupFilters
  ): Promise<void> {
    const sleepFn = this.deps.sleep ?? defaultSleep;
    const baseDelayMs = this.deps.delayMs ?? 1200;
    const maxPasses = filters.onlyIds ? 1 : this.deps.maxPasses ?? 5;
    const maxPagesPerPass = this.deps.maxPagesPerPass ?? 100;
    const nowMs = (this.deps.now ?? Date.now)();

    const processedIds = new Set<string>();
    const countedPinnedIds = new Set<string>();
    const needRepliesEndpoint = Boolean(filters.includeReplies || filters.onlyIds);

    try {
      for (let pass = 0; pass < maxPasses; pass += 1) {
        if (this.cancelRequested) break;

        let cursor: string | undefined;
        const seenCursors = new Set<string>();
        let removedThisPass = 0;

        for (let pageIndex = 0; pageIndex < maxPagesPerPass; pageIndex += 1) {
          if (this.cancelRequested) break;
          if (filters.onlyIds && processedIds.size >= filters.onlyIds.size) {
            // Stop once every selected ID has been handled
            let allDone = true;
            for (const targetId of filters.onlyIds) {
              if (!processedIds.has(targetId) && !countedPinnedIds.has(targetId)) {
                allDone = false;
                break;
              }
            }
            if (allDone) break;
          }

          const page = needRepliesEndpoint
            ? await client.getReplies(user.id, 20, cursor)
            : await client.getTimeline(user.id, 20, cursor);

          if (!page.list || page.list.length === 0) break;

          for (const tweet of page.list) {
            if (this.cancelRequested) break;
            const id = String(tweet.id);
            if (!id) continue;

            const verdict = evaluateTweetAgainstFilters(tweet, user, pinnedSet, filters, nowMs);

            if (verdict.isPinned) {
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

            if (verdict.isForeign) continue;

            if (!verdict.willDelete) {
              this.status.skippedFiltered += 1;
              continue;
            }

            const rtSourceId = tweet.retweetedTweet?.id ? String(tweet.retweetedTweet.id) : null;

            try {
              if (verdict.kind === 'retweet') {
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
                  this.pushLog('info', `Hapus ${verdict.kind} #${id}${snippet ? ` — "${snippet}"` : ''}`);
                } else {
                  this.status.failed += 1;
                  this.pushLog('warn', `X menolak penghapusan tweet #${id}`);
                }
              }
            } catch (err) {
              if (isRateLimitError(err)) {
                this.status.rateLimited = true;
                const msg =
                  'Terkena batas rate-limit X (HTTP 429). Proses dihentikan sementara agar akun aman — jalankan lagi nanti untuk melanjutkannya.';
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
          `Dihentikan. Terhapus: ${this.status.deleted} tweet, ${this.status.unretweeted} repost, ${this.status.skippedPinned} pin & ${this.status.skippedFiltered} filter aman.`
        );
      } else {
        this.status.state = 'completed';
        this.pushLog(
          'info',
          `Selesai! Terhapus: ${this.status.deleted} tweet, ${this.status.unretweeted} repost. Dilindungi: ${this.status.skippedPinned} pin + ${this.status.skippedFiltered} filter.`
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
