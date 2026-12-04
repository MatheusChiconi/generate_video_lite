# Changelog

## v1.3 — 2026-12-03

Narração agora usa o **GGUF q8_0 do Higgs Audio v3 TTS 4B** rodando no
**audio.cpp** (C++/ggml), em vez do caminho Python/transformers da v1.2.

### Voz

* Modelo: `audio-cpp/audio.cpp-gguf` →
  `Higgs-Audio-v3-TTS-4B-GGUF/higgs-audio-v3-tts-4b-q8_0.gguf`
  (5,10 GB, standalone: tokenizer e codec 24 kHz embutidos).
* Runtime: **audio.cpp v0.9.7** pré-compilado para Windows x64 CUDA 12.4
  (`audiocpp_cli.exe` + `cudart` DLLs). Sem PyTorch, transformers,
  bitsandbytes, safetensors ou SGLang.
* VRAM: o q8_0 (~5,1 GB) cabe em uma **RTX 4060 de 8 GB** (testado pela
  comunidade no Windows 11); 16 GB+ é confortável.
* `voice.py` chama `audiocpp_cli --task tts --family higgs_audio_tts …` por
  linha, com `--voice-ref pt_br_f2.wav`, `--reference-text`, seed determinística,
  `--temperature .8`, `--top-k 30`, `--top-p .8` e `--max-tokens 2048`.
* O WAV de 24 kHz é cortado, ajustado com `atempo` (≤1.20×) e reamostrado para
  48 kHz no `assemble`; o contrato do render/validadores não mudou.
* `setup-tts.ps1` baixa ~6,2 GB (GGUF + dois zips do audio.cpp), confere SHA256,
  extrai as DLLs ao lado do executável, grava `cli-path.txt` e remove os
  artefatos antigos do Chatterbox/transformers. O venv agora só tem
  `numpy`/`soundfile`.
* O setup é idempotente: um marcador `.trabalho/tts/audio.cpp/version.txt`
  evita baixar o runtime de novo, e o GGUF/referência são conferidos por
  SHA256. `npm run voz` não baixa nada; só `npm run limpar -- --tts` força uma
  reinstalação.
* `doctor --tts` executa `audiocpp_cli --version` e `--list-devices`; `status`
  reporta runtime e GGUF separados.
* `--backend cuda` é o padrão; `--backend cpu` existe como fallback lento.
  `--cli`/`--model` permitem apontar para outra instalação do audio.cpp/GGUF.

### Licenças

* O **audio.cpp** é Apache-2.0. Os pesos do Higgs mantêm a licença
  research/non-commercial + **Creator Use Grant** (atribuição obrigatória em
  vídeos monetizados). `render.ts` continua gerando `output/creditos.txt`.
* Clonagem de voz exige consentimento; não use o modelo embutido em produto/SaaS
  ou revenda sem licença comercial.

### Mudanças que exigem atenção

* Projetos antigos precisam rodar `npm run preparar:tts` de novo; o setup remove
  o venv com PyTorch e os pesos do caminho transformers para liberar espaço.
* O tom/voz muda em relação ao Chatterbox e ao caminho transformers: rode
  `npm run voz`, depois `npm run checar:sync` e um preview antes do render final.
* GPUs com menos de 8 GB podem usar `voz:mock` ou a API hospedada da Boson.

## v1.2 — 2026-12-03

Narração trocada de Chatterbox para **Higgs TTS 3 (4B)**. O pipeline, o formato
do roteiro e a entrega (MP4 + SRT + capítulos) não mudaram.

### Voz

* `voice.py` usa o checkpoint oficial `bosonai/higgs-tts-3-4b` através do
  pacote `multimodalart/higgs-audio-v3-tts-4b-transformers` (transformers puro,
  sem SGLang/Docker/Linux) e o codec nativo `bosonai/higgs-audio-v2-tokenizer`
  (24 kHz).
* Precisão automática: bf16 em GPUs com 16 GB+ de VRAM e NF4 4-bit via
  bitsandbytes em 8–15 GB (roda em uma RTX 4060, mais lento). `--precision`
  permite forçar `bf16`, `fp16`, `4bit` ou `8bit`.
* Voz padrão pt-BR continua sendo `pt_br_f2.wav`; o setup grava
  `pt_br_f2.txt` com a transcrição, que melhora a clonagem. `--reference` e
  `--reference-text` permitem trocar a voz.
* Amostragem padrão: `temperature .8`, `top_p .95`, `top_k 50`,
  `max_new_tokens 1024` (25 tokens ≈ 1 s), sementes determinísticas por linha.
* O áudio de 24 kHz é cortado, ajustado com `atempo` (≤1.20×) e reamostrado
  para 48 kHz no `assemble`, mantendo o contrato do render e dos validadores.
* `setup-tts.ps1` baixa ~10,2 GB (modelo + codec), instala CUDA Torch 2.8,
  transformers 5.5.4, bitsandbytes e safetensors 0.8, e confere
  tamanhos/revisões fixadas.
* No Windows, `voice.py` força `backend="pread"` no `safe_open` do safetensors
  antes de importar transformers. Isso contorna o `access violation` que o mmap
  de arquivos multi-GB causa no PyTorch ao carregar o checkpoint.
