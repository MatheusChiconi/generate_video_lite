#!/usr/bin/env node
// Smoke test for NATIVE Android capture. Run it BEFORE using
// scripts/capture-android.ts. Verifies, in order:
//   1. adb is on PATH;
//   2. exactly one device/emulator is connected (USB debugging on);
//   3. the accessibility dump works (uiautomator);
//   4. one screenshot is readable;
//   5. prints the physical resolution — use it as the `frame` in
//      src/roteiro-mobile.json (width/height AND pageWidth/pageHeight).
//
//   node tests/check-adb.mjs

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const adb = (args, binary = false) =>
  spawnSync('adb', args, { encoding: binary ? 'buffer' : 'utf8', maxBuffer: 128 * 1024 * 1024 });
const fail = (message) => { console.error(`FAIL ${message}`); process.exit(1); };

const which = adb(['--version']);
if (which.error || which.status !== 0) fail('adb not found — install Android platform-tools and add it to PATH.');
console.log('adb: ' + String(which.stdout).split('\n')[0]);

const devices = String(adb(['devices']).stdout)
  .split('\n').slice(1).map((line) => line.trim()).filter((line) => line && !line.startsWith('*'));
if (!devices.length) fail('no device with USB debugging — connect one (or start the emulator) and retry.');
if (devices.length > 1) fail(`several devices attached (${devices.length}) — disconnect all but one.`);
console.log('device: ' + devices[0]);

const size = String(adb(['shell', 'wm', 'size']).stdout);
const match = /Physical size:\s*(\d+)x(\d+)/.exec(size);
if (!match) fail(`could not read the screen size: ${size.trim()}`);
const [width, height] = [Number(match[1]), Number(match[2])];
console.log(`screen: ${width}x${height}`);

const dumped = adb(['shell', 'uiautomator', 'dump', '/sdcard/tutorial_dump.xml']);
if (dumped.status !== 0) fail('uiautomator dump failed — the device must stay awake and unlocked.');
const xml = String(adb(['exec-out', 'cat', '/sdcard/tutorial_dump.xml']).stdout);
const nodes = (xml.match(/<node/g) ?? []).length;
if (!nodes) fail('dump has no <node> elements.');
console.log(`dump: ${nodes} visible nodes`);

const shot = adb(['exec-out', 'screencap', '-p'], true);
if (!(shot.stdout?.length > 1000)) fail('screencap returned no image data.');
const buffer = Buffer.from(shot.stdout);
const file = resolve(root, 'public', 'capturas', `${createHash('sha256').update(buffer).digest('hex').slice(0, 16)}.png`);
mkdirSync(resolve(root, 'public', 'capturas'), { recursive: true });
writeFileSync(file, buffer);
console.log(`screenshot: ${buffer.length} bytes -> ${file}`);

console.log('\ncheck-adb: OK. Set the mobile edition frame to:');
console.log(`  "frame": { "width": ${width}, "height": ${height}, "pageWidth": ${width}, "pageHeight": ${height} }`);
console.log('(adb coordinates are physical pixels, so page == frame and SCALE = 1.)');
