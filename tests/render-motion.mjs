#!/usr/bin/env node
// Run inside a copied template with the demo captures and mock voice generated.
// Record on the original stage, then verify with the same assets on the candidate.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundle } from '@remotion/bundler';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';

const mode = process.argv[2];
const edition = process.argv[3];
assert.ok(['record', 'verify'].includes(mode) && ['desktop', 'mobile'].includes(edition),
  'Uso: tsx tests/render-motion.mjs record|verify desktop|mobile');
const mobile = edition === 'mobile';
const suffix = mobile ? '-mobile' : '';
const work = resolve('.trabalho', 'motion-audit', edition);
const file = resolve('src', `roteiro${suffix}.json`);
const original = readFileSync(file);
const roteiro = JSON.parse(original);
const timing = JSON.parse(readFileSync(resolve('public', `voz${suffix}`, 'tempos.json'), 'utf8'));
const captures = JSON.parse(readFileSync(resolve('src', `captures${suffix}.json`), 'utf8'));
const inputProps = { edition, timing };
const browserExecutable = process.env.MOTION_CHROME || null;
const fps = 30;
const shots = roteiro.cuts.map(([at, id, section], i) => ({
  id, section, first: Math.round(at * fps), last: Math.round((roteiro.cuts[i + 1]?.[0] ?? roteiro.duration) * fps),
}));
mkdirSync(work, { recursive: true });
const puppeteerInstance = await openBrowser('chrome', { browserExecutable });
const bundles = new Map();

function sampleFrames() {
  return [...new Set(shots.flatMap(({ first, last }) => {
    const length = last - first;
    return length > 0 ? [0, .15, .4, .72, 1].map((share) => first + Math.round(share * (length - 1))) : [];
  }))].sort((a, b) => a - b);
}

async function renderer(name, motion) {
  let prepared = bundles.get(motion);
  if (!prepared) {
    const variant = { ...roteiro };
    if (motion === undefined) delete variant.motion;
    else variant.motion = motion;
    writeFileSync(file, JSON.stringify(variant));
    const serveUrl = await bundle({
      entryPoint: resolve('src/index.tsx'), outDir: resolve(work, 'bundle', motion ?? 'absent'),
    });
    const composition = await selectComposition({ serveUrl, id: 'TutorialVideo', inputProps, puppeteerInstance });
    prepared = { serveUrl, composition };
    bundles.set(motion, prepared);
  }
  const { serveUrl, composition } = prepared;
  const dir = resolve(work, name);
  mkdirSync(dir, { recursive: true });
  return async (frames) => {
    const hashes = {};
    for (const frame of frames) {
      const output = resolve(dir, `${frame}.png`);
      await renderStill({ serveUrl, composition, frame, inputProps, output, imageFormat: 'png',
        scale: .5, puppeteerInstance, overwrite: true });
      const rgba = spawnSync('ffmpeg', ['-v', 'error', '-i', output, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-threads', '1', '-'], {
        maxBuffer: 8 * 1024 * 1024,
      });
      assert.equal(rgba.status, 0, rgba.stderr?.toString() || rgba.error?.message);
      assert.equal(rgba.stdout.length, composition.width * composition.height);
      hashes[frame] = createHash('sha256').update(rgba.stdout).digest('hex');
    }
    return hashes;
  };
}

async function compareFrames(render, frames, expected, label) {
  const actual = await render(frames);
  // Chromium may quantize an antialiased edge differently on a repeated draw.
  // A retry must still match the exact decoded pixels, with no tolerance.
  let pending = frames.filter((frame) => actual[frame] !== expected[frame]);
  for (let attempt = 0; attempt < 3 && pending.length; attempt++) {
    const retry = await render(pending);
    pending = pending.filter((frame) => retry[frame] !== expected[frame]);
  }
  assert.deepEqual(pending, [], `${label}: mismatch in frames ${pending.join(', ')}`);
}

try {
  const manifest = resolve(work, 'baseline.json');
  if (mode === 'record') {
    const hashes = await (await renderer('baseline', undefined))(sampleFrames());
    writeFileSync(manifest, JSON.stringify(hashes, null, 2) + '\n');
    console.log(`motion stills: recorded ${Object.keys(hashes).length} baseline frames (${edition})`);
  } else {
    const baseline = JSON.parse(readFileSync(manifest, 'utf8'));
    const legacyFrames = Object.keys(baseline).map(Number);
    for (const preset of [undefined, 'off']) {
      await compareFrames(await renderer(preset ?? 'absent', preset), legacyFrames, baseline,
        `legacy RGBA in ${edition} (${preset ?? 'absent'})`);
    }

    const { subtitleCues } = await import('../src/edition.ts');
    const { planMotion } = await import('../src/motion.ts');
    for (const preset of ['subtle', 'promo']) {
      const plan = planMotion({ roteiro: { ...roteiro, motion: preset }, shots, captures }, subtitleCues(timing));
      const traces = [...plan.values()].flatMap(({ trace }) => trace ?? []);
      const underlines = [...plan.values()].flatMap(({ underline }) => underline ?? []);
      assert.ok(traces.length > 0 && underlines.length > 0, `${edition} ${preset}: both indications must occur in the demo`);
      const frameOf = (signal) => Math.floor((signal.start + signal.end - 1) / 2);
      const frames = [...new Set([...traces, ...underlines].map(frameOf))].sort((a, b) => a - b);
      const ordered = await (await renderer(preset, preset))(frames);
      const shuffled = [...frames.filter((_, i) => i % 2).reverse(), ...frames.filter((_, i) => i % 2 === 0)];
      await compareFrames(await renderer(`${preset}-shuffled`, preset), shuffled, ordered,
        `frame order in ${edition} (${preset})`);
      const inactive = await (await renderer(`${preset}-control`, 'off'))(frames);
      for (const frame of frames) assert.notEqual(ordered[frame], inactive[frame], `no visible signal at frame ${frame}`);
      console.log(`motion stills: ${edition} ${preset}, ${traces.length} traces and ${underlines.length} underlines`);
    }
    console.log(`motion stills: ${edition} baseline RGBA and frame-order checks passed`);
  }
} finally {
  writeFileSync(file, original);
  await puppeteerInstance.close({ silent: false });
}
