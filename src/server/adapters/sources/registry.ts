import type { SourceType } from '../../../shared/types.js';
import type { SourceAdapter } from './types.js';
import { xRettiwtAdapter } from './x-rettiwt.js';
import { rssAdapter } from './rss.js';

const registry = new Map<SourceType, SourceAdapter>([
  [xRettiwtAdapter.type, xRettiwtAdapter],
  [rssAdapter.type, rssAdapter],
]);

export function getSourceAdapter(type: SourceType): SourceAdapter {
  const adapter = registry.get(type);
  if (!adapter) {
    throw new Error(`Source adapter tidak dikenal: ${type}`);
  }
  return adapter;
}

export function listSourceAdapters(): Array<{ type: SourceType; label: string }> {
  return Array.from(registry.values()).map((a) => ({ type: a.type, label: a.label }));
}
