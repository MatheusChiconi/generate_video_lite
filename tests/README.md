# Tests for the video-tutorial skill

Run everything from the project root (the folder that contains `package.json`).
Add `--mobile` to any check to validate the phone edition
(`roteiro-mobile.json`, `captures-mobile.json`, `public/voz-mobile`,
portrait frame).

| Command | When to run | What it proves |
| --- | --- | --- |
| `npm run doctor` | before the first run / after changing the machine | Node, FFmpeg, Chrome, Git, uv, GPU, disk, TTS; `--tts` runs audio.cpp and lists devices |
| `npm run proximo` | any time; follow it until `PRONTO` | prints the single next stage, reason and command (`--json`, `--mock`, `--mobile`) |
| `npm run pipeline` | to run everything in order | orchestrates capture → voice → sync → preview → final → checks; stops on manual errors |
| `npm run testar` | on a new machine, before doing anything else | the **whole desktop pipeline** works end to end (capture → mock voice → preview render → validation) |
| `npm run testar:mobile` | same, for the phone edition | the **whole mobile pipeline** works (phone profile capture → portrait render) |
| `node tests/check-adb.mjs` | before native Android capture | adb + device + accessibility dump + screenshot, and prints the frame to use |
| `node tests/check-project.mjs --plan` (+ `--mobile`) | right after writing/editing the roteiro | the lesson plan is well formed: windows do not overlap, pacing is feasible, pauses are valid, chapters and cuts are consistent |
| `node tests/check-project.mjs` (+ `--mobile`) | after capturing | every cut has a capture with a valid box, kind and PNG whose aspect matches the frame |
| `node tests/check-voice.mjs` (+ `--mobile`) | after `npm run voz` / `voz:mobile` / the mock | `tempos.json` matches the plan, lines fit their windows, `narracao.wav` exists |
| `node tests/check-sync.mjs` (+ `--mobile`) | after the voice step, before/after preview | every commanded action happens after the words; flags after-states visible for less than 1 s and suggests `effects` values |
| `npm run quadros` (+ `--mobile`) | after capture + voice, before a full preview | renders two stills per shot (action and end) for a fast visual audit, without encoding the video |
| `node tests/test-roteiro.mjs` | after changing `scripts/roteiro.mjs` | compiles desktop and mobile fixtures and asserts times, cuts, chapters, effects and pauses |
| `npm exec -- tsx tests/test-motion.mjs` | after changing motion or stage geometry | checks preset precedence, frame windows, cue spacing and safe bounds in both orientations |
| `node tests/check-video.mjs --previa` (+ `--mobile`) | after the preview render | the preview MP4 has the right codec, size, fps, duration, chapters and decodes cleanly |
| `node tests/check-video.mjs` (+ `--mobile`) | after the final render | the final MP4 plus `legendas.srt` and `capitulos.txt` are valid; loudness/peak are checked (skipped for mock) |

Notes for agents:

* The self-tests use the **mock voice** (silence with correct timings) so
  they need no GPU and no model download. They exercise the exact same
  capture, render and validation code as a real video.
* `npm run testar` now works in an **isolated copy** at
  `.trabalho/selftest/<edition>`; it never overwrites the real captures, voice
  or `output/`. Pass `--keep` to inspect the copy after a successful run.
* Every check exits with a non-zero status and a `FAIL <reason>` line on the
  first problem, so you can run them from scripts and trust the result.
* `check-sync` is advisory by default (prints `AVISO`/suggestions and exits 0);
  add `--strict` to make it a CI gate.
* `check-project` also enforces the **pacing rule**: a sentence needs at
  least `words × 0.55 s ÷ 1.2` of window. If it fails, either shorten the
  sentence or move `limit`/`start` in the roteiro.
* Native Android (`check-adb.mjs`) and iOS paths need real hardware — they
  are NOT part of the automated self-test. Verify them explicitly when the
  device is attached.
* Prefer `npm run proximo` (or `npm run pipeline`) over running stages out of
  order; they validate the previous artifact before starting the next one.

### Motion regression checks

Run in an isolated copy with the demo captures and mock voice. Keep the same
assets, browser and dependencies between runs. Run each command with
`desktop` and `mobile`.

1. On the pre-feature stage, copy in the audit script and run
   `npm exec -- tsx tests/render-motion.mjs record desktop`.
2. Update the copy to the candidate and run
   `npm exec -- tsx tests/render-motion.mjs verify desktop`. The script compares
   decoded RGBA pixels for absent/off and checks both active presets with ordered
   and shuffled frame requests. Set `MOTION_CHROME` to reuse a local Chromium
   binary or a launcher that uses software rasterization. Use the same browser
   settings for recording and verification.
   If Chromium varies at antialiased tile edges, record again on the pre-feature
   stage with `record mobile 3`. Verification still requires an exact match
   to a recorded set of decoded pixels.
3. Run `node tests/benchmark-motion.mjs desktop` for seven warmed preview trios.
   Results and stills live under `.trabalho/motion-audit/`.

Run `npm exec -- tsx tests/render-motion.mjs compare desktop` and the same
command with `mobile` to make 1× playback samples of the chapter card,
callout and confirmation. Check the three variants in each edition's
`comparison/` directory. The variants share captures, narration and timings.
On a regular lesson, `npm run quadros -- --motion-audit` shows which cues
were scheduled at the effective preset and why others were omitted.
