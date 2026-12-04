#!/usr/bin/env node
// Compila um roteiro "simples" (beats) no roteiro completo:
// tempos, janelas de fala, cortes, capítulos e efeitos.
//
//   npm run roteiro           (src/roteiro-simples.json -> src/roteiro.json)
//   npm run roteiro:mobile    (src/roteiro-simples-mobile.json -> src/roteiro-mobile.json)
//   npm run roteiro -- --dry-run
//   npm run roteiro -- --no-check
//
// Formato de entrada:
// {
//   "frame": {...}, "pointer": "mouse", "label": "Nexo", "theme": {...},
//   "beats": [
//     { "capture": "home", "section": "Introdução",
//       "text": "Conheça o painel.", "pauses": [{ "marker": "e digite" }] },
//     { "capture": "kpis", "section": "Visão geral", "text": "..." }
//   ]
// }
//
// Um beat sem `text` é um respiro visual. `gap` adiciona segundos ao shot.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateMotion } from '../src/motion-schema.mjs';

const args = process.argv.slice(2);
const mobile = args.includes('--mobile');
const dry = args.includes('--dry-run');
const noCheck = args.includes('--no-check');
const root = resolve(import.meta.dirname, '..');
const input = resolve(root, mobile ? 'src/roteiro-simples-mobile.json' : 'src/roteiro-simples.json');
const output = resolve(root, mobile ? 'src/roteiro-mobile.json' : 'src/roteiro.json');

const fail = (message) => {
  console.error(`FAIL ${message}`);
  console.error(`PRÓXIMO: corrija ${input.replace(root + '\\', '').replace(root + '/', '')} e rode de novo.`);
  process.exit(1);
};
const round = (value, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const words = (text) => text.trim().split(/\s+/).filter(Boolean);

if (args.includes('--help') || args.includes('-h')) {
  console.log('Uso: node scripts/roteiro.mjs [--mobile] [--dry-run] [--no-check]\nLeia o topo do arquivo para o formato de entrada.');
  process.exit(0);
}
if (!existsSync(input)) {
  fail(`roteiro simples não encontrado: ${input}`);
}

const simple = JSON.parse(readFileSync(input, 'utf8').replace(/^\uFEFF/, ''));
const beats = simple.beats;
if (!Array.isArray(beats) || !beats.length) fail('beats must be a non-empty array.');

let cursor = 0;
let lastSection = null;
const cuts = [];
const speech = [];
const chapters = [];
const effects = {};
const ids = new Set();

beats.forEach((beat, index) => {
  const tag = `beats[${index}]`;
  const capture = typeof beat.capture === 'string' ? beat.capture.trim() : '';
  if (!capture) fail(`${tag}: missing capture id.`);
  if (ids.has(capture)) fail(`${tag}: duplicate capture "${capture}" (cut ids must be unique).`);
  ids.add(capture);

  const section = String(beat.section ?? lastSection ?? 'Demonstração').trim() || 'Demonstração';
  if (section !== lastSection) {
    chapters.push({ at: round(cursor), title: section });
    lastSection = section;
  }

  const text = typeof beat.text === 'string' ? beat.text.trim() : '';
  const count = text ? words(text).length : 0;
  const gap = Number.isFinite(Number(beat.gap)) ? Math.max(0, Number(beat.gap)) : 0;
  const start = cursor + 0.3;
  const window = count ? Math.max(1.2, count * 0.55 + 0.35) : 0;
  const duration = count
    ? Math.max(3.2, window + 3.2 + gap)
    : Math.max(2.0, 2.4 + gap);

  if (count) {
    // A ação cai depois da janela de fala (com folga para o estado "after").
    const effect = clamp((start - cursor + window + 0.5) / duration, 0.3, 0.9);
    effects[capture] = round(effect, 3);

    const pauses = [];
    for (const pause of beat.pauses ?? []) {
      const marker = typeof pause.marker === 'string' ? pause.marker : '';
      const atMarker = text.indexOf(' ' + marker);
      if (!marker || atMarker < 0) fail(`${tag}: pause marker "${marker}" not found in the text.`);
      let at = pause.at;
      if (typeof at !== 'number' || !Number.isFinite(at)) {
        const before = words(text.slice(0, atMarker)).length;
        const estimate = count * 0.5;
        at = round(start + (before / count) * estimate);
      }
      if (!(start < at && at < start + window)) {
        fail(`${tag}: pause at ${at} must lie strictly inside (${round(start)}, ${round(start + window)}).`);
      }
      pauses.push({ at, marker });
    }

    speech.push({
      id: capture,
      start: round(start),
      limit: round(start + window),
      text,
      ...(pauses.length ? { pauses } : {}),
    });
  }

  cuts.push([round(cursor), capture, section]);
  cursor += duration;
});

const duration = Math.ceil(cursor + 0.6);
const motionProblems = validateMotion(simple.motion, ids);
if (motionProblems.length) fail(motionProblems.join('\nFAIL '));
const roteiro = {
  duration,
  ...(simple.referenceSeed !== undefined ? { referenceSeed: simple.referenceSeed } : {}),
  ...(simple.reference ? { reference: simple.reference } : {}),
  ...(simple.frame ? { frame: simple.frame } : {}),
  ...(simple.pointer ? { pointer: simple.pointer } : {}),
  ...(simple.label ? { label: simple.label } : {}),
  ...(simple.theme ? { theme: simple.theme } : {}),
  ...(simple.captions ? { captions: simple.captions } : {}),
  motion: simple.motion ?? 'subtle',
  chapters,
  speech,
  cuts,
  effects,
};

if (dry) {
  console.log(JSON.stringify(roteiro, null, 2));
  process.exit(0);
}

writeFileSync(output, JSON.stringify(roteiro, null, 2) + '\n', 'utf8');
console.log(`roteiro escrito: ${output.replace(root + '\\', '').replace(root + '/', '')} · ${duration}s · ${speech.length} falas · ${cuts.length} cortes`);

if (!noCheck) {
  const check = spawnSync(process.execPath,
    ['tests/check-project.mjs', '--plan', ...(mobile ? ['--mobile'] : [])],
    { cwd: root, encoding: 'utf8' });
  const text = `${check.stdout ?? ''}\n${check.stderr ?? ''}`.trim();
  if (check.status !== 0) {
    console.error(text);
    console.error('FAIL o roteiro compilado não passou no check-project --plan.');
    process.exit(1);
  }
  console.log(text.split('\n').filter(Boolean).at(-1));
}
