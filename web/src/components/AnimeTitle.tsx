import { useShouldReduceMotion } from '@animate-ui/react/utils/motion';

interface AnimeTitleProps {
  text: string;
  className?: string;
  staggerMs?: number;
}

export function AnimeTitle({ text, className = '', staggerMs = 16 }: AnimeTitleProps) {
  const prefersReducedMotion = useShouldReduceMotion();

  if (prefersReducedMotion) {
    return <h1 className={className}>{text}</h1>;
  }

  return (
    <h1 aria-label={text} className={className}>
      {Array.from(text).map((char, idx) => (
        <span
          key={`${idx}-${char}`}
          aria-hidden="true"
          className="animate-char-rise inline-block"
          style={{ animationDelay: `${Math.min(idx * staggerMs, 240)}ms` }}
        >
          {char === ' ' ? '\u00A0' : char}
        </span>
      ))}
    </h1>
  );
}
