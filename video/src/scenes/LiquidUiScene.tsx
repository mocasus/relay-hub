import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_MONO, StudioBackdrop } from '../theme';

const NAV_TABS = [
  { id: 'x', label: 'Koneksi X', desc: 'Cookie, Proxy & Pemilah' },
  { id: 'delivery', label: 'WhatsApp & Kirim', desc: 'Driver, Pool & Anti-Spam' },
  { id: 'appearance', label: 'Tampilan & Akses', desc: 'Password, Privasi & Tema' },
  { id: 'system', label: 'Sistem & Backup', desc: 'JSON, Diagnostik & CLI' },
];

const QUEUE_ROWS = [
  {
    status: 'Terkirim',
    statusColor: COLORS.live,
    statusBg: COLORS.liveSoft,
    source: '@berita_tech → Saluran WhatsApp',
    snippet: 'Update benchmark AI lokal & video demo watermark otomatis...',
    meta: 'Baru saja · MP4 + WM',
  },
  {
    status: 'Menunggu · 00:14',
    statusColor: COLORS.warn,
    statusBg: COLORS.warnSoft,
    source: '@clip_harian → Channel Telegram',
    snippet: 'Anti-spam jitter aktif — dijadwalkan kirim aman ke pool #2...',
    meta: 'Queue Batch · Video',
  },
  {
    status: 'Draft Kurasi',
    statusColor: COLORS.blue,
    statusBg: COLORS.blueSoft,
    source: 'Changelog Feed → Server Discord',
    snippet: 'Menunggu persetujuan cepat di Inspector Drawer (Ctrl+Enter)...',
    meta: 'Mode Kurasi · Siap Edit',
  },
];