* `doctor --tts` agora testa CUDA, transformers, bitsandbytes e mostra a
  precisão que será usada; `status` reporta modelo e codec separados.

### Licença

* Documentada a licença research/non-commercial do Higgs TTS 3 e o **Creator
  Use Grant**: vídeos/podcasts monetizados são permitidos **com atribuição**
  (`Este áudio foi criado com o Higgs Audio da Boson AI — https://www.boson.ai/higgs-audio`).
  Embutir o modelo em produto/SaaS e revender exige licença comercial; clonagem
  de voz exige consentimento.
* `render.ts` grava `output/creditos.txt` (e `creditos-mobile.txt`) com a linha
  de atribuição quando a narração é Higgs; inclua-a na descrição do vídeo.

### Mudanças que exigem atenção

* Projetos antigos precisam rodar `npm run preparar:tts` de novo (o venv do
  Chatterbox não serve). O diretório `.trabalho/tts` é substituído.
* O tom/voz muda em relação ao Chatterbox: rode `npm run voz`, depois
  `npm run checar:sync` e um preview antes do render final.
* GPUs com menos de 8 GB não rodam o modelo local; use `voz:mock` ou a API
  hospedada da Boson.

## v1.1 — 2026-11-28

Otimização para modelos menores: menos decisões, mais automação de tempo,
layout e validação. O formato de entrega (MP4 + SRT + capítulos) não mudou.

### Confiabilidade

* Corrigidos três SHA256 errados no `setup-tts.ps1` (`s3gen_v3.pt`, JSON de
  grafemas, `ve.pt`), verificados contra a API do Hugging Face.
* `voice.py` aceita o layout do HF Space (`<clone>/chatterbox/src`) e o do
  repositório standalone (`<clone>/src`).
* `npm run doctor` verifica Node/FFmpeg/Chrome/Git/uv/GPU/disco/TTS, com
  `--tts` para importar Torch e testar CUDA.
* `npm run testar` agora roda em `.trabalho/selftest/<edition>`; não
  sobrescreve mais capturas, voz ou `output/` reais. `--keep` guarda a cópia.
* Validadores imprimem `PRÓXIMO: …` com o comando de correção.

### Autoria e stage

* `npm run roteiro` (`--mobile`): compila um roteiro simples em tempos,
  cortes, capítulos e efeitos automáticos. `tests/test-roteiro.mjs` cobre o
  compilador.
* Efeitos centralizados em `src/effects.json` + `src/effects.ts`;
  `roteiro.effects` tem prioridade. O mapa dentro de `Video.tsx` foi removido.
* `npm run checar:sync` audita fala → ação e sugere valores de `effects`
  (`--strict` para CI).
* `npm run quadros` (`--mobile`) renderiza dois stills por shot, sem encodar o
  vídeo inteiro.
* `theme` e `label` configuráveis no roteiro (chips, spotlight, sucesso,
  popup). `captions` permite legenda no topo por shot.
* Popup de `<select>` usa até 62% da página no touch (antes 28%, truncava).
* Planos de tela cheia não desenham mais anel de spotlight/zoom.
* Chips do cabeçalho opacos (sem “fantasma” do logo do app).

### Captura

* `reveal` não rola elementos dentro de containers `position: fixed`.
* `select` usa tap no perfil de telefone.
* `--serve DIR` serve um app estático, com `Content-Type` por extensão.
* `check-project` valida a proporção dos PNGs contra o frame.
* `check-voice` detecta take real silencioso; `check-video` valida loudness
  (pulando quando a narração é mock).

### DX

* `npm run proximo` (`--json`, `--mobile`, `--mock`): máquina de estados que
  imprime a única próxima etapa.
* `npm run pipeline` (`--until`, `--mock`, `--serve`, `--app`,
  `--strict-sync`): executa as etapas em ordem e para em erros manuais.
* `npm run status`: tamanhos e o que é seguro apagar.
* `npm run limpar` (`--tts`, `--deps`, `--output`, `--all`, `--dry-run`).
* `SKILL.md` enxuto; detalhes em `reference/AGENT.md`; falhas em
  `reference/PITFALLS.md`.

### Mudanças que exigem atenção (projetos antigos)

* Se você tinha overrides em `EFFECTS` dentro de `src/Video.tsx`, mova-os para
  `src/effects.json` (`overrides`) ou para `roteiro.effects`.
* `check-project` agora falha se o PNG não tiver a proporção do frame;
  re-capture se o viewport mudou.
* `check-video` falha em áudio silencioso/clipando no render final (mock é
  isento).
* `npm run testar` não altera mais o projeto; use `--keep` para inspecionar.

### Limitações conhecidas

* O SRT pode quebrar uma frase no meio quando ela passa de 66 caracteres.
* `referenceSeed` no roteiro não é lido pelo `voice.py`; use `--seed`.
* A legenda no topo é por shot; não há detecção automática de “safe area”.
* O setup do TTS continua baixando ~10 GB e exigindo CUDA para a voz real.

## v1.0 — baseline

Versão original da skill antes desta otimização. Tag `v1.0` no repositório.
Inclui `SKILL.md`, `reference/` e `tests/`, com o demo site fictício e o
pipeline de captura → voz → render → validação.
