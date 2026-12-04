#!/usr/bin/env node
// Static validation of the lesson plan (and of the captures, once they exist).
//
//   node tests/check-project.mjs           full check (roteiro + captures)
//   node tests/check-project.mjs --plan    only roteiro.json (before capture)
//
// Exits non-zero with a specific message on the first problem found.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateMotion } from '../src/motion-schema.mjs';

const root = resolve(import.meta.dirname, '..');
const mobile = process.argv.includes('--mobile');
const planOnly = process.argv.includes('--plan');
const roteiroPath = resolve(root, mobile ? 'src/roteiro-mobile.json' : 'src/roteiro.json');
const capturesPath = resolve(root, mobile ? 'src/captures-mobile.json' : 'src/captures.json');
const problems = [];
const fail = (message) => problems.push(message);

const roteiro = JSON.parse(readFileSync(roteiroPath, 'utf8'));
const page = roteiro.frame ?? { width: 1920, height: 1080, pageWidth: 1440, pageHeight: 810 };

// Lê só o IHDR de um PNG para conferir a proporção da captura.
function pngSize(file) {
  const buffer = readFileSync(file);
  if (buffer.length < 24 || buffer.toString('hex', 0, 8) !== '89504e470d0a1a0a') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// --- roteiro.json ------------------------------------------------------------
if (!Number.isInteger(roteiro.duration) || roteiro.duration <= 0) fail('duration must be a positive integer (seconds).');
if (roteiro.frame && (roteiro.frame.width % 2 || roteiro.frame.height % 2)) {
  fail('frame width/height must be even (h264 requirement).');
}
if (!Array.isArray(roteiro.chapters) || !roteiro.chapters.length) fail('chapters must be a non-empty list.');
roteiro.chapters.forEach((chapter, index) => {
  if (typeof chapter.at !== 'number' || typeof chapter.title !== 'string' || !chapter.title.trim()) fail(`chapters[${index}] is malformed.`);
  if (index && chapter.at <= roteiro.chapters[index - 1].at) fail(`chapters[${index}].at must be greater than the previous chapter.`);
  if (chapter.at < 0 || chapter.at >= roteiro.duration) fail(`chapters[${index}].at is outside the video.`);
  if (Array.isArray(roteiro.cuts) && !roteiro.cuts.some((cut) => cut[0] === chapter.at)) {
    console.log(`note: chapters[${index}] "${chapter.title}" does not start at a cut (allowed, but a cut is cleaner).`);
  }
});
if (!Array.isArray(roteiro.speech) || !roteiro.speech.length) fail('speech must be a non-empty list.');
const speechIds = new Set();
roteiro.speech.forEach((line, index) => {
  const tag = `speech[${index}] (${line.id ?? '?'})`;
  if (typeof line.id !== 'string' || !line.id.trim()) fail(`${tag}: missing id.`);
  if (speechIds.has(line.id)) fail(`${tag}: duplicate id.`);
  speechIds.add(line.id);
  if (typeof line.text !== 'string' || !line.text.trim()) fail(`${tag}: missing text.`);
  if (typeof line.start !== 'number' || typeof line.limit !== 'number') fail(`${tag}: start/limit must be numbers.`);
  if (!(line.start < line.limit)) fail(`${tag}: start must be lower than limit.`);
  if (index && line.start < roteiro.speech[index - 1].start) fail(`${tag}: start must not go backwards.`);
  const ceiling = roteiro.speech[index + 1]?.start ?? roteiro.duration;
  if (line.limit > ceiling + 1e-9) fail(`${tag}: limit (${line.limit}) overlaps the next line / video end (${ceiling}).`);
  if (line.start >= roteiro.duration) fail(`${tag}: start is outside the video.`);
  for (const pause of line.pauses ?? []) {
    if (typeof pause.at !== 'number' || typeof pause.marker !== 'string' || !line.text.includes(' ' + pause.marker)) {
      fail(`${tag}: pause marker "${pause.marker}" not found in the text.`);
    }
    if (!(line.start < pause.at && pause.at < line.limit)) {
      fail(`${tag}: pause at ${pause.at} must lie strictly inside (${line.start}, ${line.limit}).`);
    }
  }
  // pacing: the pt-BR voice speaks ~0.44-0.50 s per word; the fitter may
  // accelerate a take by at most 1.2x. Hard floor = worst observed pace; a
  // comfortable window is >= 0.55 s per word (printed as TIGHT otherwise).
  const words = line.text.split(/\s+/).length;
  const window = line.limit - line.start - 0.095;
  if (words * 0.50 > window * 1.2) {
    fail(`${tag}: ${words} words need ~${(words * 0.5).toFixed(1)} s but the window is only ${window.toFixed(1)} s.`);
  } else if (words * 0.55 > window) {
    console.log(`TIGHT ${tag}: ${words} words in ${window.toFixed(1)} s — consider a larger window.`);
  }
});
if (!Array.isArray(roteiro.cuts) || !roteiro.cuts.length) fail('cuts must be a non-empty list.');
const cutIds = new Set();
roteiro.cuts.forEach(([at, id, section], index) => {
  if (typeof at !== 'number' || typeof id !== 'string' || typeof section !== 'string') fail(`cuts[${index}] is malformed.`);
  if (cutIds.has(id)) fail(`cuts[${index}]: duplicate capture id "${id}".`);
  cutIds.add(id);
  if (index && at < roteiro.cuts[index - 1][0]) fail(`cuts[${index}].at must not go backwards.`);
  if (at < 0 || at >= roteiro.duration) fail(`cuts[${index}].at is outside the video.`);
});
if (roteiro.cuts[0]?.[0] !== 0) fail('the first cut must be at 0.');
for (const problem of validateMotion(roteiro.motion, cutIds)) fail(problem);

// --- label/theme (opcional) --------------------------------------------------
if (roteiro.label !== undefined && (typeof roteiro.label !== 'string' || !roteiro.label.trim())) {
  fail('label must be a non-empty string.');
}
if (roteiro.theme !== undefined) {
  if (!roteiro.theme || typeof roteiro.theme !== 'object' || Array.isArray(roteiro.theme)) {
    fail('theme must be an object.');
  } else {
    const allowed = new Set(['header', 'headerInk', 'section', 'sectionInk', 'ink', 'success', 'pick', 'pickInk']);
    for (const [key, value] of Object.entries(roteiro.theme)) {
      if (!allowed.has(key)) fail(`theme.${key}: unknown key (allowed: ${[...allowed].join(', ')}).`);
      if (typeof value !== 'string' || !value.trim()) fail(`theme.${key}: must be a CSS color string.`);
    }
  }
}
if (roteiro.captions !== undefined) {
  if (!roteiro.captions || typeof roteiro.captions !== 'object' || Array.isArray(roteiro.captions)) {
    fail('captions must be an object mapping capture ids to "top" or "bottom".');
  } else {
    for (const [id, position] of Object.entries(roteiro.captions)) {
      if (!cutIds.has(id)) fail(`captions.${id}: no cut uses this capture id.`);
      if (position !== 'top' && position !== 'bottom') fail(`captions.${id}: must be "top" or "bottom".`);
    }
  }
}
if (roteiro.effects !== undefined) {
  if (!roteiro.effects || typeof roteiro.effects !== 'object' || Array.isArray(roteiro.effects)) {
    fail('effects must be an object mapping capture ids to a fraction between 0 and 1.');
  } else {
    for (const [id, value] of Object.entries(roteiro.effects)) {
      if (!cutIds.has(id)) fail(`effects.${id}: no cut uses this capture id.`);
      if (typeof value !== 'number' || !(value >= 0 && value <= 1)) fail(`effects.${id}: must be a number between 0 and 1.`);
    }
  }
}

// --- captures.json -----------------------------------------------------------
if (!planOnly && existsSync(capturesPath)) {
  const captures = JSON.parse(readFileSync(capturesPath, 'utf8'));
  const kinds = new Set(['clique', 'leitura', 'texto', 'lista', 'apontar', 'rolagem']);
  for (const [id, cut] of roteiro.cuts.map((cut) => [cut[1], cut])) {
    const capture = captures[id];
    if (!capture) { fail(`cut "${id}" has no capture yet.`); continue; }
    if (!kinds.has(capture.kind)) fail(`capture "${id}": unknown kind "${capture.kind}".`);
    for (const key of ['before', 'box', 'kind']) if (capture[key] === undefined) fail(`capture "${id}": missing "${key}".`);
    const box = capture.box ?? {};
    if (box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0) fail(`capture "${id}": box is outside the page.`);
    if (box.x + box.width > page.pageWidth + 1 || box.y + box.height > page.pageHeight + 1) {
      fail(`capture "${id}": box exceeds the ${page.pageWidth}x${page.pageHeight} capture viewport.`);
    }
    if (['clique', 'texto', 'lista', 'apontar', 'rolagem'].includes(capture.kind) && !capture.after) {
      fail(`capture "${id}" (${capture.kind}): missing "after" image.`);
    }
    const imagePath = resolve(root, 'public', capture.before ?? '');
    if (capture.before && !existsSync(imagePath)) fail(`capture "${id}": PNG missing at public/${capture.before}.`);
    for (const key of ['before', 'after']) {
      const value = capture[key];
      if (!value) continue;
      const file = resolve(root, 'public', value);
      if (!existsSync(file)) continue;
      const size = pngSize(file);
      if (!size) continue;
      const aspect = size.width / size.height;
      if (Math.abs(aspect - page.width / page.height) > 0.01) {
        fail(`capture "${id}" (${key}): PNG ${size.width}x${size.height} does not match the ${page.width}x${page.height} frame aspect.`);
      }
    }
  }
  const unused = Object.keys(captures).filter((id) => !cutIds.has(id));
  if (unused.length) console.log(`note: captures not referenced by any cut: ${unused.join(', ')}`);
} else if (!planOnly) {
  fail(`${mobile ? 'src/captures-mobile.json' : 'src/captures.json'} does not exist yet — run the capture step first.`);
}

for (const problem of problems) console.error(`FAIL ${problem}`);
if (problems.length) {
  const needsCapture = problems.some((problem) => /has no capture yet|does not exist yet|PNG missing/.test(problem));
  console.error(`check-project: ${problems.length} problem(s).`);
  console.error(`PRÓXIMO: ${needsCapture ? 'capture a interface de novo' : 'corrija o roteiro/capturas'} → ${needsCapture ? `npm run capturar${mobile ? ':mobile' : ''}` : `node tests/check-project.mjs${mobile ? ' --mobile' : ''}`}`);
  process.exit(1);
}
console.log(`check-project: OK (${mobile ? 'mobile' : 'desktop'} · roteiro ${roteiro.duration}s, ${roteiro.speech.length} lines, ${roteiro.cuts.length} cuts${planOnly ? ', plan only' : ''}).`);