export const LiquidUiScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerP = spring({ frame, fps, config: { damping: 200 } });

  // Active tab glides: 0 -> 1 (at frame 24) -> 2 (at frame 54) -> 3 (at frame 80)
  const step1 = spring({ frame: frame - 24, fps, config: { damping: 20, stiffness: 180 } });
  const step2 = spring({ frame: frame - 54, fps, config: { damping: 20, stiffness: 180 } });
  const step3 = spring({ frame: frame - 80, fps, config: { damping: 20, stiffness: 180 } });
  const activeTabFloat = step1 + step2 + step3;
  const activeTabIndex = frame < 24 ? 0 : frame < 54 ? 1 : frame < 80 ? 2 : 3;

  // Water droplet click ripple on each tab switch
  const lastSwitchFrame = frame < 24 ? -50 : frame < 54 ? 24 : frame < 80 ? 54 : 80;
  const rippleAge = frame - lastSwitchFrame;
  const rippleScale = interpolate(rippleAge, [0, 22], [0.2, 4.6], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const rippleOpacity = interpolate(rippleAge, [0, 4, 22], [0, 0.55, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const trackWidth = 1744;
  const padding = 10;
  const gap = 10;
  const tabWidth = (trackWidth - padding * 2 - gap * 3) / 4;
  const pillLeft = padding + activeTabFloat * (tabWidth + gap);

  return (
    <StudioBackdrop accentX={52} accentY={30}>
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
              color: COLORS.live,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
            }}
          >
            03 · LIQUID GLASS UI &amp; UNIFIED QUEUE
          </div>
          <div
            style={{
              fontSize: 48,
              fontWeight: 700,
              letterSpacing: '-0.035em',
              marginTop: 6,
            }}
          >
            Navigasi Halus, Antrean Terkendali Penuh.
          </div>
        </div>

        <div
          style={{
            padding: '10px 18px',
            borderRadius: 9999,
            border: `1px solid ${COLORS.borderStrong}`,
            backgroundColor: COLORS.surface,
            fontFamily: FONT_MONO,
            fontSize: 16,
            color: COLORS.fgSecondary,
          }}
        >
          Animate UI · Liquid Meniscus
        </div>
      </div>

      {/* Liquid Glass 4-Tab Bar */}
      <div
        style={{
          position: 'absolute',
          top: 214,
          left: 88,
          width: trackWidth,
          height: 118,
          borderRadius: 24,
          border: `1px solid ${COLORS.borderHairline}`,
          background:
            'radial-gradient(120% 140% at 50% 0%, rgba(255,255,255,0.03), transparent 60%), linear-gradient(180deg, rgba(255,255,255,0.02) 0%, rgba(0,0,0,0.34) 100%)',
          boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.5), 0 1px 0 rgba(255,255,255,0.05)',
        }}
      >
        {/* Gliding Liquid Glass Active Pill */}
        <div
          style={{
            position: 'absolute',
            top: padding,
            left: pillLeft,
            width: tabWidth,
            height: 98,
            borderRadius: 18,
            border: `1px solid ${COLORS.liveBorder}`,
            background:
              'radial-gradient(90% 65% at 50% 0%, rgba(255,255,255,0.18), transparent 72%), radial-gradient(85% 65% at 50% 100%, rgba(52,211,153,0.24), transparent 75%), linear-gradient(180deg, #1E2423 0%, #141618 100%)',
            boxShadow:
              'inset 0 1px 0 rgba(255,255,255,0.26), 0 14px 32px -14px rgba(0,0,0,0.8), 0 4px 18px -2px rgba(52,211,153,0.28)',
            overflow: 'hidden',
          }}
        >
          {/* Water Droplet Ripple */}
          {rippleAge >= 0 && rippleAge <= 22 && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: 60,
                height: 60,
                marginLeft: -30,
                marginTop: -30,
                borderRadius: 9999,
                backgroundColor: 'rgba(52, 211, 153, 0.25)',
                border: '1.5px solid rgba(52, 211, 153, 0.75)',
                transform: `scale(${rippleScale})`,
                opacity: rippleOpacity,
              }}
            />
          )}
          {/* Bottom Water Meniscus */}
          <div
            style={{
              position: 'absolute',
              left: '18%',
              right: '18%',
              bottom: 0,
              height: 3,
              borderRadius: 9999,
              background:
                'linear-gradient(90deg, transparent 0%, #34D399 28%, #34D399 72%, transparent 100%)',
              boxShadow: '0 0 14px rgba(52, 211, 153, 0.85)',
            }}
          />
        </div>

        {/* 4 Tab Labels */}
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            gap,
            padding,
            height: '100%',
          }}
        >
          {NAV_TABS.map((item, idx) => {
            const isActive = idx === activeTabIndex;
            return (
              <div
                key={item.id}
                style={{
                  width: tabWidth,
                  height: 98,
                  padding: '0 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span
                    style={{
                      fontSize: 22,
                      fontWeight: 700,
                      color: isActive ? COLORS.fgPrimary : COLORS.fgSecondary,
                    }}
                  >
                    {item.label}
                  </span>
                  {idx < 2 && (
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: 9999,
                        backgroundColor: COLORS.live,
                        boxShadow: isActive ? `0 0 10px ${COLORS.live}` : undefined,
                      }}
                    />
                  )}
                </div>
                <span style={{ fontSize: 16, color: COLORS.fgSecondary, marginTop: 4 }}>
                  {item.desc}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Unified Queue Feed Cards */}
      <div
        style={{
          position: 'absolute',
          top: 374,
          left: 88,
          right: 88,
          bottom: 64,
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontFamily: FONT_MONO,
            fontSize: 15,
            color: COLORS.fgSecondary,
          }}
        >
          <span>UNIFIED QUEUE FEED · HARI INI</span>
          <span style={{ color: COLORS.live }}>Batch Actions · Countdown Ticker · Inspector Drawer</span>
        </div>

        {QUEUE_ROWS.map((row, idx) => {
          const rp = spring({ frame: frame - 16 - idx * 8, fps, config: { damping: 20 } });
          return (
            <div
              key={row.source}
              style={{
                flex: 1,
                borderRadius: 20,
                border: `1px solid ${COLORS.borderStrong}`,
                background:
                  'linear-gradient(180deg, rgba(22,22,28,0.92) 0%, rgba(15,15,19,0.94) 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
                padding: '24px 32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 24,
                opacity: rp,
                transform: `translateY(${interpolate(rp, [0, 1], [28, 0])}px)`,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span
                    style={{
                      fontFamily: FONT_MONO,
                      fontSize: 15,
                      fontWeight: 700,
                      color: row.statusColor,
                      backgroundColor: row.statusBg,
                      padding: '6px 14px',
                      borderRadius: 9999,
                    }}
                  >
                    {row.status}
                  </span>
                  <span style={{ fontSize: 22, fontWeight: 700, color: COLORS.fgPrimary }}>
                    {row.source}
                  </span>
                </div>
                <div style={{ fontSize: 20, color: COLORS.fgSecondary }}>{row.snippet}</div>
              </div>

              <div
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 16,
                  color: COLORS.fgSecondary,
                  padding: '10px 16px',
                  borderRadius: 12,
                  border: `1px solid ${COLORS.borderHairline}`,
                  backgroundColor: COLORS.canvas,
                  whiteSpace: 'nowrap',
                }}
              >
                {row.meta}
              </div>
            </div>
          );
        })}
      </div>
    </StudioBackdrop>
  );
};
