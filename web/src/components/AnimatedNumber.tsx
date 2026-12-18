import { useEffect, useRef } from 'react';

interface AnimatedNumberProps {
  value: number;
  suffix?: string;
  durationMs?: number;
  className?: string;
}

export function AnimatedNumber({
  value,
  suffix = '',
  durationMs = 360,
  className = '',
}: AnimatedNumberProps) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const prevRef = useRef(value);

  useEffect(() => {
    const el = spanRef.current;
    const startVal = prevRef.current;
    prevRef.current = value;

    const format = (v: number) => `${v}${suffix}`;
    if (!el) return;
    if (
      startVal === value ||
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      el.textContent = format(value);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const isFloat = !Number.isInteger(value);

    function step(now: number) {
      const targetEl = spanRef.current;
      if (!targetEl) return;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const current = startVal + (value - startVal) * eased;
      targetEl.textContent = format(isFloat ? Number(current.toFixed(1)) : Math.round(current));
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    }

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, suffix, durationMs]);

  return (
    <span ref={spanRef} className={`tabular-nums ${className}`}>
      {value}
      {suffix}
    </span>
  );
}
