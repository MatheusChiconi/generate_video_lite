import { DEFAULT_FRAME, FPS } from './edition';
import type { Shot } from './edition';
import { clickHasSwapped, effectFraction, listEndFraction, listHasClosed, shotProgress, textEndFraction } from './effects';
import { cameraDuration, displayedSection, stageFrame } from './stage';
import type { Capture, Frame, Motion, MotionPreset, Rect, Roteiro, SpokenPart } from './types';

const PRESETS = {
  subtle: { frames: 7, ramp: 2, length: 32, share: .35 },
  promo: { frames: 11, ramp: 3, length: 56, share: .65 },
} as const;

type ActivePreset = keyof typeof PRESETS;
type Side = 'top' | 'bottom' | 'right' | 'left';
const SIDES: Side[] = ['top', 'bottom', 'right', 'left'];
const START_GAP = Math.ceil(FPS / 3);

type Signal = Readonly<{
  start: number;
  end: number;
  preset: ActivePreset;
  ink: string;
  support: string;
}>;
export type TraceSignal = Signal & Readonly<{ side: Side; length: number; unit: number }>;
export type UnderlineSignal = Signal & Readonly<{ share: number; unit: number }>;
type ShotMotion = Readonly<{ trace?: TraceSignal; underline?: UnderlineSignal }>;
type StageFrame = ReturnType<typeof stageFrame>;

export function resolveMotion(motion?: Motion, id?: string): MotionPreset {
  if (motion === undefined || typeof motion === 'string') return motion ?? 'off';
  const global = motion.preset ?? 'subtle';
  if (global === 'off') return 'off';
  const overrides = motion.overrides;
  const local = id !== undefined && overrides && Object.hasOwn(overrides, id) ? overrides[id] : undefined;
  return local === 'none' ? 'off' : local ?? global;
}

// Search the actual predicate, preserving strict comparisons at fractional boundaries.
export function firstFrameAt(duration: number, reached: (progress: number) => boolean) {
  let start = 0, end = duration;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (reached(shotProgress(middle, duration))) end = middle;
    else start = middle + 1;
  }
  return start;
}

export function traceWindow(shot: Shot, kind: Capture['kind'], frames: number, effects?: Roteiro['effects']) {
  const duration = shot.last - shot.first;
  if (duration <= 1 || kind === 'apontar' || kind === 'rolagem') return;
  const settled = Math.ceil(cameraDuration(duration));
  let start = settled;
  let end = start + frames;
  if (kind !== 'leitura') {
    const effect = effectFraction(shot.id, kind, effects);
    const listEnd = listEndFraction(duration);
    end = firstFrameAt(duration, (p) => kind === 'clique' ? p > effect || clickHasSwapped(p, effect)
      : kind === 'lista' ? p >= effect || listHasClosed(p, listEnd)
      : p >= effect || p >= textEndFraction(effect));
    start = end - frames;
  }
  if (start < settled || end > duration) return;
  return { start: shot.first + start, end: shot.first + end };
}

const scale = (page: Frame) => Math.min(page.width, page.height) / 1080;
const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const expand = (box: Rect, pad: number): Rect => ({
  x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad,
});
const validBox = (box: Rect) => Object.values(box).every(Number.isFinite) && box.width > 0 && box.height > 0;
const latin = /^[\x20-\x7e\xa1-\xff]*$/u;

