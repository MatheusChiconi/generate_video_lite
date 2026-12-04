# Pitfalls and fixes

Known failures, why they happen and the exact fix. New items are marked
**(v1.1)** or **(v1.3)**. Run `npm run doctor` and `npm run proximo` first; most
errors mean "the previous stage is stale".

## Setup / TTS

| Symptom | Cause | Fix |
| --- | --- | --- |
| `npm install` warns `install-scripts … esbuild` and exits 1 | newer npm blocks postinstall scripts | `npm install-scripts approve esbuild`, then `npm rebuild esbuild` |
| `Invalid size for …q8_0.gguf` | interrupted/partial download | delete `.trabalho/tts/modelo/higgs-audio-v3-tts-4b-q8_0.gguf` and its `.part`, re-run `npm run preparar:tts`; `curl -C -` resumes |
| `Invalid SHA256 for …` | download corrupted or interrupted | delete the target and `.part`, re-run `npm run preparar:tts` |
| `audiocpp_cli.exe not found` | runtime zip not extracted | re-run `npm run preparar:tts`; it downloads both the bin and cudart zips |
| `DLL load failed` / `cudart64_12.dll` missing | cudart zip not extracted or DLLs not next to the exe | re-run `npm run preparar:tts`; it copies every DLL into the exe folder |
| `--list-devices` shows no CUDA device | driver too old or CUDA 12.4 runtime missing | update the NVIDIA driver; re-run `npm run preparar:tts`; `npm run voz -- --backend cpu` only as a slow fallback |
| `CUDA out of memory` | another app holds VRAM | close GPU apps/browsers with video; lower `--max-tokens`; the q8_0 GGUF needs ~5.1 GB |
| audio.cpp exits with `premature EOC` / babbles | seed + reference clip mismatch | change `--seed`, use a cleaner 3–10 s reference, keep its transcript exact |
| `Windows fatal exception: access violation` loading a `.safetensors` | obsolete v1.2 transformers path | v1.3 no longer uses safetensors/transformers; run `npm run preparar:tts` to switch to the GGUF |
| `hf` not found during setup | obsolete v1.2/v1.1 venv | v1.3 downloads with `curl.exe`; re-run `npm run preparar:tts` |
| TTS is huge (~10 GB) | old Torch/transformers venv or v1.2 weights | `npm run status`; `npm run limpar -- --tts` then `npm run preparar:tts`; the GGUF setup is ~6.2 GB |
| `nvcc` missing / `CUDA_PATH` empty | the skill does **not** need the CUDA Toolkit — only the NVIDIA driver + the vendored CUDA 12.4 runtime | ignore; `npm run preparar:tts` downloads the runtime once and keeps it in `.trabalho/tts/audio.cpp` |
| setup downloads the audio.cpp runtime again | `.trabalho/tts/audio.cpp/version.txt` missing or the pinned version changed | the setup is idempotent; keep the folder. Delete `.trabalho/tts/audio.cpp` only to force a reinstall |
| `nvidia-smi` missing but mock works | no GPU / driver | use `npm run voz:mock`; real narration needs CUDA |

## Lesson plan

| Symptom | Cause | Fix |
| --- | --- | --- |
| `n-xxx-1 leva X s e tem Y s disponíveis` | take longer than window × 1.20 | shorten the sentence or enlarge `start/limit`, then `assemble` |
| `… ultrapassou a janela de fala` | pause too close to a part boundary | move the pause second or the line limit |
| `limit overlaps the next line` | windows overlap | make `limit ≤ next.start` |
| `TIGHT` note | less than 0.55 s/word | enlarge the window or shorten the line (advisory, not a failure) |
| `duration must be an integer` | fractional total | round the total up |
| `chapters[i].at must be greater…` | chapters out of order | fix the chapter list |
| `label`/`theme`/`captions` invalid **(v1.1)** | unknown key or non-string color | use the allowed theme keys / non-empty strings |
| `effects` key without a cut **(v1.1)** | stale override | remove it or add the cut |
| JSON parse error with a leading `﻿` | BOM from a Windows editor | save as UTF-8 **without BOM**; the compiler strips it, but other tools may not |
| `referenceSeed` seems ignored | `voice.py` uses `--seed` (default 731) | set `--seed` explicitly; the roteiro field is informational |

## Capture

