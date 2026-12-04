#!/usr/bin/env node
// Teste do compilador de roteiro: compila fixtures desktop e mobile e valida
// tempos, cortes, capítulos, efeitos e pausas.

import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const repo = resolve(import.meta.dirname, '..');
// No repositório da skill, o projeto-modelo fica em reference/; em um projeto
// copiado, scripts/ e tests/ estão lado a lado na raiz.
const project = existsSync(join(repo, 'scripts/roteiro.mjs')) ? repo : join(repo, 'reference');
const checkScript = existsSync(join(project, 'tests/check-project.mjs'))
  ? join(project, 'tests/check-project.mjs')
  : join(repo, 'tests/check-project.mjs');
const work = mkdtempSync(join(tmpdir(), 'skill-roteiro-'));
const simple = (extra = {}) => ({
  beats: [
    { capture: 'home', section: 'Introdução', text: 'Conheça o painel de vendas.' },
    { capture: 'meta', section: 'Editar', text: 'Clique na meta e digite oito mil e quatrocentos.',
      pauses: [{ marker: 'e digite' }] },
    { capture: 'final', section: 'Encerramento' },
  ],
  ...extra,
});

function compile(edition) {
  const input = edition === 'mobile' ? 'src/roteiro-simples-mobile.json' : 'src/roteiro-simples.json';
  const output = edition === 'mobile' ? 'src/roteiro-mobile.json' : 'src/roteiro.json';
  const args = edition === 'mobile' ? ['scripts/roteiro.mjs', '--mobile'] : ['scripts/roteiro.mjs'];
  const result = spawnSync(process.execPath, args, { cwd: work, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(readFileSync(join(work, output), 'utf8'));
}

function validate(roteiro, edition) {
  assert.ok(Number.isInteger(roteiro.duration) && roteiro.duration > 0);
  assert.equal(roteiro.cuts[0][0], 0);
  assert.equal(new Set(roteiro.cuts.map((cut) => cut[1])).size, roteiro.cuts.length);
  assert.equal(roteiro.chapters[0].at, 0);
  assert.ok(roteiro.speech.length >= 2);
  roteiro.speech.forEach((line, index) => {
    assert.ok(line.start < line.limit, `${line.id}: empty window`);
    const next = roteiro.speech[index + 1]?.start ?? roteiro.duration;
    assert.ok(line.limit <= next, `${line.id}: overlaps next line`);
  });
  for (const [id, effect] of Object.entries(roteiro.effects)) {
    assert.ok(roteiro.cuts.some((cut) => cut[1] === id), `${id}: effect without cut`);
    assert.ok(effect >= 0.3 && effect <= 0.9, `${id}: effect out of range`);
  }
  const pause = roteiro.speech.find((line) => line.id === 'meta')?.pauses?.[0];
  assert.ok(pause && pause.marker === 'e digite', 'pause was not preserved');
  assert.ok(pause.at > 0, 'pause time missing');
  if (edition === 'mobile') {
    assert.equal(roteiro.pointer, 'touch');
    assert.equal(roteiro.frame.width, 1080);
  }
}

try {
  mkdirSync(join(work, 'scripts'), { recursive: true });
  mkdirSync(join(work, 'tests'), { recursive: true });
  mkdirSync(join(work, 'src'), { recursive: true });
  copyFileSync(join(project, 'scripts/roteiro.mjs'), join(work, 'scripts/roteiro.mjs'));
  copyFileSync(join(project, 'src/motion-schema.mjs'), join(work, 'src/motion-schema.mjs'));
  copyFileSync(checkScript, join(work, 'tests/check-project.mjs'));

  writeFileSync(join(work, 'src/roteiro-simples.json'), JSON.stringify(simple(), null, 2));
  writeFileSync(join(work, 'src/roteiro-simples-mobile.json'), JSON.stringify(simple({
    pointer: 'touch',
    frame: { width: 1080, height: 1920, pageWidth: 432, pageHeight: 768 },
  }), null, 2));

  const desktop = compile('desktop');
  validate(desktop, 'desktop');
  assert.equal(desktop.motion, 'subtle');
  const mobile = compile('mobile');
  validate(mobile, 'mobile');
  assert.equal(mobile.motion, 'subtle');

  const desktopInput = join(work, 'src/roteiro-simples.json');
  const desktopOutput = join(work, 'src/roteiro.json');
  const explicit = {
    overrides: { meta: 'none', home: 'promo' },
    callouts: { meta: 'Meta de faturamento' },
    confirmations: { final: 'Meta salva' },
  };
  writeFileSync(desktopInput, JSON.stringify(simple({ motion: explicit })));
  assert.deepEqual(compile('desktop').motion, explicit);
  const before = readFileSync(desktopOutput, 'utf8');
  writeFileSync(desktopInput, JSON.stringify(simple({ motion: 'off' })));
  const dryRun = spawnSync(process.execPath, ['scripts/roteiro.mjs', '--dry-run'], { cwd: work, encoding: 'utf8' });
  assert.equal(dryRun.status, 0, dryRun.stderr);
  assert.equal(JSON.parse(dryRun.stdout).motion, 'off');
  assert.equal(readFileSync(desktopOutput, 'utf8'), before);

  for (const motion of [null, [], 'none', { preset: 'none' }, { duration: 10 },
    { overrides: [] }, { overrides: { meta: null } }, { preset: 'off', overrides: { missing: 'promo' } },
    { callouts: [] }, { callouts: { meta: ' ' } }, { callouts: { meta: 'á'.repeat(33) } },
    { confirmations: { final: false } }, { preset: 'off', confirmations: { missing: 'Salvo' } }]) {
    writeFileSync(desktopInput, JSON.stringify(simple({ motion })));
    for (const option of ['--dry-run', '--no-check']) {
      const result = spawnSync(process.execPath, ['scripts/roteiro.mjs', option], { cwd: work, encoding: 'utf8' });
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /FAIL motion/);
      assert.match(result.stderr, /PRÓXIMO:/);
      assert.equal(result.stdout, '');
      assert.equal(readFileSync(desktopOutput, 'utf8'), before);
    }
  }
  writeFileSync(desktopOutput, JSON.stringify({ ...desktop, motion: { overrides: { missing: 'none' } } }));
  const check = spawnSync(process.execPath, ['tests/check-project.mjs', '--plan'], { cwd: work, encoding: 'utf8' });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /motion\.overrides\["missing"\].*ID de corte/);

  console.log(`test-roteiro: OK (desktop ${desktop.duration}s, mobile ${mobile.duration}s, ${desktop.cuts.length} cortes, pausa preservada).`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
