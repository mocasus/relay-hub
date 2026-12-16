import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_MONO, RelayHubMark, StudioBackdrop } from '../theme';

const SOURCES = [
  { id: 'x', title: '@berita_tech', sub: 'X / Twitter · Cookie Sync', tag: 'LIVE', accent: '#FAFAFA', y: 295 },
  { id: 'tt', title: '@clip_harian', sub: 'TikTok · Video HD Auto-WM', tag: 'MP4', accent: '#F472B6', y: 540 },
  { id: 'rss', title: 'Changelog Feed', sub: 'RSS / Atom · Instant Poll', tag: 'XML', accent: COLORS.warn, y: 785 },
];

const DESTS = [
  { id: 'wa', title: 'Saluran WhatsApp', sub: 'Baileys / WAHA Multi-Pool', accent: COLORS.live, baseCount: 142, y: 295 },
  { id: 'tg', title: 'Channel Telegram', sub: 'Bot API · Album & Video', accent: COLORS.blue, baseCount: 98, y: 540 },
  { id: 'dc', title: 'Server Discord', sub: 'Webhook Embed + Media', accent: COLORS.violet, baseCount: 64, y: 785 },
];

function cubicPoint(
  t: number,
  x0: number,
  y0: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  x3: number,
  y3: number
) {
  const mt = 1 - t;
  const x =
    mt * mt * mt * x0 +
    3 * mt * mt * t * cx1 +
    3 * mt * t * t * cx2 +
    t * t * t * x3;
  const y =
    mt * mt * mt * y0 +
    3 * mt * mt * t * cy1 +
    3 * mt * t * t * cy2 +
    t * t * t * y3;
  return { x, y };
}

