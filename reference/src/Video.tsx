// The on-screen stage. This is the heart of the visual style:
//
//   * the captured screenshot fills the ENTIRE frame (no margins, no border —
//     "full screen" style), in ANY aspect ratio: 1920x1080 landscape for
//     desktop lessons or 1080x1920 portrait for phone lessons;
//   * a soft zoom + pan follows the action of each shot;
//   * a spotlight ring highlights the exact element being narrated;
//   * the pointer is an animated mouse arrow (desktop) or a fingertip circle
//     with a tap ripple (mobile) — set `"pointer": "touch"` in the roteiro;
//   * <select> popups are re-drawn as clean overlays;
//   * subtitles render as a translucent pill at the bottom of the screen.

import React, { useMemo } from 'react';
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame } from 'remotion';
import { DEFAULT_FRAME, EDITIONS, FPS, subtitleCues } from './edition';
import type { EditionKind, Shot } from './edition';
import type { Timing } from './types';
import type { Capture, Frame } from './types';
import { displayedSection, stageFrame } from './stage';
import { planMotion, resolveMotion } from './motion';
import type { TraceSignal } from './motion';
import { MotionTrace, SectionUnderline } from './MotionLayer';
import './video.css';

// Optional per-shot tuning lives in src/effects.json (and roteiro.effects).
// Shots whose spotlight should render in "success green" (saved, confirmed…).
const SUCCESS = new Set(['gravado']);

type StageProps = { shot: Shot; previous?: Shot; frame: number; edition: EditionKind; trace?: TraceSignal };

function Stage({ shot, previous, frame, edition, trace }: StageProps) {
  const { roteiro, captures } = EDITIONS[edition];
  const page: Frame = roteiro.frame ?? DEFAULT_FRAME;
  const touch = roteiro.pointer === 'touch';
  const { width: AREA_W, height: AREA_H } = page;
  const clip: Capture = captures[shot.id];
  const isSuccess = SUCCESS.has(shot.id);
  const theme = roteiro.theme ?? {};
  const ink = isSuccess ? (theme.success ?? '#186142') : (theme.ink ?? '#9e3041');
  const scene = stageFrame(shot, clip, previous && captures[previous.id], frame, page, touch, roteiro.effects);
  const { tx, ty, zoom, focus, spotlight, image, showChoices, popup, menuW, popupScale,
    optionMove, showCursor, cursor, ripple } = scene;

  return <AbsoluteFill className="stage">
    {/* the app screenshot, full screen, no margins */}
    <div className="stage-capture" style={{ transform: `translate(${-tx}px,${-ty}px) scale(${zoom})` }}>
      <Img src={staticFile(image)} />
    </div>

    {/* spotlight: dim everything outside the target and ring it */}
    <svg className="stage-vector" viewBox={`0 0 ${AREA_W} ${AREA_H}`}>
      <defs><mask id="focus-mask">
        <rect width={AREA_W} height={AREA_H} fill="white" />
        <rect x={focus.x - 7} y={focus.y - 6} width={focus.width + 14} height={focus.height + 12} rx="9" fill="black" />
      </mask></defs>
      {spotlight > 0 && <g opacity={spotlight}>
        <rect width={AREA_W} height={AREA_H} fill="#201928" opacity=".09" mask="url(#focus-mask)" />
        <rect x={focus.x - 6} y={focus.y - 5} width={focus.width + 12} height={focus.height + 10} rx="8" fill="none" stroke="#fffcf8" strokeWidth="7" />
        <rect x={focus.x - 6} y={focus.y - 5} width={focus.width + 12} height={focus.height + 10} rx="8" fill="none" stroke={ink} strokeWidth="3.5" />
      </g>}
    </svg>

    {trace && <MotionTrace signal={trace} focus={focus} frame={frame} width={AREA_W} height={AREA_H} />}

    {/* re-drawn <select> popup */}
    {showChoices && <div className="stage-options" style={{
      top: popup.y, left: popup.x, width: menuW, transform: `scale(${popupScale})`,
      ...(theme.pick ? { '--pick': theme.pick } : {}),
      ...(theme.pickInk ? { '--pick-ink': theme.pickInk } : {}),
    } as React.CSSProperties}>
      {(clip.options ?? []).map((item, index) => (
        <div key={index} className={clip.selected === index && optionMove > .55 ? 'chosen' : ''}>{item}</div>
      ))}
    </div>}

    {/* animated pointer: mouse arrow or fingertip with tap ripple */}
    {showCursor && <svg className="stage-vector" viewBox={`0 0 ${AREA_W} ${AREA_H}`}>
      <g transform={`translate(${cursor.x} ${cursor.y})`}>
        {clip.kind === 'clique' && ripple > 0 && ripple < 1 &&
          <circle r={(touch ? 18 : 8) + ripple * 25} stroke={touch ? (theme.pick ?? '#e7a9b3') : (theme.ink ?? '#a22b43')} strokeWidth={touch ? 5 : 4}
            fill="none" opacity={1 - ripple} />}
        {touch
          ? <g>
            <circle r={17} fill="#292135" opacity=".32" />
            <circle r={13} fill="#1d151f" stroke="#fdf9f4" strokeWidth="3.5" />
          </g>
          : <path d="M1 1v28l8-7 7 13 6-3-6-13 11-1Z" fill="#292135" stroke="white" strokeWidth="2.6" strokeLinejoin="round" />}
      </g>
    </svg>}
  </AbsoluteFill>;
}

