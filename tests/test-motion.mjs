import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_FRAME, EDITIONS, FPS, subtitleCues } from '../src/edition.ts';
import { firstFrameAt, planMotion, resolveMotion, signalEnvelope, traceEnvelope, traceWindow } from '../src/motion.ts';
import { MotionTrace, SectionUnderline } from '../src/MotionLayer.tsx';
import { displayedSection, stageFrame } from '../src/stage.ts';

assert.equal(resolveMotion(), 'off');
assert.equal(resolveMotion({}), 'subtle');
assert.equal(resolveMotion({ preset: 'off', overrides: { save: 'promo' } }, 'save'), 'off');
assert.equal(resolveMotion({ overrides: { save: 'none' } }, 'save'), 'off');
assert.equal(resolveMotion({ preset: 'promo', overrides: { save: 'off' } }, 'save'), 'off');
assert.equal(resolveMotion({ preset: 'promo', overrides: { save: 'subtle' } }, 'save'), 'subtle');
assert.equal(resolveMotion({ overrides: {} }, 'constructor'), 'subtle');
assert.equal(firstFrameAt(101, (p) => p >= .25), 25);
assert.equal(firstFrameAt(101, (p) => p > .25), 26);
assert.equal(firstFrameAt(101, (p) => p > 1), 101);

const shot = { id: 'action', first: 50, last: 151, section: 'Editar' };
assert.deepEqual(traceWindow(shot, 'clique', 7, { action: .5 }), { start: 94, end: 101 });
assert.deepEqual(traceWindow(shot, 'texto', 7, { action: .5 }), { start: 93, end: 100 });
assert.deepEqual(traceWindow(shot, 'lista', 7, { action: .99 }), { start: 120, end: 127 });
assert.equal(traceWindow(shot, 'clique', 7, { action: .1 }), undefined);
assert.equal(traceWindow({ ...shot, last: 51 }, 'leitura', 7), undefined);
assert.equal(traceWindow(shot, 'apontar', 7), undefined);
assert.equal(traceWindow(shot, 'rolagem', 7), undefined);
assert.equal(displayedSection({ ...shot, id: 'other-nav' }, { ...shot, id: 'first-nav', section: 'Anterior' }), 'Anterior');

const timing = { duration: 82, speech: [{ id: 'voice', text: 'Uma legenda curta.', start: 0, end: 1 }], models: [] };
for (const [edition, data] of Object.entries(EDITIONS)) {
  const page = data.roteiro.frame ?? DEFAULT_FRAME;
  const cues = subtitleCues(timing);
  assert.equal(planMotion(data, cues).size, 0, 'existing lessons do not animate');
  for (const preset of ['subtle', 'promo']) {
    const roteiro = { ...data.roteiro, motion: preset };
    const plan = planMotion({ ...data, roteiro }, cues);
    const signals = [...plan.values()].flatMap(({ underline, trace }) => [underline, trace].filter(Boolean));
    assert.ok(signals.length);
    const samples = [];
    for (const [i, signal] of signals.entries()) {
      const previous = signals[i - 1];
      if (previous) {
        assert.ok(signal.start >= previous.end);
        assert.ok(signal.start - previous.start >= Math.ceil(FPS / 3));
      }
      assert.equal(signal.end - signal.start, preset === 'subtle' ? 7 : 11);
      const mid = Math.floor((signal.start + signal.end - 1) / 2);
      assert.equal(signalEnvelope(signal, signal.start).opacity, 0);
      assert.equal(signalEnvelope(signal, mid).opacity, 1);
      assert.equal(signalEnvelope(signal, signal.end - 1).opacity, 0);
    }
    for (const [id, settings] of plan) {
      if (settings.underline) {
        const signal = settings.underline;
        for (let frame = signal.start; frame < signal.end; frame++) {
          samples.push({ frame, element: () => createElement(SectionUnderline, { signal, frame }) });
        }
      }
      if (!settings.trace) continue;
      const index = data.shots.findIndex((candidate) => candidate.id === id);
      const previous = data.shots[index - 1];
      const capture = data.captures[id];
      const safe = 24 * settings.trace.unit;
      for (let frame = settings.trace.start; frame < settings.trace.end; frame++) {
        const { focus, showChoices } = stageFrame(data.shots[index], capture,
          previous && data.captures[previous.id], frame, page, roteiro.pointer === 'touch', roteiro.effects);
        const box = traceEnvelope(focus, settings.trace);
        assert.ok(!showChoices);
        assert.ok(box.x >= safe && box.y >= safe);
        assert.ok(box.x + box.width <= page.width - safe && box.y + box.height <= page.height - safe);
        assert.ok(box.x + box.width <= focus.x || box.x >= focus.x + focus.width ||
          box.y + box.height <= focus.y || box.y >= focus.y + focus.height, `${edition}/${id}/${frame}`);
        samples.push({ frame, element: () => createElement(MotionTrace, {
          signal: settings.trace, focus, frame, width: page.width, height: page.height,
        }) });
      }
    }
    samples.sort((a, b) => a.frame - b.frame);
    const ordered = samples.map(({ element }) => renderToStaticMarkup(element()));
    const reversed = [...samples].reverse().map(({ element }) => renderToStaticMarkup(element()));
    assert.deepEqual(reversed.reverse(), ordered, 'motion markup is independent of frame order');

    const oneActive = { ...roteiro, motion: { preset, overrides: Object.fromEntries(
      data.shots.slice(0, -1).map(({ id }) => [id, 'none']),
    ) } };
    assert.ok([...planMotion({ ...data, roteiro: oneActive }, cues).keys()].every((id) => id === data.shots.at(-1).id));
    const allTop = { ...roteiro, captions: Object.fromEntries(data.shots.map(({ id }) => [id, 'top'])) };
    const longCues = [{ text: '漢'.repeat(66), start: 0, end: data.roteiro.duration }];
    assert.equal(planMotion({ ...data, roteiro: allTop }, longCues).size, 0, 'uncertain caption geometry is reserved');
  }
}
console.log('test-motion: OK (presets, timelines, cadência, legendas e geometria desktop/mobile).');
