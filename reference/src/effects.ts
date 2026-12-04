// Frações de tempo dos efeitos (fonte única, lida também por check-sync/quadros).
// `roteiro.effects[shotId]` tem prioridade sobre os overrides deste arquivo.

import config from './effects.json';
import type { CaptureKind } from './types';

const overrides = config.overrides as Record<string, number>;
const defaults = config.defaults as Record<string, number>;

export const EFFECT_CONFIG = config;

/** Fração do shot em que o cursor/toque executa a ação principal. */
export const effectFraction = (
  id: string,
  kind: CaptureKind,
  effects?: Record<string, number>,
) => effects?.[id] ?? overrides[id] ?? defaults[kind] ?? 0.3;

/** Momento em que a opção de um <select> é escolhida. */
export const listEndFraction = (durationInFrames: number) =>
  durationInFrames <= config.listCutoffFrames ? config.listPick : config.listPickLong;

export const shotProgress = (local: number, duration: number) => local / Math.max(1, duration - 1);
export const listHasClosed = (progress: number, listEnd: number) => progress >= listEnd + .025;
export const textEndFraction = (effect: number) => Math.max(effect + .11, .76);
export const clickHasSwapped = (progress: number, effect: number) => progress > effect + .12;

/** Instante real da ação: a escolha da lista acontece no fim do popup. */
export const actionFraction = (
  id: string,
  kind: CaptureKind,
  durationInFrames: number,
  effects?: Record<string, number>,
) => kind === 'lista'
  ? listEndFraction(durationInFrames)
  : effectFraction(id, kind, effects);
