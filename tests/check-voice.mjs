#!/usr/bin/env node
// Validates the generated narration (public/voz) against the lesson plan.
//
//   node tests/check-voice.mjs
//
// Checks: tempos.json exists and matches roteiro.json line by line; every
// line ends inside its window and before the next line; pause parts rebuild
// the sentence; narracao.wav exists and is long enough; a model record is
// present (real Chatterbox or mock).

import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const mobile = process.argv.includes('--mobile');
const problems = [];
const fail = (message) => problems.push(message);

const roteiro = JSON.parse(readFileSync(resolve(root, mobile ? 'src/roteiro-mobile.json' : 'src/roteiro.json'), 'utf8'));
const voiceDir = resolve(root, 'public', mobile ? 'voz-mobile' : 'voz');
const timingPath = resolve(voiceDir, 'tempos.json');

if (!existsSync(timingPath)) {
  console.error(`FAIL ${voiceDir.replace(/\\/g, '/')}/tempos.json does not exist — run the voice step first (npm run ${mobile ? 'voz:mobile or voz:mock:mobile' : 'voz or voz:mock'}).`);
  process.exit(1);
}
const timing = JSON.parse(readFileSync(timingPath, 'utf8'));

if (timing.duration !== roteiro.duration) fail(`duration ${timing.duration} != roteiro ${roteiro.duration}.`);
if (!Array.isArray(timing.models) || !timing.models.length) fail('no model record in tempos.json.');
timing.models.forEach((model) => { if (!model.model || !model.gpu) fail('model record is incomplete.'); });
if (timing.speech.length !== roteiro.speech.length) fail(`speech count ${timing.speech.length} != roteiro ${roteiro.speech.length}.`);

timing.speech.forEach((cue, index) => {
  const plan = roteiro.speech[index];
  const tag = `speech[${index}] (${cue.id ?? '?'})`;
  if (cue.id !== plan.id || cue.text !== plan.text || cue.start !== plan.start) {
    fail(`${tag}: does not match roteiro.json — regenerate the voice after editing the plan.`);
  }
  if (!(cue.start < cue.end)) fail(`${tag}: end must be after start.`);
  if (cue.end > plan.limit + .025) fail(`${tag}: ends at ${cue.end} but the window ends at ${plan.limit}.`);
  const next = timing.speech[index + 1]?.start ?? roteiro.duration;
  if (cue.end > next) fail(`${tag}: overlaps the next line.`);
  if (cue.parts) {
    if (cue.parts.map((part) => part.text).join(' ') !== cue.text) fail(`${tag}: pause parts do not rebuild the text.`);
    if (cue.parts[0].start !== cue.start) fail(`${tag}: first part must start at the line start.`);
    if (cue.parts.at(-1).end !== cue.end) fail(`${tag}: last part must end at the line end.`);
    cue.parts.forEach((part, partIndex) => {
      if (!(part.start < part.end)) fail(`${tag} part ${partIndex + 1}: empty window.`);
    });
  }
  const wav = resolve(voiceDir, `${cue.id}.wav`);
  if (!existsSync(wav)) fail(`${tag}: public/voz/${cue.id}.wav is missing.`);
});

const narracao = resolve(voiceDir, 'narracao.wav');
if (!existsSync(narracao)) fail('public/voz/narracao.wav is missing.');
else {
  // 48 kHz mono 16-bit -> ~96 KB per second; allow the fade/shrink margin.
  const bytes = statSync(narracao).size;
  if (bytes < roteiro.duration * 48000 * 2 * .9) fail(`narracao.wav looks too short (${bytes} bytes for ${roteiro.duration} s).`);
}

for (const problem of problems) console.error(`FAIL ${problem}`);
if (problems.length) { console.error(`check-voice: ${problems.length} problem(s).`); process.exit(1); }
console.log(`check-voice: OK (${mobile ? 'mobile' : 'desktop'} · ${timing.speech.length} lines, ${timing.models[0].model} on ${timing.models[0].gpu}).`);
