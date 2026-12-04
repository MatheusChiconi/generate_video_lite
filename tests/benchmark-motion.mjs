#!/usr/bin/env node
// Run in an isolated copy with demo captures and mock narration. Uses the normal preview CLI.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';

const edition = process.argv[2];
const count = Number(process.argv[3] ?? 7);
assert.ok(['desktop', 'mobile'].includes(edition) && Number.isInteger(count) && count >= 1,
  'Uso: node tests/benchmark-motion.mjs desktop|mobile [trios]');
const suffix = edition === 'mobile' ? '-mobile' : '';
const file = resolve('src', `roteiro${suffix}.json`);
const original = readFileSync(file);
const roteiro = JSON.parse(original);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const presets = ['off', 'subtle', 'promo'];
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function preview(preset) {
  const motion = { ...(typeof roteiro.motion === 'object' ? roteiro.motion : {}), preset };
  writeFileSync(file, JSON.stringify({ ...roteiro, motion }));
  const start = performance.now();
  const run = spawnSync(npm, ['run', `previa${edition === 'mobile' ? ':mobile' : ''}`], {
    stdio: ['ignore', 'inherit', 'inherit'], shell: process.platform === 'win32',
  });
  const seconds = (performance.now() - start) / 1000;
  assert.equal(run.status, 0, run.error?.message || `preview ${edition}/${preset}: ${run.signal ?? run.status}`);
  const args = ['tests/check-video.mjs', '--previa', ...(suffix ? ['--mobile'] : [])];
  const verify = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(verify.status, 0, verify.error?.message || verify.stdout + verify.stderr);
  console.log(`${edition} ${preset}: ${seconds.toFixed(2)}s`);
  return seconds;
}

try {
  console.log(`motion benchmark: aquecendo os previews de ${edition}`);
  for (const preset of presets) preview(preset);
  const trios = [];
  for (let i = 0; i < count; i++) {
    console.log(`motion benchmark: trio ${i + 1}/${count} (${edition})`);
    trios.push(Object.fromEntries(presets.map((_, j) => {
      const preset = presets[(i + j) % presets.length];
      return [preset, preview(preset)];
    })));
  }
  const samples = {
    subtle: trios.map((row) => row.subtle / row.off - 1),
    promo: trios.map((row) => row.promo / row.off - 1),
    subtleVsPromo: trios.map((row) => row.subtle / row.promo - 1),
  };
  const summary = Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, {
    median: median(values), min: Math.min(...values), max: Math.max(...values),
  }]));
  const passed = summary.subtle.median <= .10 && summary.promo.median <= .10 && summary.subtleVsPromo.median < 0;
  const dir = resolve('.trabalho', 'motion-audit', edition);
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'performance.json'), JSON.stringify({ trios, summary, passed }, null, 2) + '\n');
  console.log(JSON.stringify({ summary, passed }, null, 2));
  if (!passed) process.exitCode = 1;
} finally {
  writeFileSync(file, original);
}
