import { DEFAULT_FRAME, FPS } from './edition';
import type { Shot } from './edition';
import { clickHasSwapped, effectFraction, listEndFraction, listHasClosed, shotProgress, textEndFraction } from './effects';
import { cameraDuration, displayedSection, stageFrame } from './stage';
import type { Capture, Frame, Motion, MotionPreset, Rect, Roteiro, SpokenPart } from './types';

const PRESETS = {
  subtle: { chapter: 42, focus: 36, confirmation: 36, ramp: 4, stroke: 6, arm: 27, span: 192, travel: 0 },
  promo: { chapter: 60, focus: 48, confirmation: 48, ramp: 6, stroke: 8, arm: 38, span: 256, travel: 16 },
} as const;

type ActivePreset = keyof typeof PRESETS;
type Kind = 'chapter' | 'focus' | 'confirmation';
type Side = 'top' | 'bottom' | 'right' | 'left';
type Point = { x: number; y: number };
type Segment = readonly [Point, Point];
type Window = { start: number; end: number };
type Sample = { focus: Rect; fullFrame: boolean; obstacles: Rect[] };
type SkipReason = 'off' | 'window' | 'collision' | 'unsupported' | 'priority' | 'missing-result';
const MIN_DURATION = 24;

type Card = { box: Rect; text: string; font: number; background: string; foreground: string; accent: string };
type Marker = { brackets: Segment[]; leader?: Segment; ink: string; support: string; stroke: number };
export type MotionSignal = Readonly<Window & {
  kind: Kind;
  preset: ActivePreset;
  unit: number;
  card?: Card;
  marker?: Marker;
}>;
type ShotMotion = {
  preset: MotionPreset;
  signals: MotionSignal[];
  skipped: { kind: Kind | 'all' | 'callout'; reason: SkipReason }[];
};

export function resolveMotion(motion?: Motion, id?: string): MotionPreset {
  if (motion === undefined || typeof motion === 'string') return motion ?? 'off';
  const global = motion.preset ?? 'subtle';
  if (global === 'off') return 'off';
  const overrides = motion.overrides;
  const local = id !== undefined && overrides && Object.hasOwn(overrides, id) ? overrides[id] : undefined;
  return local === 'none' ? 'off' : local ?? global;
}

function labelAt(labels: Record<string, string> | undefined, id: string) {
  return labels && Object.hasOwn(labels, id) ? labels[id].trim() : undefined;
}

// Search the same predicates the stage uses, including strict fractional boundaries.
export function firstFrameAt(duration: number, reached: (progress: number) => boolean) {
  let start = 0, end = duration;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (reached(shotProgress(middle, duration))) end = middle;
    else start = middle + 1;
  }
  return start;
}

function beforeAction(shot: Shot, kind: Capture['kind'], effects?: Roteiro['effects']) {
  const duration = shot.last - shot.first;
  const effect = effectFraction(shot.id, kind, effects);
  const listEnd = listEndFraction(duration);
  if (kind === 'clique') return firstFrameAt(duration, (p) => p > effect || clickHasSwapped(p, effect));
  if (kind === 'texto') return firstFrameAt(duration, (p) => p >= effect);
  if (kind === 'lista') return firstFrameAt(duration, (p) => p >= effect || listHasClosed(p, listEnd));
  return duration;
}

export function focusWindow(shot: Shot, kind: Capture['kind'], frames: number, effects?: Roteiro['effects']) {
  if (kind === 'apontar' || kind === 'rolagem') return;
  const cameraSettled = Math.ceil(cameraDuration(shot.last - shot.first));
  const limit = beforeAction(shot, kind, effects);
  const start = kind === 'leitura' ? cameraSettled : Math.max(cameraSettled, limit - frames);
  const end = Math.min(start + frames, limit);
  if (end - start >= MIN_DURATION) return { start: shot.first + start, end: shot.first + end };
}

