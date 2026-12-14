import { ENTRIES, TOPICS } from './data.js';
import type {
  CatalogEntry,
  CatalogRecommendation,
  CatalogSearchResult,
  TopicCluster,
} from '../../shared/catalog.js';
import type { SourceType } from '../../shared/types.js';

const CONFIG_KEYS: Partial<Record<SourceType, string>> = {
  x: 'username',
  youtube: 'channelInput',
  'telegram-public': 'channelUsername',
  bluesky: 'handle',
  instagram: 'username',
  tiktok: 'username',
  threads: 'username',
  rss: 'feedUrl',
  'github-releases': 'repo',
};

export function configPreviewFor(entry: CatalogEntry): Record<string, string> {
  const key = CONFIG_KEYS[entry.platform];
  return key ? { [key]: entry.handle } : {};
}

function normalizeQuery(value: string): string {
  let result = String(value ?? '').toLowerCase();
  for (;;) {
    const stripped = result
      .trim()
      .replace(/^@/, '')
      .replace(/^['"\u2018\u2019\u201c\u201d`.,!?:;]+/, '')
      .replace(/['"\u2018\u2019\u201c\u201d`.,!?:;]+$/, '');
    if (stripped === result) break;
    result = stripped;
  }
  return result.replace(/\s+/g, ' ').trim();
}

function tokenize(value: string): string[] {
  if (!value) return [];
  return value
    .split(/\s+/)
    .map((token) => normalizeQuery(token))
    .filter(Boolean);
}

function tokensMatch(queryToken: string, aliasToken: string): boolean {
  if (queryToken === aliasToken) return true;
  if (queryToken.length < 2 || aliasToken.length < 2) return false;
  return aliasToken.startsWith(queryToken) || queryToken.startsWith(aliasToken);
}

type NormalizedAlias = { normalized: string; tokens: string[] };
type NormalizedTopic = { topic: TopicCluster; aliases: NormalizedAlias[] };

const NORMALIZED_TOPICS: NormalizedTopic[] = TOPICS.map((topic) => ({
  topic,
  aliases: topic.aliases
    .map((rawAlias) => {
      const normalized = normalizeQuery(rawAlias);
      return { normalized, tokens: tokenize(normalized) };
    })
    .filter((alias) => alias.normalized),
}));

function scoreAlias(alias: NormalizedAlias, query: string, queryTokens: string[]): number {
  if (alias.normalized && alias.normalized === query) return 100;
  if (!alias.tokens.length || !queryTokens.length) return 0;
  const allQueryTokensMatch = queryTokens.every((queryToken) =>
    alias.tokens.some((aliasToken) => tokensMatch(queryToken, aliasToken)),
  );
  if (allQueryTokensMatch) return 90;
  const allAliasTokensMatch = alias.tokens.every((aliasToken) =>
    queryTokens.some((queryToken) => tokensMatch(queryToken, aliasToken)),
  );
  if (allAliasTokensMatch) return 85;
  const usedAliasIndexes = new Set<number>();
  let matched = 0;
  for (const queryToken of queryTokens) {
    const index = alias.tokens.findIndex(
      (aliasToken, aliasIndex) => !usedAliasIndexes.has(aliasIndex) && tokensMatch(queryToken, aliasToken),
    );
    if (index >= 0) {
      usedAliasIndexes.add(index);
      matched += 1;
    }
  }
  if (matched === 0) return 0;
  const fraction = matched / Math.max(queryTokens.length, alias.tokens.length);
  return Math.round(fraction * 60);
}

function matchTopic(query: string): TopicCluster | null {
  const queryTokens = tokenize(query);
  let best: { topic: TopicCluster; score: number } | null = null;
  for (const normalizedTopic of NORMALIZED_TOPICS) {
    let score = 0;
    for (const alias of normalizedTopic.aliases) {
      score = Math.max(score, scoreAlias(alias, query, queryTokens));
    }
    if (score > 0 && (best === null || score > best.score)) {
      best = { topic: normalizedTopic.topic, score };
    }
  }
  return best !== null && best.score >= 60 ? best.topic : null;
}

function scoreEntry(entry: CatalogEntry, query: string, tokens: string[]): number {
  const displayName = normalizeQuery(entry.displayName);
  const handle = normalizeQuery(entry.handle);
  const tags = entry.tags.map((tag) => normalizeQuery(tag));
  const description = normalizeQuery(entry.description);
  const entryTokens = tokenize([displayName, handle, ...tags, description].join(' '));
  let score = 0;
  if (query.length >= 2) {
    if (displayName.includes(query)) score += 6;
    if (handle.includes(query)) score += 6;
    if (tags.some((tag) => tag === query)) score += 8;
    else if (tags.some((tag) => tag.includes(query))) score += 4;
    if (description.includes(query)) score += 2;
  }
  for (const token of tokens) {
    if (token.length < 2) continue;
    if (displayName.includes(token)) score += 3;
    if (handle.includes(token)) score += 3;
    if (tags.some((tag) => tag === token)) score += 4;
    else if (tags.some((tag) => tag.includes(token))) score += 2;
    if (description.includes(token)) score += 1;
    if (
      entryTokens.some(
        (entryToken) =>
          entryToken.includes(token) ||
          (entryToken.length >= 2 && token.startsWith(entryToken)),
      )
    ) {
      score += 2;
    }
  }
  return score;
}

function toRecommendation(entry: CatalogEntry): CatalogRecommendation {
  return {
    catalogId: entry.id,
    platform: entry.platform,
    handle: entry.handle,
    displayName: entry.displayName,
    description: entry.description,
    tags: [...entry.tags],
    verified: entry.verified,
    ...(entry.locale ? { locale: entry.locale } : {}),
    configPreview: configPreviewFor(entry),
  };
}

export function searchCatalog(query: string, platforms?: string[], limit = 20): CatalogSearchResult {
  const normalized = normalizeQuery(query ?? '');
  const cap = Math.max(0, limit);
  if (!normalized || cap === 0) {
    return { topic: null, recommendations: [] };
  }
  const platformSet =
    platforms && platforms.length > 0
      ? new Set(platforms.map((platform) => platform.trim().toLowerCase()))
      : null;
  const byPlatform = (entries: CatalogEntry[]): CatalogEntry[] =>
    platformSet ? entries.filter((entry) => platformSet.has(entry.platform)) : entries;

  const topic = matchTopic(normalized);
  if (topic) {
    const entries = byPlatform(ENTRIES.filter((entry) => entry.topicIds.includes(topic.id)));
    entries.sort((a, b) => Number(b.verified) - Number(a.verified));
    return {
      topic: { id: topic.id, label: topic.label, matched: true },
      recommendations: entries.slice(0, cap).map(toRecommendation),
    };
  }

  const tokens = tokenize(normalized);
  const popularTopicIds = new Set(TOPICS.filter((entry) => entry.popular).map((entry) => entry.id));
  const scored = ENTRIES
    .map((entry) => ({ entry, score: scoreEntry(entry, normalized, tokens) }))
    .filter((item) => item.score > 0);
  const filtered = platformSet
    ? scored.filter((item) => platformSet.has(item.entry.platform))
    : scored;
  filtered.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.entry.verified !== b.entry.verified) return Number(b.entry.verified) - Number(a.entry.verified);
    const aPopular = a.entry.topicIds.some((id) => popularTopicIds.has(id)) ? 1 : 0;
    const bPopular = b.entry.topicIds.some((id) => popularTopicIds.has(id)) ? 1 : 0;
    if (bPopular !== aPopular) return bPopular - aPopular;
    return a.entry.displayName.localeCompare(b.entry.displayName);
  });
  return {
    topic: null,
    recommendations: filtered.slice(0, cap).map((item) => toRecommendation(item.entry)),
  };
}

export function getCatalogEntry(id: string): CatalogEntry | undefined {
  return ENTRIES.find((entry) => entry.id === id);
}

export function listPopularTopics(): TopicCluster[] {
  return TOPICS.filter((topic) => topic.popular);
}