type VideoProps = { timing: Timing; edition: EditionKind };

export function TutorialVideo({ timing, edition }: VideoProps) {
  const data = EDITIONS[edition];
  const { roteiro, shots } = data;
  const page = roteiro.frame ?? DEFAULT_FRAME;
  const compact = page.width < 1300;   // portrait/phone frames get bigger overlays
  const theme = roteiro.theme ?? {};
  const frame = useCurrentFrame();
  const index = shots.findIndex((shot) => frame >= shot.first && frame < shot.last);
  const shot = shots[Math.max(0, index)];
  const previous = shots[index - 1];
  const section = displayedSection(shot, previous);
  const cues = useMemo(() => subtitleCues(timing), [timing]);
  const captions = cues.find(({ start, end }) => frame / FPS >= start && frame / FPS < end);
  const graphics = useMemo(() => resolveMotion(roteiro.motion) === 'off'
    ? undefined : planMotion(data, cues), [data, roteiro, cues]);
  const signals = graphics?.get(shot.id);
  const trace = signals?.trace;
  const underline = signals?.underline;
  const captionAtTop = roteiro.captions?.[shot.id] === 'top';
  const captionStyle = captionAtTop
    ? { top: compact ? 96 : 84, bottom: 'auto' }
    : compact ? { bottom: '26px' } : undefined;
  return <AbsoluteFill style={{ background: '#101014' }}>
    <Stage shot={shot} previous={previous} frame={frame} edition={edition}
      trace={trace && frame >= trace.start && frame < trace.end ? trace : undefined} />
    <div className="stage-header" style={compact ? { transform: 'scale(1.35)', transformOrigin: 'top left' } : undefined}>
      <b style={theme.header || theme.headerInk ? {
        ...(theme.header ? { background: theme.header } : {}),
        ...(theme.headerInk ? { color: theme.headerInk } : {}),
      } : undefined}>{roteiro.label ?? 'Tutorial'}</b>
      <span style={theme.section || theme.sectionInk ? {
        ...(theme.section ? { background: theme.section } : {}),
        ...(theme.sectionInk ? { color: theme.sectionInk } : {}),
      } : undefined} className={underline && frame >= underline.start && frame < underline.end ? 'motion-section' : undefined}>
        {section}
        {underline && frame >= underline.start && frame < underline.end &&
          <SectionUnderline signal={underline} frame={frame} />}
      </span>
      <small>Dados fictícios</small>
    </div>
    <div className="stage-caption" style={captionStyle}>
      {captions && <span style={compact ? { fontSize: 40 } : undefined}>{captions.text}</span>}
    </div>
    <Audio src={staticFile(edition === 'mobile' ? 'voz-mobile/narracao.wav' : 'voz/narracao.wav')} />
  </AbsoluteFill>;
}
