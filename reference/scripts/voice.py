"""Narration generator for the tutorial video — Higgs TTS 3 (4B) Q8_0 GGUF.

Modes:
    all       generate every take on the GPU and assemble the track (default)
    takes     only generate takes (regenerating selected ids with --only)
    assemble  only assemble the track from existing takes (no GPU needed)
    mock      (scripts/voice-mock.mjs) — silent track, see package.json

Model path:
    * GGUF: https://huggingface.co/audio-cpp/audio.cpp-gguf
      `Higgs-Audio-v3-TTS-4B-GGUF/higgs-audio-v3-tts-4b-q8_0.gguf` (5.10 GB).
      The package is standalone: tokenizer + 24 kHz codec are embedded.
    * Runtime: audio.cpp v0.9.7, prebuilt Windows x64 CUDA 12.4
      (`audiocpp_cli.exe` + the cudart zip). No PyTorch, transformers or
      Python model code.
    * Family: `higgs_audio_tts`; tasks `tts`/`clon`. `tts` with `--voice-ref`
      uses the same cloning path and is kept as the compatibility route.

    VRAM: the q8_0 GGUF is ~5.1 GB. It fits an 8 GB RTX 4060 (community-tested
    on Windows 11); 16 GB+ is comfortable. Below 8 GB use `voz:mock` or the
    hosted Boson API.

Pipeline facts you MUST know:
    * Each speech item owns a window [start, limit] taken from roteiro.json.
    * `fit` may speed a take up by at most 1.20x (ffmpeg atempo). If a take is
      longer than window * 1.20 the script FAILS with a clear message: either
      shorten the sentence or enlarge the window in roteiro.json.
    * `pauses` inside roteiro.json split one line into two takes so the spoken
      instruction lands exactly when the control is highlighted on screen.
    * Higgs writes 24 kHz mono; this script trims and `assemble` resamples the
      final track to 48 kHz, which is what the renderer/validators expect.
"""

import argparse
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / '.trabalho' / 'tts'
WEIGHTS = WORK / 'modelo'
AUDIO_CPP = WORK / 'audio.cpp'
MODEL_NAME = 'Higgs-Audio-v3-TTS-4B-GGUF/higgs-audio-v3-tts-4b-q8_0.gguf'
MODEL = WEIGHTS / 'higgs-audio-v3-tts-4b-q8_0.gguf'
MODEL_SHA256 = 'cfa5cc01adcd199dfcf1baf0f610aa474cda83418fd1802aa6defa82d956a0e4'
RUNTIME = 'audio.cpp v0.9.7'
CLI_NAME = 'audiocpp_cli.exe'
REFERENCE = 'pt_br_f2.wav'          # default Brazilian female voice
REFERENCE_TEXT = ('Oi, tudo bem? Hoje o tempo está ótimo pra ir à praia de '
                  'Copacabana.')
RATE = 48000                       # final track; the model outputs 24000
EDITIONS = {
    'desktop': {'script': ROOT / 'src' / 'roteiro.json', 'voice': ROOT / 'public' / 'voz',
                'takes': WORK / 'tomadas'},
    'mobile': {'script': ROOT / 'src' / 'roteiro-mobile.json', 'voice': ROOT / 'public' / 'voz-mobile',
               'takes': WORK / 'tomadas-mobile'},
}

# Aligning speech to actions (pauses)
#
# One line can be split into two takes so the second part is spoken exactly
# when its control is highlighted. Pauses live IN roteiro.json (single source of
# truth — both the TTS and the mock read them):
#
#     { "id": "meta", "start": 41.30, "limit": 49.60,
#       "text": "Clique na meta de faturamento dela e digite oito mil e quatrocentos.",
#       "pauses": [{ "at": 45.60, "marker": "e digite" }] }
#
# The marker must appear verbatim in the text, prefixed by a space, and the
# pause second must lie strictly inside (start, limit). voice.py raises a
# clear error otherwise. Re-run `assemble` after changing pauses.


def load_script(edition):
    return json.loads(EDITIONS[edition]['script'].read_text(encoding='utf-8'))


