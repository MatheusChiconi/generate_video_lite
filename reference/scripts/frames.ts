// Renderiza só alguns FRAMES (não o vídeo inteiro) para auditoria visual rápida.
//
//   npm run quadros                 -> desktop, escala 0.5
//   npm run quadros -- --full       -> escala 1
//   npm run quadros -- --shot meta  -> só um shot
//   npm run quadros -- --motion-audit -> inclui stills de motion e relatório por shot
//   npm run quadros:mobile
//
// Saída: .trabalho/quadros-<edition>/<shot>-acao.png e <shot>-fim.png

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderStill, selectComposition } from '@remotion/renderer';
import { EDITIONS, FPS, subtitleCues } from '../src/edition';
import { actionFraction } from '../src/effects';
import { planMotion, resolveMotion } from '../src/motion';
import type { Timing } from '../src/types';

const args = process.argv.slice(2);
const mobile = args.includes('--mobile');
const full = args.includes('--full');
const motionAudit = args.includes('--motion-audit');
const shotIndex = args.indexOf('--shot');
const only = shotIndex >= 0 ? args[shotIndex + 1] : null;
const edition = mobile ? 'mobile' : 'desktop';
const data = EDITIONS[edition];
const { roteiro, shots, captures } = data;
const voiceDir = resolve('public', mobile ? 'voz-mobile' : 'voz');

const timingPath = resolve(voiceDir, 'tempos.json');
let timing: Timing;
try {
  timing = JSON.parse(readFileSync(timingPath, 'utf8')) as Timing;
} catch {
  console.error(`FAIL ${timingPath} não existe — rode a narração (ou voz:mock) antes.`);
  process.exit(1);
}

const missing = shots.filter((shot) => !captures[shot.id]);
if (missing.length) {
  console.error(`FAIL capturas ausentes: ${missing.map((shot) => shot.id).join(', ')} — rode a captura antes.`);
  process.exit(1);
}

const work = resolve('.trabalho', `quadros-${edition}`);
mkdirSync(work, { recursive: true });

const selected = only ? shots.filter((shot) => shot.id === only) : shots;
if (!selected.length) {
  console.error(`FAIL shot "${only}" não existe. Shots: ${shots.map((shot) => shot.id).join(', ')}`);
  process.exit(1);
}

async function main() {
  const graphics = motionAudit ? planMotion(data, subtitleCues(timing)) : undefined;
  if (graphics) {
    const report = {
      edition,
      preset: resolveMotion(roteiro.motion),
      shots: selected.map(({ id }) => {
        const shot = graphics.get(id);
        return {
          id,
          preset: shot?.preset ?? resolveMotion(roteiro.motion, id),
          signals: shot?.signals.map(({ kind, start, end, card }) => ({
            kind, start, end, still: Math.floor((start + end - 1) / 2), label: card?.text,
          })) ?? [],
          skipped: shot?.skipped ?? [{ kind: 'all', reason: 'window' }],
        };
      }),
    };
    writeFileSync(resolve(work, 'motion-audit.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(`motion: ${report.preset} · ${work}/motion-audit.json`);
  }
  console.log(`quadros: ${edition} · ${selected.length} shot(s) · escala ${full ? 1 : 0.5}`);
  const serveUrl = await bundle({
    entryPoint: resolve('src/index.tsx'),
    outDir: resolve('.trabalho', `quadros-bundle-${edition}`),
    keyboardShortcutsEnabled: false,
  });
  const composition = await selectComposition({
    serveUrl, id: 'TutorialVideo', inputProps: { timing, edition },
  });

  for (const shot of selected) {
    const capture = captures[shot.id];
    const duration = shot.last - shot.first;
    const action = capture.kind === 'leitura' || capture.kind === 'rolagem'
      ? 0.5
      : actionFraction(shot.id, capture.kind, duration, roteiro.effects);
    const ordinaryMoments = [['acao', action], ['fim', 0.94]] as const;
    const moments: [string, number][] = ordinaryMoments
      .map(([label, fraction]) => [
        label, Math.min(shot.last - 1, Math.max(shot.first, Math.round(shot.first + fraction * duration))),
      ]);
    for (const { kind, start, end } of graphics?.get(shot.id)?.signals ?? []) {
      moments.push([`motion-${kind}`, Math.floor((start + end - 1) / 2)]);
    }

    for (const [label, frame] of moments) {
      const output = resolve(work, `${shot.id}-${label}.png`);
      await renderStill({
        composition, serveUrl, output, frame,
        imageFormat: 'png', scale: full ? 1 : 0.5, overwrite: true,
        inputProps: { timing, edition },
      });
      console.log(`${shot.id}-${label}.png · frame ${frame} (${(frame / FPS).toFixed(2)}s)`);
    }
  }
  console.log(`quadros em ${work}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
