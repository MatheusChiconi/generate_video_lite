# Prepares the local Higgs TTS 3 (4B) Q8_0 GGUF environment (run ONCE per machine):
#   * Python 3.12 venv at .trabalho/tts-venv (numpy + soundfile only)
#   * the prebuilt audio.cpp v0.9.7 Windows x64 CUDA 12.4 runtime
#     (audiocpp_cli.exe + the matching cudart DLLs)
#   * the standalone q8_0 GGUF from audio-cpp/audio.cpp-gguf (~5.1 GB)
#   * the pt-BR reference voice and its transcript (default narration voice)
#
# Requirements: uv on PATH, curl.exe, PowerShell 5+, an NVIDIA driver that can
# run CUDA 12.4, and ~10 GB free disk. Downloads ~6.2 GB in total.
#
# VRAM: the q8_0 GGUF is ~5.1 GB and fits an 8 GB RTX 4060 (community-tested on
# Windows 11); 16 GB+ is comfortable. Below 8 GB use `npm run voz:mock` or the
# hosted Boson API. The model keeps the Boson Higgs TTS 3 licence (research /
# non-commercial + Creator Use Grant); audio.cpp itself is Apache-2.0.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$work = Join-Path (Get-Location) '.trabalho/tts'
$bin = Join-Path $work 'audio.cpp'
$weights = Join-Path $work 'modelo'
$downloads = Join-Path $work 'downloads'
$python = '.trabalho/tts-venv/Scripts/python.exe'
$env:UV_CACHE_DIR = Join-Path (Get-Location) '.trabalho/uv-cache'

$audioVersion = '0.9.7'
$release = "https://github.com/0xShug0/audio.cpp/releases/download/v$audioVersion"
$binZipName = "audio-v$audioVersion-bin-windows-x64-cuda12.4.zip"
$cudartZipName = "audio-v$audioVersion-cudart-windows-x64-cuda12.4.zip"
$binZipSha = '441597172ea58ce1ff8d0b78e30e65dbc71897cb8d2abd6df0bc717e64120cce'
$cudartZipSha = '4a4118d416c211671709c2237cd0ea3b8be4783f02ad894dff8571fabf4cc99a'
$ggufName = 'higgs-audio-v3-tts-4b-q8_0.gguf'
$ggufUrl = 'https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/Higgs-Audio-v3-TTS-4B-GGUF/higgs-audio-v3-tts-4b-q8_0.gguf?download=true'
$ggufSha = 'cfa5cc01adcd199dfcf1baf0f610aa474cda83418fd1802aa6defa82d956a0e4'
$ggufSize = 5095359136

function Assert-Succeeded {
    if ($LASTEXITCODE -ne 0) { throw "Setup failed (exit code $LASTEXITCODE)." }
}

function Assert-Size($Path, [long]$Bytes) {
    if (-not (Test-Path -LiteralPath $Path)) { throw "Missing $Path - re-run npm run preparar:tts." }
    $size = (Get-Item -LiteralPath $Path).Length
    if ($size -ne $Bytes) { throw "Invalid size for $Path ($size != $Bytes) - re-run npm run preparar:tts." }
}

