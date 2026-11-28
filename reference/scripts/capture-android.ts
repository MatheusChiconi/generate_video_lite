// Captures a NATIVE Android app for the mobile edition. Requires:
//   * `adb` on PATH (Android platform-tools)
//   * a device or emulator with USB debugging enabled
//
// Usage:
//   node tests/check-adb.mjs                 <- verify device + get the frame
//   npm run capturar:android                 -> runs androidWorkflow() below
//
// How it works (no DOM, so we use the accessibility tree):
//   * `adb exec-out uiautomator dump` gives the visible view hierarchy as XML;
//     each <node> has text / content-desc / resource-id and BOUNDS in
//     physical pixels — that is our "locator" + bounding box;
//   * `adb exec-out screencap -p` gives the screenshot PNG at device
//     resolution;
//   * `adb shell input tap|text|swipe` performs the real interactions.
//
// IMPORTANT limitations (document them in your lesson plan):
//   * `input text` only supports ASCII — no accents. For accented demo data,
//     install the ADBKeyboard IME and switch to it
//     (`adb shell ime enable/com.android.adbkeyboard/.AdbKeyboard`).
//   * Coordinates are PHYSICAL pixels: set the `frame` in
//     src/roteiro-mobile.json to your device resolution (run check-adb.mjs)
//     with pageWidth/pageHeight equal to the same numbers, so SCALE = 1.
//   * Native pickers/spinners differ per app: use tap shots ('clique'), not
//     the 'lista' kind.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import type { Capture, Rect } from '../src/types';

const capturesDir = resolve('public', 'capturas');
mkdirSync(capturesDir, { recursive: true });
const records: Record<string, Capture> = {};
const DEVICE_DUMP = '/sdcard/tutorial_dump.xml';

function adb(args: string[], binary = false) {
  const child = spawnSync('adb', args, { encoding: binary ? 'buffer' : 'utf8', maxBuffer: 128 * 1024 * 1024 });
  if (child.error) throw new Error('adb not found on PATH — install Android platform-tools.');
  if (child.status !== 0) throw new Error(`adb ${args.join(' ')}: ${child.stderr}`);
  return child.stdout;
}

/** Physical resolution of the device (use it as the roteiro frame). */
function screenSize() {
  const out = String(adb(['shell', 'wm', 'size']));
  const match = /Physical size:\s*(\d+)x(\d+)/.exec(out);
  assert(match, out);
  return { width: Number(match[1]), height: Number(match[2]) };
}

/** Visible view hierarchy as XML (accessibility tree). */
function dump() {
  adb(['shell', 'uiautomator', 'dump', DEVICE_DUMP]);
  return String(adb(['exec-out', 'cat', DEVICE_DUMP]));
}

type Selector = { text?: string; desc?: string; id?: string };

/** First <node> matching the selector, with its bounds in physical px. */
function findNode(xml: string, selector: Selector): Rect & { label: string } {
  const wanted = Object.entries(selector).map(([key, value]) => [key, String(value)] as const);
  for (const tag of xml.match(/<node[^>]*>/g) ?? []) {
    const attrs = Object.fromEntries([...tag.matchAll(/(\b[\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    if (!wanted.every(([key, value]) => attrs[key] === value)) continue;
    const bounds = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attrs.bounds ?? '');
    if (!bounds) continue;
    return {
      x: Number(bounds[1]), y: Number(bounds[2]),
      width: Number(bounds[3]) - Number(bounds[1]),
      height: Number(bounds[4]) - Number(bounds[2]),
      label: attrs.text || attrs.desc || attrs['resource-id'] || 'node',
    };
  }
  throw new Error(`No node matches ${JSON.stringify(selector)} — is the app on the expected screen?`);
}

async function sleep(ms: number) {
  return new Promise((done) => setTimeout(done, ms));
}

function savedImage() {
  const buffer = adb(['exec-out', 'screencap', '-p'], true) as Buffer;
  assert(buffer.length > 1000, 'Empty screenshot');
  const name = `${createHash('sha256').update(buffer).digest('hex').slice(0, 16)}.png`;
  const file = resolve(capturesDir, name);
  if (!existsSync(file)) writeFileSync(file, buffer);
  return `capturas/${name}`;
}

function start(id: string, selector: Selector, kind: Capture['kind']) {
  console.log(id);
  assert(!records[id], `Duplicate capture id: ${id}`);
  const xml = dump();
  const node = findNode(xml, selector);
  assert(node.width > 0 && node.height > 0, `${id}: zero-size node ${node.label}`);
  const record: Capture = { before: savedImage(), box: { x: node.x, y: node.y, width: node.width, height: node.height }, kind };
  records[id] = record;
  return { record, node };
}

/** Read a value aloud — verifies the text is on screen, no interaction. */
function observe(id: string, selector: Selector) {
  start(id, selector, 'leitura');
}

/** Real screen tap on the center of the matched node. */
function tap(id: string, selector: Selector, options: { after?: boolean; settle?: number } = {}) {
  const { record, node } = start(id, selector, 'clique');
  const x = node.x + node.width / 2;
  const y = node.y + node.height / 2;
  adb(['shell', 'input', 'tap', String(Math.round(x)), String(Math.round(y))]);
  if (options.after !== false) {
    sleep(options.settle ?? 600);
    record.after = savedImage();
  }
}

/** Tap a field and type ASCII text (%s becomes a space). */
function typeText(id: string, selector: Selector, value: string, options: { settle?: number } = {}) {
  const { record, node } = start(id, selector, 'texto');
  adb(['shell', 'input', 'tap', String(Math.round(node.x + node.width / 2)), String(Math.round(node.y + node.height / 2))]);
  sleep(options.settle ?? 500);
  record.typing = [];
  adb(['shell', 'input', 'text', value.replace(/ /g, '%s')]);
  sleep(400);
  record.after = savedImage();
}

/** Swipe from one node towards another (list scrolling). */
function swipe(id: string, from: Selector, to: Selector) {
  const { record } = start(id, from, 'rolagem');
  const target = findNode(dump(), to);
  const node = { ...record.box };
  const args = [
    String(Math.round(node.x + node.width / 2)), String(Math.round(node.y + node.height / 2)),
    String(Math.round(target.x + target.width / 2)), String(Math.round(target.y + target.height / 2)),
    '400',
  ];
  adb(['shell', 'input', 'swipe', ...args]);
  sleep(600);
  record.after = savedImage();
}

// ---------------------------------------------------------------------------
// YOUR WORKFLOW — one capture id per cut in src/roteiro-mobile.json.
// Selectors come from the uiautomator dump: run `node tests/check-adb.mjs`
// to print the hierarchy and find text/content-desc/resource-id values.

async function androidWorkflow() {
  const size = screenSize();
  console.log(`device ${size.width}x${size.height} — set this as the frame in src/roteiro-mobile.json`);
  // Example (replace with your app's real screens):
  // observe('menu', { desc: 'Open navigation drawer' });
  // tap('abrir-mes', { text: 'Abrir mês' });
  // typeText('meta', { text: 'Meta de faturamento' }, '8400');
  // tap('salvar', { text: 'Salvar metas' });
  // observe('gravado', { text: 'Metas salvas com sucesso' });
  throw new Error('Write your androidWorkflow() first (see the examples above).');
}

async function main() {
  await androidWorkflow();
  writeFileSync(resolve('src/captures-mobile.json'), JSON.stringify(records, null, 2));
  console.log(`${Object.keys(records).length} captures`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
