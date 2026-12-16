import React from 'react';
import { Composition } from 'remotion';
import {
  RelayHubReel,
  RelayHubShowcase,
  SHOWCASE_DURATION_FRAMES,
} from './RelayHubShowcase';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="RelayHubShowcase"
        component={RelayHubShowcase}
        durationInFrames={SHOWCASE_DURATION_FRAMES}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="RelayHubReel"
        component={RelayHubReel}
        durationInFrames={SHOWCASE_DURATION_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
    </>
  );
};
