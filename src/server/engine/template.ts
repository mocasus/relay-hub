import { decodeHtmlEntities } from '../../shared/html-entities.js';
import type { HashtagMode, NormalizedPost, RouteFilters } from '../../shared/types.js';
import { normalizeHashtagAllowlist, resolveHashtagMode } from '../../shared/types.js';

export { normalizeHashtagAllowlist, resolveEffectiveHashtagFilters, resolveHashtagMode } from '../../shared/types.js';

export interface FilterEvaluation {
  allowed: boolean;
  reason?: string;
}

function safeRegex(pattern?: string): RegExp | null {
  const trimmed = pattern?.trim();
  if (!trimmed) return null;
  try {
    return new RegExp(trimmed, 'i');
  } catch {
    return null;
  }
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

  if (filters.skipQuotes && post.metadata.isQuote) {
    return { allowed: false, reason: 'Dilewati: quote tweet' };
  }

  if (filters.mediaOnly && post.media.length === 0) {
    return { allowed: false, reason: 'Dilewati: tidak ada media' };
  }

  if (filters.mediaTypes === 'image' && !post.media.some((m) => m.type === 'image')) {
    return { allowed: false, reason: 'Dilewati: khusus post dengan foto' };
  }

  if (filters.mediaTypes === 'video' && !post.media.some((m) => m.type === 'video' || m.type === 'gif')) {
    return { allowed: false, reason: 'Dilewati: khusus post dengan video/GIF' };
  }

  const trimmedText = post.text.trim();
  if (typeof filters.minTextLength === 'number' && filters.minTextLength > 0) {
    if (trimmedText.length < filters.minTextLength) {
      return {
        allowed: false,
        reason: `Dilewati: teks terlalu pendek (< ${filters.minTextLength} karakter)`,
      };
    }
  }

  if (typeof filters.maxTextLength === 'number' && filters.maxTextLength > 0) {
    if (trimmedText.length > filters.maxTextLength) {
      return {
        allowed: false,
        reason: `Dilewati: teks terlalu panjang (> ${filters.maxTextLength} karakter)`,
      };
    }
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

  const incRegex = safeRegex(filters.regexInclude);
  if (incRegex && !incRegex.test(post.text)) {
    return { allowed: false, reason: `Dilewati: tidak cocok regex wajib /${filters.regexInclude}/` };
  }

  const excRegex = safeRegex(filters.regexExclude);
  if (excRegex && excRegex.test(post.text)) {
    return { allowed: false, reason: `Dilewati: cocok regex blokir /${filters.regexExclude}/` };
  }

  return { allowed: true };
}


export function applyHashtagMode(text: string, mode: HashtagMode, allowlist?: string[]): string {
  if (mode === 'keep') return text;
  const allowed = new Set(normalizeHashtagAllowlist(allowlist));
  if (mode === 'remove') {
    return text
      .replace(/(^|\s)#([\p{L}\p{N}_]+)/gu, (full, boundary: string, tag: string) =>
        allowed.has(tag.toLowerCase()) ? full : boundary
      )
      .replace(/[ \t]{2,}/g, ' ');
  }
  return text.replace(/(^|\s)#([\p{L}\p{N}_]+)/gu, (full, boundary: string, tag: string) =>
    allowed.has(tag.toLowerCase()) ? full : `${boundary}${tag}`
  );
}

function applyTextTransforms(rawText: string, filters?: Partial<RouteFilters>): string {
  let out = decodeHtmlEntities(rawText);

  if (filters?.stripRtPrefix !== false) {
    out = out.replace(/^\s*RT\s+@[\w.-]+:\s*/i, '');
  }

  if (filters?.stripUrls) {
    out = out.replace(/https?:\/\/\S+/gi, '').replace(/[ \t]{2,}/g, ' ');
  }

  out = applyHashtagMode(out, resolveHashtagMode(filters), filters?.hashtagAllowlist);

  if (filters?.replaceRules && filters.replaceRules.length > 0) {
    for (const rule of filters.replaceRules) {
      const find = rule.find.trim();
      if (!find) continue;
      const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(escaped, 'gi'), rule.replace);
    }
  }

  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function renderTemplate(
  template: string,
  post: Pick<NormalizedPost, 'text' | 'authorName' | 'authorHandle' | 'url' | 'publishedAt'>,
  filters?: Partial<RouteFilters>
): string {
  const safeTemplate = template.trim() || '{{text}}';
  const processedText = applyTextTransforms(post.text, filters);
  const rendered = safeTemplate
    .replace(/\{\{\s*text\s*\}\}/gi, processedText)
    .replace(/\{\{\s*authorName\s*\}\}/gi, decodeHtmlEntities(post.authorName))
    .replace(/\{\{\s*authorHandle\s*\}\}/gi, post.authorHandle)
    .replace(/\{\{\s*url\s*\}\}/gi, post.url)
    .replace(/\{\{\s*publishedAt\s*\}\}/gi, post.publishedAt);

  return rendered.replace(/\n{3,}/g, '\n\n').trim();
}

function parseMinutes(hhmm?: string): number | null {
  if (!hhmm) return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * If `now` falls inside the quiet-hours window [start, end), returns delay in seconds until `end`.
 * Supports overnight windows such as 23:00 -> 06:00.
 */
export function computeQuietHoursDelaySec(
  startHHMM?: string,
  endHHMM?: string,
  now: Date = new Date()
): number {
  const start = parseMinutes(startHHMM);
  const end = parseMinutes(endHHMM);
  if (start === null || end === null || start === end) return 0;

  const currentMin = now.getHours() * 60 + now.getMinutes();

  if (start < end) {
    if (currentMin >= start && currentMin < end) {
      return (end - currentMin) * 60;
    }
    return 0;
  }

  // Overnight window (e.g. 23:00 -> 06:00)
  if (currentMin >= start) {
    return (24 * 60 - currentMin + end) * 60;
  }
  if (currentMin < end) {
    return (end - currentMin) * 60;
  }
  return 0;
}
