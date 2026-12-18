import { useCallback, useEffect, useRef, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';

interface SpotlightCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  asSection?: boolean;
}

export function SpotlightCard({
  children,
  className = '',
  asSection = false,
  onMouseEnter,
  onMouseMove,
  ...rest
}: SpotlightCardProps) {
  const glowRef = useRef<HTMLSpanElement | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const rafRef = useRef(0);
  const pointRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleEnter = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      rectRef.current = e.currentTarget.getBoundingClientRect();
      onMouseEnter?.(e);
    },
    [onMouseEnter]
  );

  const handleMove = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const rect = rectRef.current ?? e.currentTarget.getBoundingClientRect();
      rectRef.current = rect;
      pointRef.current.x = e.clientX - rect.left;
      pointRef.current.y = e.clientY - rect.top;
      if (!rafRef.current) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = 0;
          const el = glowRef.current;
          if (!el) return;
          el.style.setProperty('--mx', `${pointRef.current.x}px`);
          el.style.setProperty('--my', `${pointRef.current.y}px`);
        });
      }
      onMouseMove?.(e);
    },
    [onMouseMove]
  );

  if (asSection) {
    return (
      <section
        onMouseEnter={handleEnter as unknown as HTMLAttributes<HTMLElement>['onMouseEnter']}
        onMouseMove={handleMove as unknown as HTMLAttributes<HTMLElement>['onMouseMove']}
        className={`surface-panel spotlight-card ${className}`}
        {...(rest as HTMLAttributes<HTMLElement>)}
      >
        <span ref={glowRef} aria-hidden="true" className="spotlight-glow" />
        {children}
      </section>
    );
  }

  return (
    <div
      onMouseEnter={handleEnter}
      onMouseMove={handleMove}
      className={`surface-panel spotlight-card ${className}`}
      {...rest}
    >
      <span ref={glowRef} aria-hidden="true" className="spotlight-glow" />
      {children}
    </div>
  );
}
