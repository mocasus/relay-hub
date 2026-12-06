import { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';

interface RefreshButtonProps {
  onClick: () => void | Promise<unknown>;
  loading?: boolean;
  label?: string;
  doneLabel?: string;
  className?: string;
  iconOnly?: boolean;
  ariaLabel?: string;
}

export function RefreshButton({
  onClick,
  loading = false,
  label = 'Segarkan',
  doneLabel = 'Segar',
  className = 'btn-secondary',
  iconOnly = false,
  ariaLabel,
}: RefreshButtonProps) {
  const [spinning, setSpinning] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const spinTimerRef = useRef<number | null>(null);
  const doneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  async function handlePress() {
    if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
    if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    setConfirmed(false);
    setSpinning(true);

    const start = Date.now();
    try {
      await onClick();
    } finally {
      const elapsed = Date.now() - start;
      const waitMs = Math.max(0, 520 - elapsed);
      spinTimerRef.current = window.setTimeout(() => {
        setSpinning(false);
        setConfirmed(true);
        doneTimerRef.current = window.setTimeout(() => {
          setConfirmed(false);
        }, 1050);
      }, waitMs);
    }
  }

  const isBusy = spinning || loading;

  return (
    <button
      type="button"
      onClick={() => void handlePress()}
      disabled={isBusy}
      aria-label={ariaLabel || label}
      title={ariaLabel || label}
      className={className}
    >
      {confirmed && !isBusy ? (
        <Check className="animate-pop-in h-3.5 w-3.5 text-[var(--signal-live)]" />
      ) : (
        <RefreshCw
          className={`h-3.5 w-3.5 transition-transform duration-300 ${isBusy ? 'spin-refresh' : ''}`}
        />
      )}
      {!iconOnly && <span>{confirmed && !isBusy ? doneLabel : label}</span>}
    </button>
  );
}