function captionLines(text: string, width: number, font: number) {
  const normalized = text.normalize('NFC');
  if (!/^[\p{Script=Latin}0-9 .,!?]*$/u.test(normalized)) return Math.max(1, [...normalized].length);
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

function headerBand(page: Frame, label: string, section: string) {
  const labels = [label, section, 'Dados fictícios'].map((text) => text.normalize('NFC'));
  const widths = labels.map((text, index) => {
    const font = [24, 20, 16][index];
    return [...text].reduce((sum, char) => sum + font * (char === ' ' ? .6 : 1.25), 0);
  });
  const oneLine = labels.every((text) => latin.test(text)) && widths.reduce((sum, w) => sum + w, 112) <= page.width - 36;
  const lines = oneLine ? 1 : Math.max(1, ...labels.map((text) => [...text].length));
  const headerScale = page.width < 1300 ? 1.35 : 1;
  return { oneLine, rect: { x: 0, y: 0, width: page.width,
    height: (14 + 48 * lines + 12) * headerScale + 8 * scale(page) } };
}

function signalColors(themeColor?: string) {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(themeColor ?? '')?.[1];
  if (!hex) return { ink: '#fff', support: '#000' };
  const rgb = hex.length === 3 ? [...hex].map((char) => char + char).join('') : hex;
  const luminance = [.2126, .7152, .0722].reduce((sum, weight, i) => {
    const channel = Number.parseInt(rgb.slice(2 * i, 2 * i + 2), 16) / 255;
    return sum + weight * (channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  }, 0);
  const onBlack = (luminance + .05) / .05;
  const onWhite = 1.05 / (luminance + .05);
  return { ink: '#' + rgb, support: onBlack >= onWhite ? '#000' : '#fff' };
}

function exclusions(scene: StageFrame, capture: Capture, touch: boolean): Rect[] {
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
    boxes.push({
      x: scene.cursor.x - Math.max(touch ? 19 : 2, radius),
      y: scene.cursor.y - Math.max(touch ? 19 : 2, radius),
      width: Math.max(touch ? 19 : 2, radius) + Math.max(touch ? 19 : 24, radius),
      height: Math.max(touch ? 19 : 2, radius) + Math.max(touch ? 19 : 38, radius),
    });
  }
  return boxes;
}

export function traceAnchor(focus: Rect, side: Side, length: number, unit: number) {
  const horizontal = side === 'top' || side === 'bottom';
  const gap = 10 + 10 * unit; // Existing spotlight paint envelope plus graphic margin.
  if (horizontal) return {
    x: focus.x + (focus.width - length) / 2,
    y: side === 'top' ? focus.y - gap : focus.y + focus.height + gap,
    angle: 0,
  };
  return {
    x: side === 'left' ? focus.x - gap : focus.x + focus.width + gap,
    y: focus.y + (focus.height - length) / 2,
    angle: 90,
  };
}

export function traceEnvelope(focus: Rect, trace: Pick<TraceSignal, 'side' | 'length' | 'unit'>): Rect {
  const { x, y, angle } = traceAnchor(focus, trace.side, trace.length, trace.unit);
  return expand({ x, y, width: angle ? 0 : trace.length, height: angle ? trace.length : 0 }, 4 * trace.unit);
}

export function signalEnvelope(signal: Signal, frame: number) {
  const ramp = PRESETS[signal.preset].ramp;
  const smooth = (value: number) => {
    const t = Math.min(1, Math.max(0, value));
    return t * t * (3 - 2 * t);
  };
  const entry = smooth((frame - signal.start) / ramp);
  return { entry, opacity: Math.min(entry, smooth((signal.end - 1 - frame) / ramp)) };
}

type Lesson = { roteiro: Roteiro; shots: Shot[]; captures: Record<string, Capture> };

export function planMotion({ roteiro, shots, captures }: Lesson, cues: readonly SpokenPart[]) {
  const planned = new Map<string, ShotMotion>();
  if (resolveMotion(roteiro.motion) === 'off') return planned;
  const page = roteiro.frame ?? DEFAULT_FRAME;
  const touch = roteiro.pointer === 'touch';
  const unit = scale(page);
  const margin = 24 * unit;
  let priorSection: string | undefined;
  let lastSignal: Signal | undefined;

  shots.forEach((shot, index) => {
    if (shot.first >= shot.last) return;
    const previous = shots[index - 1];
    const section = displayedSection(shot, previous);
    const sectionChanged = priorSection !== undefined && section !== priorSection;
    priorSection = section;
    const preset = resolveMotion(roteiro.motion, shot.id);
    const capture = captures[shot.id];
    if (preset === 'off' || !capture || !validBox(capture.box) || shot.last - shot.first <= 1) return;
    if (capture.afterBox && !validBox(capture.afterBox)) return;

    const settings = PRESETS[preset];
    const header = headerBand(page, roteiro.label ?? 'Tutorial', section);
    const frames = (start: number, end: number) => Array.from({ length: end - start }, (_, offset) => {
      const frame = start + offset;
      const scene = stageFrame(shot, capture, previous && captures[previous.id], frame, page, touch, roteiro.effects);
      const obstacles = exclusions(scene, capture, touch);
      obstacles.push(captionBand(page, roteiro.captions?.[shot.id] === 'top', cues, frame / FPS));
      return { scene, obstacles };
    });
    const canStart = (at: number) => !lastSignal || (at >= lastSignal.end && at - lastSignal.start >= START_GAP);
    let underline: UnderlineSignal | undefined;
    const underlineEnd = shot.first + settings.frames;
    if (sectionChanged && header.oneLine && capture.kind !== 'apontar' && underlineEnd <= shot.last &&
      canStart(shot.first) && frames(shot.first, underlineEnd).every(({ obstacles }) =>
        obstacles.every((box) => !intersects(box, header.rect)))) {
      underline = { start: shot.first, end: underlineEnd, preset, share: settings.share, unit,
        ...signalColors(roteiro.theme?.sectionInk) };
      lastSignal = underline;
    }

    let trace: TraceSignal | undefined;
    const window = traceWindow(shot, capture.kind, settings.frames, roteiro.effects);
    if (window && canStart(window.start)) {
      const samples = frames(window.start, window.end);
      if (samples.every(({ scene }) => !scene.fullFrame)) {
        for (const side of SIDES) {
          const edge = side === 'top' || side === 'bottom' ? 'width' : 'height';
          const length = Math.min(settings.length * unit,
            ...samples.map(({ scene }) => scene.focus[edge] * settings.share));
          if (length < 4 * unit) continue;
          const candidate = { ...window, preset, unit, side, length, ...signalColors(roteiro.theme?.ink) };
          const fits = samples.every(({ scene, obstacles }) => {
            const box = traceEnvelope(scene.focus, candidate);
            return box.x >= margin && box.y >= margin &&
              box.x + box.width <= page.width - margin && box.y + box.height <= page.height - margin &&
              !intersects(box, header.rect) && obstacles.every((obstacle) => !intersects(box, obstacle));
          });
          if (fits) {
            trace = candidate;
            lastSignal = candidate;
            break;
          }
        }
      }
    }
    if (trace || underline) planned.set(shot.id, { trace, underline });
  });
  return planned;
}
