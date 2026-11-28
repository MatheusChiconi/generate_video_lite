#!/usr/bin/env node
// END-TO-END SELF-TEST — the fastest way for an agent (or a human) to learn
// and verify the whole pipeline on a brand-new machine.
//
// It runs, in order:
//   1. check-project --plan   (lesson plan is well formed)
//   2. npm run capturar       (Playwright captures the demo site, real PNGs)
//   3. check-project          (captures match the plan)
//   4. npm run voz:mock       (silent narration with REAL timings — no GPU)
//   5. check-voice            (timings are valid)
//   6. npm run previa         (Remotion + FFmpeg render the 960x540 preview)
//   7. check-video --previa   (ffprobe + decode pass on the preview)
//
// Everything passes => the machine is ready to produce a real narrated video.
// The same commands, with `voz` instead of `voz:mock` and `renderizar`
// instead of `previa`, produce the final subtitled MP4.

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const mobile = process.argv.includes('--mobile');
const tag = mobile ? 'mobile' : 'desktop';
const shell = process.platform === 'win32';   // npm.cmd needs a shell on Windows
const steps = mobile ? [
  ['plan is well formed', 'node tests/check-project.mjs --plan --mobile'],
  ['capture the demo site (phone profile)', 'npm run capturar:mobile'],
  ['captures match the plan', 'node tests/check-project.mjs --mobile'],
  ['mock narration (no GPU)', 'npm run voz:mock:mobile'],
  ['narration timings are valid', 'node tests/check-voice.mjs --mobile'],
  ['render the portrait preview', 'npm run previa:mobile'],
  ['validate the preview', 'node tests/check-video.mjs --previa --mobile'],
] : [
  ['plan is well formed', 'node tests/check-project.mjs --plan'],
  ['capture the demo site', 'npm run capturar'],
  ['captures match the plan', 'node tests/check-project.mjs'],
  ['mock narration (no GPU)', 'npm run voz:mock'],
  ['narration timings are valid', 'node tests/check-voice.mjs'],
  ['render the preview', 'npm run previa'],
  ['validate the preview', 'node tests/check-video.mjs --previa'],
];

console.log(`SELFTEST — full ${tag} pipeline in mock mode\n`);
for (const [label, command] of steps) {
  process.stdout.write(`==> ${label} ... `);
  const child = spawnSync(command, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell });
  if (child.status !== 0) {
    console.log('FAILED\n');
    if (child.error) console.error(child.error);
    console.error(child.stdout ?? '');
    console.error(child.stderr ?? '');
    console.error(`SELFTEST FAILED at step: ${label}`);
    process.exit(1);
  }
  const tail = (child.stdout || '').trim().split('\n').filter(Boolean).at(-1) ?? 'ok';
  console.log(tail);
}
console.log(`\nSELFTEST PASSED — the ${tag} pipeline works end to end.`);
console.log(mobile
  ? 'Next: point the capture at your mobile web app, or use scripts/capture-android.ts for native apps.'
  : 'Next: point the capture at your app, write your own roteiro.json and run the real voice step.');
