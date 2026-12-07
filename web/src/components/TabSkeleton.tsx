interface TabSkeletonProps {
  variant?: 'overview' | 'analytics' | 'settings' | 'list';
}

export function TabSkeleton({ variant = 'list' }: TabSkeletonProps) {
  return (
    <div aria-busy="true" aria-label="Memuat konten" className="space-y-6">
      <div className="space-y-2">
        <div className="skeleton-bar h-7 w-40" />
        <div className="skeleton-bar h-4 w-72 max-w-full" />
      </div>

      {(variant === 'overview' || variant === 'analytics') && (
        <div className="surface-panel grid grid-cols-2 divide-[var(--border-hairline)] overflow-hidden sm:grid-cols-4 sm:divide-x">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="space-y-3 px-5 py-4">
              <div className="skeleton-bar h-3 w-20" />
              <div className="skeleton-bar h-8 w-16" />
            </div>
          ))}
        </div>
      )}

      {variant === 'analytics' ? (
        <div className="surface-panel space-y-4 p-5">
          <div className="skeleton-bar h-4 w-44" />
          <div className="grid grid-cols-7 items-end gap-3 pt-4" style={{ height: '160px' }}>
            {[45, 72, 38, 90, 62, 80, 54].map((h, i) => (
              <div key={i} className="flex h-full flex-col items-center justify-end gap-2">
                <div className="skeleton-bar w-full max-w-[36px]" style={{ height: `${h}%` }} />
                <div className="skeleton-bar h-2.5 w-8" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {[0, 1, 2].map((row) => (
            <div key={row} className="surface-panel space-y-3 p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="skeleton-bar h-4 w-48 max-w-[60%]" />
                <div className="skeleton-bar h-6 w-20" />
              </div>
              <div className="skeleton-bar h-3.5 w-full" />
              <div className="skeleton-bar h-3.5 w-3/4" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
