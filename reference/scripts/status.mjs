#!/usr/bin/env node
// Mostra o que ocupa espaço no projeto e o que é seguro apagar.
//
//   npm run status
//   npm run status -- --json

import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const json = process.argv.includes('--json');

function size(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) total += size(path);
    else {
      try { total += statSync(path).size; } catch { /* arquivo removido durante a leitura */ }
    }
  }
  return total;
}

const targets = [
  ['node_modules', 'dependências npm + Chrome do Remotion', 'npm run limpar -- --deps'],
  ['.trabalho', 'previews, bundles, tomadas e quadros', 'npm run limpar'],
  ['.trabalho/tts-venv', 'ambiente Python do assemble (numpy/soundfile)', 'npm run limpar -- --tts'],
  ['.trabalho/tts/audio.cpp', 'runtime audio.cpp + DLLs CUDA', 'npm run limpar -- --tts'],
  ['.trabalho/tts/modelo', 'GGUF q8_0 do Higgs (~5,1 GB) + voz de referência', 'npm run limpar -- --tts'],
  ['.trabalho/uv-cache', 'cache de wheels do uv', 'npm run limpar -- --tts'],
  ['public/capturas', 'screenshots das capturas', 'necessário para re-renderizar'],
  ['public/voz', 'narração desktop', 'necessário para re-renderizar'],
  ['public/voz-mobile', 'narração mobile', 'necessário para re-renderizar'],
  ['output', 'MP4/SRT/capítulos entregues', 'NÃO apague sem querer'],
];

const rows = targets.map(([path, label, hint]) => ({
  path, label, hint, bytes: size(resolve(root, path)), exists: existsSync(resolve(root, path)),
}));
const total = rows.reduce((sum, row) => sum + row.bytes, 0);

if (json) {
  console.log(JSON.stringify({ totalBytes: total, rows }, null, 2));
} else {
  const format = (bytes) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  console.log(`projeto: ${root}\n`);
  for (const row of rows) {
    if (!row.exists) continue;
    console.log(`${format(row.bytes).padStart(9)}  ${row.path.padEnd(24)} ${row.label}`);
    if (row.hint) console.log(`${''.padStart(9)}  ${''.padEnd(24)} → ${row.hint}`);
  }
  console.log(`\n${format(total).padStart(9)}  total`);
  console.log('\nDica: "npm run limpar" remove só artefatos de trabalho; --tts, --deps e --output são opt-in.');
}
