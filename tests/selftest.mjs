#!/usr/bin/env node
// END-TO-END SELF-TEST — roda o pipeline inteiro em uma CÓPIA isolada.
//
// Antes ele regravava src/captures*.json e trocava a narração real por mock.
// Agora o teste acontece em .trabalho/selftest/<edition>, então o projeto real
// fica intocado. Em caso de falha a cópia é mantida para inspeção.
//
//   npm run testar
//   npm run testar:mobile
//   npm run testar -- --keep      (mantém a cópia mesmo em caso de sucesso)
//
// O teste usa a voz MOCK (silêncio com tempos válidos), sem GPU e sem modelos.

import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { delimiter, resolve, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const mobile = process.argv.includes('--mobile');
const keep = process.argv.includes('--keep');
const tag = mobile ? 'mobile' : 'desktop';
const workspace = resolve(root, '.trabalho', 'selftest', tag);
const shell = process.platform === 'win32';

// --- cópia isolada -----------------------------------------------------------
rmSync(workspace, { recursive: true, force: true });
mkdirSync(workspace, { recursive: true });

const entries = ['src', 'scripts', 'tests', 'public', 'package.json', 'tsconfig.json', '.gitignore', 'package-lock.json'];
for (const entry of entries) {
  const source = resolve(root, entry);
  if (!existsSync(source)) continue;
  cpSync(source, resolve(workspace, entry), {
    recursive: true,
    filter: (file) => {
      const rel = relative(root, file).replace(/\\/g, '/');
      if (rel.startsWith('public/capturas') || rel.startsWith('public/voz')) return false;
      if (rel.split('/')[0] === 'demo-promocional') return false;
      return true;
    },
  });
}

// Node encontra node_modules nos diretórios acima; o PATH garante o tsx.
const bin = resolve(root, 'node_modules', '.bin');
const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` };

// --- etapas -------------------------------------------------------------------
const steps = mobile ? [
  ['compilador de roteiro', 'node tests/test-roteiro.mjs'],
  ['plano bem formado', 'node tests/check-project.mjs --plan --mobile'],
  ['captura do demo (perfil de telefone)', 'npm run capturar:mobile'],
  ['capturas conferem com o plano', 'node tests/check-project.mjs --mobile'],
  ['narração mock (sem GPU)', 'npm run voz:mock:mobile'],
  ['tempos de narração válidos', 'node tests/check-voice.mjs --mobile'],
  ['sincronia fala → ação', 'node tests/check-sync.mjs --mobile'],
  ['preview retrato', 'npm run previa:mobile'],
  ['validação do preview', 'node tests/check-video.mjs --previa --mobile'],
] : [
  ['compilador de roteiro', 'node tests/test-roteiro.mjs'],
  ['plano bem formado', 'node tests/check-project.mjs --plan'],
  ['captura do demo', 'npm run capturar'],
  ['capturas conferem com o plano', 'node tests/check-project.mjs'],
  ['narração mock (sem GPU)', 'npm run voz:mock'],
  ['tempos de narração válidos', 'node tests/check-voice.mjs'],
  ['sincronia fala → ação', 'node tests/check-sync.mjs'],
  ['preview', 'npm run previa'],
  ['validação do preview', 'node tests/check-video.mjs --previa'],
];

console.log(`SELFTEST — pipeline ${tag} completo em modo mock`);
console.log(`workspace isolado: ${workspace}\n`);
let failed = false;
for (const [label, command] of steps) {
  process.stdout.write(`==> ${label} ... `);
  const child = spawnSync(command, {
    cwd: workspace, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell, env,
  });
  if (child.status !== 0) {
    console.log('FALHOU\n');
    if (child.error) console.error(child.error);
    console.error(child.stdout ?? '');
    console.error(child.stderr ?? '');
    console.error(`SELFTEST FALHOU na etapa: ${label}`);
    failed = true;
    break;
  }
  const tail = (child.stdout || '').trim().split('\n').filter(Boolean).at(-1) ?? 'ok';
  console.log(tail);
}

if (!failed) {
  console.log(`\nSELFTEST PASSED — o pipeline ${tag} funciona de ponta a ponta.`);
  console.log('O projeto real não foi alterado (capturas, voz e output continuam intactos).');
  if (!keep) {
    rmSync(workspace, { recursive: true, force: true });
    console.log('workspace temporário removido (use --keep para guardar).');
  } else {
    console.log(`workspace mantido em ${workspace}`);
  }
} else {
  console.error(`\nworkspace mantido para inspeção: ${workspace}`);
  process.exit(1);
}
