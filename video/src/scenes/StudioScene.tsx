import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_MONO, StudioBackdrop } from '../theme';

const VAR_CHIPS = ['{{channel}}', '{{author}}', '{{source}}', '{{date}}'];

export const StudioScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerP = spring({ frame, fps, config: { damping: 200 } });
  const leftP = spring({ frame: frame - 8, fps, config: { damping: 22 } });
  const rightP = spring({ frame: frame - 16, fps, config: { damping: 22 } });

  // Watermark pill drags from center-left to bottom-right and snaps cleanly
  const dragP = spring({
    frame: frame - 24,
    fps,
    config: { damping: 18, stiffness: 110 },
  });
  const wmX = interpolate(dragP, [0, 1], [34, 72]);
  const wmY = interpolate(dragP, [0, 1], [36, 82]);
  const showSnapGuides = frame >= 36 && frame <= 62;

  // Before / After split curtain sweeps across frame 66 -> 112
  const splitPercent = interpolate(frame, [66, 98, 122], [18, 86, 62], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const showSplit = frame >= 62;

  // Video playhead progress
  const playhead = interpolate(frame, [0, 135], [12, 88], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <StudioBackdrop accentX={28} accentY={28} accentColor={COLORS.blue}>
      {/* Header */}
      <div
        style={{
          position: 'absolute',
          top: 56,
          left: 88,
          right: 88,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          opacity: headerP,
          transform: `translateY(${interpolate(headerP, [0, 1], [-16, 0])}px)`,
        }}
      >
        <div>
          <div
            style={{
              fontFamily: FONT_MONO,
              fontSize: 16,
              color: COLORS.blue,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
            }}
          >
            02 · COMPOSE &amp; AUTO-WATERMARK STUDIO
          </div>
          <div
            style={{
              fontSize: 48,
              fontWeight: 700,
              letterSpacing: '-0.035em',
              marginTop: 6,
            }}
          >
            Watermark Foto &amp; Video Otomatis via FFmpeg.
          </div>
        </div>

        <div
          style={{
            padding: '10px 18px',
            borderRadius: 9999,
            border: `1px solid ${COLORS.liveBorder}`,
            backgroundColor: COLORS.liveSoft,
            fontFamily: FONT_MONO,
            fontSize: 16,
            color: COLORS.live,
          }}
        >
          ✓ Image Sharp + FFmpeg Video
        </div>
      </div>

      {/* Main Split Workspace: 7/5 layout */}
      <div
        style={{
          position: 'absolute',
          top: 196,
          left: 88,
          right: 88,
          bottom: 64,
          display: 'flex',
          flexDirection: 'row',
          gap: 32,
        }}
      >
        {/* Left: Watermark Studio Canvas */}
        <div
          style={{
            flex: 7,
            borderRadius: 24,
            border: `1px solid ${COLORS.borderStrong}`,
            backgroundColor: COLORS.surface,
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 28px 60px -20px rgba(0,0,0,0.8)',
            padding: 28,
            display: 'flex',
            flexDirection: 'column',
            gap: 22,
            opacity: leftP,
            transform: `translateY(${interpolate(leftP, [0, 1], [30, 0])}px)`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span
                style={{
                  width: 11,
                  height: 11,
                  borderRadius: 9999,
                  backgroundColor: COLORS.live,
                  boxShadow: `0 0 10px ${COLORS.live}`,
                }}
              />
              <span style={{ fontSize: 22, fontWeight: 600 }}>Watermark Studio · 16:9 Video</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {['16:9', '1:1', '9:16'].map((ratio, i) => (
                <span
                  key={ratio}
                  style={{
                    fontFamily: FONT_MONO,
                    fontSize: 14,
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: `1px solid ${i === 0 ? COLORS.liveBorder : COLORS.borderHairline}`,
                    backgroundColor: i === 0 ? COLORS.liveSoft : COLORS.elevated,
                    color: i === 0 ? COLORS.live : COLORS.fgSecondary,
                  }}
                >
                  {ratio}
                </span>
              ))}
            </div>
          </div>

          {/* 16:9 Simulated Video Canvas */}
          <div
            style={{
              position: 'relative',
              flex: 1,
              borderRadius: 18,
              overflow: 'hidden',
              border: `1px solid ${COLORS.borderStrong}`,
              background:
                'radial-gradient(80% 70% at 30% 30%, #1E293B 0%, #0F172A 52%, #090A0F 100%)',
            }}
          >
            {/* Subtle animated motion wave inside video frame */}
            <svg
              width="100%"
              height="100%"
              viewBox="0 0 1000 560"
              preserveAspectRatio="none"
              style={{ position: 'absolute', inset: 0, opacity: 0.55 }}
            >
              <path
                d={`M 0 360 Q 250 ${280 + Math.sin(frame / 10) * 35} 500 340 T 1000 ${300 + Math.cos(frame / 12) * 30} L 1000 560 L 0 560 Z`}
                fill="rgba(52, 211, 153, 0.16)"
              />
              <path
                d={`M 0 420 Q 300 ${360 + Math.cos(frame / 9) * 28} 600 410 T 1000 ${380 + Math.sin(frame / 11) * 25} L 1000 560 L 0 560 Z`}
                fill="rgba(96, 165, 250, 0.18)"
              />
            </svg>

            {/* Video badge */}
            <div
              style={{
                position: 'absolute',
                top: 20,
                left: 20,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 14px',
                borderRadius: 9999,
                backgroundColor: 'rgba(8,8,10,0.65)',
                border: `1px solid ${COLORS.borderStrong}`,
                fontFamily: FONT_MONO,
                fontSize: 14,
                color: COLORS.fgPrimary,
              }}
            >
              ● MP4 1080p · 00:0{Math.min(9, Math.floor(frame / 15))}
            </div>

            {/* Magnetic Snap Guides */}
            {showSnapGuides && (
              <>
                <div
                  style={{
                    position: 'absolute',
                    left: `${wmX}%`,
                    top: 0,
                    bottom: 0,
                    width: 1.5,
                    backgroundColor: 'rgba(52, 211, 153, 0.55)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: `${wmY}%`,
                    left: 0,
                    right: 0,
                    height: 1.5,
                    backgroundColor: 'rgba(52, 211, 153, 0.55)',
                  }}
                />
              </>
            )}

            {/* Draggable Watermark Pill */}
            <div
              style={{
                position: 'absolute',
                left: `${wmX}%`,
                top: `${wmY}%`,
                transform: 'translate(-50%, -50%)',
                padding: '10px 20px',
                borderRadius: 9999,
                backgroundColor: 'rgba(8, 8, 10, 0.78)',
                border: `1.5px solid ${COLORS.liveBorder}`,
                boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 9999,
                  backgroundColor: COLORS.live,
                }}
              />
              <span style={{ fontSize: 19, fontWeight: 700, color: '#FFFFFF' }}>
                @SaluranTech · 15 Des
              </span>
            </div>

            {/* Before / After Compare Curtain */}
            {showSplit && (
              <>
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${splitPercent}%`,
                    width: 2.5,
                    backgroundColor: '#FFFFFF',
                    boxShadow: '0 0 18px rgba(255,255,255,0.65)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: 20,
                    left: `calc(${splitPercent}% - 92px)`,
                    padding: '4px 10px',
                    borderRadius: 6,
                    backgroundColor: 'rgba(8,8,10,0.75)',
                    fontFamily: FONT_MONO,
                    fontSize: 12,
                    color: COLORS.fgSecondary,
                  }}
                >
                  BEFORE
                </div>
                <div
                  style={{
                    position: 'absolute',
                    top: 20,
                    left: `calc(${splitPercent}% + 12px)`,
                    padding: '4px 10px',
                    borderRadius: 6,
                    backgroundColor: COLORS.liveSoft,
                    border: `1px solid ${COLORS.liveBorder}`,
                    fontFamily: FONT_MONO,
                    fontSize: 12,
                    color: COLORS.live,
                  }}
                >
                  AFTER WM
                </div>
              </>
            )}

            {/* Video Playbar */}
            <div
              style={{
                position: 'absolute',
                left: 20,
                right: 20,
                bottom: 16,
                height: 6,
                borderRadius: 9999,
                backgroundColor: 'rgba(255,255,255,0.16)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${playhead}%`,
                  height: '100%',
                  backgroundColor: COLORS.live,
                }}
              />
            </div>
          </div>

          {/* Dynamic Variable Chips */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 15, color: COLORS.fgSecondary }}>Variabel Dinamis:</span>
              {VAR_CHIPS.map((chip, i) => {
                const cp = spring({ frame: frame - 18 - i * 4, fps, config: { damping: 20 } });
                return (
                  <span
                    key={chip}
                    style={{
                      fontFamily: FONT_MONO,
                      fontSize: 15,
                      padding: '6px 12px',
                      borderRadius: 8,
                      border: `1px solid ${COLORS.borderStrong}`,
                      backgroundColor: COLORS.elevated,
                      color: COLORS.live,
                      opacity: cp,
                      transform: `scale(${cp})`,
                    }}
                  >
                    {chip}
                  </span>
                );
              })}
            </div>
            <span style={{ fontFamily: FONT_MONO, fontSize: 14, color: COLORS.fgSecondary }}>
              Drag &amp; Magnetic Snap
            </span>
          </div>
        </div>

        {/* Right: Authentic WhatsApp Channel Live Preview */}
        <div
          style={{
            flex: 5,
            borderRadius: 24,
            border: `1px solid ${COLORS.borderStrong}`,
            backgroundColor: '#0B141A',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 28px 60px -20px rgba(0,0,0,0.8)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            opacity: rightP,
            transform: `translateY(${interpolate(rightP, [0, 1], [36, 0])}px)`,
          }}
        >
          {/* WA Channel Top Bar */}
          <div
            style={{
              padding: '20px 24px',
              backgroundColor: '#1F2C33',
              borderBottom: '1px solid rgba(255,255,255,0.06)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 9999,
                  background: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 20,
                  fontWeight: 700,
                  color: '#08120C',
                }}
              >
                ST
              </div>
              <div>
                <div style={{ fontSize: 20, fontWeight: 700, color: '#E9EDEF' }}>Saluran Tech ID</div>
                <div style={{ fontSize: 14, color: '#8696A0' }}>Live Preview · WhatsApp Channel</div>
              </div>
            </div>
            <span
              style={{
                fontFamily: FONT_MONO,
                fontSize: 12,
                padding: '5px 10px',
                borderRadius: 9999,
                backgroundColor: 'rgba(37, 211, 102, 0.16)',
                color: '#25D366',
              }}
            >
              READY
            </span>
          </div>

          {/* WA Message Bubble */}
          <div style={{ flex: 1, padding: 26, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div
              style={{
                borderRadius: 18,
                backgroundColor: '#1F2C33',
                padding: 14,
                boxShadow: '0 10px 26px rgba(0,0,0,0.4)',
              }}
            >
              {/* Video Thumbnail inside bubble */}
              <div
                style={{
                  position: 'relative',
                  height: 280,
                  borderRadius: 12,
                  overflow: 'hidden',
                  background:
                    'radial-gradient(80% 70% at 30% 30%, #1E293B 0%, #0F172A 60%, #090A0F 100%)',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 9999,
                      backgroundColor: 'rgba(0,0,0,0.62)',
                      border: '2px solid rgba(255,255,255,0.7)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 26,
                      paddingLeft: 4,
                    }}
                  >
                    ▶
                  </div>
                </div>
                <div
                  style={{
                    position: 'absolute',
                    right: 14,
                    bottom: 14,
                    padding: '6px 12px',
                    borderRadius: 9999,
                    backgroundColor: 'rgba(8,8,10,0.8)',
                    border: `1px solid ${COLORS.liveBorder}`,
                    fontSize: 13,
                    fontWeight: 700,
                    color: '#FFFFFF',
                  }}
                >
                  @SaluranTech · 15 Des
                </div>
              </div>

              <div style={{ padding: '14px 6px 4px', fontSize: 19, lineHeight: 1.5, color: '#E9EDEF' }}>
                <strong>Rilis Baru!</strong> Video otomatis di-watermark oleh{' '}
                <span style={{ color: '#53BDEB' }}>RelayHub</span> dan langsung siap tayang ke seluruh channel.
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 6px 2px',
                  fontSize: 13,
                  color: '#8696A0',
                }}
              >
                <span>🔥 128  👍 42</span>
                <span>20:15 ✓✓</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </StudioBackdrop>
  );
};
