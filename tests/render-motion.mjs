#!/usr/bin/env node
// Run inside a copied template with the demo captures and mock voice generated.
// Record on the original stage, then verify with the same assets on the candidate.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundle } from '@remotion/bundler';
import { openBrowser, renderMedia, renderStill, selectComposition } from '@remotion/renderer';

const mode = process.argv[2];
const edition = process.argv[3];
const baselineRepeats = Number(process.argv[4] ?? 1);
assert.ok(['record', 'verify', 'compare'].includes(mode) && ['desktop', 'mobile'].includes(edition),
  'Uso: tsx tests/render-motion.mjs record|verify|compare desktop|mobile [repetições do baseline]');
assert.ok(Number.isSafeInteger(baselineRepeats) && baselineRepeats >= 1
  && (mode === 'record' || baselineRepeats === 1), 'Informe um número positivo de repetições no modo record.');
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

function variantFor(preset) {
  const variant = { ...roteiro };
  if (preset === undefined) delete variant.motion;
  else variant.motion = { ...(typeof roteiro.motion === 'object' ? roteiro.motion : {}), preset };
  return variant;
}

async function prepare(motion) {
  let prepared = bundles.get(motion);
  if (!prepared) {
    writeFileSync(file, JSON.stringify(variantFor(motion)));
    const serveUrl = await bundle({
      entryPoint: resolve('src/index.tsx'), outDir: resolve(work, 'bundle', motion ?? 'absent'),
    });
    const composition = await selectComposition({ serveUrl, id: 'TutorialVideo', inputProps, puppeteerInstance });
    prepared = { serveUrl, composition };
    bundles.set(motion, prepared);
  }
  return prepared;
}

async function renderer(name, motion) {
  const { serveUrl, composition } = await prepare(motion);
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
  const matches = (frame, hash) => Array.isArray(expected[frame])
    ? expected[frame].includes(hash) : hash === expected[frame];
  const actual = await render(frames);
  // Chromium may quantize an antialiased edge differently on a repeated draw.
  // A retry must still match the exact decoded pixels, with no tolerance.
  let pending = frames.filter((frame) => !matches(frame, actual[frame]));
  for (let attempt = 0; attempt < 3 && pending.length; attempt++) {
    const retry = await render(pending);
    pending = pending.filter((frame) => !matches(frame, retry[frame]));
  }
  assert.deepEqual(pending, [], `${label}: mismatch in frames ${pending.join(', ')}`);
}

const landmarks = [
  { id: 'menu', kind: 'chapter', label: 'Introdução' },
  { id: 'meta', kind: 'focus', label: 'Meta de faturamento' },
  { id: 'gravado', kind: 'confirmation', label: 'Meta salva' },
];

async function demoSignals(preset) {
  const { subtitleCues } = await import('../src/edition.ts');
  const { planMotion } = await import('../src/motion.ts');
  const plan = planMotion({ roteiro: variantFor(preset), shots, captures }, subtitleCues(timing));
  return landmarks.map(({ id, kind, label }) => {
    const signal = plan.get(id)?.signals.find((cue) => cue.kind === kind);
    assert.ok(signal && signal.card?.text === label, `${edition}/${preset}: missing ${kind} on ${id}`);
    assert.ok(signal.end - signal.start >= 24, `${edition}/${preset}: ${kind} is too brief`);
    if (id === 'menu') assert.ok(signal.start < fps, `${edition}/${preset}: chapter starts after the first second`);
    return signal;
  });
}

function ffmpeg(args) {
  const result = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
}

async function renderComparison() {
  const subtle = await demoSignals('subtle');
  const promo = await demoSignals('promo');
  const ranges = landmarks.map(({ id }, index) => {
    const shot = shots.find((candidate) => candidate.id === id);
    return [
      Math.max(shot.first, Math.min(subtle[index].start, promo[index].start) - 10),
      Math.min(shot.last - 1, Math.max(subtle[index].end, promo[index].end) + 16),
    ];
  });
  const compareDir = resolve(work, 'comparison');
  mkdirSync(compareDir, { recursive: true });
  for (const preset of ['off', 'subtle', 'promo']) {
    const { serveUrl, composition } = await prepare(preset);
    for (const [index, frameRange] of ranges.entries()) {
      await renderMedia({ serveUrl, composition, inputProps, puppeteerInstance, frameRange,
        outputLocation: resolve(compareDir, `${preset}-${index}.mp4`), codec: 'h264',
        scale: .5, concurrency: 2, pixelFormat: 'yuv420p', x264Preset: 'ultrafast', overwrite: true });
    }
    const list = resolve(compareDir, `${preset}.txt`);
    writeFileSync(list, ranges.map((_, index) => `file '${preset}-${index}.mp4'`).join('\n') + '\n');
    ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart',
      resolve(compareDir, `${preset}.mp4`)]);
  }
  writeFileSync(resolve(compareDir, 'ranges.json'), JSON.stringify({ edition, fps, ranges }, null, 2) + '\n');
  console.log(`motion comparison: ${compareDir} (off, subtle, promo)`);
}

try {
  const manifest = resolve(work, 'baseline.json');
  if (mode === 'record') {
    const samples = sampleFrames();
    const render = await renderer('baseline', undefined);
    const variants = new Map(samples.map((frame) => [frame, new Set()]));
    for (let repeat = 0; repeat < baselineRepeats; repeat++) {
      const batch = await render(samples);
      for (const frame of samples) variants.get(frame).add(batch[frame]);
    }
    const hashes = Object.fromEntries([...variants].map(([frame, observed]) => [
      frame, observed.size === 1 ? [...observed][0] : [...observed],
    ]));
    writeFileSync(manifest, JSON.stringify(hashes, null, 2) + '\n');
    console.log(`motion stills: recorded ${samples.length} baseline frames × ${baselineRepeats} (${edition})`);
  } else if (mode === 'compare') {
    await renderComparison();
  } else {
    const baseline = JSON.parse(readFileSync(manifest, 'utf8'));
    const legacyFrames = Object.keys(baseline).map(Number);
    for (const preset of [undefined, 'off']) {
      await compareFrames(await renderer(preset ?? 'absent', preset), legacyFrames, baseline,
        `legacy RGBA in ${edition} (${preset ?? 'absent'})`);
    }

    for (const preset of ['subtle', 'promo']) {
      const signals = await demoSignals(preset);
      const frameOf = (signal) => Math.floor((signal.start + signal.end - 1) / 2);
      const frames = signals.map(frameOf);
      const ordered = await (await renderer(preset, preset))(frames);
      const shuffled = [...frames.filter((_, i) => i % 2).reverse(), ...frames.filter((_, i) => i % 2 === 0)];
      await compareFrames(await renderer(`${preset}-shuffled`, preset), shuffled, ordered,
        `frame order in ${edition} (${preset})`);
      const inactive = await (await renderer(`${preset}-control`, 'off'))(frames);
      for (const frame of frames) assert.notEqual(ordered[frame], inactive[frame], `no visible signal at frame ${frame}`);
      console.log(`motion stills: ${edition} ${preset}, abertura, chamada e confirmação`);
    }
    console.log(`motion stills: ${edition} baseline RGBA and frame-order checks passed`);
  }
} finally {
  writeFileSync(file, original);
  await puppeteerInstance.close({ silent: false });
}
