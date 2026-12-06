import type { MediaAttachment, NormalizedPost } from '../../shared/types.js';

/**
 * Stitches sequential self-replies from the same author in a batch into a single
 * chronological thread post so channels receive one clean message instead of fragmented replies.
 */
export function combineSelfThreads<T extends { post: NormalizedPost }>(entries: T[]): T[] {
  if (entries.length <= 1) return entries;

  const sorted = [...entries].sort(
    (a, b) => new Date(a.post.publishedAt).getTime() - new Date(b.post.publishedAt).getTime()
  );

  const byExternalId = new Map<string, T>();
  for (const entry of sorted) {
    byExternalId.set(entry.post.externalId, entry);
  }

  const rootByExternalId = new Map<string, string>();
  const childrenByRoot = new Map<string, T[]>();

  for (const entry of sorted) {
    const parentId = entry.post.metadata.replyToId;
    const parent = parentId ? byExternalId.get(parentId) : undefined;
    const isSelfReply =
      Boolean(parent) &&
      parent!.post.authorHandle.toLowerCase() === entry.post.authorHandle.toLowerCase();

    if (isSelfReply && parentId) {
      const rootId = rootByExternalId.get(parentId) ?? parentId;
      rootByExternalId.set(entry.post.externalId, rootId);
      const list = childrenByRoot.get(rootId) ?? [];
      list.push(entry);
      childrenByRoot.set(rootId, list);
    } else {
      rootByExternalId.set(entry.post.externalId, entry.post.externalId);
    }
  }

  const result: T[] = [];
  for (const entry of sorted) {
    const rootId = rootByExternalId.get(entry.post.externalId);
    if (rootId !== entry.post.externalId) {
      continue;
    }

    const children = childrenByRoot.get(entry.post.externalId);
    if (!children || children.length === 0) {
      result.push(entry);
      continue;
    }

    const chain = [entry.post, ...children.map((c) => c.post)];
    const mergedText = chain
      .map((p) => p.text.trim())
      .filter(Boolean)
      .join('\n\n');

    const seenMedia = new Set<string>();
    const mergedMedia: MediaAttachment[] = [];
    for (const p of chain) {
      for (const m of p.media) {
        if (seenMedia.has(m.url)) continue;
        seenMedia.add(m.url);
        mergedMedia.push(m);
        if (mergedMedia.length >= 4) break;
      }
      if (mergedMedia.length >= 4) break;
    }

    result.push({
      ...entry,
      post: {
        ...entry.post,
        text: mergedText,
        media: mergedMedia,
        metadata: {
          ...entry.post.metadata,
          isReply: false,
          threadCount: chain.length,
        },
      },
    });
  }

  return result;
}
