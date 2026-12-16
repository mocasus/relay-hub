import React from 'react';
import { AbsoluteFill } from 'remotion';
import { TransitionSeries, springTiming } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';
import { slide } from '@remotion/transitions/slide';
import { wipe } from '@remotion/transitions/wipe';
import { HeroScene } from './scenes/HeroScene';
import { PipelineScene } from './scenes/PipelineScene';
import { StudioScene } from './scenes/StudioScene';
import { LiquidUiScene } from './scenes/LiquidUiScene';
import { OutroScene } from './scenes/OutroScene';
import { COLORS, FONT_MONO, FONT_SANS } from './theme';

export const SHOWCASE_DURATION_FRAMES = 506;
const TRANSITION_FRAMES = 16;

export const RelayHubShowcase: React.FC = () => {
  const timing = springTiming({
    config: { damping: 200 },
    durationInFrames: TRANSITION_FRAMES,
  });

  return (
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={105}>
        <HeroScene />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition
        presentation={slide({ direction: 'from-right' })}
        timing={timing}
      />

      <TransitionSeries.Sequence durationInFrames={125}>
        <PipelineScene />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition
        presentation={wipe({ direction: 'from-left' })}
        timing={timing}
      />

      <TransitionSeries.Sequence durationInFrames={135}>
        <StudioScene />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition
        presentation={slide({ direction: 'from-bottom' })}
        timing={timing}
      />

      <TransitionSeries.Sequence durationInFrames={110}>
        <LiquidUiScene />
      </TransitionSeries.Sequence>

      <TransitionSeries.Transition presentation={fade()} timing={timing} />

      <TransitionSeries.Sequence durationInFrames={95}>
        <OutroScene />
      </TransitionSeries.Sequence>
    </TransitionSeries>
  );
};

export const RelayHubReel: React.FC = () => {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.canvas,
        fontFamily: FONT_SANS,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 130,
          left: 64,
          right: 64,
          textAlign: 'center',
        }}
      >
        <div
          style={{
            fontFamily: FONT_MONO,
            fontSize: 22,
            letterSpacing: '0.14em',
            color: COLORS.live,
          }}
        >
          SELF-HOSTED AUTO-POST HUB
        </div>
        <div
          style={{
            fontSize: 64,
            fontWeight: 700,
            color: COLORS.fgPrimary,
            letterSpacing: '-0.04em',
            marginTop: 12,
          }}
        >
          RelayHub v2.2
        </div>
      </div>

      {/* 16:9 Showcase framed inside crisp 9:16 Reels viewport */}
      <div
        style={{
          width: 980,
          height: 551,
          borderRadius: 28,
          overflow: 'hidden',
          border: `1.5px solid ${COLORS.liveBorder}`,
          boxShadow: '0 32px 80px rgba(0,0,0,0.85), 0 0 48px rgba(52,211,153,0.18)',
          position: 'relative',
        }}
      >
        <div
          style={{
            width: 1920,
            height: 1080,
            transform: 'scale(0.5104167)',
            transformOrigin: 'top left',
          }}
        >
          <RelayHubShowcase />
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: 145,
          left: 64,
          right: 64,
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 16,
        }}
      >
        <div
          style={{
            fontFamily: FONT_MONO,
            fontSize: 28,
            color: COLORS.fgPrimary,
            padding: '14px 28px',
            borderRadius: 16,
            border: `1px solid ${COLORS.liveBorder}`,
            backgroundColor: COLORS.liveSoft,
          }}
        >
          $ npx relayhub launch
        </div>
        <div style={{ fontFamily: FONT_MONO, fontSize: 20, color: COLORS.fgSecondary }}>
          github.com/mocasus/relay-hub · MIT Open Source
        </div>
      </div>
    </AbsoluteFill>
  );
};