| Symptom | Cause | Fix |
| --- | --- | --- |
| `strict mode violation … resolved to N elements` | selector matched several nodes | `.filter({ hasText })` or a specific class |
| `Elemento sem coordenadas` / boundingBox timeout | target closed/hidden after click | pass `hiddenAfter: true` to `click` |
| Playwright "browser not found" | Chrome not installed | install Google Chrome (uses `channel: 'chrome'`) |
| `--serve` returns 404 for JS/CSS | old server always sent `text/html` **(fixed v1.1)** | v1.1 sets MIME by extension |
| screenshot shifts after revealing a modal | `reveal` scrolled a fixed element **(fixed v1.1)** | v1.1 skips fixed ancestors; for old copies add a `fixed` guard |
| select option truncated on phone (`Aliment…`) | popup clamped to 28% of page **(fixed v1.1)** | v1.1 uses up to 62% on touch |
| `app messages like "session expired"` | session ended mid-capture | re-login inside the workflow |
| select option not found | label mismatch/accents | pass the exact visible label |
| `--app` cannot connect | app not running | start it first, or use `--serve DIR` for a static build |
| Android: `adb: no device` | USB debugging off / charge-only cable | enable USB debugging, use a data cable |
| uiautomator dump empty/stale | screen off/locked or animation | keep the device awake/unlocked; re-dump before lookup |
| `adb shell input text` garbles accents | ASCII-only | use ASCII demo values or install ADBKeyboard |
| Self-test grabs your app / overwrites data | old selftest ran in the project **(fixed v1.1)** | v1.1 uses `.trabalho/selftest/<edition>`; keep using `--keep` only to inspect |

## Voice / sync

| Symptom | Cause | Fix |
| --- | --- | --- |
| render says "Narration is out of date" | roteiro changed after the voice step | re-run `npm run voz` (or `assemble` if only timings changed) |
| `narracao.wav looks too short` | aborted mix | re-run `voz`/`assemble` |
| `check-voice: … is silent` **(v1.1)** | real TTS produced a silent take | regenerate that id with `takes --only <id>`, then `assemble`; try another `--seed` |
| `generation produced no audio` (Higgs) | audio.cpp request failed or produced an empty WAV | check the CLI log, change `--seed`, shorten the line; run `npm run doctor -- --tts` |
| Higgs take much longer than the window | expressive delivery / wrong reference clip | shorten the sentence, enlarge `start/limit`, or use a cleaner 3–10 s reference |
| cloned voice is unstable or has artifacts | reference has music/noise/multiple speakers, or missing transcript | use one clean speaker, add `<reference>.txt` with the exact transcript |
| audio.cpp logs `premature EOC` | narrow top-k/top-p or a bad seed | change `--seed`; the defaults are already `top_k 30`, `top_p .8` |
| `check-sync` says action before the words **(v1.1)** | `effects` too early or effects drift | apply the printed `effects.<id> = …` (or move the cut) |
| `check-sync` shows a wrong suggestion | `src/effects.json` override is stale vs the stage | centralize overrides in `effects.json` / `roteiro.effects`; v1.1 has no map inside `Video.tsx` |
| after-state visible <1 s | shot ends right after the action | lengthen the shot or anticipate the action |
| mock `check-video` loudness | mock is silent by design | v1.1 skips loudness when `tempos.json` says `mock` |

## Stage / render

| Symptom | Cause | Fix |
| --- | --- | --- |
| `does not contain "registerRoot"` | Remotion needs `registerRoot` in the entry file | keep it in `src/index.tsx` |
| `ReferenceError: __name is not defined` | tsx/esbuild renames named inner arrows in `evaluate` | never create named functions inside `locator.evaluate`; inline the math |
| `captures is not defined` | custom stage forgot the import | `import { captures } from './edition'` |
| stray line/ring on a full-page shot | spotlight edges at the frame border **(fixed v1.1)** | v1.1 skips the ring/zoom for ≥97%×95% targets |
| subtitle covers a bottom-sheet CTA **(v1.1)** | bottom caption over the button | set `captions: { "shotId": "top" }` or leave bottom padding in the app |
| `ffprobe duration mismatch` | roteiro changed after rendering | re-run voice (if text changed) and re-render |
| `ffprobe returned invalid JSON` **(v1.1)** | corrupt/truncated file | re-render; v1.1 prints the ffprobe error |
| final audio clipping/silent **(v1.1)** | bad mix/export | `check-video` prints mean/max; regenerate voice or inspect FFmpeg |
| Remotion downloads Chrome again | browser lives in `node_modules/.remotion` | deleting `node_modules` removes it; first render re-downloads (~130 MB) |

## General

| Symptom | Cause | Fix |
| --- | --- | --- |
| `npm run testar` takes long | it runs a real preview in an isolated copy | use `--until preview` with `pipeline`, or `TUTORIAL_FAST=1` for selector-only capture |
| `.trabalho` grows | previews, bundles, takes, quadros | `npm run limpar` (work only); `--tts`/`--deps` are opt-in |
| disk full during render | PNGs + bundle + MP4 | `npm run status`; clean work artifacts; render one edition at a time |
| Windows long paths | deep node_modules | keep the project near the drive root (e.g. `E:\projetos\...`) |
| `ffmpeg` not found | not on PATH | install full build, reopen the terminal |
