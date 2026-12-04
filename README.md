# video-tutorial

Skill para produzir vídeos tutoriais/promocionais narrados, legendados e com
capítulos a partir de uma aplicação real. O app ocupa a tela inteira, um cursor
animado clica exatamente quando o narrador fala, o zoom acompanha a ação e o
MP4 final sai com SRT e índice de capítulos.

* **Desktop:** 1920×1080, cursor de mouse.
* **Mobile:** 1080×1920, ponteiro de dedo com ripple — web (Playwright phone
  profile), Android nativo (adb + uiautomator) e iOS (Mac + Appium).
* **Narração:** Higgs TTS 3 (4B) Q8_0 GGUF local, via **audio.cpp** em CUDA.
  O GGUF tem ~5,1 GB e cabe em 8 GB de VRAM (RTX 4060); 16 GB+ é confortável.
  Sem PyTorch, transformers ou Docker.
* **Render:** Remotion + FFmpeg, com validação de codec, resolução, fps,
  duração, capítulos, decode completo e loudness.

## Começo rápido

```powershell
# em um projeto novo:
# copie reference/ e tests/ para a raiz do projeto
npm install
npm run doctor
npm run preparar:tts   # Higgs q8_0 + audio.cpp: ~6,2 GB, uma vez por máquina
npm run testar          # pipeline completo em modo mock, em cópia isolada
npm run proximo         # diz a próxima etapa; siga até "PRONTO"
```

Para uma aula nova, escreva `src/roteiro-simples.json` e rode
`npm run roteiro` — o compilador calcula tempos, cortes, capítulos e efeitos.
Para controle fino, edite `src/roteiro.json` diretamente. Depois adapte
`demoWorkflow` em `scripts/capture.ts` para o seu app.

O comando `npm run pipeline` executa todas as etapas em sequência
(`--until preview|final|check`, `--mock`, `--serve DIR`, `--app URL`). Se algo
exige edição manual, ele para e mostra o erro.

## Estrutura

| Caminho | Conteúdo |
| --- | --- |
| `SKILL.md` | caminho feliz e regras para o agente |
| `reference/` | projeto-modelo completo (scripts, stage, demo site) |
| `reference/AGENT.md` | referência profunda (schema, captura, voz, stage) |
| `reference/PITFALLS.md` | erros conhecidos e correções |
| `tests/` | validadores, self-test isolado e teste do compilador |
| `CHANGELOG.md` | mudanças por versão |

## Requisitos

Node.js 20.11+, FFmpeg/FFprobe no PATH, Google Chrome, Git, `uv` e, para a voz
real, uma GPU NVIDIA com driver que rode CUDA 12.4. O runtime é o **audio.cpp
v0.9.7** pré-compilado (Windows x64 CUDA 12.4) e o modelo é o **GGUF q8_0 de
5,1 GB**, que cabe em 8 GB de VRAM (testado pela comunidade em uma RTX 4060);
16 GB+ é confortável. Abaixo de 8 GB use `npm run voz:mock` ou a API hospedada
da Boson. Não há PyTorch nem transformers instalados.

O setup do TTS baixa ~6,2 GB na primeira vez (5,1 GB do GGUF + ~1,1 GB do
runtime) e extrai as DLLs CUDA; `npm run voz:mock` permite testar sem GPU e sem
download. **`npm run voz` não baixa nada.** Rodar `npm run preparar:tts` de novo
aproveita o runtime e o GGUF já presentes (o setup tem um marcador de versão);
só `npm run limpar -- --tts` ou apagar `.trabalho/tts` força um novo download.

O driver NVIDIA (aqui 617.14 / CUDA UMD 13.4) é suficiente para a GPU; **não é
preciso instalar o CUDA Toolkit**. O runtime CUDA 12.4 do audio.cpp (~607 MB) é
baixado uma vez e guardado em `.trabalho/tts/audio.cpp`; o binário pré-compilado
usa essas DLLs, não o Toolkit do sistema. Se você já tiver um CUDA 12.x completo,
o caminho suportado continua sendo o runtime vendorizado, para evitar mismatch
de DLLs — e ele não é baixado de novo.

`npm run doctor` verifica a máquina (`-- --tts` executa o `audiocpp_cli` e lista
os dispositivos); `npm run status` mostra o que ocupa espaço e `npm run limpar`
remove artefatos de trabalho (TTS/deps/output são opt-in).

> **Licenças:** o audio.cpp é Apache-2.0; os pesos do Higgs TTS 3 mantêm a
> licença de pesquisa/não comercial, com *Creator Use Grant* que permite vídeos
> e podcasts monetizados **com atribuição**. Inclua
> `Este áudio foi criado com o Higgs Audio da Boson AI — https://www.boson.ai/higgs-audio`
> na descrição ou nos créditos. Embutir o modelo em um produto/SaaS ou revendê-lo
> exige licença comercial; clonagem de voz exige consentimento.

## Dados fictícios

O demo e todos os exemplos usam dados fictícios. Nunca aponte a captura para
produção, credenciais ou backups.

## Versão

* `v1.3` — voz trocada para o **GGUF q8_0 do Higgs TTS 3 (4B)** rodando no
  **audio.cpp** (Windows CUDA 12.4). Modelo de 5,1 GB, cabe em 8 GB de VRAM,
  setup ~6,2 GB e sem PyTorch/transformers. Veja `CHANGELOG.md`.
* `v1.2` — voz trocada para Higgs TTS 3 (4B) em transformers puro, com NF4
  4-bit automático em GPUs de 8–15 GB, codec 24 kHz, referência pt-BR com
  transcrição e nota de licença/atribuição. Veja `CHANGELOG.md`.
* `v1.1` — otimização para modelos menores: compilador de roteiro, `doctor`,
  `proximo`, `pipeline`, `check-sync`, `quadros`, self-test isolado, tema e
  safe area de legenda. Veja `CHANGELOG.md`.
* `v1.0` — baseline original (tag `v1.0`).