function Get-File($Path, $Url, $Sha256) {
    if ((Test-Path -LiteralPath $Path) -and (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -eq $Sha256) { return }
    $partial = "$Path.part"
    curl.exe --fail --silent --show-error --location --retry 3 --retry-delay 2 --continue-at - --output $partial $Url
    if ($LASTEXITCODE -ne 0) { throw "Download failed (exit code $LASTEXITCODE): $Url" }
    if ((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash -ne $Sha256) {
        Remove-Item -LiteralPath $partial -Force -ErrorAction SilentlyContinue
        throw "Invalid SHA256 for $Path."
    }
    Move-Item -LiteralPath $partial -Destination $Path -Force
}

# The v1.2 path installed CUDA PyTorch + transformers (~5 GB). Reclaim it.
if (Test-Path -LiteralPath $python) {
    $hasTorch = & $python -c "import importlib.util; print(bool(importlib.util.find_spec('torch')))" 2>$null
    if ($hasTorch -eq 'True') {
        Write-Host 'Removendo o venv antigo com PyTorch...'
        Remove-Item -Recurse -Force '.trabalho/tts-venv'
    }
}
if (-not (Test-Path -LiteralPath $python)) {
    uv venv --python 3.12 .trabalho/tts-venv
    Assert-Succeeded
}
uv pip install --python $python 'numpy>=1.26,<3' 'soundfile>=0.13.0'
Assert-Succeeded

New-Item -ItemType Directory -Force -Path $bin, $weights, $downloads | Out-Null

# Remove artifacts from the v1.1 Chatterbox and v1.2 transformers paths, but
# keep the reference voice/transcript and a partial GGUF download.
foreach ($legacy in @('fonte', 'codec')) {
    $path = Join-Path $work $legacy
    if (Test-Path -LiteralPath $path) { Remove-Item -Recurse -Force -LiteralPath $path }
}
if (Test-Path -LiteralPath $downloads) {
    Get-ChildItem -LiteralPath $downloads -Force | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}
if (Test-Path -LiteralPath $weights) {
    # Remove only known old model artifacts; keep custom reference WAVs/TXTs,
    # the current GGUF and a resumable .part download.
    foreach ($name in @(
        't3_pt_br.safetensors', 's3gen_v3.pt', 've.pt',
        'grapheme_mtl_merged_expanded_v1.json',
        'model.safetensors', 'model.safetensors.index.json',
        'tokenizer.json', 'tokenizer_config.json', 'config.json',
        'chat_template.jinja', 'README.md', 'LICENSE', '.gitattributes',
        'modeling_higgs_multimodal_qwen3.py',
        'configuration_higgs_multimodal_qwen3.py', '.cache'
    )) {
        $path = Join-Path $weights $name
        if (Test-Path -LiteralPath $path) { Remove-Item -Recurse -Force -LiteralPath $path }
    }
}

# audio.cpp v0.9.7: the binary plus the matching CUDA 12.4 runtime. The runtime
# is installed once; re-running the setup skips the 1.1 GB download when the
# pinned version is already extracted and the marker matches.
$runtimeMarker = Join-Path $bin 'version.txt'
$runtimeId = "audio.cpp-$audioVersion-cuda12.4"
$existingExe = if (Test-Path -LiteralPath $bin) {
    Get-ChildItem -Path $bin -Recurse -Filter 'audiocpp_cli.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
} else { $null }
$runtimeReady = $existingExe -and
    (Test-Path -LiteralPath $runtimeMarker) -and
    ((Get-Content -Raw -LiteralPath $runtimeMarker).Trim() -eq $runtimeId)
if (-not $runtimeReady) {
    if (Test-Path -LiteralPath $bin) { Remove-Item -Recurse -Force -LiteralPath $bin }
    New-Item -ItemType Directory -Force -Path $bin | Out-Null
    Write-Host "Baixando audio.cpp v$audioVersion (bin + cudart, ~1,1 GB)..."
    Get-File (Join-Path $downloads $binZipName) "$release/$binZipName" $binZipSha
    Get-File (Join-Path $downloads $cudartZipName) "$release/$cudartZipName" $cudartZipSha
    Write-Host 'Extraindo audio.cpp e as DLLs CUDA...'
    Expand-Archive -LiteralPath (Join-Path $downloads $binZipName) -DestinationPath $bin -Force
    Expand-Archive -LiteralPath (Join-Path $downloads $cudartZipName) -DestinationPath $bin -Force
    $exe = Get-ChildItem -Path $bin -Recurse -Filter 'audiocpp_cli.exe' | Select-Object -First 1
    if (-not $exe) { throw "audiocpp_cli.exe not found in the audio.cpp release archive." }
    Get-ChildItem -Path $bin -Recurse -Filter '*.dll' | ForEach-Object {
        $target = Join-Path $exe.DirectoryName $_.Name
        if ($_.FullName -ne $target) { Copy-Item -LiteralPath $_.FullName -Destination $target -Force }
    }
    [IO.File]::WriteAllText($runtimeMarker, $runtimeId, (New-Object Text.UTF8Encoding($false)))
    Remove-Item -LiteralPath (Join-Path $downloads $binZipName), (Join-Path $downloads $cudartZipName) -Force -ErrorAction SilentlyContinue
} else {
    Write-Host "audio.cpp v$audioVersion ja instalado; pulando download do runtime."
}
$exe = Get-ChildItem -Path $bin -Recurse -Filter 'audiocpp_cli.exe' | Select-Object -First 1
if (-not $exe) { throw "audiocpp_cli.exe not found - delete .trabalho/tts/audio.cpp and re-run npm run preparar:tts." }
[IO.File]::WriteAllText((Join-Path $bin 'cli-path.txt'), $exe.FullName, (New-Object Text.UTF8Encoding($false)))

# Standalone GGUF (tokenizer + 24 kHz codec are embedded).
Write-Host 'Baixando o GGUF q8_0 do Higgs (~5,1 GB)...'
Get-File (Join-Path $weights $ggufName) $ggufUrl $ggufSha
Assert-Size (Join-Path $weights $ggufName) $ggufSize

# Default Brazilian female reference voice from the public Chatterbox demo.
Write-Host 'Baixando a voz de referencia pt-BR...'
$prompt = 'https://storage.googleapis.com/chatterbox-demo-samples/mtl-v3-single-language-prompts/pt-br/pt_br_f2.wav'
Get-File (Join-Path $weights 'pt_br_f2.wav') $prompt 'b74124fa87356241316d2d55b8f9dfea1da57f08325f63e9198e33f755659482'

# The transcript materially improves Higgs voice cloning. Keep it next to the
# WAV; `voice.py` reads `<reference>.txt` automatically.
$referenceText = 'Oi, tudo bem? Hoje o tempo est\u00e1 \u00f3timo pra ir \u00e0 praia de Copacabana.'
& $python -c "from pathlib import Path; Path(r'$weights/pt_br_f2.txt').write_text('''$referenceText''', encoding='utf-8')"
Assert-Succeeded

Remove-Item -Recurse -Force $downloads -ErrorAction SilentlyContinue

& $exe.FullName --version
Assert-Succeeded
& $exe.FullName --list-devices
if ($LASTEXITCODE -ne 0) {
    Write-Warning 'audio.cpp did not list CUDA devices; check the NVIDIA driver and the CUDA 12.4 runtime.'
}
Write-Host 'Higgs TTS 3 q8_0 GGUF + audio.cpp ready.'
