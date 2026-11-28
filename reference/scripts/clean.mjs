#!/usr/bin/env node
// Limpa artefatos por categoria, de forma explícita.
//
//   npm run limpar                 -> só previews/bundles/quadros em .trabalho
//   npm run limpar -- --tts        -> venv + pesos + cache do uv
//   npm run limpar -- --deps       -> node_modules
//   npm run limpar -- --output     -> output/ (MP4/SRT/capítulos!)
//   npm run limpar -- --all        -> trabalho + tts + deps (NÃO output)
//   npm run limpar -- --dry-run    -> mostra o que seria removido
//
// Nunca remove public/capturas, public/voz* nem output por padrão.

import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const all = args.includes('--all');
const tts = all || args.includes('--tts');
const deps = all || args.includes('--deps');
const output = args.includes('--output');
const work = true;

function size(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) total += size(path);
    else {
      try { total += statSync(path).size; } catch { /* ignore */ }
    }
  }
  return total;
}

const root = process.cwd();
const targets = [];
const add = (path, label) => {
  const full = resolve(root, path);
  if (existsSync(full)) targets.push({ full, label, bytes: size(full) });
};

// Trabalho: tudo em .trabalho, exceto o ambiente TTS e o cache do uv.
if (work && existsSync(resolve(root, '.trabalho'))) {
  for (const entry of readdirSync(resolve(root, '.trabalho'), { withFileTypes: true })) {
    if (['tts', 'tts-venv', 'uv-cache'].includes(entry.name)) continue;
    add(`.trabalho/${entry.name}`, 'artefato de trabalho');
  }
}
if (tts) {
  add('.trabalho/tts-venv', 'ambiente TTS');
  add('.trabalho/tts', 'fonte/pesos do TTS');
  add('.trabalho/uv-cache', 'cache do uv');
}
if (deps) add('node_modules', 'dependências npm');
if (output) add('output', 'entregáveis (MP4/SRT)');

if (!targets.length) {
  console.log('nada para remover com as flags atuais.');
  process.exit(0);
}

const format = (bytes) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
const total = targets.reduce((sum, target) => sum + target.bytes, 0);
for (const target of targets) {
  console.log(`${dry ? 'seria removido' : 'removendo'} ${format(target.bytes).padStart(9)}  ${target.label}: ${target.full.replace(root + '\\', '').replace(root + '/', '')}`);
}
if (dry) {
  console.log(`\ntotal: ${format(total)} (nada foi apagado; rode sem --dry-run).`);
  process.exit(0);
}

for (const target of targets) rmSync(target.full, { recursive: true, force: true });
console.log(`\nlimpo: ${format(total)} liberados.`);
if (output) console.log('output/ foi removido a pedido (--output).');
