#!/usr/bin/env node
// Auditoria de sincronia: a ação de cada shot acontece depois das palavras?
// Também avisa quando o estado "after" fica visível por tempo curto demais.
//
//   node tests/check-sync.mjs
//   node tests/check-sync.mjs --mobile
//   node tests/check-sync.mjs --strict   (falha o processo em qualquer aviso)
//   node tests/check-sync.mjs --json
//
// É consultivo por padrão: imprime sugestões de `effects` sem bloquear o
// pipeline. Com --strict, vira gate de CI.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const mobile = process.argv.includes('--mobile');
const strict = process.argv.includes('--strict');
const json = process.argv.includes('--json');
const roteiroPath = resolve(root, mobile ? 'src/roteiro-mobile.json' : 'src/roteiro.json');
const capturesPath = resolve(root, mobile ? 'src/captures-mobile.json' : 'src/captures.json');
const voiceDir = resolve(root, 'public', mobile ? 'voz-mobile' : 'voz');
const effectsPath = resolve(root, 'src/effects.json');
const FPS = 30;

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

for (const [label, path] of [['roteiro', roteiroPath], ['captures', capturesPath], ['tempos.json', resolve(voiceDir, 'tempos.json')]]) {
  if (!existsSync(path)) fail(`FAIL ${label} não existe: ${path.replace(root + '\\', '')} — rode o próximo passo do pipeline.`);
}

const roteiro = JSON.parse(readFileSync(roteiroPath, 'utf8'));
const captures = JSON.parse(readFileSync(capturesPath, 'utf8'));
const timing = JSON.parse(readFileSync(resolve(voiceDir, 'tempos.json'), 'utf8'));
const config = JSON.parse(readFileSync(effectsPath, 'utf8'));
const overrides = roteiro.effects ?? {};
const pickFraction = (frames) => frames <= config.listCutoffFrames ? config.listPick : config.listPickLong;
const effectOf = (id, kind) => overrides[id] ?? config.overrides[id] ?? config.defaults[kind] ?? 0.3;

const cuts = roteiro.cuts;
const shots = cuts.map(([at, id, section], index) => ({
  id, section,
  first: Math.round(at * FPS),
  last: Math.round((cuts[index + 1]?.[0] ?? roteiro.duration) * FPS),
}));

const issues = [];
const add = (level, id, message, suggestion) => issues.push({ level, id, message, suggestion });

const commands = /(\bclique\b|\btoque\b|\bescolha\b|\bselecione\b|\baltere\b|passe o mouse|passe o dedo)/i;
const typing = /(\bdigite\b|\bescreva\b)/i;
const mock = timing.voice === 'mock';

for (const cue of timing.speech) {
  // A fala pertence ao shot de mesmo id ou ao shot visível no seu início.
  let shot = shots.find((item) => item.id === cue.id);
  if (!shot) shot = shots.find((item) => cue.start * FPS >= item.first && cue.start * FPS < item.last);
  if (!shot) continue;
  const capture = captures[shot.id];
  if (!capture) continue;
  if (capture.kind === 'leitura' || capture.kind === 'rolagem') continue;

  const frames = shot.last - shot.first;
  const start = shot.first / FPS;
  const seconds = frames / FPS;
  const isList = capture.kind === 'lista';
  const fraction = isList ? pickFraction(frames) : effectOf(shot.id, capture.kind);
  const action = start + fraction * seconds;

  if (!mock) {
    if (commands.test(cue.text) && !typing.test(cue.text)) {
      const gap = action - cue.end;
      if (gap < -0.05) {
        const suggested = isList
          ? null
          : Math.min(0.92, Math.max(0.3, (cue.end - start + 0.2) / seconds));
        add(gap < -0.25 ? 'erro' : 'aviso', shot.id,
          `ação em ${action.toFixed(2)}s antes do fim da fala (${cue.end.toFixed(2)}s)`,
          suggested == null ? 'aumente a duração do shot (a escolha da lista é fixa no fim do popup)' : `effects.${shot.id} = ${suggested.toFixed(2)}`);
      }
    }
    if (capture.kind === 'texto' && typing.test(cue.text) && action < cue.start + 0.4) {
      add('aviso', shot.id,
        `campo clicado em ${action.toFixed(2)}s, antes do comando começar (${cue.start.toFixed(2)}s)`,
        'aumente o efeito deste shot');
    }
  }

  // Visibilidade do estado "after" até o fim do shot (ou do próximo, se contínuo).
  const afterFraction = isList ? Math.min(0.975, fraction + 0.025) : Math.min(0.975, fraction + 0.12);
  const after = start + afterFraction * seconds;
  const index = shots.indexOf(shot);
  const next = shots[index + 1];
  const nextCapture = next && captures[next.id];
  const continuous = capture.after && nextCapture?.before === capture.after;
  const visible = (continuous && next ? next.last / FPS : shot.last / FPS) - after;
  if (visible < 1.0) {
    add('aviso', shot.id,
      `estado "after" visível por ${Math.max(0, visible).toFixed(2)}s (mínimo 1.0s)`,
      'aumente a duração do shot ou antecipe a ação');
  }
}

if (json) {
  console.log(JSON.stringify({ edition: mobile ? 'mobile' : 'desktop', mock, issues }, null, 2));
} else {
  for (const issue of issues) {
    console.log(`${issue.level === 'erro' ? 'FAIL' : 'AVISO'} ${issue.id}: ${issue.message}${issue.suggestion ? ` → ${issue.suggestion}` : ''}`);
  }
  const errors = issues.filter((issue) => issue.level === 'erro').length;
  const warnings = issues.length - errors;
  console.log(`check-sync: ${errors ? `${errors} erro(s)` : 'sem erros'}${warnings ? ` · ${warnings} aviso(s)` : ''} (${mobile ? 'mobile' : 'desktop'}${mock ? ' · mock: sincronia de fala não auditada' : ''}).`);
}

if (strict && issues.length) process.exit(1);
