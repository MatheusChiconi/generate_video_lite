// The Remotion entry point. `render.ts` passes the narration timings and the
// edition (desktop | mobile) through `inputProps`; `calculateMetadata` sizes
// the composition from the edition's frame, so ONE registration serves both
// the 1920x1080 landscape video and the 1080x1920 portrait video.

import React from 'react';
import { Composition, registerRoot, staticFile } from 'remotion';
import { TutorialVideo } from './Video';
import { DEFAULT_FRAME, EDITIONS, FPS } from './edition';
import type { Timing } from './types';

registerRoot(() => (
  <Composition id="TutorialVideo" component={TutorialVideo} fps={FPS}
    width={DEFAULT_FRAME.width} height={DEFAULT_FRAME.height}
    durationInFrames={EDITIONS.desktop.roteiro.duration * FPS}
    defaultProps={{ timing: { duration: 0, speech: [], models: [] }, edition: 'desktop' as const }}
    calculateMetadata={async ({ props }) => {
      const roteiro = EDITIONS[props.edition ?? 'desktop'].roteiro;
      const frame = roteiro.frame ?? DEFAULT_FRAME;
      const updated = props.timing.duration ? props : {
        ...props,
        timing: await (await fetch(staticFile(props.edition === 'mobile' ? 'voz-mobile/tempos.json' : 'voz/tempos.json'))).json() as Timing,
      };
      return { props: updated, width: frame.width, height: frame.height,
        durationInFrames: roteiro.duration * FPS };
    }} />
));
