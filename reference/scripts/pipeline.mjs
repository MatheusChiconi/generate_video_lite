#!/usr/bin/env node
// Executa o pipeline em sequência, usando o `proximo` como máquina de estados.
// Cada etapa só roda quando o estado anterior está válido.
//
//   npm run pipeline                      (desktop, até o final + validação)
//   npm run pipeline -- --mobile
//   npm run pipeline -- --until preview   (para no preview)
//   npm run pipeline -- --until final
//   npm run pipeline -- --mock            (voz mock, sem GPU)
//   npm run pipeline -- --serve public/meu-app
//   npm run pipeline -- --app http://127.0.0.1:3000/
//   npm run pipeline -- --strict-sync     (check-sync vira gate)
//
// O comando para quando encontra um problema que exige edição manual
// (roteiro ou capturas inválidas) e mostra o erro completo.

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const mobile = args.includes('--mobile') || (args.includes('--edition') && args[args.indexOf('--edition') + 1] === 'mobile');
const mock = args.includes('--mock');
const strictSync = args.includes('--strict-sync');
const untilIndex = args.indexOf('--until');
const until = untilIndex >= 0 ? args[untilIndex + 1] : 'check';
const appIndex = args.indexOf('--app');
const appUrl = appIndex >= 0 ? args[appIndex + 1] : null;
const serveIndex = args.indexOf('--serve');
const serveDir = serveIndex >= 0 ? args[serveIndex + 1] : null;
const root = process.cwd();
const shell = process.platform === 'win32';

const ranks = { install: 0, plan: 1, capture: 2, voice: 3, preview: 4, final: 5, check: 6 };
if (!(until in ranks)) {
  console.error(`FAIL --until inválido: ${until}. Use ${Object.keys(ranks).join(' | ')}.`);
  process.exit(1);
}

function canonical(stage) {
  if (stage === 'done') return 'done';
  if (stage.includes('instalar')) return 'install';
  if (stage.includes('roteiro')) return 'plan';
  if (stage.includes('captur')) return 'capture';
  if (stage.includes('narraç')) return 'voice';
  if (stage.includes('preview')) return 'preview';
  if (stage.includes('final')) return 'final';
  return 'other';
}

function nextReport() {
  const child = spawnSync(process.execPath, ['scripts/next.mjs', ...(mobile ? ['--mobile'] : []), '--json', ...(mock ? ['--mock'] : [])], {
    cwd: root, encoding: 'utf8',
  });
  if (child.status !== 0) {
    console.error(child.stderr || 'FAIL ao consultar scripts/next.mjs');
    process.exit(1);
  }
  try {
    return JSON.parse(child.stdout);
  } catch {
    console.error(`FAIL saída inválida de next.mjs:\n${child.stdout}`);
    process.exit(1);
  }
}

function run(command) {
  console.log(`\n==> ${command}`);
  const child = spawnSync(command, { cwd: root, stdio: 'inherit', shell });
  return child.status === 0;
}

function captureCommand(fallback) {
  if (!appUrl && !serveDir) return fallback;
  const base = `npm run capturar${mobile ? ':mobile' : ''}`;
  return appUrl ? `${base} -- --app ${appUrl}` : `${base} -- --serve "${serveDir}"`;
}

console.log(`pipeline: ${mobile ? 'mobile' : 'desktop'} · até ${until}${mock ? ' · voz mock' : ''}`);
let rendered = false;

for (let step = 0; step < 24; step += 1) {
  const next = nextReport();
  const stage = canonical(next.stage);

  if (stage === 'done') {
    console.log(`\n${next.reason ?? 'pipeline concluído.'}`);
    break;
  }

  if (ranks[stage] > ranks[until]) {
    console.log(`\nPARADO em "${next.stage}" porque --until ${until} foi atingido.`);
    console.log(`PRÓXIMO quando quiser continuar: ${next.command}`);
    process.exit(0);
  }

  console.log(`\n[${step + 1}] ${next.stage}`);
  console.log(`motivo: ${next.reason}`);

  if (next.stage.startsWith('corrigir') || next.stage === 'criar roteiro') {
    console.error(`\nBLOQUEADO: ${next.reason}`);
    if (next.detail) console.error(next.detail);
    console.error(`\nPRÓXIMO: corrija e rode de novo → ${next.command}`);
    process.exit(1);
  }

  const command = stage === 'capture' ? captureCommand(next.command) : next.command;
  if (!run(command)) {
    console.error(`\nFAIL na etapa "${next.stage}". Corrija o erro acima e rode de novo.`);
    process.exit(1);
  }

  if (stage === 'final') rendered = true;

  // Depois da voz, audita a sincronia (consultivo ou gate).
  if (stage === 'voice') {
    const sync = `node tests/check-sync.mjs${mobile ? ' --mobile' : ''}${strictSync ? ' --strict' : ''}`;
    if (!run(sync)) {
      console.error('\nFAIL no check-sync. Ajuste os efeitos/tempos e rode de novo.');
      process.exit(1);
    }
  }
}

if (until === 'check') {
  const check = `node tests/check-video.mjs${mobile ? ' --mobile' : ''}`;
  if (!run(check)) process.exit(1);
}

const output = resolve(root, 'output', `tutorial${mobile ? '-mobile' : ''}.mp4`);
console.log(rendered || until === 'check'
  ? `\npipeline concluído: ${output}`
  : `\npipeline concluído (sem render final).`);
