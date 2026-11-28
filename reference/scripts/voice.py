"""Narration generator for the tutorial video.

Modes:
    all       generate every take on the GPU and assemble the track (default)
    takes     only generate takes (regenerating selected ids with --only)
    assemble  only assemble the track from existing takes (no GPU needed)
    mock      (scripts/voice-mock.mjs) — silent track, see package.json

Pipeline facts you MUST know:
    * Each speech item owns a window [start, limit] taken from roteiro.json.
    * `fit` may speed a take up by at most 1.20x (ffmpeg atempo). If a take is
      longer than window * 1.20 the script FAILS with a clear message: either
      shorten the sentence or enlarge the window in roteiro.json.
    * `pauses` inside roteiro.json split one line into two takes so the spoken
      instruction lands exactly when the control is highlighted on screen.
"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / '.trabalho' / 'tts'
WEIGHTS = WORK / 'modelo'
MODEL = 'ResembleAI/Chatterbox-Multilingual-pt-br'
REVISION = 'b3952f18bc2eaa72b9bd7c17d2c4653bcad4770d'
REFERENCE = 'pt_br_f2.wav'          # default Brazilian female voice
RATE = 48000
EDITIONS = {
    'desktop': {'script': ROOT / 'src' / 'roteiro.json', 'voice': ROOT / 'public' / 'voz',
                'takes': WORK / 'tomadas'},
    'mobile': {'script': ROOT / 'src' / 'roteiro-mobile.json', 'voice': ROOT / 'public' / 'voz-mobile',
               'takes': WORK / 'tomadas-mobile'},
}

# Aligning speech to actions (pauses)
#
# One line can be split into two takes so the second part is spoken exactly
# when its control is highlighted. Pauses live IN roteiro.json (single source
# of truth — both the TTS and the mock read them):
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


def synthesize(speech, selection, seed, takes):
    """Generate one WAV per speech part on the GPU (Chatterbox, CUDA)."""
    os.environ.setdefault('TQDM_DISABLE', '1')
    os.environ.setdefault('HF_HOME', str(WORK / 'hf-cache'))
    # The pinned Hugging Face Space ships the package at <clone>/chatterbox/src;
    # the standalone repo uses <clone>/src. Accept both layouts.
    for source in (WORK / 'fonte' / 'chatterbox' / 'chatterbox' / 'src', WORK / 'fonte' / 'chatterbox' / 'src'):
        if (source / 'chatterbox' / 'tts.py').exists():
            sys.path.insert(0, str(source))
            break
    else:
        raise RuntimeError('Chatterbox source not found — run scripts/setup-tts.ps1 first.')
    import numpy as np
    import soundfile as sf
    import torch

    if not torch.cuda.is_available():
        raise RuntimeError('CUDA unavailable — run scripts/setup-tts.ps1 first, or use the mock mode.')
    torch.set_num_threads(min(8, os.cpu_count() or 1))
    from chatterbox.tts import ChatterboxTTS
    model = ChatterboxTTS.from_local(WEIGHTS, 'cuda')
    model.prepare_conditionals(str(WEIGHTS / REFERENCE), exaggeration=.5)
    print(f'{MODEL} · {torch.cuda.get_device_name(0)}', flush=True)
    import random
    for index, item in enumerate(speech):
        if selection and item['id'] not in selection:
            continue
        for part, (_, text) in enumerate(segments(item), start=1):
            take_seed = seed + index * 10 + part          # stable, reproducible
            random.seed(take_seed)
            np.random.seed(take_seed)
            torch.manual_seed(take_seed)
            wav = model.generate(text, language_id='pt', temperature=.68, cfg_weight=.5)
            sample = trim_edges(wav.squeeze().numpy().astype('float32'), model.sr)
            sf.write(takes / f'{item["id"]}-{part}.wav', sample, model.sr, subtype='PCM_16')
            print(f'{item["id"]}-{part} · {len(sample) / model.sr:.2f} s · {text}', flush=True)
    device = {
        'model': MODEL, 'revision': REVISION, 'language': 'pt-BR',
        'reference': REFERENCE, 'device': 'cuda', 'gpu': torch.cuda.get_device_name(0),
    }
    (takes / 'modelo.json').write_text(json.dumps(device, indent=2) + '\n', encoding='utf-8')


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
        'duration': script['duration'], 'voice': 'Chatterbox Multilingual V3 · default pt-BR voice',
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
    args = parser.parse_args()
    edition = EDITIONS['mobile' if args.mobile else 'desktop']
    takes = edition['takes']
    script = load_script('mobile' if args.mobile else 'desktop')
    if args.only and (args.phase != 'takes' or set(args.only) - {item['id'] for item in script['speech']}):
        parser.error('--only needs speech ids from the roteiro.')
    takes.mkdir(parents=True, exist_ok=True)
    if args.phase in ('all', 'takes'):
        synthesize(script['speech'], args.only, args.seed, takes)
    if args.phase in ('all', 'assemble'):
        assemble(script, takes, edition['voice'])


if __name__ == '__main__':
    main()
