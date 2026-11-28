# Prepares the local TTS environment (run ONCE per machine):
#   * Python 3.12 venv at .trabalho/tts-venv (via uv)
#   * PyTorch with CUDA 12.8 wheels
#   * Chatterbox Multilingual pt-BR source (pinned commit) and model weights,
#     each verified by SHA256 before use
#   * the reference voice pt_br_f2.wav (default Brazilian voice)
#
# Requirements: uv on PATH, git, curl.exe, PowerShell 5+, NVIDIA driver that
# supports CUDA 12.8. Downloads ~10 GB in total.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$work = Join-Path (Get-Location) '.trabalho/tts'
$source = Join-Path $work 'fonte/chatterbox'
$weights = Join-Path $work 'modelo'
$python = '.trabalho/tts-venv/Scripts/python.exe'
$env:UV_CACHE_DIR = Join-Path (Get-Location) '.trabalho/uv-cache'
New-Item -ItemType Directory -Force -Path $weights | Out-Null

function Assert-Succeeded {
    if ($LASTEXITCODE -ne 0) { throw "Setup failed (exit code $LASTEXITCODE)." }
}

if (-not (Test-Path -LiteralPath $python)) {
    uv venv --python 3.12 .trabalho/tts-venv
    Assert-Succeeded
}
uv pip install --python $python --index-url https://download.pytorch.org/whl/cu128 'torch==2.8.0+cu128' 'torchaudio==2.8.0+cu128'
Assert-Succeeded
uv pip install --python $python 'numpy==1.26.4' 'resampy==0.4.3' 'librosa==0.10.0' 's3tokenizer==0.3.0' 'transformers==4.46.3' 'diffusers==0.29.0' 'omegaconf==2.3.0' 'resemble-perth==1.0.1' 'conformer==0.3.2' 'safetensors' 'huggingface-hub==0.36.2'
Assert-Succeeded

if (-not (Test-Path -LiteralPath (Join-Path $source '.git'))) {
    git clone https://huggingface.co/spaces/ResembleAI/Chatterbox-Multilingual-TTS-pt-br $source
    Assert-Succeeded
}
git -C $source checkout --quiet --detach 9e515821e826e207cd617a0fdd0223899ed108ea
Assert-Succeeded

function Get-Asset($FileName, $Url, $Sha256) {
    $target = Join-Path $weights $FileName
    if ((Test-Path -LiteralPath $target) -and (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $Sha256) { return }
    $partial = "$target.part"
    curl.exe --fail --silent --show-error --location --retry 3 --output $partial $Url
    Assert-Succeeded
    if ((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash -ne $Sha256) {
        throw "Invalid SHA256 for $FileName."
    }
    Move-Item $partial -Destination $target -Force
}

# Multilingual V3 pt-BR weights (pt-BR language head + S3GEN vocoder).
$ptbr = 'https://huggingface.co/ResembleAI/Chatterbox-Multilingual-pt-br/resolve/b3952f18bc2eaa72b9bd7c17d2c4653bcad4770d'
# Base Chatterbox weights (voice encoder).
$base = 'https://huggingface.co/ResembleAI/chatterbox/resolve/5bb1f6ee58e50c3b8d408bc82a6d3740c2db6e18'
# Default Brazilian female reference voice from the public demo.
$prompt = 'https://storage.googleapis.com/chatterbox-demo-samples/mtl-v3-single-language-prompts/pt-br/pt_br_f2.wav'
Get-Asset 't3_pt_br.safetensors' "$ptbr/t3_pt_br.safetensors" '074aaf65255eb9cb960288f7cc72e09d3b5008f6e0b14868c0d4e5b0bd7cbb6c'
Get-Asset 's3gen_v3.pt' "$ptbr/s3gen_v3.pt" 'f7abce4b196dae2d08d9296cbebc6521b046079577643b42a19a03499d08721e'
Get-Asset 'grapheme_mtl_merged_expanded_v1.json' "$ptbr/grapheme_mtl_merged_expanded_v1.json" '69632f47220a788a52ce2661d096453c5655e9bf25289d89a8d832c46ee07dbf'
Get-Asset 've.pt' "$base/ve.pt" '4b16d836bc598509860f6fa068165a8bb5e9ac84f05582dfcf278a5a372879f1'
Get-Asset 'pt_br_f2.wav' $prompt 'b74124fa87356241316d2d55b8f9dfea1da57f08325f63e9198e33f755659482'
& $python -c 'import torch; assert torch.cuda.is_available(); print(torch.cuda.get_device_name(0))'
Assert-Succeeded
Write-Host 'TTS environment ready.'
