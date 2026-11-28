// Captures the application screens with Playwright and writes:
//   * PNG screenshots  -> public/capturas/<sha256>.png  (deduplicated by hash)
//   * capture records  -> src/captures.json              (consumed by the stage)
//
// Usage:
//   npm run capturar                 -> captures the bundled demo site
//   npm run capturar -- --app URL    -> captures YOUR app (must be already running)
//   npm run capturar -- --serve DIR  -> serves a static folder and captures it
//
// The browser viewport is 1440x810 (16:9) with deviceScaleFactor 1.5, so every
// PNG is 2160x1215 — exactly 16:9 — and fills the 1920x1080 video frame with
// no margins.
//
// FAST mode (TUTORIAL_FAST=1) runs the same interaction checks WITHOUT saving
// PNGs. Use it to iterate on selectors; the produced captures.json is NOT
// renderable in fast mode.

import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { extname, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, type Locator, type Page } from 'playwright';
import type { Capture, Rect } from '../src/types';

const work = resolve('.trabalho');
const mobile = process.argv.includes('--mobile');
// Desktop edition: 1440x810 logical @1.5  -> PNG 2160x1215 (16:9).
// Mobile edition:  432x768  logical @2.5  -> PNG 1080x1920 (9:16, hasTouch).
const PAGE_W = mobile ? 432 : 1440;
const PAGE_H = mobile ? 768 : 810;
const capturesDir = resolve('public', 'capturas');
mkdirSync(work, { recursive: true });
mkdirSync(capturesDir, { recursive: true });
const records: Record<string, Capture> = {};
const fast = process.env.TUTORIAL_FAST === '1';
const appUrl = (() => {
  const index = process.argv.indexOf('--app');
  return index > 0 ? process.argv[index + 1] : null;
})();
const serveDir = (() => {
  const index = process.argv.indexOf('--serve');
  return index > 0 ? resolve(process.argv[index + 1]) : null;
})();

// ---------- tiny helpers ----------------------------------------------------

const freePort = async () => {
  const server = createServer();
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
};

let page: Page;
const q = (selector: string) => page.locator(selector);
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first();
const field = (name: string) => q(`[name="${name}"]`).first();

async function savedImage() {
  if (fast) return 'verificacao';
  const buffer = await page.screenshot({ animations: 'disabled', caret: 'hide', type: 'png' });
  const name = `${createHash('sha256').update(buffer).digest('hex').slice(0, 16)}.png`;
  const file = resolve(capturesDir, name);
  if (!existsSync(file)) writeFileSync(file, buffer);
  return `capturas/${name}`;
}

async function reveal(target: Locator) {
  await target.waitFor({ state: 'visible' });
  await target.evaluate((node) => {
    // Fixed elements (modals, bottom sheets…) must not scroll the page when
    // revealed; scrolling them changes the screenshot behind the overlay.
    let element: Element | null = node;
    let isFixed = false;
    while (element && element !== document.body) {
      if (getComputedStyle(element).position === 'fixed') { isFixed = true; break; }
      element = element.parentElement;
    }
    if (isFixed) return;
    const rect = node.getBoundingClientRect();
    if (rect.top < 12 || rect.bottom > innerHeight - 32 || rect.left < 10 || rect.right > innerWidth - 10) {
      node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    }
  });
  await page.waitForTimeout(fast ? 10 : 70);
}

async function rect(target: Locator): Promise<Rect> {
  const bounds = await target.boundingBox();
  assert(bounds, 'Element has no coordinates');
  const x = Math.max(0, bounds.x);
  const y = Math.max(0, bounds.y);
  return { x, y, width: Math.min(bounds.x + bounds.width, PAGE_W) - x, height: Math.min(bounds.y + bounds.height, PAGE_H) - y };
}

// Touch contexts get real taps; desktop keeps the mouse click.
const engage = (target: Locator) => (mobile ? target.tap() : target.click());

// ---------- capture primitives (one record each) ------------------------------

async function start(id: string, target: Locator, kind: Capture['kind'], shouldReveal = true) {
  console.log(id);
  assert(!records[id], `Duplicate capture id: ${id}`);
  if (shouldReveal) await reveal(target);
  const box = await rect(target);
  assert(box.width > 0 && box.height > 0, id);
  const record: Capture = { before: await savedImage(), box, kind };
  records[id] = record;
  return record;
}

/** Zoom-only shot: nothing moves, the narrator reads what is on screen. */
async function observe(id: string, target: Locator, verify?: RegExp) {
  if (verify) assert.match(await target.innerText(), verify, id);
  await start(id, target, 'leitura');
}

/** Click: cursor travels to the target, clicks (ripple), optionally records
 *  the result image. Use `hiddenAfter` when the click closes the element. */
async function click(id: string, target: Locator, options: { same?: boolean; check?: () => Promise<unknown>; hiddenAfter?: boolean } = {}) {
  const record = await start(id, target, 'clique');
  await engage(target);
  await options.check?.();
  if (options.same) {
    await page.waitForTimeout(250);
    record.after = await savedImage();
    if (!options.hiddenAfter) {
      const afterBox = await rect(target);
      if (afterBox.height > 0 && afterBox.width > 0) record.afterBox = afterBox;
    }
  }
}

/** Hover (tooltips, pie-slice balloons…): cursor glides in, no click ripple. */
async function hover(id: string, target: Locator) {
  const record = await start(id, target, 'apontar');
  await target.hover();
  await page.waitForTimeout(fast ? 10 : 120);
  record.after = await savedImage();
}

