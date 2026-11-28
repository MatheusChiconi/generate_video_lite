#!/usr/bin/env node
// Mock narration: a perfectly timed SILENT track.
//
//   npm run voz:mock
//
// Writes the same artifacts as the real voice step — public/voz/narracao.wav,
// tempos.json with real windows/pauses, and one WAV per line — using ONLY
// Node.js. Use it to test the whole render pipeline on a machine without a
// GPU or before the TTS setup is done. The render and the validators accept
// it as a first-class timing source.

import { mkdirSync, openSync, writeSync, closeSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const mobile = process.argv.includes('--mobile');
const root = resolve(import.meta.dirname, '..');
const RATE = 48000;
const roteiro = JSON.parse(readFileSync(resolve(root, mobile ? 'src/roteiro-mobile.json' : 'src/roteiro.json'), 'utf8'));
const voiceDir = resolve(root, 'public', mobile ? 'voz-mobile' : 'voz');

function writeSilence(path, seconds) {
  const fd = openSync(path, 'w');
  const samples = Math.floor(seconds * RATE);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples * 2, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);        // PCM chunk size
  header.writeUInt16LE(1, 20);         // PCM
  header.writeUInt16LE(1, 22);          // mono
  header.writeUInt32LE(RATE, 24);      // sample rate
  header.writeUInt32LE(RATE * 2, 28);   // byte rate
  header.writeUInt16LE(2, 32);          // block align
  header.writeUInt16LE(16, 34);         // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(samples * 2, 40);
  writeSync(fd, header);
  const chunk = Buffer.alloc(48000 * 2); // 1 s of silence
  for (let left = samples; left > 0;) {
    const take = Math.min(left, 48000);
    writeSync(fd, chunk.subarray(0, take * 2));
    left -= take;
  }
  closeSync(fd);
}

// Same pause semantics as scripts/voice.py: the part starting with `marker`
// begins at `at`.
function segments(item) {
  const parts = [];
  let text = item.text;
  let start = item.start;
  for (const pause of item.pauses ?? []) {
    const index = text.indexOf(' ' + pause.marker);
    if (index < 0 || !(item.start < pause.at && pause.at < item.limit)) {
      throw new Error(`Invalid pause in ${item.id}: ${pause.marker}`);
    }
    parts.push({ start, text: text.slice(0, index) });
    text = pause.marker + text.slice(index + 1 + pause.marker.length);
    start = pause.at;
  }
  parts.push({ start, text });
  return parts;
}

mkdirSync(voiceDir, { recursive: true });
const timing = { duration: roteiro.duration, voice: 'mock', speech: [], models: [{ model: 'mock', gpu: 'mock' }] };
roteiro.speech.forEach((item, index) => {
  const parts = segments(item);
  const limit = Math.min(item.limit, roteiro.speech[index + 1]?.start ?? roteiro.duration);
  parts.forEach((part, partIndex) => {
    const nextStart = parts[partIndex + 1]?.start ?? limit;
    const seconds = Math.max(.1, nextStart - part.start - .095);
    writeSilence(resolve(voiceDir, `${item.id}.wav`), seconds);
    part.end = Math.round((part.start + seconds) * 10000) / 10000;
  });
  timing.speech.push({ id: item.id, text: item.text, start: item.start, end: parts.at(-1).end, parts });
});
writeSilence(resolve(voiceDir, 'narracao.wav'), roteiro.duration);
writeFileSync(resolve(voiceDir, 'tempos.json'), JSON.stringify(timing, null, 2) + '\n');
console.log(`mock narration: ${roteiro.duration} s of silence with valid timings`);
