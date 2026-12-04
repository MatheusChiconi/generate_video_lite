import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_FRAME, FPS } from '../src/edition.ts';
import { confirmationWindow, firstFrameAt, focusWindow, intersects, motionBounds, planMotion, resolveMotion,
  signalEnvelope } from '../src/motion.ts';
import { MotionLayer } from '../src/MotionLayer.tsx';
import { displayedSection, stageFrame } from '../src/stage.ts';

assert.equal(resolveMotion(), 'off');
assert.equal(resolveMotion({}), 'subtle');
assert.equal(resolveMotion({ preset: 'off', overrides: { save: 'promo' } }, 'save'), 'off');
assert.equal(resolveMotion({ overrides: { save: 'none' } }, 'save'), 'off');
assert.equal(resolveMotion({ preset: 'promo', overrides: { save: 'subtle' } }, 'save'), 'subtle');
assert.equal(resolveMotion({ overrides: {} }, 'constructor'), 'subtle');
assert.equal(firstFrameAt(101, (p) => p >= .25), 25);
assert.equal(firstFrameAt(101, (p) => p > .25), 26);
assert.equal(firstFrameAt(101, (p) => p > 1), 101);

const action = { id: 'action', first: 50, last: 151, section: 'Editar' };
assert.deepEqual(focusWindow(action, 'clique', 36, { action: .5 }), { start: 74, end: 101 });
assert.deepEqual(focusWindow(action, 'texto', 36, { action: .5 }), { start: 74, end: 100 });
assert.deepEqual(focusWindow(action, 'lista', 36, { action: .99 }), { start: 91, end: 127 });
assert.equal(focusWindow(action, 'clique', 36, { action: .1 }), undefined);
assert.equal(focusWindow({ ...action, last: 51 }, 'leitura', 36), undefined);
assert.equal(focusWindow(action, 'apontar', 36), undefined);
assert.equal(focusWindow(action, 'rolagem', 36), undefined);
assert.equal(displayedSection({ ...action, id: 'other-nav' }, { ...action, id: 'first-nav', section: 'Anterior' }), 'Anterior');
assert.equal(confirmationWindow(action, { kind: 'clique' }, 36), undefined);
assert.deepEqual(confirmationWindow({ ...action, last: 231 }, { kind: 'clique', after: 'after.png' }, 36, { action: .5 }),
  { start: 162, end: 198 });

const portrait = { width: 1080, height: 1920, pageWidth: 432, pageHeight: 768 };
const shots = [
  { id: 'menu', section: 'Introdução', first: 0, last: 120 },
  { id: 'meta', section: 'Editar', first: 120, last: 300 },
  { id: 'lista', section: 'Editar', first: 300, last: 460 },
  { id: 'gravado', section: 'Revisão', first: 460, last: 620 },
];
const cues = [{ text: 'Bem-vindo! Vamos editar a meta.', start: .3, end: 10 }];

for (const page of [DEFAULT_FRAME, portrait]) {
  const touch = page.width < page.height;
  const clip = (kind) => ({ kind, before: 'before.png',
    box: { x: page.pageWidth * .42, y: page.pageHeight * .43, width: page.pageWidth * .16, height: 32 } });
  const captures = {
    menu: clip('leitura'), meta: { ...clip('texto'), after: 'after.png' },
    lista: { ...clip('lista'), after: 'after.png', options: ['Norte', 'Sul'], selected: 0 },
    gravado: clip('leitura'),
  };
  const base = { frame: page, pointer: touch ? 'touch' : 'mouse', effects: { meta: .58, lista: .65 } };
  const lesson = (motion, captions, records = captures) => ({ shots, captures: records, roteiro: { ...base, motion, captions } });
  assert.ok([...planMotion(lesson(undefined), cues).values()].every(({ preset, signals }) => preset === 'off' && !signals.length));

  for (const preset of ['subtle', 'promo']) {
    const motion = { preset, callouts: { meta: 'Meta de faturamento' }, confirmations: { gravado: 'Meta salva' } };
    const plan = planMotion(lesson(motion), cues);
    for (const [id, kind, label] of [['menu', 'chapter', 'Introdução'], ['meta', 'focus', 'Meta de faturamento'],
      ['gravado', 'confirmation', 'Meta salva']]) {
      const signal = plan.get(id).signals.find((item) => item.kind === kind);
      assert.equal(signal?.card?.text, label);
      assert.ok(signal.end - signal.start >= 24);
      assert.equal(signalEnvelope(signal, signal.start).opacity, 0);
      assert.equal(signalEnvelope(signal, Math.floor((signal.start + signal.end - 1) / 2)).opacity, 1);
      assert.equal(signalEnvelope(signal, signal.end - 1).opacity, 0);
      if (id === 'menu') assert.ok(signal.start < FPS);
    }

    const samples = [];
    let previousSignal;
    for (const [i, shot] of shots.entries()) {
      for (const signal of plan.get(shot.id).signals) {
        if (previousSignal) {
          assert.ok(signal.start >= previousSignal.end);
          assert.ok(signal.start - previousSignal.start >= Math.ceil(FPS / 3));
        }
        previousSignal = signal;
        const margin = 24 * signal.unit;
        for (let frame = signal.start; frame < signal.end; frame++) {
          const scene = stageFrame(shot, captures[shot.id], captures[shots[i - 1]?.id], frame, page, touch, base.effects);
          if (signal.kind === 'focus') assert.ok(!scene.showChoices);
          for (const box of motionBounds(signal)) {
            assert.ok(box.x >= margin && box.y >= margin && box.x + box.width <= page.width - margin);
            assert.ok(box.y + box.height <= page.height - margin);
            assert.ok(!intersects(box, scene.focus));
          }
          samples.push({ signal, frame });
        }
      }
    }
    const markup = ({ signal, frame }) => renderToStaticMarkup(createElement(MotionLayer, {
      signal, frame, width: page.width, height: page.height,
    }));
    assert.deepEqual([...samples].reverse().map(markup).reverse(), samples.map(markup));

    const disabled = planMotion(lesson({ ...motion, overrides: { gravado: 'none' } }), cues);
    assert.deepEqual(disabled.get('gravado').signals, []);
    const top = Object.fromEntries(shots.map(({ id }) => [id, 'top']));
    const huge = [{ text: '漢'.repeat(66), start: 0, end: 30 }];
    assert.ok([...planMotion(lesson(motion, top), huge).values()].every(({ signals }) => !signals.length));

    const boxed = { ...captures,
      meta: { ...captures.meta, box: { x: 10, y: 0, width: page.pageWidth / 5, height: page.pageHeight * .8 } } };
    const withoutSpace = planMotion(lesson(motion, undefined, boxed), huge);
    assert.ok(withoutSpace.get('meta').skipped.some(({ reason }) => reason === 'collision'));
  }
}
console.log('test-motion: OK (presets, sinais, limites e ordem de frames desktop/mobile).');
