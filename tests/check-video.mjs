#!/usr/bin/env node
// Validates the rendered video with ffprobe (plus a full decode pass) and,
// for the final render, the subtitle and chapter files.
//
//   node tests/check-video.mjs            final render: output/tutorial.mp4
//   node tests/check-video.mjs --previa   preview: .trabalho/previa/previa.mp4

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const previa = process.argv.includes('--previa');
const mobile = process.argv.includes('--mobile');
const suffix = mobile ? '-mobile' : '';
const video = previa
  ? resolve(root, '.trabalho', `${mobile ? 'mobile' : 'desktop'}-previa`, 'previa.mp4')
  : resolve(root, 'output', `tutorial${suffix}.mp4`);
const roteiro = JSON.parse(readFileSync(resolve(root, mobile ? 'src/roteiro-mobile.json' : 'src/roteiro.json'), 'utf8'));
const frame = roteiro.frame ?? { width: 1920, height: 1080 };
const timingPath = resolve(root, 'public', mobile ? 'voz-mobile' : 'voz', 'tempos.json');
let mockVoice = false;
if (existsSync(timingPath)) {
  try { mockVoice = JSON.parse(readFileSync(timingPath, 'utf8')).voice === 'mock'; } catch { mockVoice = false; }
}
const problems = [];
const fail = (message) => problems.push(message);

if (!existsSync(video)) {
  console.error(`FAIL ${video} does not exist — render it first (npm run ${mobile ? (previa ? 'previa:mobile' : 'renderizar:mobile') : (previa ? 'previa' : 'renderizar')}).`);
  process.exit(1);
}

const probeResult = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_chapters', '-show_format',
  '-of', 'json', video], { encoding: 'utf8' });
if (probeResult.status !== 0) {
  console.error(`FAIL ffprobe could not read ${video}: ${probeResult.stderr}`);
  process.exit(1);
}
let probe;
try {
  probe = JSON.parse(probeResult.stdout);
} catch {
  console.error(`FAIL ffprobe returned invalid JSON for ${video}.`);
  process.exit(1);
}
const videoStream = probe.streams.find(({ codec_type }) => codec_type === 'video');
const audioStream = probe.streams.find(({ codec_type }) => codec_type === 'audio');

if (videoStream?.codec_name !== 'h264') fail('video codec is not h264.');
const wantW = previa ? frame.width / 2 : frame.width;
const wantH = previa ? frame.height / 2 : frame.height;
if (videoStream?.width !== wantW || videoStream?.height !== wantH) {
  fail(`resolution ${videoStream?.width}x${videoStream?.height} is not ${wantW}x${wantH}.`);
}
if (videoStream?.pix_fmt !== 'yuv420p') fail('pixel format is not yuv420p.');
if (videoStream?.avg_frame_rate !== '30/1') fail(`frame rate ${videoStream?.avg_frame_rate} is not 30/1.`);
if (Number(probe.format?.duration) !== roteiro.duration) {
  fail(`duration ${probe.format?.duration} != roteiro ${roteiro.duration}.`);
}
if (Number(videoStream?.nb_frames) !== roteiro.duration * 30) {
  fail(`frame count ${videoStream?.nb_frames} != ${roteiro.duration * 30}.`);
}
if (audioStream?.codec_name !== 'aac' || audioStream?.tags?.language !== 'por') fail('audio must be AAC tagged as por.');
if (probe.chapters?.length !== roteiro.chapters.length) {
  fail(`chapters ${probe.chapters?.length ?? 0} != roteiro ${roteiro.chapters.length}.`);
} else {
  probe.chapters.forEach((chapter, index) => {
    if (Math.abs(Number(chapter.start_time) - roteiro.chapters[index].at) > .001) {
      fail(`chapter ${index + 1} starts at ${chapter.start_time} but should be ${roteiro.chapters[index].at}.`);
    }
  });
}

// Full decode pass — catches truncated or corrupt output.
const decode = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-xerror', '-i', video,
  '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'], { encoding: 'utf8' });
if (decode.status !== 0) fail(`decode pass failed: ${decode.stderr}`);

if (!previa) {
  const srt = resolve(root, 'output', `legendas${suffix}.srt`);
  const chapters = resolve(root, 'output', `capitulos${suffix}.txt`);
  if (!existsSync(srt)) fail('output/legendas.srt is missing.');
  else {
    const cues = readFileSync(srt, 'utf8').match(/^\d+$/gm)?.length ?? 0;
    if (!cues) fail('legendas.srt has no cues.');
    else console.log(`srt cues: ${cues}`);
  }
  if (!existsSync(chapters)) fail('output/capitulos.txt is missing.');
  else if (roteiro.chapters.length !== readFileSync(chapters, 'utf8').trim().split('\n').length) {
    fail('capitulos.txt does not list every chapter.');
  }
}

// Loudness do arquivo final (o mock do preview é silencioso de propósito).
if (!previa && mockVoice) {
  console.log('audio: narração mock (silêncio proposital) — loudness não auditado.');
} else if (!previa) {
  const volume = spawnSync('ffmpeg', ['-hide_banner', '-i', video, '-af', 'volumedetect', '-f', 'null', '-'],
    { encoding: 'utf8' });
  const text = `${volume.stdout ?? ''}\n${volume.stderr ?? ''}`;
  const mean = Number(text.match(/mean_volume:\s*(-?[\d.]+) dB/)?.[1]);
  const max = Number(text.match(/max_volume:\s*(-?[\d.]+) dB/)?.[1]);
  if (volume.status !== 0) fail('volumedetect pass failed.');
  else {
    if (Number.isFinite(mean) && mean < -50) fail(`audio is silent (mean ${mean} dB).`);
    if (Number.isFinite(max) && max > -0.1) fail(`audio is clipping (max ${max} dB).`);
    if (Number.isFinite(mean)) console.log(`audio: mean ${mean} dB · max ${max} dB`);
  }
}

for (const problem of problems) console.error(`FAIL ${problem}`);
if (problems.length) {
  console.error(`check-video: ${problems.length} problem(s).`);
  console.error(`PRÓXIMO: ${previa ? `npm run previa${mobile ? ':mobile' : ''}` : `npm run renderizar${mobile ? ':mobile' : ''}`}`);
  process.exit(1);
}
console.log(`check-video: OK (${mobile ? 'mobile' : 'desktop'} ${previa ? 'preview' : 'final'} · ${roteiro.duration} s · ${probe.chapters.length} chapters).`);
