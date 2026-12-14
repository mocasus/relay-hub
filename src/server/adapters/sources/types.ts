import type { AppSettings, NormalizedPost, SourceConfig, SourceRecord, SourceType } from '../../../shared/types.js';

export interface SourceAdapterContext {
  settings: AppSettings;
  updateSourceConfig: (configPatch: Partial<SourceConfig>) => void;
  fetchImpl?: typeof fetch;
}

export interface SourceAdapter {
  readonly type: SourceType;
  readonly label: string;
  validateConfig(config: Record<string, unknown>): void;
  fetchLatest(source: SourceRecord, ctx: SourceAdapterContext): Promise<NormalizedPost[]>;
}
