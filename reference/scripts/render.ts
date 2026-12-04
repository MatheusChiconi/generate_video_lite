// Renders the final video and validates EVERYTHING before accepting output:
//   1. narration timings must match roteiro.json exactly;
//   2. every shot must have a capture;
//   3. Remotion renders the animated stage (screenshots + cursor + zoom);
//   4. FFmpeg muxes the narration, normalizes loudness, embeds chapters;
//   5. ffprobe asserts codec, resolution, fps, frame count, duration,
//      chapters and a full decode pass;
//   6. writes legendas.srt, capitulos.txt and (for Higgs) creditos.txt next to the MP4.
//
// Usage:  npm run previa       (960x540 preview into .trabalho/previa/)
//         npm run renderizar   (1920x1080 final into output/)

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { DEFAULT_FRAME, EDITIONS, FPS, subtitleCues } from '../src/edition';
import type { EditionKind } from '../src/edition';
import type { Timing } from '../src/types';

const preview = process.argv.includes('--previa');
const edition: EditionKind = process.argv.includes('--mobile') ? 'mobile' : 'desktop';
const { roteiro, shots, captures } = EDITIONS[edition];
const frame = roteiro.frame ?? DEFAULT_FRAME;
const DURATION = roteiro.duration;
const voiceFolder = resolve('public', edition === 'mobile' ? 'voz-mobile' : 'voz');
const work = resolve('.trabalho', `${edition}-${preview ? 'previa' : 'final'}`);
const output = resolve('output');
const suffix = edition === 'mobile' ? '-mobile' : '';

