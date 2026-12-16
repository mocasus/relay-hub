import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';

export const COLORS = {
  canvas: '#08080A',
  rail: '#0C0C0F',
  surface: '#111115',
  elevated: '#1A1A20',
  borderHairline: 'rgba(255, 255, 255, 0.09)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  fgPrimary: '#FAFAFA',
  fgSecondary: '#A1A1AA',
  fgMuted: '#71717A',
  live: '#34D399',
  liveSoft: 'rgba(52, 211, 153, 0.14)',
  liveBorder: 'rgba(52, 211, 153, 0.36)',
  warn: '#FBBF24',
  warnSoft: 'rgba(251, 191, 36, 0.14)',
  blue: '#60A5FA',
  blueSoft: 'rgba(96, 165, 250, 0.14)',
  violet: '#C084FC',
  violetSoft: 'rgba(192, 132, 252, 0.14)',
};

export const FONT_SANS =
  '"Geist", "Inter", "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
export const FONT_MONO =
  '"Geist Mono", "JetBrains Mono", "Cascadia Code", ui-monospace, SFMono-Regular, monospace';

export const StudioBackdrop: React.FC<{
  accentX?: number;
  accentY?: number;
  accentColor?: string;
  children?: React.ReactNode;
}> = ({ accentX = 50, accentY = 22, accentColor = COLORS.live, children }) => {
  const frame = useCurrentFrame();
  const driftX = interpolate(frame, [0, 150], [-3, 3], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const driftY = interpolate(frame, [0, 150], [-2, 2], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.canvas,
        fontFamily: FONT_SANS,
        color: COLORS.fgPrimary,
        overflow: 'hidden',
      }}
    >
      {/* Subtle architectural grid */}
      <AbsoluteFill
        style={{
          backgroundImage: `
            linear-gradient(to right, rgba(255,255,255,0.032) 1px, transparent 1px),
            linear-gradient(to bottom, rgba(255,255,255,0.032) 1px, transparent 1px)
          `,
          backgroundSize: '64px 64px',
          maskImage:
            'radial-gradient(ellipse 80% 75% at 50% 50%, rgba(0,0,0,0.95) 20%, transparent 100%)',
        }}
      />

      {/* Soft caustic ambient light */}
      <AbsoluteFill
        style={{
          background: `
            radial-gradient(62% 52% at ${accentX + driftX}% ${accentY + driftY}%, ${accentColor}1f 0%, transparent 70%),
            radial-gradient(45% 40% at ${100 - accentX}% ${88 - driftY}%, rgba(96, 165, 250, 0.08) 0%, transparent 72%)
          `,
        }}
      />

      {children}
    </AbsoluteFill>
  );
};

export const RelayHubMark: React.FC<{ size?: number }> = ({ size = 64 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
    <rect
      x="2"
      y="2"
      width="60"
      height="60"
      rx="16"
      fill="url(#rh-bg)"
      stroke="rgba(52, 211, 153, 0.42)"
      strokeWidth="2"
    />
    <path
      d="M19 32H30M30 32L44 21M30 32L44 43"
      stroke="#FAFAFA"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="18" cy="32" r="4.5" fill="#FAFAFA" />
    <circle cx="45" cy="21" r="4.5" fill="#34D399" />
    <circle cx="45" cy="43" r="4.5" fill="#60A5FA" />
    <defs>
      <linearGradient id="rh-bg" x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
        <stop stopColor="#1D2422" />
        <stop offset="1" stopColor="#0E0F12" />
      </linearGradient>
    </defs>
  </svg>
);
