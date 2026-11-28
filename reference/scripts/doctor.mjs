#!/usr/bin/env node
// Verifica a máquina ANTES de rodar a skill. Sai com código 1 se algo essencial
// estiver faltando; avisos (WARN) não bloqueiam o modo mock.
//
//   npm run doctor            -> checagem rápida
//   npm run doctor -- --tts   -> também importa o torch e testa a CUDA
//   npm run doctor -- --json  -> saída estruturada para agentes

import { existsSync, statfsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const json = args.includes('--json');
const checkTts = args.includes('--tts');
const cwd = process.cwd();
const result = { checks: [], ok: true };

function add(status, name, detail, fix) {
  result.checks.push({ status, name, detail, fix });
  if (status === 'FAIL') result.ok = false;
}

function run(command, commandArgs = []) {
  const child = spawnSync(command, commandArgs, {
    encoding: 'utf8', windowsHide: true, timeout: 20000,
  });
  if (child.error || child.status !== 0) return null;
  return `${child.stdout ?? ''}${child.stderr ?? ''}`.trim();
}

function versionAtLeast(current, minimum) {
  const a = current.split('.').map(Number);
  const b = minimum.split('.').map(Number);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if ((a[index] ?? 0) > (b[index] ?? 0)) return true;
    if ((a[index] ?? 0) < (b[index] ?? 0)) return false;
  }
  return true;
}

// --- Node -------------------------------------------------------------------
if (versionAtLeast(process.versions.node, '20.11.0')) {
  add('OK', 'Node.js', `v${process.versions.node}`);
} else {
  add('FAIL', 'Node.js', `v${process.versions.node}`, 'instale Node.js 20.11 ou mais novo');
}

// --- FFmpeg / FFprobe / Git / uv -------------------------------------------
const ffmpeg = run('ffmpeg', ['-version']);
add(ffmpeg ? 'OK' : 'FAIL', 'FFmpeg', ffmpeg?.split('\n')[0] ?? 'não encontrado',
  ffmpeg ? null : 'instale o FFmpeg e coloque no PATH');
const ffprobe = run('ffprobe', ['-version']);
add(ffprobe ? 'OK' : 'FAIL', 'FFprobe', ffprobe?.split('\n')[0] ?? 'não encontrado',
  ffprobe ? null : 'instale o FFmpeg (inclui ffprobe) e coloque no PATH');
const git = run('git', ['--version']);
add(git ? 'OK' : 'WARN', 'Git', git ?? 'não encontrado', git ? null : 'instale o Git (necessário só para o setup do TTS)');
const uv = run('uv', ['--version']);
add(uv ? 'OK' : 'WARN', 'uv', uv ?? 'não encontrado', uv ? null : 'instale o uv (necessário só para o setup do TTS)');

// --- Chrome (o Playwright usa o Chrome instalado) ---------------------------
const chromeCandidates = [
  process.env.PROGRAMFILES && resolve(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
  process.env['PROGRAMFILES(X86)'] && resolve(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
  process.env.LOCALAPPDATA && resolve(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const chromePath = chromeCandidates.find((path) => path && existsSync(path))
  ?? (run(process.platform === 'win32' ? 'where' : 'which', ['google-chrome']) ? 'PATH' : null)
  ?? (run(process.platform === 'win32' ? 'where' : 'which', ['chrome']) ? 'PATH' : null);
add(chromePath ? 'OK' : 'FAIL', 'Google Chrome', chromePath ?? 'não encontrado',
  chromePath ? null : 'instale o Google Chrome (a captura usa channel: chrome)');

// --- Dependências do projeto -------------------------------------------------
add(existsSync(resolve(cwd, 'node_modules')) ? 'OK' : 'FAIL', 'node_modules',
  existsSync(resolve(cwd, 'node_modules')) ? 'presente' : 'ausente',
  existsSync(resolve(cwd, 'node_modules')) ? null : 'rode npm install');

// --- GPU (só para narração real) --------------------------------------------
const nvidia = run('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader']);
add(nvidia ? 'OK' : 'WARN', 'GPU NVIDIA', nvidia?.split('\n')[0] ?? 'nvidia-smi não encontrado',
  nvidia ? null : 'sem GPU você ainda consegue testar com npm run voz:mock');

// --- Espaço em disco ---------------------------------------------------------
try {
  const stats = statfsSync(cwd);
  const freeGb = (stats.bavail * stats.bsize) / 1024 ** 3;
  add(freeGb >= 12 ? 'OK' : 'WARN', 'Espaço livre', `${freeGb.toFixed(1)} GB`,
    freeGb >= 12 ? null : 'o setup completo do TTS baixa ~10 GB');
} catch {
  add('WARN', 'Espaço livre', 'não foi possível medir', null);
}

// --- Ambiente TTS (opcional) -------------------------------------------------
const ttsRoot = resolve(cwd, '.trabalho/tts');
const python = resolve(cwd, '.trabalho/tts-venv/Scripts/python.exe');
const models = {
  't3_pt_br.safetensors': 2143990296,
  's3gen_v3.pt': 1056903694,
  've.pt': 5698626,
  'grapheme_mtl_merged_expanded_v1.json': 69989,
  'pt_br_f2.wav': 863300,
};
const missing = Object.entries(models).filter(([name, size]) => {
  const file = resolve(ttsRoot, 'modelo', name);
  return !existsSync(file) || statSync(file).size !== size;
}).map(([name]) => name);
if (!existsSync(python)) {
  add('WARN', 'Venv do TTS', 'ausente', 'rode npm run preparar:tts (ou use voz:mock)');
} else if (missing.length) {
  add('WARN', 'Modelos do TTS', `faltam/incorretos: ${missing.join(', ')}`, 'rode npm run preparar:tts');
} else {
  add('OK', 'Venv + modelos do TTS', 'presentes');
  if (checkTts) {
    const torch = run(python, ['-c', 'import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else "")']);
    add(torch?.startsWith('True') ? 'OK' : 'FAIL', 'CUDA no venv', torch ?? 'falha ao importar torch',
      torch?.startsWith('True') ? null : 'rode npm run preparar:tts e verifique o driver NVIDIA');
  }
}

// --- Relatório ---------------------------------------------------------------
if (json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  for (const check of result.checks) {
    console.log(`[${check.status.padEnd(4)}] ${check.name}: ${check.detail}${check.fix ? `\n         → ${check.fix}` : ''}`);
  }
  const failures = result.checks.filter((check) => check.status === 'FAIL').length;
  const warnings = result.checks.filter((check) => check.status === 'WARN').length;
  console.log(`\ndoctor: ${failures ? `${failures} bloqueio(s)` : 'pronto'}${warnings ? ` · ${warnings} aviso(s)` : ''}.`);
}
process.exit(result.ok ? 0 : 1);
