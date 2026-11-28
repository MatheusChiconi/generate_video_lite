# Pitfalls and fixes

Known failures, why they happen and the exact fix. New items are marked
**(v1.1)**. Run `npm run doctor` and `npm run proximo` first; most errors mean
"the previous stage is stale".

## Setup / TTS

| Symptom | Cause | Fix |
| --- | --- | --- |
| `npm install` warns `install-scripts … esbuild` and exits 1 | newer npm blocks postinstall scripts | `npm install-scripts approve esbuild`, then `npm rebuild esbuild` |
| `Invalid SHA256 for s3gen_v3.pt / grapheme… / ve.pt` | the constants in `setup-tts.ps1` were truncated/wrong **(fixed v1.1)** | re-run `npm run preparar:tts` on v1.1+. If you must verify manually, use the HF tree API at the pinned revision. |
| `ModuleNotFoundError: No module named 'chatterbox'` | the pinned HF **Space** stores the package at `<clone>/chatterbox/src` **(fixed v1.1)** | `voice.py` now probes both layouts; if you have an old copy, add `<clone>/chatterbox/src` to `sys.path`. |
| `OSError … os error 1455` loading the model | Windows commit/paging limit | close memory hogs, kill leftover `python` processes, retry |
| `.part` file left after a hash failure | download was interrupted | delete it and re-run; v1.1 verifies before moving |
| TTS is huge (~10 GB) | Torch + weights + uv cache | `npm run status`; `npm run limpar -- --tts` removes venv+weights+cache; keep them to avoid re-downloading |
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
| `check-voice: … is silent` **(v1.1)** | real TTS produced a silent take | regenerate that id with `takes --only <id>`, then `assemble` |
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
