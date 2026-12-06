interface RelayHubLogoProps {
  size?: number;
  withWordmark?: boolean;
}

export function RelayHubLogo({ size = 24, withWordmark = true }: RelayHubLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 256 256"
        width={size}
        height={size}
        className="shrink-0"
        aria-hidden="true"
      >
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M 39 40 H 143 A 56 56 0 0 1 143 152 H 77 V 216 H 39 Z M 77 76 V 116 H 143 A 20 20 0 0 0 143 76 Z"
        />
        <path
          fill="var(--signal-live)"
          d="M 115 164 H 165 L 217 216 H 167 Z"
        />
      </svg>
      {withWordmark && (
        <span className="text-[15px] font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
          RelayHub
        </span>
      )}
    </span>
  );
}
