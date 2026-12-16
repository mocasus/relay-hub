import { useEffect, useRef } from 'react';
import { animate, createScope, stagger } from 'animejs';
import { useShouldReduceMotion } from '@animate-ui/react/utils/motion';

interface AnimeTitleProps {
  text: string;
  className?: string;
  staggerMs?: number;
}

export function AnimeTitle({ text, className = '', staggerMs = 26 }: AnimeTitleProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const rootRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (prefersReducedMotion || !rootRef.current) return;
    const scope = createScope({ root: rootRef }).add(() => {
      animate('.anime-char', {
        opacity: [0, 1],
        y: ['0.32em', '0em'],
        filter: ['blur(3px)', 'blur(0px)'],
        duration: 420,
        delay: stagger(staggerMs),
        ease: 'out(3)',
      });
    });

    return () => {
      scope.revert();
    };
  }, [prefersReducedMotion, text, staggerMs]);

  if (prefersReducedMotion) {
    return <h1 className={className}>{text}</h1>;
  }

  return (
    <h1 ref={rootRef} aria-label={text} className={className}>
      {Array.from(text).map((char, idx) => (
        <span
          key={`${idx}-${char}`}
          aria-hidden="true"
          className="anime-char inline-block will-change-transform"
          style={{ opacity: 0 }}
        >
          {char === ' ' ? '\u00A0' : char}
        </span>
      ))}
    </h1>
  );
}
