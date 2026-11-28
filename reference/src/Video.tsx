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

import React from 'react';
import { AbsoluteFill, Audio, Easing, Img, interpolate, spring, staticFile, useCurrentFrame } from 'remotion';
import { DEFAULT_FRAME, EDITIONS, FPS, subtitleCues } from './edition';
import type { EditionKind, Shot } from './edition';
import type { Timing } from './types';
import type { Capture, Frame, Rect } from './types';
import { effectFraction, listEndFraction } from './effects';
import './video.css';

const ease = (t: number, a: number, b: number) => interpolate(t, [a, b], [0, 1], {
  extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic),
});
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const mid = (box: Rect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

// Deterministic spring physics (the "fluid" motion layer). Never use
// time-based tween engines inside Remotion — they break frame rendering.
//   GLIDE  — pointer/camera arrival with a natural settle (slight overshoot);
//   CAMERA — zoom/spotlight: critically damped, no overshoot at all.
const SPRING_GLIDE = { damping: 26, mass: 1, stiffness: 120, overshootClamping: false };
const SPRING_CAMERA = { damping: 200, mass: 1, stiffness: 100, overshootClamping: true };
const glide = (frame: number, delay: number, frames: number) =>
  spring({ frame, fps: FPS, delay, durationInFrames: Math.max(4, frames), config: SPRING_GLIDE });
const camera = (frame: number, frames: number) =>
  spring({ frame, fps: FPS, durationInFrames: Math.max(6, frames), config: SPRING_CAMERA });

// Optional per-shot tuning lives in src/effects.json (and roteiro.effects).
// Shots whose spotlight should render in "success green" (saved, confirmed…).
const SUCCESS = new Set(['gravado']);

type StageProps = { shot: Shot; previous?: Shot; frame: number; edition: EditionKind };

function Stage({ shot, previous, frame, edition }: StageProps) {
  const { roteiro, shots, captures } = EDITIONS[edition];
  const page: Frame = roteiro.frame ?? DEFAULT_FRAME;
  const touch = roteiro.pointer === 'touch';
  const AREA_W = page.width, AREA_H = page.height;      // video frame
  const PAGE_W = page.pageWidth, PAGE_H = page.pageHeight;
  const SCALE = AREA_W / PAGE_W;                        // page px -> frame px

  const clip: Capture = captures[shot.id];
  const prev = previous && captures[previous.id];
  const local = frame - shot.first;
  const duration = shot.last - shot.first;
  const p = local / Math.max(1, duration - 1);

  const isList = clip.kind === 'lista';
  const isText = clip.kind === 'texto';
  const isScroll = clip.kind === 'rolagem';
  const isClick = clip.kind === 'clique' || clip.kind === 'apontar';
  const isRead = clip.kind === 'leitura';
  const navClick = shot.id.endsWith('-nav');
  const isSuccess = SUCCESS.has(shot.id);
  const theme = roteiro.theme ?? {};
  const ink = isSuccess ? (theme.success ?? '#186142') : (theme.ink ?? '#9e3041');
  const effect = effectFraction(shot.id, clip.kind, roteiro.effects);

  // --- camera (zoom + pan) --------------------------------------------------
  const center = mid(clip.box);
  const listEnd = listEndFraction(duration);
  const showChoices = isList && p >= effect && p < listEnd + .025;
  const menuW = clamp(clip.box.width, Math.round(PAGE_W * .14), Math.round(PAGE_W * (touch ? .62 : .4)));
  const menuH = 8 + (clip.options?.length ?? 0) * 33;
  const menuX = clamp(clip.box.x, 4, PAGE_W - menuW - 4);
  const menuY = clip.box.y + clip.box.height + menuH < PAGE_H - 10
    ? clip.box.y + clip.box.height + 3 : clip.box.y - menuH - 3;
  const anchorY = isList ? (center.y + menuY + menuH / 2) / 2 : center.y;
  // A shot that reads the whole page needs no ring/dim (its edges would show
  // up as stray lines); it also stays at zoom 1 so the full screen is visible.
  const fullFrame = clip.box.width >= PAGE_W * .97 && clip.box.height >= PAGE_H * .95;
  const targetZoom = fullFrame || isScroll || navClick ? 1
    : clip.box.width > PAGE_W * .83 ? 1.06 : clip.box.width > PAGE_W * .36 ? 1.12 : 1.22;
  // Camera glides to the target zoom with damped spring physics.
  const zoom = mix(1, targetZoom, camera(local, Math.min(24, Math.max(6, duration / 2))));
  const tx = clamp(center.x * SCALE * zoom - AREA_W * .51, 0, AREA_W * (zoom - 1));
  const ty = clamp(anchorY * SCALE * zoom - AREA_H * .44, 0, AREA_H * (zoom - 1));
  const project = (x: number, y: number) => ({ x: x * SCALE * zoom - tx, y: y * SCALE * zoom - ty });
  const focus: Rect = {
    ...project(clip.box.x, clip.box.y),
    width: clip.box.width * SCALE * zoom,
    height: clip.box.height * SCALE * zoom,
  };
  const popup = project(menuX, menuY);

  // --- which screenshot is on screen ---------------------------------------
  const scrollFrame = clip.scrollFrames?.[Math.floor(ease(p, .06, .96) * clip.scrollFrames.length) - 1];
  const typed = clip.typing ?? [];
  const typeEnd = Math.max(effect + .11, .76);
  const typedIndex = Math.floor(clamp((p - effect) / (typeEnd - effect), 0, .99999) * typed.length);
  const image = isScroll ? scrollFrame ?? clip.before
    : isList && p >= listEnd + .025 ? clip.after ?? clip.before
      : isText && p >= typeEnd ? clip.after ?? clip.before
        : isText && p >= effect ? typed[typedIndex] ?? clip.before
          : isClick && p > effect + .12 ? clip.after ?? clip.before
            : clip.before;

  // --- pointer path ---------------------------------------------------------
  const goal = isList ? project(clip.box.x + clip.box.width - 16, center.y) : project(center.x, center.y);
  const chosen = project(menuX + 75, menuY + 4 + (clip.selected ?? 0) * 33 + 16);
  const prior = prev && mid(prev.afterBox ?? prev.box);
  const start = prior ? project(prior.x, prior.y) : { x: goal.x + 285, y: goal.y + 165 };
  // The pointer springs in and settles like a real hand instead of easing.
  const entry = glide(local, Math.max(1, Math.round(duration * .02)),
    duration * (isClick ? Math.min(effect - .05, .55) : Math.min(effect - .05, .28)));
  const optionMove = isList
    ? glide(local, Math.round((effect + .10) * duration),
        Math.max(4, Math.round((listEnd - .065 - effect - .10) * duration))) : 0;
  const cursor = {
    x: mix(mix(clamp(start.x, 18, AREA_W - 30), goal.x, entry), chosen.x, optionMove),
    y: mix(mix(clamp(start.y, 18, AREA_H - 30), goal.y, entry), chosen.y, optionMove),
  };
  const clickAt = isList && p > .57 ? listEnd - .015 : effect;
  const ripple = (p - clickAt) * duration / 12;
  const showCursor = !isScroll && !isRead;
  const spotlight = (fullFrame || isScroll ? 0 : showChoices ? .6 : 1) * camera(local, Math.min(12, Math.max(4, duration / 3)));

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

    {/* re-drawn <select> popup */}
    {showChoices && <div className="stage-options" style={{
      top: popup.y, left: popup.x, width: menuW, transform: `scale(${SCALE * zoom})`,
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
  const { roteiro, shots } = EDITIONS[edition];
  const page = roteiro.frame ?? DEFAULT_FRAME;
  const compact = page.width < 1300;   // portrait/phone frames get bigger overlays
  const theme = roteiro.theme ?? {};
  const frame = useCurrentFrame();
  const index = shots.findIndex((shot) => frame >= shot.first && frame < shot.last);
  const shot = shots[Math.max(0, index)];
  const previous = shots[index - 1];
  const section = shot.id.endsWith('-nav') ? previous?.section ?? shot.section : shot.section;
  const captions = subtitleCues(timing).find(({ start, end }) => frame / FPS >= start && frame / FPS < end);
  const captionAtTop = roteiro.captions?.[shot.id] === 'top';
  const captionStyle = captionAtTop
    ? { top: compact ? 96 : 84, bottom: 'auto' }
    : compact ? { bottom: '26px' } : undefined;
  return <AbsoluteFill style={{ background: '#101014' }}>
    <Stage shot={shot} previous={previous} frame={frame} edition={edition} />
    <div className="stage-header" style={compact ? { transform: 'scale(1.35)', transformOrigin: 'top left' } : undefined}>
      <b style={theme.header || theme.headerInk ? {
        ...(theme.header ? { background: theme.header } : {}),
        ...(theme.headerInk ? { color: theme.headerInk } : {}),
      } : undefined}>{roteiro.label ?? 'Tutorial'}</b>
      <span style={theme.section || theme.sectionInk ? {
        ...(theme.section ? { background: theme.section } : {}),
        ...(theme.sectionInk ? { color: theme.sectionInk } : {}),
      } : undefined}>{section}</span>
      <small>Dados fictícios</small>
    </div>
    <div className="stage-caption" style={captionStyle}>
      {captions && <span style={compact ? { fontSize: 40 } : undefined}>{captions.text}</span>}
    </div>
    <Audio src={staticFile(edition === 'mobile' ? 'voz-mobile/narracao.wav' : 'voz/narracao.wav')} />
  </AbsoluteFill>;
}
