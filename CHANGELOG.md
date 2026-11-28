# Changelog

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
