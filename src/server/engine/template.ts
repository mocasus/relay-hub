import type { NormalizedPost, RouteFilters } from '../../shared/types.js';

export interface FilterEvaluation {
  allowed: boolean;
  reason?: string;
}

export function passesRouteFilters(
  post: Pick<NormalizedPost, 'text' | 'media' | 'metadata'>,
  filters: RouteFilters
): FilterEvaluation {
  if (filters.skipReplies && post.metadata.isReply) {
    return { allowed: false, reason: 'Dilewati: balasan (reply)' };
  }

  if (filters.skipReposts && post.metadata.isRepost) {
    return { allowed: false, reason: 'Dilewati: repost / retweet' };
  }

  if (filters.mediaOnly && post.media.length === 0) {
    return { allowed: false, reason: 'Dilewati: tidak ada media' };
  }

  const lower = post.text.toLowerCase();

  if (filters.includeKeywords.length > 0) {
    const matched = filters.includeKeywords.some(
      (kw) => kw.trim().length > 0 && lower.includes(kw.trim().toLowerCase())
    );
    if (!matched) {
      return { allowed: false, reason: 'Dilewati: tidak cocok keyword wajib' };
    }
  }

  if (filters.excludeKeywords.length > 0) {
    const blocked = filters.excludeKeywords.find(
      (kw) => kw.trim().length > 0 && lower.includes(kw.trim().toLowerCase())
    );
    if (blocked) {
      return { allowed: false, reason: `Dilewati: mengandung keyword blokir "${blocked}"` };
    }
  }

  return { allowed: true };
}

export function renderTemplate(
  template: string,
  post: Pick<NormalizedPost, 'text' | 'authorName' | 'authorHandle' | 'url' | 'publishedAt'>
): string {
  const safeTemplate = template.trim() || '{{text}}';
  const rendered = safeTemplate
    .replace(/\{\{\s*text\s*\}\}/gi, post.text)
    .replace(/\{\{\s*authorName\s*\}\}/gi, post.authorName)
    .replace(/\{\{\s*authorHandle\s*\}\}/gi, post.authorHandle)
    .replace(/\{\{\s*url\s*\}\}/gi, post.url)
    .replace(/\{\{\s*publishedAt\s*\}\}/gi, post.publishedAt);

  return rendered.replace(/\n{3,}/g, '\n\n').trim();
}