export const PipelineScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerP = spring({ frame, fps, config: { damping: 200 } });
  const hubP = spring({ frame: frame - 10, fps, config: { damping: 18, stiffness: 140 } });

  // Packet waves: travel from sources (x=490) to hub (x=860), then hub (x=1060) to dests (x=1430)
  const inProgress = (idx: number) =>
    interpolate(frame, [20 + idx * 10, 56 + idx * 10], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });

  const outProgress = (idx: number) =>
    interpolate(frame, [58 + idx * 8, 94 + idx * 8], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });

  const hubPulse = interpolate(frame, [52, 66, 86], [0, 1, 0.25], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <StudioBackdrop accentX={50} accentY={52}>
      {/* Top Section Header */}
      <div
        style={{
          position: 'absolute',
          top: 58,
          left: 88,
          right: 88,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          opacity: headerP,
          transform: `translateY(${interpolate(headerP, [0, 1], [-18, 0])}px)`,
        }}
      >
        <div>
          <div
            style={{
              fontFamily: FONT_MONO,
              fontSize: 16,
              color: COLORS.live,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
            }}
          >
            01 · MULTI-PLATFORM ROUTING ENGINE
          </div>
          <div
            style={{
              fontSize: 48,
              fontWeight: 700,
              letterSpacing: '-0.035em',
              marginTop: 6,
            }}
          >
            Sekali Ambil, Terbit ke Semua Saluran.
          </div>
        </div>

        <div
          style={{
            padding: '10px 18px',
            borderRadius: 9999,
            border: `1px solid ${COLORS.liveBorder}`,
            backgroundColor: COLORS.liveSoft,
            fontFamily: FONT_MONO,
            fontSize: 17,
            color: COLORS.live,
          }}
        >
          Autopilot · Dedup · Anti-Spam
        </div>
      </div>

      {/* SVG Routing Cables & Animated Signal Packets */}
      <svg
        width={1920}
        height={1080}
        viewBox="0 0 1920 1080"
        style={{ position: 'absolute', inset: 0 }}
      >
        <defs>
          <linearGradient id="cable-in" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(255,255,255,0.12)" />
            <stop offset="100%" stopColor="rgba(52,211,153,0.45)" />
          </linearGradient>
          <linearGradient id="cable-out" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(52,211,153,0.45)" />
            <stop offset="100%" stopColor="rgba(96,165,250,0.45)" />
          </linearGradient>
          <filter id="glow">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {SOURCES.map((src, idx) => {
          const d = `M 510 ${src.y} C 680 ${src.y}, 700 540, 845 540`;
          const t = inProgress(idx);
          const pt = cubicPoint(t, 510, src.y, 680, src.y, 700, 540, 845, 540);
          const active = t > 0 && t < 1;
          return (
            <g key={src.id}>
              <path d={d} fill="none" stroke="url(#cable-in)" strokeWidth="3" strokeDasharray="6 6" />
              {active && (
                <circle cx={pt.x} cy={pt.y} r="9" fill={COLORS.live} filter="url(#glow)" />
              )}
            </g>
          );
        })}

        {DESTS.map((dst, idx) => {
          const d = `M 1075 540 C 1220 540, 1240 ${dst.y}, 1410 ${dst.y}`;
          const t = outProgress(idx);
          const pt = cubicPoint(t, 1075, 540, 1220, 540, 1240, dst.y, 1410, dst.y);
          const active = t > 0 && t < 1;
          return (
            <g key={dst.id}>
              <path d={d} fill="none" stroke="url(#cable-out)" strokeWidth="3" />
              {active && (
                <circle cx={pt.x} cy={pt.y} r="9" fill={dst.accent} filter="url(#glow)" />
              )}
            </g>
          );
        })}
      </svg>

      {/* Left Column: Sources */}
      {SOURCES.map((src, idx) => {
        const cardP = spring({ frame: frame - 8 - idx * 6, fps, config: { damping: 20 } });
        return (
          <div
            key={src.id}
            style={{
              position: 'absolute',
              left: 90,
              top: src.y - 68,
              width: 420,
              height: 136,
              borderRadius: 20,
              border: `1px solid ${COLORS.borderStrong}`,
              background:
                'linear-gradient(180deg, rgba(26,26,32,0.95) 0%, rgba(17,17,21,0.95) 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.09), 0 18px 40px -16px rgba(0,0,0,0.75)',
              padding: '24px 26px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              opacity: cardP,
              transform: `translateX(${interpolate(cardP, [0, 1], [-45, 0])}px)`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 24, fontWeight: 700, color: COLORS.fgPrimary }}>
                {src.title}
              </span>
              <span
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 13,
                  fontWeight: 600,
                  color: src.accent,
                  padding: '4px 10px',
                  borderRadius: 9999,
                  border: `1px solid ${COLORS.borderStrong}`,
                  backgroundColor: 'rgba(255,255,255,0.05)',
                }}
              >
                {src.tag}
              </span>
            </div>
            <div style={{ fontSize: 18, color: COLORS.fgSecondary }}>{src.sub}</div>
          </div>
        );
      })}

      {/* Center: RelayHub Engine Core */}
      <div
        style={{
          position: 'absolute',
          left: 845,
          top: 405,
          width: 230,
          height: 270,
          borderRadius: 28,
          border: `1.5px solid ${COLORS.liveBorder}`,
          background:
            'radial-gradient(90% 60% at 50% 0%, rgba(52,211,153,0.18), transparent 75%), linear-gradient(180deg, #171B1A 0%, #101115 100%)',
          boxShadow: `inset 0 1px 0 rgba(255,255,255,0.22), 0 0 ${28 + hubPulse * 48}px rgba(52,211,153,${0.18 + hubPulse * 0.28})`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          transform: `scale(${hubP * (1 + hubPulse * 0.035)})`,
          opacity: hubP,
        }}
      >
        <RelayHubMark size={74} />
        <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>RelayHub</div>
        <div
          style={{
            fontFamily: FONT_MONO,
            fontSize: 13,
            color: COLORS.live,
            padding: '5px 12px',
            borderRadius: 9999,
            backgroundColor: COLORS.liveSoft,
            border: `1px solid ${COLORS.liveBorder}`,
          }}
        >
          ENGINE ACTIVE
        </div>
        <div style={{ fontSize: 14, color: COLORS.fgSecondary, textAlign: 'center', padding: '0 14px' }}>
          Filter · Template · Watermark
        </div>
      </div>

      {/* Right Column: Destinations with live delivery arrival pulse */}
      {DESTS.map((dst, idx) => {
        const cardP = spring({ frame: frame - 12 - idx * 6, fps, config: { damping: 20 } });
        const arrived = outProgress(idx) >= 0.96;
        const arriveFlash = spring({
          frame: frame - (93 + idx * 8),
          fps,
          config: { damping: 16, stiffness: 180 },
        });
        const count = arrived ? dst.baseCount + 1 : dst.baseCount;

        return (
          <div
            key={dst.id}
            style={{
              position: 'absolute',
              left: 1410,
              top: dst.y - 68,
              width: 420,
              height: 136,
              borderRadius: 20,
              border: `1px solid ${arrived ? dst.accent : COLORS.borderStrong}`,
              background:
                'linear-gradient(180deg, rgba(26,26,32,0.95) 0%, rgba(17,17,21,0.95) 100%)',
              boxShadow: arrived
                ? `inset 0 1px 0 rgba(255,255,255,0.16), 0 0 36px ${dst.accent}35`
                : 'inset 0 1px 0 rgba(255,255,255,0.08), 0 18px 40px -16px rgba(0,0,0,0.75)',
              padding: '24px 26px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              opacity: cardP,
              transform: `translateX(${interpolate(cardP, [0, 1], [45, 0])}px) scale(${1 + (arrived ? (1 - arriveFlash) * 0.04 : 0)})`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 24, fontWeight: 700, color: COLORS.fgPrimary }}>
                {dst.title}
              </span>
              <span
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 16,
                  fontWeight: 700,
                  color: arrived ? dst.accent : COLORS.fgSecondary,
                }}
              >
                {count} terkirim
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 18, color: COLORS.fgSecondary }}>{dst.sub}</span>
              {arrived && (
                <span
                  style={{
                    fontFamily: FONT_MONO,
                    fontSize: 13,
                    fontWeight: 600,
                    color: dst.accent,
                    opacity: arriveFlash,
                  }}
                >
                  ✓ TERBIT
                </span>
              )}
            </div>
          </div>
        );
      })}
    </StudioBackdrop>
  );
};