/** Type into an input. `selectExisting` presses Ctrl+A first (replace value). */
async function type(id: string, target: Locator, value: string, masked = false, selectExisting = false) {
  const record = await start(id, target, 'texto');
  await engage(target);
  let selection: string[] = [];
  if (selectExisting) {
    await target.press('Control+a');
    selection = [await savedImage()];
  }
  await target.fill('');
  const kind = await target.getAttribute('type');
  if (kind === 'date' || kind === 'month' || kind === 'number') {
    record.typing = [await savedImage()];
    await target.fill(value);
  } else {
    if (!masked) record.typing = [...selection, await savedImage()];
    const stride = Math.max(1, Math.ceil(value.length / 6));
    for (let offset = 0; offset < value.length; offset += stride) {
      await page.keyboard.insertText(value.slice(offset, offset + stride));
      if (offset + stride < value.length && !masked) record.typing!.push(await savedImage());
    }
  }
  await target.blur();
  record.after = await savedImage();
}

/** Choose an option from a native <select>. The stage re-draws the popup. */
async function select(id: string, target: Locator, name: string, visibleOptions?: string[]) {
  const record = await start(id, target, 'lista');
  const actual = await target.locator('option').allTextContents();
  const chosen = actual.indexOf(name);
  assert(chosen >= 0, `${id}: option "${name}" not in [${actual.join(', ')}]`);
  const first = Math.max(0, Math.min(chosen - 2, actual.length - 5));
  record.options = visibleOptions ?? actual.slice(first, first + 5);
  record.selected = record.options.indexOf(name);
  assert(record.selected >= 0, id);
  await engage(target);
  await target.selectOption({ label: name });
  await page.keyboard.press('Escape');
  assert.equal(await target.locator('option:checked').textContent(), name);
  record.after = await savedImage();
}

// ---------- the demo lesson ---------------------------------------------------
// Replace this function with your own workflow when capturing a real app.
// Keep the pattern: one capture id per roteiro cut, with assertions that prove
// the app reached the state the narration will describe.

async function demoWorkflow(base: string) {
  await page.goto(base);
  await observe('menu', q('.main-nav'), /Visão geral.*Metas/s);
  await select('equipe', field('equipe'), 'Norte');
  await click('aplicar', btn('Aplicar'), { same: true, check: () => page.waitForFunction(() =>
    document.querySelector('#stat-valor')!.textContent === 'R$ 9.430,00') });
  await observe('totais', q('#stats'), /R\$ 9\.430,00.*525,00 kg/s);

  const anaRow = () => q('#grade tbody tr').filter({ hasText: 'Ana Ribeiro' });
  await observe('linha', anaRow(), /Ana Ribeiro.*Norte/s);
  await type('meta', anaRow().locator('[data-campo="meta_valor"]'), '8400', false, true);
  assert.equal(await anaRow().locator('[data-campo="meta_valor"]').getAttribute('class'), 'pendente');
  await observe('pendente', q('#mensagem'), /Alterações pendentes/s);
  await click('salvar', btn('Salvar metas'), { same: true,
    check: () => q('#mensagem').getByText('Metas salvas com sucesso').waitFor() });
  await observe('gravado', anaRow(), /Ana Ribeiro/s);
  assert.equal(await anaRow().locator('[data-campo="meta_valor"]').inputValue(), '8400');
  assert.equal(await anaRow().locator('[data-campo="meta_valor"]').getAttribute('class'), 'gravada');
  await observe('final', q('.main-nav'), /Visão geral.*Metas/s);
}

// ---------- bootstrap ---------------------------------------------------------

async function serveDemo() {
  const port = await freePort();
  const root = serveDir ?? resolve('public', 'demo-site');
  const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  };
  const server: Server = createServer(async (req, res) => {
    try {
      const file = resolve(root, req.url === '/' ? 'index.html' : '.' + (req.url ?? '/').split('?')[0]);
      assert(file.startsWith(root), 'Path outside demo folder');
      res.setHeader('content-type', types[extname(file).toLowerCase()] ?? 'application/octet-stream');
      res.end(await readFile(file));
    } catch {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((ready) => server.listen(port, '127.0.0.1', ready));
  return { base: `http://127.0.0.1:${port}/`, close: () => new Promise<void>((done) => server.close(() => done())) };
}

async function main() {
  if (serveDir && !existsSync(serveDir)) {
    throw new Error(`--serve aponta para uma pasta que não existe: ${serveDir}`);
  }
  const demo = appUrl ? null : await serveDemo();
  const base = appUrl ?? demo!.base;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--lang=pt-BR'] });
  try {
    const context = await browser.newContext({
      locale: 'pt-BR', timezoneId: 'America/Sao_Paulo',
      ...(mobile
        ? { viewport: { width: PAGE_W, height: PAGE_H }, deviceScaleFactor: 2.5,
            isMobile: true, hasTouch: true }   // phone profile: PNG 1080x1920
        : { viewport: { width: PAGE_W, height: PAGE_H }, deviceScaleFactor: 1.5, reducedMotion: 'reduce' }),
    });
    page = await context.newPage();
    page.setDefaultTimeout(7000);
    await demoWorkflow(base);
  } finally {
    await browser.close();
    await demo?.close();
  }
  if (!fast) writeFileSync(resolve(mobile ? 'src/captures-mobile.json' : 'src/captures.json'), JSON.stringify(records, null, 2));
  console.log(`${Object.keys(records).length} captures`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
