import { useCallback, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';

interface SpotlightCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  asSection?: boolean;
}

export function SpotlightCard({
  children,
  className = '',
  asSection = false,
  onMouseMove,
  ...rest
}: SpotlightCardProps) {
  const handleMove = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
      onMouseMove?.(e);
    },
    [onMouseMove]
  );

  if (asSection) {
    return (
      <section
        onMouseMove={handleMove as unknown as HTMLAttributes<HTMLElement>['onMouseMove']}
        className={`surface-panel spotlight-card ${className}`}
        {...(rest as HTMLAttributes<HTMLElement>)}
      >
        {children}
      </section>
    );
  }

  return (
    <div
      onMouseMove={handleMove}
      className={`surface-panel spotlight-card ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
