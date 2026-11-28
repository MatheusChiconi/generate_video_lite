#!/usr/bin/env node
// Diz qual é o PRÓXIMO passo do pipeline, sem o agente precisar adivinhar.
//
//   npm run proximo
//   npm run proximo -- --mobile
//   npm run proximo -- --json
//   npm run proximo -- --mock        (aceita narração mock como válida)
//
// Ele valida o plano e as capturas de verdade (chamando check-project) e usa
// datas de modificação para detectar etapas desatualizadas.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const mobile = args.includes('--mobile');
const json = args.includes('--json');
const allowMock = args.includes('--mock');
const cwd = process.cwd();
const edition = mobile ? 'mobile' : 'desktop';

const paths = {
  roteiro: resolve(cwd, mobile ? 'src/roteiro-mobile.json' : 'src/roteiro.json'),
  simples: resolve(cwd, mobile ? 'src/roteiro-simples-mobile.json' : 'src/roteiro-simples.json'),
  captures: resolve(cwd, mobile ? 'src/captures-mobile.json' : 'src/captures.json'),
  voice: resolve(cwd, mobile ? 'public/voz-mobile' : 'public/voz'),
  preview: resolve(cwd, '.trabalho', `${edition}-previa`, 'previa.mp4'),
  final: resolve(cwd, 'output', `tutorial${mobile ? '-mobile' : ''}.mp4`),
};

const mtime = (file) => (existsSync(file) ? statSync(file).mtimeMs : 0);
const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
const newer = (file, dependencies) => !existsSync(file) || dependencies.some((dep) => mtime(dep) > mtime(file));
const scripts = {
  install: 'npm install',
  plan: `node tests/check-project.mjs --plan${mobile ? ' --mobile' : ''}`,
  capture: `npm run capturar${mobile ? ':mobile' : ''}`,
  voice: allowMock ? `npm run voz:mock${mobile ? ':mobile' : ''}` : `npm run voz${mobile ? ':mobile' : ''}`,
  preview: `npm run previa${mobile ? ':mobile' : ''}`,
  final: `npm run renderizar${mobile ? ':mobile' : ''}`,
  check: `node tests/check-video.mjs${mobile ? ' --mobile' : ''}`,
  compile: `npm run roteiro${mobile ? ':mobile' : ''}`,
};

const sources = [
  paths.roteiro, paths.simples,
  resolve(cwd, 'package.json'), resolve(cwd, 'tsconfig.json'),
  resolve(cwd, 'src/Video.tsx'), resolve(cwd, 'src/video.css'),
  resolve(cwd, 'src/edition.ts'), resolve(cwd, 'src/index.tsx'),
  resolve(cwd, 'src/types.ts'), resolve(cwd, 'src/effects.json'),
  resolve(cwd, 'src/effects.ts'), resolve(cwd, 'scripts/render.ts'),
];
const captureSources = [
  paths.roteiro,
  resolve(cwd, 'scripts/capture.ts'),
  resolve(cwd, 'scripts/capture-android.ts'),
];
const voiceSources = [paths.roteiro, resolve(cwd, 'scripts/voice.py')];

function stop(stage, command, reason, extra = {}) {
  const report = { edition, stage, command, reason, ...extra };
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`PRÓXIMO: ${stage}`);
    console.log(`motivo: ${reason}`);
    console.log(`→ ${command}`);
    if (extra.detail) console.log(extra.detail);
  }
  process.exit(0);
}

function done(reason, extra = {}) {
  const report = { edition, stage: 'done', command: scripts.check, reason, ...extra };
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`PRONTO: ${paths.final.replace(cwd + '\\', '').replace(cwd + '/', '')}`);
    console.log(`motivo: ${reason}`);
    console.log(`valide com: ${scripts.check}`);
  }
  process.exit(0);
}

function runCheck(file, checkArgs) {
  const child = spawnSync(process.execPath, [file, ...checkArgs], { cwd, encoding: 'utf8', windowsHide: true });
  const text = `${child.stdout ?? ''}\n${child.stderr ?? ''}`.trim();
  const firstFail = text.split('\n').find((line) => line.startsWith('FAIL '));
  return { ok: child.status === 0, output: text, firstFail, status: child.status };
}

// 1. Dependências.
if (!existsSync(resolve(cwd, 'node_modules'))) {
  stop('instalar dependências', scripts.install, 'node_modules ausente');
}

// 2. Roteiro (o "compilador" da fase 2 pode ter deixado o compilado velho).
if (!existsSync(paths.roteiro)) {
  stop('criar roteiro', scripts.plan, 'roteiro da edição não existe');
}
if (existsSync(paths.simples) && mtime(paths.simples) > mtime(paths.roteiro)) {
  stop('compilar roteiro', scripts.compile, 'roteiro-simples.json mudou depois do roteiro compilado');
}
const plan = runCheck('tests/check-project.mjs', ['--plan', ...(mobile ? ['--mobile'] : [])]);
if (!plan.ok) {
  stop('corrigir roteiro', scripts.plan, plan.firstFail ?? 'check-project --plan falhou', { detail: plan.output });
}

// 3. Capturas.
const roteiro = readJson(paths.roteiro);
const captures = readJson(paths.captures);
const cutIds = (roteiro?.cuts ?? []).map((cut) => cut[1]);
const missing = !captures || cutIds.filter((id) => !captures[id]).length > 0;
if (missing) {
  stop('capturar interface', scripts.capture, 'captures.json ausente ou sem todas as capturas do roteiro');
}
if (newer(paths.captures, captureSources)) {
  stop('capturar interface', scripts.capture, 'roteiro ou scripts/capture.ts mudou depois das capturas');
}
const fullCheck = runCheck('tests/check-project.mjs', mobile ? ['--mobile'] : []);
if (!fullCheck.ok) {
  stop('corrigir capturas', `node tests/check-project.mjs${mobile ? ' --mobile' : ''}`,
    fullCheck.firstFail ?? 'check-project falhou', { detail: fullCheck.output });
}

// 4. Narração.
const timing = readJson(resolve(paths.voice, 'tempos.json'));
if (!timing) {
  stop('gerar narração', scripts.voice, 'tempos.json não existe');
}
if (newer(resolve(paths.voice, 'tempos.json'), voiceSources)) {
  stop('gerar narração', scripts.voice, 'roteiro ou scripts/voice.py mudou depois da narração');
}
if (!allowMock && timing.voice === 'mock') {
  stop('gerar narração real', scripts.voice, 'narração atual é mock (use --mock para aceitar nos testes)');
}

// 5. Preview, render final e validação.
const voiceDep = resolve(paths.voice, 'tempos.json');
if (newer(paths.preview, [...sources, paths.captures, voiceDep])) {
  stop('renderizar preview', scripts.preview, 'preview ausente ou desatualizado em relação a roteiro/capturas/narração');
}
if (newer(paths.final, [...sources, paths.captures, voiceDep, paths.preview])) {
  stop('renderizar final', scripts.final, 'MP4 final ausente ou desatualizado');
}
done('MP4 final existe e está mais novo que todas as dependências');
