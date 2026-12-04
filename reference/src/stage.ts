import { Easing, interpolate, spring } from 'remotion';
import { FPS } from './edition';
import type { Shot } from './edition';
import { clickHasSwapped, effectFraction, listEndFraction, listHasClosed, shotProgress, textEndFraction } from './effects';
import type { Capture, Frame, Rect, Roteiro } from './types';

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

export const cameraDuration = (duration: number) => Math.min(24, Math.max(6, duration / 2));

export const displayedSection = (shot: Shot, previous?: Shot) =>
  shot.id.endsWith('-nav') ? previous?.section ?? shot.section : shot.section;

// The visible stage and the motion exclusions use identical geometry and timings.
export function stageFrame(
  shot: Shot, clip: Capture, prev: Capture | undefined, frame: number, page: Frame,
  touch: boolean, effects: Roteiro['effects'],
) {
  const AREA_W = page.width, AREA_H = page.height;      // video frame
  const PAGE_W = page.pageWidth, PAGE_H = page.pageHeight;
  const SCALE = AREA_W / PAGE_W;                        // page px -> frame px

  const local = frame - shot.first;
  const duration = shot.last - shot.first;
  const p = shotProgress(local, duration);

  const isList = clip.kind === 'lista';
  const isText = clip.kind === 'texto';
  const isScroll = clip.kind === 'rolagem';
  const isClick = clip.kind === 'clique' || clip.kind === 'apontar';
  const isRead = clip.kind === 'leitura';
  const navClick = shot.id.endsWith('-nav');
  const effect = effectFraction(shot.id, clip.kind, effects);

  // --- camera (zoom + pan) --------------------------------------------------
  const center = mid(clip.box);
  const listEnd = listEndFraction(duration);
  const showChoices = isList && p >= effect && !listHasClosed(p, listEnd);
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
  const zoom = mix(1, targetZoom, camera(local, cameraDuration(duration)));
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
  const typeEnd = textEndFraction(effect);
  const typedIndex = Math.floor(clamp((p - effect) / (typeEnd - effect), 0, .99999) * typed.length);
  const image = isScroll ? scrollFrame ?? clip.before
    : isList && listHasClosed(p, listEnd) ? clip.after ?? clip.before
      : isText && p >= typeEnd ? clip.after ?? clip.before
        : isText && p >= effect ? typed[typedIndex] ?? clip.before
          : isClick && clickHasSwapped(p, effect) ? clip.after ?? clip.before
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

  return {
    focus, fullFrame, spotlight, zoom, tx, ty, project, image,
    popup, menuW, menuH, popupScale: SCALE * zoom, showChoices, optionMove,
    cursor, ripple, showCursor,
  };
}
