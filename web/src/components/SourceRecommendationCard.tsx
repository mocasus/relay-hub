import { BadgeCheck, Plus, RefreshCw, Star, Users } from 'lucide-react';
import type { CatalogRecommendation } from '../../../src/shared/catalog';
import { PlatformIcon } from './PlatformIcon';

export interface SourceRecommendationEntry extends CatalogRecommendation {
  followersCount?: number;
  stars?: number;
  avatar?: string;
}

interface SourceRecommendationCardProps {
  entry: SourceRecommendationEntry;
  adding: boolean;
  onAdd: () => void;
  alreadyAdded?: boolean;
}

function displayHandle(entry: SourceRecommendationEntry): string {
  const { platform, handle } = entry;
  if (typeof handle !== 'string' || !handle) return '';
  if (platform === 'rss' || platform === 'youtube' || platform === 'bluesky' || platform === 'github-releases') {
    return handle;
  }
  return handle.startsWith('@') ? handle : `@${handle}`;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat('id-ID').format(value);
}

export function SourceRecommendationCard({
  entry,
  adding,
  onAdd,
  alreadyAdded = false,
}: SourceRecommendationCardProps) {
  const disabled = adding || alreadyAdded;
  const tags = (Array.isArray(entry.tags) ? entry.tags : []).slice(0, 3);

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 transition-colors hover:border-[var(--border-strong)]">
      <div className="flex min-w-0 items-start gap-2.5">
        {entry.avatar ? (
          <img
            src={entry.avatar}
            alt=""
            width={32}
            height={32}
            className="h-8 w-8 shrink-0 rounded-full border border-[var(--border-hairline)] object-cover"
            loading="lazy"
          />
        ) : (
          <span className="mt-0.5 shrink-0 text-[var(--fg-primary)]">
            <PlatformIcon platform={entry.platform} size={18} branded={entry.platform !== 'x'} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-[var(--fg-primary)]">
              {entry.displayName}
            </span>
            {entry.verified && (
              <BadgeCheck className="h-4 w-4 shrink-0 text-[var(--signal-live)]" aria-label="Terverifikasi" />
            )}
          </div>
          <p className="truncate font-mono text-[11px] text-[var(--fg-secondary)]" title={entry.handle}>
            {displayHandle(entry)}
          </p>
        </div>
      </div>

      {entry.description && (
        <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--fg-secondary)]">
          {entry.description}
        </p>
      )}

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.map((tag) => (
            <span
              key={tag}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2">
        <span className="flex min-w-0 items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
          {typeof entry.followersCount === 'number' && (
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3 shrink-0" />
              {formatCount(entry.followersCount)}
            </span>
          )}
          {typeof entry.stars === 'number' && (
            <span className="inline-flex items-center gap-1">
              <Star className="h-3 w-3 shrink-0" />
              {formatCount(entry.stars)}
            </span>
          )}
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={onAdd}
          className="btn-primary !min-h-7 shrink-0 !px-2.5 !text-xs"
        >
          {adding ? (
            <RefreshCw className="h-3 w-3 spin-refresh" />
          ) : alreadyAdded ? null : (
            <Plus className="h-3 w-3" />
          )}
          {alreadyAdded ? 'Sudah ada' : adding ? 'Menambahkan...' : 'Tambah'}
        </button>
      </div>
    </div>
  );
}