function command(executable: string, args: string[]) {
  const child = spawnSync(executable, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(`${executable}: ${child.stderr}`);
  return child.stdout;
}

function stamp(seconds: number, decimal: string) {
  const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}${decimal}${String(ms % 1000).padStart(3, '0')}`;
}

function captionLines(text: string) {
  if (text.length <= 42) return text;
  const words = text.split(' ');
  const split = words.findIndex((_, index) => words.slice(0, index).join(' ').length > text.length * .48);
  return `${words.slice(0, split).join(' ')}\n${words.slice(split).join(' ')}`;
}

async function main() {
  mkdirSync(work, { recursive: true });
  if (!preview) mkdirSync(output, { recursive: true });
  const timing = JSON.parse(readFileSync(resolve(voiceFolder, 'tempos.json'), 'utf8')) as Timing;
  assert.equal(timing.duration, DURATION, 'tempos.json duration differs from roteiro.json');
  assert.deepEqual(timing.speech.map(({ id, text, start }) => ({ id, text, start })),
    roteiro.speech.map(({ id, text, start }) => ({ id, text, start })),
    'Narration is out of date. Re-run the voice step.');
  assert(timing.models.length > 0, 'tempos.json has no model record.');
  timing.speech.forEach((cue, index) => {
    assert(cue.start < cue.end && cue.end <= roteiro.speech[index].limit + .025, `${cue.id} overflows its window.`);
    assert(cue.end <= (timing.speech[index + 1]?.start ?? DURATION), `${cue.id} overlaps the next line.`);
    if (cue.parts) {
      assert.equal(cue.parts.map(({ text }) => text).join(' '), cue.text, `${cue.id} parts do not rebuild the text.`);
      assert.equal(cue.parts[0].start, cue.start);
      assert.equal(cue.parts.at(-1)?.end, cue.end);
    }
  });
  shots.forEach(({ id }) => assert(captures[id], `Missing capture: ${id}`));

  const serveUrl = await bundle({ entryPoint: resolve('src/index.tsx'), outDir: resolve(work, 'bundle'), keyboardShortcutsEnabled: false });
  const composition = await selectComposition({ serveUrl, id: 'TutorialVideo', inputProps: { timing, edition } });
  const motion = resolve(work, 'movimentos.mp4');
  let progress = -1;
  await renderMedia({ composition, serveUrl, inputProps: { timing, edition }, codec: 'h264', outputLocation: motion, muted: true,
    scale: preview ? .5 : 1, concurrency: 10, imageFormat: 'jpeg', jpegQuality: 95,
    x264Preset: 'ultrafast', crf: preview ? 17 : 12, pixelFormat: 'yuv420p', overwrite: true,
    onProgress: ({ progress: current }) => {
      const step = Math.floor(current * 5);
      if (step > progress) { progress = step; console.log(`Remotion ${step * 20}%`); }
    },
  });

  const meta = [';FFMETADATA1', 'language=por'];
  roteiro.chapters.forEach(({ title, at }, index) => {
    meta.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${at * 1000}`,
      `END=${(roteiro.chapters[index + 1]?.at ?? DURATION) * 1000}`, `title=${title}`);
  });  const metadata = resolve(work, 'capitulos.ffmeta');
  writeFileSync(metadata, meta.join('\n') + '\n', 'utf8');
  const temporary = resolve(work, 'validacao.mp4');
  const inputVideo = JSON.parse(command('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', motion])).streams[0];
  const fullRange = inputVideo.color_range === 'pc' || inputVideo.pix_fmt === 'yuvj420p';
  command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', motion, '-i', resolve(voiceFolder, 'narracao.wav'),
    '-f', 'ffmetadata', '-i', metadata, '-map', '0:v:0', '-map', '1:a:0', '-map_metadata', '2', '-map_chapters', '2',
    '-vf', fullRange ? 'scale=in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p,setsar=1'
      : 'format=yuv420p,setsar=1',
    '-c:v', 'libx264', '-preset', preview ? 'veryfast' : 'fast', '-crf', preview ? '21' : '16', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', '144k',
    '-af', `loudnorm=I=-18:TP=-2:LRA=7,aresample=48000,apad,atrim=duration=${DURATION},asetpts=N/SR/TB`,
    '-metadata:s:a:0', 'language=por', '-metadata:s:v:0', 'language=por', '-t', String(DURATION),
    '-movie_timescale', '30000', '-movflags', '+faststart', temporary]);

  const probe = JSON.parse(command('ffprobe', ['-v', 'error', '-show_streams', '-show_chapters', '-show_format', '-of', 'json', temporary]));
  const video = probe.streams.find(({ codec_type }: { codec_type: string }) => codec_type === 'video');
  const voice = probe.streams.find(({ codec_type }: { codec_type: string }) => codec_type === 'audio');
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.width, (preview ? frame.width / 2 : frame.width));
  assert.equal(video.height, (preview ? frame.height / 2 : frame.height));
  assert.equal(video.pix_fmt, 'yuv420p');
  assert.equal(video.avg_frame_rate, `${FPS}/1`);
  assert.equal(Number(video.nb_frames), DURATION * FPS);
  assert.equal(Number(probe.format.duration), DURATION);
  assert(voice.codec_name === 'aac' && voice.tags.language === 'por');
  assert.deepEqual(probe.chapters.map((chapter: { start_time: string }) => Number(chapter.start_time)),
    roteiro.chapters.map(({ at }) => at));
  command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-xerror', '-i', temporary, '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-']);

  const filename = preview ? resolve(work, 'previa.mp4')
    : resolve(output, `tutorial${suffix}.mp4`);
  renameSync(temporary, filename);
  if (!preview) {
    const srt = subtitleCues(timing).map(({ start, end, text }, index) =>
      `${index + 1}\n${stamp(start, ',')} --> ${stamp(end, ',')}\n${captionLines(text)}\n`).join('\n');
    writeFileSync(resolve(output, `legendas${suffix}.srt`), srt, 'utf8');
    writeFileSync(resolve(output, `capitulos${suffix}.txt`),
      roteiro.chapters.map(({ title, at }) => `${stamp(at, '.').slice(0, 8)}  ${title}`).join('\n') + '\n', 'utf8');
    // Higgs TTS 3's Creator Use Grant requires attribution in the video
    // description or credits. Ship the line with the deliverables.
    if ((timing.models ?? []).some(({ model }) => /higgs/i.test(model))) {
      writeFileSync(resolve(output, `creditos${suffix}.txt`),
        'Narração: Este áudio foi criado com o Higgs Audio da Boson AI — https://www.boson.ai/higgs-audio\n'
        + 'Inclua esta linha na descrição do vídeo (ou nos créditos).\n', 'utf8');
    }
  }
  console.log(`${DURATION} s · ${filename}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
