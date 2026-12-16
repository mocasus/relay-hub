import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_MONO, RelayHubMark, StudioBackdrop } from '../theme';

const TITLE_CHARS = Array.from('RelayHub');

const PLATFORMS = [
  { label: 'X / Twitter', color: '#FAFAFA' },
  { label: 'TikTok', color: '#FAFAFA' },
  { label: 'RSS', color: '#FBBF24' },
  { label: '→', color: COLORS.live, isArrow: true },
  { label: 'WhatsApp Channel', color: COLORS.live },
  { label: 'Telegram', color: COLORS.blue },
  { label: 'Discord', color: COLORS.violet },
];

export const HeroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoScale = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 140 },
  });

  const ring1 = interpolate(frame, [4, 72], [0.6, 2.5], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ring1Opacity = interpolate(frame, [4, 24, 72], [0, 0.45, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const ring2 = interpolate(frame, [20, 92], [0.6, 2.9], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ring2Opacity = interpolate(frame, [20, 42, 92], [0, 0.32, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const badgeProgress = spring({
    frame: frame - 18,
    fps,
    config: { damping: 200 },
  });

  const subtitleProgress = spring({
    frame: frame - 28,
    fps,
    config: { damping: 200 },
  });

  return (
    <StudioBackdrop accentX={50} accentY={38}>
      <AbsoluteFill
        style={{
          alignItems: 'center',
          justifyContent: 'center',
          padding: 80,
        }}
      >
        {/* Expanding radar / liquid rings */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 28,
          }}
        >
          <div style={{ position: 'relative', width: 120, height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div
              style={{
                position: 'absolute',
                width: 120,
                height: 120,
                borderRadius: '9999px',
                border: `1.5px solid ${COLORS.live}`,
                transform: `scale(${ring1})`,
                opacity: ring1Opacity,
              }}
            />
            <div
              style={{
                position: 'absolute',
                width: 120,
                height: 120,
                borderRadius: '9999px',
                border: `1px solid ${COLORS.blue}`,
                transform: `scale(${ring2})`,
                opacity: ring2Opacity,
              }}
            />
            <div
              style={{
                transform: `scale(${logoScale})`,
                filter: 'drop-shadow(0 18px 40px rgba(52, 211, 153, 0.28))',
              }}
            >
              <RelayHubMark size={108} />
            </div>
          </div>

          {/* Version pill */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 18px',
              borderRadius: 9999,
              border: `1px solid ${COLORS.liveBorder}`,
              backgroundColor: COLORS.liveSoft,
              fontFamily: FONT_MONO,
              fontSize: 18,
              color: COLORS.live,
              letterSpacing: '0.04em',
              opacity: badgeProgress,
              transform: `translateY(${interpolate(badgeProgress, [0, 1], [14, 0])}px)`,
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: 9999,
                backgroundColor: COLORS.live,
                boxShadow: `0 0 12px ${COLORS.live}`,
              }}
            />
            RELAYHUB v2.2 · SELF-HOSTED ENGINE
          </div>

          {/* Kinetic letter-by-letter brand title */}
          <div
            style={{
              display: 'flex',
              fontSize: 122,
              fontWeight: 700,
              letterSpacing: '-0.045em',
              lineHeight: 1.02,
            }}
          >
            {TITLE_CHARS.map((ch, idx) => {
              const p = spring({
                frame: frame - 10 - idx * 2,
                fps,
                config: { damping: 18, stiffness: 170 },
              });
              const blurPx = interpolate(p, [0, 1], [10, 0], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              });
              return (
                <span
                  key={`${idx}-${ch}`}
                  style={{
                    display: 'inline-block',
                    opacity: p,
                    transform: `translateY(${interpolate(p, [0, 1], [36, 0])}px)`,
                    filter: `blur(${blurPx}px)`,
                    color: idx >= 5 ? COLORS.live : COLORS.fgPrimary,
                  }}
                >
                  {ch}
                </span>
              );
            })}
          </div>

          {/* Crisp subtitle */}
          <p
            style={{
              margin: 0,
              fontSize: 34,
              fontWeight: 400,
              color: COLORS.fgSecondary,
              letterSpacing: '-0.02em',
              textAlign: 'center',
              maxWidth: 980,
              opacity: subtitleProgress,
              transform: `translateY(${interpolate(subtitleProgress, [0, 1], [18, 0])}px)`,
            }}
          >
            Auto-post lintas platform dari X, TikTok &amp; RSS langsung ke WhatsApp Channel, Telegram, dan Discord.
          </p>

          {/* Staggered platform chips */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              marginTop: 12,
              flexWrap: 'wrap',
            }}
          >
            {PLATFORMS.map((item, idx) => {
              const chipP = spring({
                frame: frame - 42 - idx * 4,
                fps,
                config: { damping: 20, stiffness: 190 },
              });
              if (item.isArrow) {
                return (
                  <span
                    key="arrow"
                    style={{
                      fontSize: 28,
                      fontWeight: 700,
                      color: COLORS.live,
                      margin: '0 6px',
                      opacity: chipP,
                      transform: `scale(${chipP})`,
                    }}
                  >
                    →
                  </span>
                );
              }
              return (
                <div
                  key={item.label}
                  style={{
                    padding: '10px 20px',
                    borderRadius: 12,
                    border: `1px solid ${COLORS.borderStrong}`,
                    background:
                      'linear-gradient(180deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0.02) 100%)',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)',
                    fontSize: 20,
                    fontWeight: 600,
                    color: item.color,
                    opacity: chipP,
                    transform: `translateY(${interpolate(chipP, [0, 1], [18, 0])}px) scale(${interpolate(chipP, [0, 1], [0.92, 1])})`,
                  }}
                >
                  {item.label}
                </div>
              );
            })}
          </div>
        </div>
      </AbsoluteFill>
    </StudioBackdrop>
  );
};
