#!/usr/bin/env node
// Verifica a máquina ANTES de rodar a skill. Sai com código 1 se algo essencial
// estiver faltando; avisos (WARN) não bloqueiam o modo mock.
//
//   npm run doctor            -> checagem rápida
//   npm run doctor -- --tts   -> também executa o audiocpp_cli e lista dispositivos
//   npm run doctor -- --json  -> saída estruturada para agentes

import { existsSync, readFileSync, statfsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';

const args = process.argv.slice(2);
const json = args.includes('--json');
const checkTts = args.includes('--tts');
const cwd = process.cwd();
const result = { checks: [], ok: true };

function add(status, name, detail, fix) {
  result.checks.push({ status, name, detail, fix });
  if (status === 'FAIL') result.ok = false;
}

function run(command, commandArgs = [], cwd = undefined) {
  const child = spawnSync(command, commandArgs, {
    encoding: 'utf8', windowsHide: true, timeout: 20000, ...(cwd ? { cwd } : {}),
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
add(git ? 'OK' : 'WARN', 'Git', git ?? 'não encontrado', git ? null : 'instale o Git para versionar o projeto (o setup do TTS não usa mais)');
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
  add(freeGb >= 10 ? 'OK' : 'WARN', 'Espaço livre', `${freeGb.toFixed(1)} GB`,
    freeGb >= 10 ? null : 'o GGUF q8_0 (~5,1 GB) + runtime audio.cpp (~1,1 GB) + extração');
} catch {
  add('WARN', 'Espaço livre', 'não foi possível medir', null);
}

// --- Ambiente TTS (opcional) -------------------------------------------------
// audio.cpp + Higgs TTS 3 4B q8_0 GGUF (standalone: tokenizer + codec inside).
const ttsRoot = resolve(cwd, '.trabalho/tts');
const python = resolve(cwd, '.trabalho/tts-venv/Scripts/python.exe');
const cliPointer = resolve(ttsRoot, 'audio.cpp/cli-path.txt');
const cli = existsSync(cliPointer)
  ? readFileSync(cliPointer, 'utf8').replace(/^\uFEFF/, '').trim()
  : null;
const models = {
  'modelo/higgs-audio-v3-tts-4b-q8_0.gguf': 5095359136,
  'modelo/pt_br_f2.wav': 863300,
};
const missing = Object.entries(models).filter(([name, size]) => {
  const file = resolve(ttsRoot, name);
  return !existsSync(file) || statSync(file).size !== size;
}).map(([name]) => name);
const cliOk = Boolean(cli && existsSync(cli));
if (!existsSync(python)) {
  add('WARN', 'Venv do TTS', 'ausente', 'rode npm run preparar:tts (ou use voz:mock)');
} else {
  add('OK', 'Venv do TTS', 'presente (numpy + soundfile)');
}
if (!cliOk) {
  add('WARN', 'audio.cpp CLI', 'ausente', 'rode npm run preparar:tts');
} else if (missing.length) {
  add('WARN', 'Modelos do TTS', `faltam/incorretos: ${missing.join(', ')}`, 'rode npm run preparar:tts');
} else {
  add('OK', 'audio.cpp + GGUF q8_0', 'presentes');
  if (checkTts) {
    const py = run(python, ['-c', "import numpy, soundfile; print(numpy.__version__, soundfile.__version__)"]);
    add(py ? 'OK' : 'FAIL', 'Python do assemble', py ?? 'falha ao importar numpy/soundfile',
      py ? null : 'rode npm run preparar:tts');
    const version = run(cli, ['--version'], dirname(cli));
    add(version ? 'OK' : 'FAIL', 'audio.cpp CLI', version?.split('\n')[0] ?? 'falha ao executar',
      version ? null : 'rode npm run preparar:tts e confira as DLLs CUDA');
    const devices = run(cli, ['--list-devices'], dirname(cli));
    add(devices ? 'OK' : 'WARN', 'Dispositivos audio.cpp',
      devices?.split('\n').filter(Boolean).slice(0, 2).join(' · ') || 'sem saída',
      devices ? null : 'verifique o driver NVIDIA e o runtime CUDA 12.4');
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
