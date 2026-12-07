import { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  suffix?: string;
  durationMs?: number;
  className?: string;
}

export function AnimatedNumber({
  value,
  suffix = '',
  durationMs = 460,
  className = '',
}: AnimatedNumberProps) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const startVal = prevRef.current;
    prevRef.current = value;
    if (startVal === value) {
      setDisplay(value);
      return;
    }

    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setDisplay(value);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const isFloat = !Number.isInteger(value);

    function step(now: number) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Expo ease-out curve for crisp hardware-instrument settling
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const current = startVal + (value - startVal) * eased;
      setDisplay(isFloat ? Number(current.toFixed(1)) : Math.round(current));
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    }

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return (
    <span className={`tabular-nums ${className}`}>
      {display}
      {suffix}
    </span>
  );
}
