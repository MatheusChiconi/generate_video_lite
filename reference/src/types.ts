// Shared types for the whole pipeline.
// Coordinates (Rect) are in LOGICAL PAGE PIXELS: the capture viewport is
// 1440 x 810, and Playwright reports bounding boxes in that space.

export type Rect = { x: number; y: number; width: number; height: number };

// A capture is ONE interaction with the app, photographed by scripts/capture.ts.
//   clique  – cursor moves to the box and clicks (ripple + optional `after` image)
//   leitura – nothing moves; the camera just zooms on the box while narrating
//   texto   – cursor clicks an input and types `typing` frames, then `after`
//   lista   – cursor opens a native <select>; the popup is drawn by the stage
//   apontar – cursor moves onto a target and hovers (e.g. tooltip/balloon demos)
//   rolagem – animated vertical scroll using `scrollFrames`
export type CaptureKind = 'clique' | 'leitura' | 'texto' | 'lista' | 'apontar' | 'rolagem';

export type Capture = {
  before: string;                 // PNG path under public/, state BEFORE the action
  box: Rect;                      // where the action happens
  kind: CaptureKind;
  after?: string;                 // PNG AFTER the action (click result, hover balloon…)
  afterBox?: Rect;                // new box of the target after the action, when it moves
  typing?: string[];              // progressive PNG frames while typing
  scrollFrames?: string[];        // progressive PNG frames while scrolling
  options?: string[];             // visible <option> labels (lista)
  selected?: number;              // index of the chosen option inside `options`
};

export type Speech = { id: string; start: number; limit: number; text: string;
  // Optional: split this line into takes so the part starting with `marker`
  // is spoken exactly at `at` (when its control is highlighted on screen).
  pauses?: { at: number; marker: string }[]; };
export type Chapter = { at: number; title: string };

export type Frame = {
  width: number;        // video frame width  (e.g. 1080 portrait, 1920 desktop)
  height: number;       // video frame height (e.g. 1920 portrait, 1080 desktop)
  pageWidth: number;    // capture logical width  (adb/physical: use device px)
  pageHeight: number;   // capture logical height
};

// Optional per-project look. Unset values fall back to the burgundy default.
export type Theme = {
  header?: string;      // background of the app-name chip
  headerInk?: string;   // text color of the app-name chip
  section?: string;     // background of the section chip
  sectionInk?: string;  // text color of the section chip
  ink?: string;         // spotlight ring / accent
  success?: string;     // spotlight ring for confirmed states
  pick?: string;        // re-drawn <select> chosen background
  pickInk?: string;     // re-drawn <select> chosen text
};

// The lesson script. Write this FIRST; everything else follows it.
export type MotionPreset = 'off' | 'subtle' | 'promo';
export type MotionShotOverride = MotionPreset | 'none';
export type Motion = MotionPreset | {
  preset?: MotionPreset;
  overrides?: Record<string, MotionShotOverride>;
  callouts?: Record<string, string>;
  confirmations?: Record<string, string>;
};

export type Roteiro = {
  duration: number;               // total seconds of the video
  frame?: Frame;                  // default: 1920x1080 over a 1440x810 page
  pointer?: 'mouse' | 'touch';    // touch = fingertip cursor with tap ripple
  label?: string;                 // app-name chip (default: "Tutorial")
  theme?: Theme;                  // optional brand colors
  referenceSeed?: number;         // seed used by the TTS reference/take generation
  reference?: string;              // reference sentence (kept for tooling/QA)
  effects?: Record<string, number>; // per-shot action fraction (overrides src/effects.json)
  captions?: Record<string, 'top' | 'bottom'>; // per-shot caption placement (safe area)
  motion?: Motion;                  // optional graphics, absent in a compiled lesson means off
  chapters: Chapter[];            // navigation chapters embedded in the MP4
  speech: Speech[];               // narration: id + window [start, limit] + text
  cuts: [number, string, string][]; // [second, captureId, sectionLabel]
};

export type SpokenPart = { text: string; start: number; end: number };
export type Caption = SpokenPart & { id: string; parts?: SpokenPart[] };

// Written by scripts/voice.py after assembling the narration track.
export type Timing = {
  duration: number;
  speech: Caption[];
  models: { model: string; gpu: string }[];
};
