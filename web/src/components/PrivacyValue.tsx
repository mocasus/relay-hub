import { useEffect, useState } from 'react';

interface PrivacyValueProps {
  value: string;
  hidden: boolean;
  className?: string;
  label?: string;
  interactive?: boolean;
}

export function PrivacyValue({
  value,
  hidden,
  className = '',
  label = 'info sensitif',
  interactive = true,
}: PrivacyValueProps) {
  const [peeked, setPeeked] = useState(false);

  useEffect(() => {
    setPeeked(false);
  }, [hidden]);

  const isMasked = hidden && !peeked;

  if (!interactive) {
    return (
      <span
        className={`privacy-spoiler ${isMasked ? 'is-masked' : ''} ${className}`}
        aria-label={isMasked ? `${label} disembunyikan` : value}
      >
        <span className="privacy-spoiler-text">{value}</span>
        {isMasked && <span className="privacy-spoiler-veil" aria-hidden="true" />}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        if (!hidden) return;
        e.stopPropagation();
        setPeeked((v) => !v);
      }}
      title={hidden ? (peeked ? 'Klik untuk sembunyikan lagi' : 'Klik untuk intip sementara') : undefined}
      aria-label={isMasked ? `Tampilkan ${label}` : `Sembunyikan ${label}`}
      className={`privacy-spoiler ${isMasked ? 'is-masked' : ''} ${hidden ? 'cursor-pointer' : 'cursor-default'} ${className}`}
    >
      <span className="privacy-spoiler-text">{value}</span>
      {isMasked && <span className="privacy-spoiler-veil" aria-hidden="true" />}
    </button>
  );
}
