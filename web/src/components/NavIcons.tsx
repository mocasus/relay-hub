import type { TabKey } from '../App';

interface NavIconProps {
  name: TabKey;
  active?: boolean;
  size?: number;
  className?: string;
}

/**
 * Bespoke dual-tone layered vector icons crafted on a 20x20 grid.
 * Each icon pairs a translucent inner fill plane with crisp rounded strokes.
 */
export function NavIcon({ name, active = false, size = 18, className = '' }: NavIconProps) {
  const fillOpacity = active ? 0.24 : 0.08;
  const strokeWidth = active ? 1.85 : 1.55;

  switch (name) {
    case 'overview':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <rect
            x="2.75"
            y="2.75"
            width="6.25"
            height="7.5"
            rx="2"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <rect
            x="11"
            y="2.75"
            width="6.25"
            height="4.75"
            rx="2"
            fill="currentColor"
            fillOpacity={active ? 0.32 : 0.1}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <rect
            x="11"
            y="9.75"
            width="6.25"
            height="7.5"
            rx="2"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <rect
            x="2.75"
            y="12.5"
            width="6.25"
            height="4.75"
            rx="2"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
        </svg>
      );

    case 'compose':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M4.25 15.75H15.75"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            opacity={0.55}
          />
          <path
            d="M12.9 3.65a1.85 1.85 0 0 1 2.62 2.62L8.1 13.7l-3.6.95.95-3.6 7.45-7.4Z"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          <path
            d="M11.35 5.2 13.97 7.82"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      );

    case 'sources':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <circle
            cx="10"
            cy="10"
            r="2.4"
            fill="currentColor"
            fillOpacity={active ? 0.45 : 0.2}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <path
            d="M6.4 13.6a5.1 5.1 0 0 1 0-7.2M13.6 6.4a5.1 5.1 0 0 1 0 7.2"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <path
            d="M3.9 16.1a8.6 8.6 0 0 1 0-12.2M16.1 3.9a8.6 8.6 0 0 1 0 12.2"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            opacity={active ? 0.9 : 0.55}
          />
        </svg>
      );

    case 'destinations':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M16.8 3.6 9.1 11.3M16.8 3.6 12.1 16.7c-.2.55-.96.58-1.2.05L9.1 11.3 3.65 9.5c-.53-.24-.5-1 .05-1.2L16.8 3.6Z"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'routes':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <circle
            cx="5"
            cy="5"
            r="2.25"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <circle
            cx="5"
            cy="15"
            r="2.25"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <circle
            cx="15"
            cy="10"
            r="2.25"
            fill="currentColor"
            fillOpacity={active ? 0.36 : 0.14}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <path
            d="M7.25 5h1.5A3.25 3.25 0 0 1 12 8.25v0A1.75 1.75 0 0 0 13.75 10M7.25 15h1.5A3.25 3.25 0 0 0 12 11.75v0A1.75 1.75 0 0 1 13.75 10"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      );

    case 'queue':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <rect
            x="3"
            y="3.5"
            width="14"
            height="4.25"
            rx="1.75"
            fill="currentColor"
            fillOpacity={active ? 0.28 : 0.1}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <rect
            x="3"
            y="10.25"
            width="14"
            height="6.25"
            rx="1.75"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <path
            d="M6.25 13.4h4.5"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <circle cx="13.75" cy="13.4" r="1" fill="currentColor" />
        </svg>
      );

    case 'analytics':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <rect
            x="3"
            y="10.5"
            width="3.4"
            height="6.25"
            rx="1.2"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <rect
            x="8.3"
            y="7"
            width="3.4"
            height="9.75"
            rx="1.2"
            fill="currentColor"
            fillOpacity={active ? 0.28 : 0.1}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <rect
            x="13.6"
            y="3.5"
            width="3.4"
            height="13.25"
            rx="1.2"
            fill="currentColor"
            fillOpacity={active ? 0.36 : 0.14}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
        </svg>
      );

    case 'lookup':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M10 2.6 16 5.1v4.4c0 3.7-2.55 6.75-6 7.9-3.45-1.15-6-4.2-6-7.9V5.1L10 2.6Z"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          <circle
            cx="9.6"
            cy="9.2"
            r="2.15"
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <path
            d="M11.35 10.95 12.9 12.5"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      );

    case 'inbox':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M3.25 6.25A2.75 2.75 0 0 1 6 3.5h8a2.75 2.75 0 0 1 2.75 2.75v5.5A2.75 2.75 0 0 1 14 14.5H8.6L5.1 17v-2.5H6a2.75 2.75 0 0 1-2.75-2.75v-5.5Z"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          <path
            d="M6.75 7.75h6.5M6.75 10.5h4.25"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      );

    case 'settings':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M3.5 6h3.25M11.25 6h5.25M3.5 14h7.25M15.25 14h1.25"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <circle
            cx="9"
            cy="6"
            r="2.25"
            fill="currentColor"
            fillOpacity={active ? 0.34 : 0.14}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <circle
            cx="13"
            cy="14"
            r="2.25"
            fill="currentColor"
            fillOpacity={active ? 0.34 : 0.14}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
        </svg>
      );
  }
}
