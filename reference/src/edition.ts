// Turns the lesson script (roteiro.json) + the capture records (captures.json)
// into the list of "shots" the video plays, plus subtitle cues.
//
// A project can ship several EDITIONS of the same lesson — e.g. a desktop
// edition (1920x1080, mouse cursor) and a mobile edition (1080x1920 portrait,
// touch cursor). An edition = roteiro file + captures file + voice folder;
// `render.ts --mobile` and `capture.ts --mobile` select the mobile one.

import roteiroJson from './roteiro.json';
import roteiroMobileJson from './roteiro-mobile.json';
import capturesJson from './captures.json';
import capturesMobileJson from './captures-mobile.json';
import type { Capture, Roteiro } from './types';

export const FPS = 30;
export type EditionKind = 'desktop' | 'mobile';

type Cut = readonly [number, string, string];

const asRoteiro = (value: unknown) => value as Roteiro;

const cutsOf = (roteiro: Roteiro): Cut[] => roteiro.cuts.map(([at, id, section]) => {
  if (typeof at !== 'number' || typeof id !== 'string' || typeof section !== 'string') {
    throw new Error('Invalid cut in roteiro.json: expected [seconds, captureId, section].');
  }
  return [at, id, section];
});

// One shot = one capture displayed between two cut times.
export type Shot = {
  id: string;
  section: string;
  first: number; // first frame of the shot
  last: number;   // frame after the last one (exclusive)
};

const shotsOf = (roteiro: Roteiro): Shot[] => {
  const cuts = cutsOf(roteiro);
  return cuts.map(([at, id, section], index) => ({
    id,
    section,
    first: Math.round(at * FPS),
    last: Math.round((cuts[index + 1]?.[0] ?? roteiro.duration) * FPS),
  }));
};

export const EDITIONS: Record<EditionKind, {
  roteiro: Roteiro;
  shots: Shot[];
  captures: Record<string, Capture>;
}> = {
  desktop: { roteiro: asRoteiro(roteiroJson), shots: shotsOf(asRoteiro(roteiroJson)),
    captures: capturesJson as Record<string, Capture> },
  mobile: { roteiro: asRoteiro(roteiroMobileJson), shots: shotsOf(asRoteiro(roteiroMobileJson)),
    captures: capturesMobileJson as Record<string, Capture> },
};

export const DEFAULT_FRAME = { width: 1920, height: 1080, pageWidth: 1440, pageHeight: 810 };

// ---- Subtitles ------------------------------------------------------------
// `timing.speech` may contain long sentences split into `parts` (used to align
// pauses with on-screen actions). Flatten parts into cues and, when a cue is
// still long, split it on sentence/phrase boundaries proportionally to length.

export function subtitleCues(timing: import('./types').Timing) {
  const parts = timing.speech.flatMap((cue) => cue.parts?.map((part) => ({ id: cue.id, ...part })) ?? [cue]);
  return parts.flatMap((cue, index) => {
    const end = Math.min(cue.end + .8, parts[index + 1]?.start ?? timing.duration);
    if (cue.text.length <= 66) return [{ ...cue, end }];
    const phrases: string[] = [];
    let left = cue.text;
    while (left.length > 66) {
      const early = left.slice(0, 66);
      const sentence = early.lastIndexOf('. ');
      const pause = sentence >= 26 ? sentence : early.lastIndexOf(', ');
      let cut = pause >= 26 ? pause + 1 : early.lastIndexOf(' ');
      if (left.length - cut < 23) cut = left.lastIndexOf(' ', Math.floor(left.length / 2));
      if (cut < 1) cut = 66;
      phrases.push(left.slice(0, cut));
      left = left.slice(cut).trimStart();
    }
    phrases.push(left);
    let length = 0;
    const total = phrases.reduce((sum, phrase) => sum + phrase.length, 0);
    return phrases.map((text) => {
      const start = cue.start + (end - cue.start) * length / total;
      length += text.length;
      return { id: cue.id, text, start, end: cue.start + (end - cue.start) * length / total };
    });
  });
}