def segments(item):
    """Split `text` at each pause marker; returns [(start, text), ...].

    Pauses come from roteiro.json: {"pauses": [{"at": 45.60, "marker": "…"}]}.
    The part STARTING with `marker` is spoken at `at`, matching the moment
    its control is highlighted on screen.
    """
    parts = []
    text, start = item['text'], item['start']
    for pause in item.get('pauses', []):
        marker, next_start = pause['marker'], pause['at']
        prefix, found, suffix = text.partition(' ' + marker)
        if not found or not start < next_start < item['limit']:
            raise ValueError(f'Invalid pause in {item["id"]}: {marker}')
        parts.append((start, prefix))
        text, start = marker + suffix, next_start
    return [*parts, (start, text)]


# ---------------------------------------------------------------- real takes

def trim_edges(wav, rate):
    """Cut leading/trailing silence (RMS gate) — numpy imported lazily."""
    import numpy as np
    window = rate // 100
    blocks = wav[:len(wav) // window * window].reshape(-1, window)
    levels = np.sqrt(np.mean(blocks ** 2, axis=1))
    active = np.flatnonzero(levels > max(.0012, levels.max(initial=0) * .019))
    if not len(active):
        raise ValueError('Take has no audible speech.')
    return wav[max(0, active[0] * window - rate // 25):min(len(wav), (active[-1] + 1) * window + rate // 16)]


def reference_transcript(path):
    """Read `<reference>.txt` (the clip transcript); fall back to the default."""
    sidecar = path.with_suffix('.txt')
    if sidecar.exists():
        return sidecar.read_text(encoding='utf-8-sig').strip()
    return REFERENCE_TEXT if path.name == REFERENCE else ''


def find_cli(explicit=None):
    """Locate audiocpp_cli.exe (setup writes the authoritative path)."""
    if explicit:
        path = Path(explicit)
        if not path.is_absolute():
            path = ROOT / path
        if path.exists():
            return path
        raise RuntimeError(f'audiocpp_cli not found at {path} — run npm run preparar:tts.')
    pointer = AUDIO_CPP / 'cli-path.txt'
    if pointer.exists():
        path = Path(pointer.read_text(encoding='utf-8-sig').strip())
        if path.exists():
            return path
    for candidate in (AUDIO_CPP / CLI_NAME, *AUDIO_CPP.rglob(CLI_NAME)):
        if candidate.exists():
            return candidate
    raise RuntimeError('audiocpp_cli.exe not found — run npm run preparar:tts first.')


def gpu_name():
    try:
        out = subprocess.check_output(
            ['nvidia-smi', '--query-gpu=name', '--format=csv,noheader'],
            text=True, timeout=10,
        )
        return out.strip().splitlines()[0] or 'cuda'
    except Exception:
        return 'cuda'


def run_cli(cli, model, text, out, *, backend, reference, transcript, seed,
            max_tokens, temperature, top_p, top_k):
    """Run one audio.cpp synthesis request and fail with its log on error."""
    cmd = [
        str(cli), '--task', 'tts', '--family', 'higgs_audio_tts',
        '--model', str(model), '--backend', backend, '--text', text,
    ]
    if transcript:
        cmd += ['--reference-text', transcript]
    cmd += [
        '--voice-ref', str(reference), '--seed', str(seed),
        '--temperature', str(temperature), '--top-k', str(top_k),
        '--top-p', str(top_p), '--max-tokens', str(max_tokens),
        '--out', str(out),
    ]
    env = os.environ.copy()
    env['PATH'] = os.pathsep.join([str(cli.parent), env.get('PATH', '')])
    result = subprocess.run(
        cmd, cwd=cli.parent, env=env, text=True, encoding='utf-8', errors='replace',
        capture_output=True,
    )
    if result.returncode != 0:
        raise RuntimeError(
            f'audiocpp_cli failed ({result.returncode})\n'
            f'command: {" ".join(cmd)}\n{result.stdout or ""}{result.stderr or ""}')
    if not out.exists() or out.stat().st_size == 0:
        raise RuntimeError(f'audiocpp_cli produced no audio for {out.name}.')
    log = (result.stdout or '').strip().splitlines()
    if log:
        print(log[-1], flush=True)


def synthesize(speech, selection, seed, takes, *, backend, cli, model, reference,
               reference_text, max_tokens, temperature, top_p, top_k):
    """Generate one WAV per speech part on the GPU (Higgs TTS 3 q8_0 + audio.cpp)."""
    import numpy as np
    import soundfile as sf

    cli = find_cli(cli)
    model = Path(model) if model else MODEL
    if not model.is_absolute():
        model = ROOT / model
    if not model.exists():
        raise RuntimeError(f'GGUF not found: {model} — run npm run preparar:tts first.')
    if not str(model).lower().endswith('.gguf'):
        raise RuntimeError(f'--model must point to the q8_0 .gguf file, got {model}.')
    reference = Path(reference)
    if not reference.is_absolute():
        reference = WEIGHTS / reference
    if not reference.exists():
        raise RuntimeError(f'Reference voice not found: {reference}')
    transcript = reference_text if reference_text is not None else reference_transcript(reference)

    print(f'{RUNTIME} · {backend} · {model.name} · ref {reference.name}', flush=True)
    tmp = WORK / 'tmp'
    tmp.mkdir(parents=True, exist_ok=True)
    import random
    last_rate = 24000
    for index, item in enumerate(speech):
        if selection and item['id'] not in selection:
            continue
        for part, (_, text) in enumerate(segments(item), start=1):
            take_seed = seed + index * 10 + part          # stable, reproducible
            random.seed(take_seed)
            np.random.seed(take_seed)
            out = tmp / f'{item["id"]}-{part}.wav'
            out.unlink(missing_ok=True)
            run_cli(
                cli, model, text, out,
                backend=backend, reference=reference, transcript=transcript,
                seed=take_seed, max_tokens=max_tokens, temperature=temperature,
                top_p=top_p, top_k=top_k,
            )
            data, rate = sf.read(str(out), dtype='float32', always_2d=True)
            sample = trim_edges(data.mean(axis=1), rate)
            sf.write(takes / f'{item["id"]}-{part}.wav', sample, rate, subtype='PCM_16')
            out.unlink(missing_ok=True)
            last_rate = rate
            print(f'{item["id"]}-{part} · {len(sample) / rate:.2f} s · {text}', flush=True)

    device = {
        'model': 'Higgs-Audio-v3-TTS-4B-GGUF (q8_0, audio.cpp)',
        'gguf': MODEL_NAME, 'gguf_sha256': MODEL_SHA256, 'runtime': RUNTIME,
        'language': 'pt-BR', 'backend': backend, 'gpu': gpu_name(),
        'reference': reference.name, 'reference_text': transcript,
        'sample_rate': last_rate, 'temperature': temperature, 'top_p': top_p,
        'top_k': top_k, 'max_tokens': max_tokens,
    }
    (takes / 'modelo.json').write_text(json.dumps(device, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def fit(path, text, window):
    """Time-fit a take into `window` seconds (speed up to 1.20x max)."""
    import math
    import soundfile as sf
    duration = sf.info(path).duration
    target = min(window, max(duration, len(text.split()) / 2.35))
    speed = max(.86, math.ceil(duration / target * 1000) / 1000)
    if speed > 1.20:
        raise ValueError(f'{path.name} takes {duration:.2f} s but only {window:.2f} s are available.')
    result = subprocess.check_output([
        'ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', str(path),
        '-af', f'atempo={speed},aresample={RATE}', '-ac', '1', '-f', 'f32le', 'pipe:1',
    ])
    import numpy as np
    return np.frombuffer(result, dtype='<f4').copy()


def assemble(script, takes, voice):
    """Mix every take into public/voz: narracao.wav + tempos.json + per-line WAVs."""
    import numpy as np
    import soundfile as sf
    speech = script['speech']
    combined = np.zeros(script['duration'] * RATE, dtype='float32')
    timing = {
        'duration': script['duration'], 'voice': 'Higgs TTS 3 (4B) Q8_0 GGUF · audio.cpp',
        'speech': [], 'models': [json.loads((takes / 'modelo.json').read_text(encoding='utf-8'))],
    }
    processed = WORK / f'falas-{voice.name}'   # per-edition staging (files are MOVED out)
    processed.mkdir(parents=True, exist_ok=True)
    for index, item in enumerate(speech):
        entries = segments(item)
        limit = min(item['limit'], speech[index + 1]['start'] if index + 1 < len(speech) else script['duration'])
        parts = []
        for offset, (start, text) in enumerate(entries):
            next_start = entries[offset + 1][0] if offset + 1 < len(entries) else limit
            sample = fit(takes / f'{item["id"]}-{offset + 1}.wav', text, next_start - start - .095)
            first = round(start * RATE)
            last = first + len(sample)
            if last > round(next_start * RATE):
                raise ValueError(f'{item["id"]}-{offset + 1} overflowed its speech window.')
            fade = np.linspace(0, 1, RATE // 125, dtype='float32')
            sample[:len(fade)] *= fade
            sample[-len(fade):] *= fade[::-1]
            combined[first:last] = sample
            parts.append(dict(start=start, end=round(last / RATE, 4), text=text))
        end = parts[-1]['end']
        sf.write(processed / f'{item["id"]}.wav', combined[round(item['start'] * RATE):round(end * RATE)], RATE, subtype='PCM_16')
        timing['speech'].append(dict(id=item['id'], text=item['text'], start=item['start'], end=end, parts=parts))

    voice.mkdir(parents=True, exist_ok=True)
    for path in processed.glob('*.wav'):
        path.replace(voice / path.name)
    sf.write(processed / 'narracao.wav', combined, RATE, subtype='PCM_16')
    (processed / 'narracao.wav').replace(voice / 'narracao.wav')
    (processed / 'tempos.json').write_text(json.dumps(timing, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (processed / 'tempos.json').replace(voice / 'tempos.json')
    print(f'{script["duration"]} s narration assembled in {voice}')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('phase', nargs='?', choices=('all', 'takes', 'assemble'), default='all')
    parser.add_argument('--mobile', action='store_true', help='narrate the mobile edition (roteiro-mobile.json)')
    parser.add_argument('--only', nargs='+', help='ids to regenerate (takes phase only)')
    parser.add_argument('--seed', type=int, default=731)
    parser.add_argument('--backend', choices=('cuda', 'cpu', 'vulkan', 'metal', 'best'), default='cuda',
                        help='audio.cpp backend (default cuda; cpu is a slow fallback)')
    parser.add_argument('--cli', default=None, help='path to audiocpp_cli.exe (default: .trabalho/tts/audio.cpp)')
    parser.add_argument('--model', default=None, help='path to the Higgs q8_0 GGUF (default: .trabalho/tts/modelo)')
    parser.add_argument('--reference', default=REFERENCE,
                        help='reference voice WAV (default: pt_br_f2.wav in the model folder)')
    parser.add_argument('--reference-text', default=None,
                        help='transcript of the reference clip (default: <reference>.txt)')
    parser.add_argument('--max-tokens', type=int, default=2048,
                        help='per take; 25 tokens = 1 s of audio (default 2048)')
    parser.add_argument('--temperature', type=float, default=.8)
    parser.add_argument('--top-p', type=float, default=.8)
    parser.add_argument('--top-k', type=int, default=30)
    args = parser.parse_args()
    edition = EDITIONS['mobile' if args.mobile else 'desktop']
    takes = edition['takes']
    script = load_script('mobile' if args.mobile else 'desktop')
    if args.only and (args.phase != 'takes' or set(args.only) - {item['id'] for item in script['speech']}):
        parser.error('--only needs speech ids from the roteiro.')
    takes.mkdir(parents=True, exist_ok=True)
    if args.phase in ('all', 'takes'):
        synthesize(
            script['speech'], args.only, args.seed, takes,
            backend=args.backend, cli=args.cli, model=args.model,
            reference=args.reference, reference_text=args.reference_text,
            max_tokens=args.max_tokens, temperature=args.temperature,
            top_p=args.top_p, top_k=args.top_k,
        )
    if args.phase in ('all', 'assemble'):
        assemble(script, takes, edition['voice'])


if __name__ == '__main__':
    main()
