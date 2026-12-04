---
name: video-tutorial
description: Produces didactic, narrated, subtitled tutorial/promo videos of an application, full-screen style, with a simulated pointer, zoom and chapters. Works for desktop web apps (1920x1080, mouse) and mobile editions (1080x1920 portrait, fingertip taps): mobile web via a Playwright phone profile, native Android via adb + uiautomator, native iOS via Mac + Appium. Plan the lesson, capture the interface, generate pt-BR narration locally with Higgs TTS 3 (4B) Q8_0 GGUF via audio.cpp on CUDA (5.1 GB model, fits 8 GB VRAM), render with Remotion + FFmpeg, and validate every output. Includes a self-contained demo site, a state-machine CLI (`doctor`, `proximo`, `pipeline`), a simple lesson compiler, and end-to-end self-tests that run in an isolated workspace.
---

# Full-screen narrated video tutorials

This skill turns an app into a tutorial/promo video: the app fills the entire
frame, an animated cursor acts exactly when the narrator says it, a soft zoom
follows each action, subtitles render at the bottom, and the MP4 ships with
chapters, an SRT and a chapter index.

* **Desktop** — 1920×1080 landscape, mouse cursor.
* **Mobile** — 1080×1920 portrait, fingertip + tap ripple: mobile web
  (Playwright phone profile), native Android (adb + uiautomator), native iOS
  (Mac + Appium, same record format).

Everything below assumes Windows + PowerShell, an NVIDIA GPU (8 GB minimum
with the q8_0 GGUF, 16 GB+ comfortable) and a web app in a browser. The pipeline
itself is cross-platform apart from the TTS setup.

> **For agents:** this file is the fast path. Deep details live in
> `reference/AGENT.md`; known failures and fixes in `reference/PITFALLS.md`.
> Prefer the commands below over re-deriving the pipeline.

## 0. Golden path (fewest interactions)

1. Copy **both** `reference/` and `tests/` into a new empty project.
   `npm install` there.
2. `npm run doctor` — fix any `FAIL` it prints. For real narration, run
   `npm run preparar:tts` once (~6.2 GB, CUDA). Then `npm run testar` once to
   prove the machine (runs in `.trabalho/selftest`, never touches your files).
3. Write the lesson:
   * new lesson: `src/roteiro-simples.json` + `npm run roteiro`
     (and `roteiro-simples-mobile.json` + `npm run roteiro:mobile`);
   * fine control: edit `src/roteiro.json` directly (see AGENT.md).
4. Adapt the capture: replace `demoWorkflow` in `scripts/capture.ts` with your
   app's steps, keeping **one capture id per cut** and assertions.
5. Run `npm run proximo` and follow its single instruction until `PRONTO`.
   Or run `npm run pipeline` to execute every stage in order.
6. Review: `npm run quadros`, `npm run previa`, `npm run checar:sync`.
7. Render final: `npm run renderizar` (and `renderizar:mobile`), then
   `node tests/check-video.mjs [--mobile]`. Deliver `output/`.

If a step fails, run `npm run doctor`; the validators print a `PRÓXIMO:`
line with the exact command.

## 1. Commands

| Command | What it does |
| --- | --- |
| `npm run doctor` | checks Node/FFmpeg/Chrome/Git/uv/GPU/disk/TTS; `--tts` runs audio.cpp and lists devices |
| `npm run proximo` | prints the **single next stage**, reason and command; `--json`, `--mobile`, `--mock` |
| `npm run pipeline` | runs stages in order; `--until preview\|final\|check`, `--mock`, `--serve DIR`, `--app URL`, `--strict-sync`, `--mobile` |
| `npm run roteiro` / `roteiro:mobile` | compiles the simple lesson into `src/roteiro*.json` |
| `npm run preparar:tts` | sets up audio.cpp CUDA + Higgs TTS 3 q8_0 GGUF (~6.2 GB) |
| `npm run capturar` / `capturar:mobile` | Playwright capture; `--serve DIR` or `--app URL` |
| `npm run voz` / `voz:mobile` | Higgs TTS 3 q8_0 narration via audio.cpp on the GPU |
| `npm run voz:mock` / `voz:mock:mobile` | silent narration with valid timings (no GPU) |
| `npm run checar:sync` | audits whether actions happen after the words; suggests `effects` |
| `npm run quadros` / `quadros:mobile` | renders 2 stills per shot (no full encode) |
| `npm run previa` / `previa:mobile` | 960×540 / 540×960 preview |
| `npm run renderizar` / `renderizar:mobile` | final MP4 + SRT + chapters |
| `npm run testar` / `testar:mobile` | full pipeline in an isolated `.trabalho/selftest` copy |
| `npm run status` | sizes of deps/work/TTS/output and what is safe to delete |
| `npm run limpar` | removes work artifacts; `--tts`, `--deps`, `--output`, `--all`, `--dry-run` |

