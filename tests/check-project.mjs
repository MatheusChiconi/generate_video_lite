#!/usr/bin/env node
// Static validation of the lesson plan (and of the captures, once they exist).
//
//   node tests/check-project.mjs           full check (roteiro + captures)
//   node tests/check-project.mjs --plan    only roteiro.json (before capture)
//
// Exits non-zero with a specific message on the first problem found.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const mobile = process.argv.includes('--mobile');
const planOnly = process.argv.includes('--plan');
const roteiroPath = resolve(root, mobile ? 'src/roteiro-mobile.json' : 'src/roteiro.json');
const capturesPath = resolve(root, mobile ? 'src/captures-mobile.json' : 'src/captures.json');
const problems = [];
const fail = (message) => problems.push(message);

const roteiro = JSON.parse(readFileSync(roteiroPath, 'utf8'));
const page = roteiro.frame ?? { width: 1920, height: 1080, pageWidth: 1440, pageHeight: 810 };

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
  }
  const unused = Object.keys(captures).filter((id) => !cutIds.has(id));
  if (unused.length) console.log(`note: captures not referenced by any cut: ${unused.join(', ')}`);
} else if (!planOnly) {
  fail(`${mobile ? 'src/captures-mobile.json' : 'src/captures.json'} does not exist yet — run the capture step first.`);
}

for (const problem of problems) console.error(`FAIL ${problem}`);
if (problems.length) { console.error(`check-project: ${problems.length} problem(s).`); process.exit(1); }
console.log(`check-project: OK (${mobile ? 'mobile' : 'desktop'} · roteiro ${roteiro.duration}s, ${roteiro.speech.length} lines, ${roteiro.cuts.length} cuts${planOnly ? ', plan only' : ''}).`);
