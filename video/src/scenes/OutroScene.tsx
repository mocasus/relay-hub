import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_MONO, RelayHubMark, StudioBackdrop } from '../theme';

const COMMAND = 'npx relayhub launch';

export const OutroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoP = spring({ frame, fps, config: { damping: 18, stiffness: 150 } });
  const titleP = spring({ frame: frame - 8, fps, config: { damping: 200 } });
  const termP = spring({ frame: frame - 18, fps, config: { damping: 20 } });
  const footerP = spring({ frame: frame - 48, fps, config: { damping: 200 } });

  const typedChars = Math.floor(
    interpolate(frame, [24, 58], [0, COMMAND.length], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    })
  );
  const cursorVisible = Math.floor(frame / 10) % 2 === 0;

  return (
    <StudioBackdrop accentX={50} accentY={45}>
      <AbsoluteFill
        style={{
          alignItems: 'center',
          justifyContent: 'center',
          padding: 80,
          gap: 30,
        }}
      >
        <div
          style={{
            transform: `scale(${logoP})`,
            filter: 'drop-shadow(0 16px 36px rgba(52, 211, 153, 0.3))',
          }}
        >
          <RelayHubMark size={86} />
        </div>

        <div
          style={{
            fontSize: 82,
            fontWeight: 700,
            letterSpacing: '-0.04em',
            textAlign: 'center',
            lineHeight: 1.08,
            opacity: titleP,
            transform: `translateY(${interpolate(titleP, [0, 1], [24, 0])}px)`,
          }}
        >
          Satu Hub. <span style={{ color: COLORS.live }}>Semua Saluran.</span>
        </div>

        {/* Terminal Command Box */}
        <div
          style={{
            marginTop: 10,
            width: 780,
            borderRadius: 20,
            border: `1px solid ${COLORS.liveBorder}`,
            background:
              'linear-gradient(180deg, rgba(24,28,27,0.95) 0%, rgba(12,13,16,0.98) 100%)',
            boxShadow:
              'inset 0 1px 0 rgba(255,255,255,0.16), 0 24px 60px -16px rgba(0,0,0,0.85), 0 0 40px rgba(52,211,153,0.16)',
            padding: '24px 32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            opacity: termP,
            transform: `translateY(${interpolate(termP, [0, 1], [20, 0])}px) scale(${interpolate(termP, [0, 1], [0.96, 1])})`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontFamily: FONT_MONO, fontSize: 30 }}>
            <span style={{ color: COLORS.live, fontWeight: 700 }}>$</span>
            <span style={{ color: COLORS.fgPrimary }}>{COMMAND.slice(0, typedChars)}</span>
            <span
              style={{
                display: 'inline-block',
                width: 14,
                height: 32,
                backgroundColor: COLORS.live,
                opacity: cursorVisible ? 1 : 0,
              }}
            />
          </div>

          <span
            style={{
              fontFamily: FONT_MONO,
              fontSize: 15,
              color: COLORS.live,
              padding: '6px 14px',
              borderRadius: 9999,
              backgroundColor: COLORS.liveSoft,
            }}
          >
            CLI + Web GUI
          </span>
        </div>

        {/* Footer metadata */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 20,
            marginTop: 14,
            fontFamily: FONT_MONO,
            fontSize: 20,
            color: COLORS.fgSecondary,
            opacity: footerP,
            transform: `translateY(${interpolate(footerP, [0, 1], [14, 0])}px)`,
          }}
        >
          <span style={{ color: COLORS.fgPrimary }}>github.com/mocasus/relay-hub</span>
          <span>·</span>
          <span>MIT Open Source</span>
          <span>·</span>
          <span style={{ color: COLORS.live }}>100% Self-Hosted</span>
        </div>
      </AbsoluteFill>
    </StudioBackdrop>
  );
};