Validators: `tests/check-project.mjs` (`--plan`), `check-voice.mjs`,
`check-sync.mjs` (`--strict`), `check-video.mjs` (`--previa`), all accept
`--mobile`.

## 2. The lesson

Write the narration **first**. Short concrete sentences; commands in the
imperative right before the action; numbers spelled out ("oito mil e
quatrocentos"); one idea per shot; one chapter per feature area.

Simple format (`src/roteiro-simples.json`):

```json
{
  "label": "Meu App",
  "theme": { "header": "#1a1722", "section": "#5b21b6", "ink": "#5b21b6", "pick": "#ede9fe", "pickInk": "#4c1d95" },
  "beats": [
    { "capture": "home", "section": "Introdução", "text": "Conheça o painel." },
    { "capture": "filtro", "section": "Filtrar", "text": "Na lista, escolha o time Norte." },
    { "capture": "salvar", "section": "Salvar", "text": "Clique em Salvar." },
    { "capture": "final", "section": "Encerramento" }
  ]
}
```

`npm run roteiro` computes `duration`, `start/limit`, `cuts`, `chapters` and
per-shot `effects` (so the action lands after the words). `gap` adds a pause;
`pauses: [{ "marker": "e digite" }]` keeps a mid-sentence pause. A beat without
`text` is a visual breather. For mobile, use
`roteiro-simples-mobile.json` with `"pointer": "touch"` and the portrait
`frame` (`{ "width": 1080, "height": 1920, "pageWidth": 432, "pageHeight": 768 }`).

Pacing rules if you write the full roteiro: give each line `words × 0.55 s`,
never less than `words × 0.50 s ÷ 1.2`; `limit ≤ next.start`; start a line
0.2–0.5 s after its cut. The voice fitter may speed a take up to 1.20×.

`theme` (optional): `header`, `headerInk`, `section`, `sectionInk`, `ink`,
`success`, `pick`, `pickInk` — CSS colors. `label` is the app-name chip.
`captions: { "salvar": "top" }` moves the subtitle of a shot to the top when a
bottom sheet/CTA would be covered.

## 3. Capture

Drives real Chrome via Playwright against a real app. Viewports: desktop
1440×810 @1.5 → PNG 2160×1215; mobile 432×768 @2.5, `hasTouch` → PNG
1080×1920. Both fill the video frame edge to edge.

| kind | helper | stage behavior |
| --- | --- | --- |
| `leitura` | `observe(id, locator, /regex/)` | zoom + spotlight, no cursor |
| `clique` | `click(id, locator, { same, check, hiddenAfter })` | travels, clicks with ripple, switches to `after` |
| `texto` | `type(id, input, '8400', false, true)` | clicks the field, types frame by frame |
| `lista` | `select(id, selectEl, 'Norte')` | re-drawn popup, chooses the option |
| `apontar` | `hover(id, locator)` | glides and hovers (tooltips) |
| `rolagem` | see `capture.ts` | animated scroll |

Rules: one capture per cut id; assert the state the narration promises;
`same: true` for before/after; `hiddenAfter: true` when the click closes the
target; capture in a throwaway DB with fictional data. `--serve DIR` serves a
static folder; `--app URL` targets an app you started. `TUTORIAL_FAST=1` runs
the same assertions without PNGs (selectors only).

Mobile web: `npm run capturar:mobile`. Native Android: `npm run checar:android`
then `scripts/capture-android.ts`. Native iOS needs a Mac + Appium
(see AGENT.md). All use the same captures file format.

## 4. Voice

`npm run voz` synthesizes each line on the GPU with **Higgs TTS 3 (4B) Q8_0
GGUF** through **audio.cpp**, in pt-BR, using the default Brazilian reference
voice (`pt_br_f2.wav` plus its transcript), deterministic seeds, silence
trimming, and window fitting (≤1.20×). It writes `public/voz/narracao.wav`
(48 kHz mono), per-line WAVs and `tempos.json`. Use `npm run voz:mock` for a
silent track with real timings.

Model: `audio-cpp/audio.cpp-gguf` →
`Higgs-Audio-v3-TTS-4B-GGUF/higgs-audio-v3-tts-4b-q8_0.gguf` (5.1 GB,
standalone — tokenizer and 24 kHz codec are embedded). Runtime: prebuilt
**audio.cpp v0.9.7** for Windows x64 CUDA 12.4 (`audiocpp_cli.exe` + cudart
DLLs). No PyTorch, transformers or Python model code; the venv only has
`numpy`/`soundfile` for the mix.

The q8_0 GGUF fits an **8 GB RTX 4060** (community-tested on Windows 11); 16 GB+
is comfortable. Below 8 GB use `voz:mock` or the hosted Boson API.
`npm run preparar:tts` downloads the runtime + model once (~6.2 GB). **`npm run
voz` never downloads**, and re-running the setup skips the runtime/GGUF already
present; only `npm run limpar -- --tts` (or deleting `.trabalho/tts`) forces a
fresh download.

The NVIDIA driver is enough; you do **not** need the CUDA Toolkit. The setup
vendors the matching CUDA 12.4 runtime DLLs next to the prebuilt binary
(~607 MB), so it does not depend on a system CUDA install. If a CUDA 12.x
toolkit is present, the skill still uses the vendored runtime to avoid DLL
mismatches.

Re-generate one line:

```powershell
.trabalho\tts-venv\Scripts\python.exe -B scripts/voice.py takes --only <id>
.trabalho\tts-venv\Scripts\python.exe -B scripts/voice.py assemble
```

Swap the voice, backend or CLI:

```powershell
npm run voz -- --reference C:\voz\minha-voz.wav --reference-text "transcrição exata do clipe"
npm run voz -- --backend cpu          # fallback lento, sem CUDA
npm run voz -- --cli C:\tools\audiocpp_cli.exe --model C:\models\higgs-q8_0.gguf
```

The transcript may also live in `<reference>.txt`; it materially improves
cloning. Keep one short, clean clip (3–10 s, one speaker, no music).

Higgs is invoked as
`audiocpp_cli --task tts --family higgs_audio_tts --model <gguf> --backend cuda
--text … --voice-ref … --seed … --temperature .8 --top-k 30 --top-p .8`.
`--task clon` is the same path in current audio.cpp; `tts` is kept for
compatibility. Higgs understands inline tags (`<|emotion:…|>`,
`<|style:…|>`, `<|prosody:pause|>`, `<|sfx:laughter|>Haha`). The tutorial wants
neutral, didactic narration, so only use them when a shot really needs the
effect; tags count as words for pacing. If a take does not fit, shorten the
sentence or enlarge `start/limit` — do not speed past 1.20×.

> **License:** Higgs TTS 3 is research/non-commercial, with a **Creator Use
> Grant** that allows monetized videos and podcasts **with attribution**. Put
> `Este áudio foi criado com o Higgs Audio da Boson AI — https://www.boson.ai/higgs-audio`
> in the video description or credits. The audio.cpp runtime is Apache-2.0; only
> the weights carry the Higgs license. Embedding the model in a product/SaaS or
> reselling it needs a commercial license, and voice cloning requires consent.

## 5. Stage

`src/Video.tsx` renders the full-screen screenshot, spring zoom/pan, spotlight,
animated mouse/fingertip, re-drawn `<select>`, subtitles and the header chips.
Action moments live in `src/effects.json` (defaults per kind + overrides) and
can be overridden per shot by `roteiro.effects`. `success` shots can be added to
`SUCCESS` in `Video.tsx`. Do not replace Remotion springs with time-based
animation engines (rendering is frame-by-frame and out of order).

`npm run roteiro` gives new lessons `motion: "subtle"`. The bundled desktop
and mobile demos also ship with this preset. The stage adds section cards and
target brackets automatically. Optional `callouts` label controls and
`confirmations` label a captured result. Use the exact capture ID.

Choose `"motion": "promo"` for longer cues, `"motion": "off"` to disable the
layer for the lesson, or `"motion": { "overrides": { "salvar": "none" } }`
to skip a cut. A compiled roteiro without `motion` keeps the legacy visual.
Run `npm run quadros -- --motion-audit` to see the effective preset, cue
frames and reasons for omissions. See `reference/AGENT.md` for the full example.

## 6. Review and deliver

1. `npm run quadros` → inspect `.trabalho/quadros-*/` (action + end of each shot).
2. `npm run checar:sync` → fix any suggested `effects` values.
3. `npm run previa` + `node tests/check-video.mjs --previa`.
4. `npm run renderizar` + `node tests/check-video.mjs`.
5. Deliver `output/tutorial.mp4`, `legendas.srt`, `capitulos.txt` (and the
   `-mobile` variants). With Higgs, `creditos.txt` carries the attribution line
   required by the Creator Use Grant — include it in the video description.
   All validators must pass.

## 7. When something fails

* `npm run doctor` first; `npm run doctor -- --tts` runs the audio.cpp CLI and
  lists devices.
* `npm run proximo` tells you the single next action.
* `reference/PITFALLS.md` maps every known error to its fix.
* `npm run status` / `npm run limpar` manage disk (GGUF ~5.1 GB + runtime
  ~1.1 GB + extracted DLLs).

Do not edit `src/captures*.json` or `public/capturas/` by hand; re-capture.
Do not point the capture at production data; everything on screen is fictional.