export function confirmationWindow(shot: Shot, capture: Capture, frames: number, effects?: Roteiro['effects']) {
  const duration = shot.last - shot.first;
  if (capture.kind === 'apontar' || capture.kind === 'rolagem') return;
  let start = Math.ceil(cameraDuration(duration));
  if (capture.kind !== 'leitura') {
    if (!capture.after) return;
    const effect = effectFraction(shot.id, capture.kind, effects);
    const listEnd = listEndFraction(duration);
    const result = firstFrameAt(duration, (progress) => capture.kind === 'clique'
      ? clickHasSwapped(progress, effect)
      : capture.kind === 'texto' ? progress >= textEndFraction(effect) : listHasClosed(progress, listEnd));
    start = Math.max(start, result);
  }
  const end = Math.min(start + frames, duration);
  if (end - start >= MIN_DURATION) return { start: shot.first + start, end: shot.first + end };
}

const scale = (page: Frame) => Math.min(page.width, page.height) / 1080;
export const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const expand = (box: Rect, pad: number): Rect => ({
  x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad,
});
const validBox = (box: Rect | undefined) => !!box &&
  [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.width > 0 && box.height > 0;
const latin = /^[\x20-\x7e\xa1-\xff]*$/u;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(value, min));

function captionLines(text: string, width: number, font: number) {
  const normalized = text.normalize('NFC');
  if (!/^[\p{Script=Latin}0-9 .,!?:;()'"/%&$@+…–—-]*$/u.test(normalized)) {
    return Math.max(1, [...normalized].length);
  }
  let lines = 1, current = 0;
  for (const word of normalized.trim().split(/ +/)) {
    const maximum = 2 * font * [...word].length;
    if (maximum > width) return Math.max(1, [...normalized].length);
    if (current && current + 2 * font + maximum > width) {
      lines++;
      current = maximum;
    } else {
      current += (current ? 2 * font : 0) + maximum;
    }
  }
  return lines;
}

function captionBand(page: Frame, top: boolean, cues: readonly SpokenPart[], at: number): Rect {
  const compact = page.width < 1300;
  const font = compact ? 40 : 34;
  const active = cues.find(({ start, end }) => at >= start && at < end);
  const lines = active ? captionLines(active.text, Math.min(page.width, 1500) - 52, font) : 1;
  const shadow = 32 * scale(page);
  const height = Math.ceil(lines * 1.18 * font + 22 + 2 * shadow);
  return { x: 0, y: top ? (compact ? 96 : 84) - shadow : page.height - (compact ? 26 : 20) + shadow - height,
    width: page.width, height };
}

function headerBand(page: Frame, label: string, section: string): Rect {
  const labels = [label, section, 'Dados fictícios'].map((text) => text.normalize('NFC'));
  const widths = labels.map((text, index) => {
    const font = [24, 20, 16][index];
    return [...text].reduce((sum, char) => sum + font * (char === ' ' ? .6 : 1.25), 0);
  });
  const oneLine = labels.every((text) => latin.test(text)) && widths.reduce((sum, w) => sum + w, 112) <= page.width - 36;
  // The bundled fonts wrap Latin text only at word boundaries and after hyphens.
  // Other scripts may offer a break between individual characters.
  const maxLines = (text: string) => /^[\p{Script=Latin}0-9 ]*$/u.test(text)
    ? text.split(/ +/u).length : [...text].length;
  const lines = oneLine ? 1 : Math.max(1, ...labels.map(maxLines));
  const headerScale = page.width < 1300 ? 1.35 : 1;
  return { x: 0, y: 0, width: page.width, height: (14 + 48 * lines + 12) * headerScale + 8 * scale(page) };
}

function color(themeColor: string | undefined, fallback: string) {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(themeColor ?? '')?.[1];
  if (!hex) return fallback;
  return '#' + (hex.length === 3 ? [...hex].map((char) => char + char).join('') : hex);
}

function contrasting(color: string) {
  const luminance = [.2126, .7152, .0722].reduce((sum, weight, i) => {
    const channel = Number.parseInt(color.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return sum + weight * (channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  }, 0);
  return (luminance + .05) / .05 >= 1.05 / (luminance + .05) ? '#000000' : '#ffffff';
}

function exclusions(scene: ReturnType<typeof stageFrame>, capture: Capture, touch: boolean): Rect[] {
  const boxes: Rect[] = [];
  if (!scene.fullFrame && capture.kind !== 'rolagem') boxes.push(expand(scene.focus, 10));
  if (capture.afterBox && scene.image === capture.after) {
    const { x, y, width, height } = capture.afterBox;
    boxes.push(expand({ ...scene.project(x, y), width: width * scene.popupScale, height: height * scene.popupScale }, 10));
  }
  if (scene.showChoices) boxes.push(expand({
    ...scene.popup, width: scene.menuW * scene.popupScale, height: scene.menuH * scene.popupScale,
  }, 16));
  if (scene.showCursor) {
    const radius = capture.kind === 'clique' && scene.ripple > 0 && scene.ripple < 1
      ? (touch ? 18 : 8) + scene.ripple * 25 + 4 : 0;
    const left = Math.max(touch ? 19 : 2, radius);
    boxes.push({
      x: scene.cursor.x - left, y: scene.cursor.y - left,
      width: left + Math.max(touch ? 19 : 24, radius),
      height: left + Math.max(touch ? 19 : 38, radius),
    });
  }
  return boxes;
}

function segmentBox([a, b]: Segment, padding: number) {
  return expand({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }, padding);
}

// Include the entire path of each moving card in the exclusion check.
export function motionBounds(signal: MotionSignal) {
  const { marker } = signal;
  const boxes = marker
    ? [...marker.brackets, ...(marker.leader ? [marker.leader] : [])]
      .map((segment) => segmentBox(segment, marker.stroke / 2 + 4 * signal.unit))
    : [];
  if (signal.card) {
    const travel = signal.kind === 'chapter' ? PRESETS[signal.preset].travel * signal.unit : 0;
    const box = signal.card.box;
    boxes.push(expand({ ...box, y: box.y - travel, height: box.height + travel }, 2 * signal.unit));
  }
  return boxes;
}

function cardStyle(kind: Kind, text: string, page: Frame, theme: Roteiro['theme']): Omit<Card, 'box'> & {
  width: number; height: number;
} {
  const unit = scale(page);
  const portrait = page.width < page.height;
  const baseFont = kind === 'chapter' ? (portrait ? 46 : 44) : (portrait ? 36 : 34);
  const chars = [...text].length;
  const preferredWidth = kind === 'chapter' ? Math.max(410, 84 + chars * 18)
    : kind === 'confirmation' ? Math.max(276, 112 + chars * 20) : Math.max(230, 75 + chars * 16);
  const width = Math.min(page.width * (portrait ? .84 : .36), preferredWidth * unit);
  // Keep up to two lines inside the fixed card, even with long words.
  const font = baseFont * unit;
  const height = (kind === 'chapter' ? 132 : 104) * unit;
  const background = kind === 'confirmation' ? color(theme?.success, '#144539')
    : kind === 'chapter' ? color(theme?.section, '#2d1930') : color(theme?.header, '#221922');
  const foreground = contrasting(background);
  const accent = kind === 'confirmation' ? '#9cf3c8' : color(theme?.ink, '#ffcf70');
  return { text, width, height, font, background, foreground, accent };
}

function stageCards(width: number, height: number, page: Frame, header: Rect, unit: number) {
  const horizontal = 32 * unit;
  const vertical = Math.max(48 * unit, header.height + 26 * unit);
  // Interior positions stay clear of the caption reserve more often than an edge pin.
  const offsets = [vertical, page.height * .24, page.height * .45, page.height * .65];
  return offsets.flatMap((y) => [page.width - width - horizontal, horizontal, (page.width - width) / 2]
    .map((x): Rect => ({ x, y, width, height })));
}

function attachedMarker(base: MotionSignal, focus: Rect, side: Side, page: Frame, text: string | undefined,
  theme: Roteiro['theme']): MotionSignal {
  const { unit, preset } = base;
  const style = PRESETS[preset];
  const horizontal = side === 'top' || side === 'bottom';
  const outward = side === 'top' || side === 'left' ? -1 : 1;
  const gap = 10 + 15 * unit;
  const span = Math.min((horizontal ? focus.width : focus.height) * .85, style.span * unit);
  const arm = Math.min(style.arm * unit, span * .38);
  const point = (along: number, away: number): Point => horizontal
    ? { x: focus.x + focus.width / 2 + along,
      y: (side === 'top' ? focus.y : focus.y + focus.height) + outward * (gap + away) }
    : { x: (side === 'left' ? focus.x : focus.x + focus.width) + outward * (gap + away),
      y: focus.y + focus.height / 2 + along };
  const half = span / 2;
  const ink = color(theme?.ink, '#ffcf70');
  const marker: Marker = { ink, support: contrasting(ink), stroke: style.stroke * unit,
    brackets: [
      [point(-half + arm, 0), point(-half, 0)], [point(-half, 0), point(-half, arm)],
      [point(half - arm, 0), point(half, 0)], [point(half, 0), point(half, arm)],
    ],
  };
  if (!text) return { ...base, marker };

  const { width, height, ...decoration } = cardStyle('focus', text, page, theme);
  const edge = point(0, Math.max(arm, 28 * unit) + 25 * unit);
  const margin = 26 * unit;
  const box = horizontal
    ? { x: clamp(edge.x - width / 2, margin, page.width - width - margin),
      y: side === 'top' ? edge.y - height : edge.y, width, height }
    : { x: side === 'left' ? edge.x - width : edge.x,
      y: clamp(edge.y - height / 2, margin, page.height - height - margin), width, height };
  const attachment = horizontal
    ? { x: clamp(edge.x, box.x + 12 * unit, box.x + width - 12 * unit), y: edge.y }
    : { x: edge.x, y: clamp(edge.y, box.y + 12 * unit, box.y + height - 12 * unit) };
  return { ...base, card: { ...decoration, box }, marker: { ...marker, leader: [point(0, 0), attachment] } };
}

function safeLayout(candidate: MotionSignal, samples: Sample[], page: Frame) {
  const margin = 24 * candidate.unit;
  return motionBounds(candidate).every((box) =>
    box.x >= margin && box.y >= margin && box.x + box.width <= page.width - margin &&
    box.y + box.height <= page.height - margin &&
    samples.every(({ obstacles }) => obstacles.every((obstacle) => !intersects(box, obstacle))));
}

export function signalEnvelope(signal: MotionSignal, frame: number) {
  const { ramp, travel } = PRESETS[signal.preset];
  const smooth = (value: number) => {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  };
  const entry = smooth((frame - signal.start) / ramp);
  return {
    entry,
    opacity: Math.min(entry, smooth((signal.end - 1 - frame) / ramp)),
    offset: signal.kind === 'chapter' ? (entry - 1) * travel * signal.unit : 0,
  };
}

type Lesson = { roteiro: Roteiro; shots: Shot[]; captures: Record<string, Capture> };

export function planMotion({ roteiro, shots, captures }: Lesson, cues: readonly SpokenPart[]) {
  const planned = new Map<string, ShotMotion>();
  const page = roteiro.frame ?? DEFAULT_FRAME;
  const touch = roteiro.pointer === 'touch';
  const unit = scale(page);
  const config = typeof roteiro.motion === 'object' ? roteiro.motion : undefined;
  const sides: Side[] = page.width < page.height
    ? ['top', 'bottom', 'right', 'left'] : ['right', 'left', 'top', 'bottom'];
  let priorSection: string | undefined;

  shots.forEach((shot, index) => {
    if (shot.first >= shot.last) return;
    const previous = shots[index - 1];
    const section = displayedSection(shot, previous);
    const chapterStart = section !== priorSection;
    priorSection = section;
    const preset = resolveMotion(roteiro.motion, shot.id);
    const result: ShotMotion = { preset, signals: [], skipped: [] };
    planned.set(shot.id, result);
    const skip = (kind: ShotMotion['skipped'][number]['kind'], reason: SkipReason) => {
      result.skipped.push({ kind, reason });
    };
    if (preset === 'off') return skip('all', 'off');
    const capture = captures[shot.id];
    if (!capture || !validBox(capture.box) || (capture.afterBox && !validBox(capture.afterBox))) {
      return skip('all', 'unsupported');
    }
    const settings = PRESETS[preset];
    const header = headerBand(page, roteiro.label ?? 'Tutorial', section);
    const sampleCache = new Map<number, Sample>();
    const sampleWindow = ({ start, end }: Window) => Array.from({ length: end - start }, (_, offset) => {
      const frame = start + offset;
      const cached = sampleCache.get(frame);
      if (cached) return cached;
      const scene = stageFrame(shot, capture, previous && captures[previous.id], frame, page, touch, roteiro.effects);
      const obstacles = exclusions(scene, capture, touch);
      obstacles.push(header, captionBand(page, roteiro.captions?.[shot.id] === 'top', cues, frame / FPS));
      const sample = { focus: scene.focus, fullFrame: scene.fullFrame, obstacles };
      sampleCache.set(frame, sample);
      return sample;
    });
    const windowAvailable = ({ start, end }: Window) =>
      result.signals.every((signal) => end <= signal.start || start >= signal.end);
    const validWindow = (window: Window | undefined) => window && window.end - window.start >= MIN_DURATION;
    const addCard = (kind: 'chapter' | 'confirmation', text: string, window: Window | undefined) => {
      if (!window || !validWindow(window)) return skip(kind, 'window');
      if (!windowAvailable(window)) return skip(kind, 'priority');
      const { width, height, ...decoration } = cardStyle(kind, text, page, roteiro.theme);
      const samples = sampleWindow(window);
      for (const box of stageCards(width, height, page, header, unit)) {
        const signal = { ...window, kind, preset, unit, card: { ...decoration, box } };
        if (safeLayout(signal, samples, page)) {
          result.signals.push(signal);
          return;
        }
      }
      skip(kind, 'collision');
    };

    const confirmation = labelAt(config?.confirmations, shot.id);
    const callout = labelAt(config?.callouts, shot.id);
    const hover = capture.kind === 'apontar';
    const scroll = capture.kind === 'rolagem';
    if (confirmation) {
      if (hover || scroll) skip('confirmation', 'unsupported');
      else if (capture.kind !== 'leitura' && !capture.after) skip('confirmation', 'missing-result');
      else addCard('confirmation', confirmation, confirmationWindow(shot, capture, settings.confirmation, roteiro.effects));
    }

    let focus = focusWindow(shot, capture.kind, settings.focus, roteiro.effects);
    if (focus && chapterStart && capture.kind === 'leitura' && !callout) {
      // Automatic reading markers can wait for an opening card. Authored calls
      // and action windows keep their priority and original timing.
      const start = Math.max(focus.start, shot.first + 4 + settings.chapter);
      const end = Math.min(start + settings.focus, shot.last);
      focus = end - start >= MIN_DURATION ? { start, end } : undefined;
    }
    if (hover || scroll) skip('focus', 'unsupported');
    else if (!focus) skip('focus', 'window');
    else if (!windowAvailable(focus)) skip('focus', 'priority');
    else {
      const samples = sampleWindow(focus);
      if (samples[0].fullFrame) skip('focus', 'unsupported');
      else {
        const base: MotionSignal = { ...focus, kind: 'focus', preset, unit };
        const candidates = (text?: string) => sides.map((side) =>
          attachedMarker(base, samples[0].focus, side, page, text, roteiro.theme));
        const labeled = callout && candidates(callout).find((candidate) => safeLayout(candidate, samples, page));
        const signal = labeled || candidates().find((candidate) => safeLayout(candidate, samples, page));
        if (callout && !labeled) skip('callout', 'collision');
        if (signal) result.signals.push(signal);
        else skip('focus', 'collision');
      }
    }

    if (chapterStart) {
      if (hover || !section.trim()) skip('chapter', 'unsupported');
      else {
        const start = shot.first + 4;
        const limit = shot.first + beforeAction(shot, capture.kind, roteiro.effects);
        const nextSignal = Math.min(limit, ...result.signals.map((signal) => signal.start));
        addCard('chapter', section, { start, end: Math.min(start + settings.chapter, nextSignal) });
      }
    }

    result.signals.sort((a, b) => a.start - b.start);
  });

  return planned;
}
