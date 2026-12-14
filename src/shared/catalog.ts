import type { SourceType } from './types.js';

export interface CatalogEntry {
  id: string;
  topicIds: string[];
  platform: SourceType;
  handle: string;
  displayName: string;
  description: string;
  tags: string[];
  verified: boolean;
  locale?: string;
}

export interface TopicCluster {
  id: string;
  label: string;
  aliases: string[];
  platforms: SourceType[];
  popular: boolean;
}

export interface CatalogRecommendation {
  catalogId: string;
  platform: SourceType;
  handle: string;
  displayName: string;
  description: string;
  tags: string[];
  verified: boolean;
  locale?: string;
  configPreview: Record<string, string>;
}

export interface CatalogSearchResult {
  topic: { id: string; label: string; matched: boolean } | null;
  recommendations: CatalogRecommendation[];
}
