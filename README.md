# video-tutorial

Skill para produzir vídeos tutoriais/promocionais narrados, legendados e com
capítulos a partir de uma aplicação real. O app ocupa a tela inteira, um cursor
animado clica exatamente quando o narrador fala, o zoom acompanha a ação e o
MP4 final sai com SRT e índice de capítulos.

* **Desktop:** 1920×1080, cursor de mouse.
* **Mobile:** 1080×1920, ponteiro de dedo com ripple — web (Playwright phone
  profile), Android nativo (adb + uiautomator) e iOS (Mac + Appium).
* **Narração:** Chatterbox Multilingual V3 pt-BR local, em CUDA.
* **Render:** Remotion + FFmpeg, com validação de codec, resolução, fps,
  duração, capítulos, decode completo e loudness.

## Começo rápido

```powershell
# em um projeto novo:
# copie reference/ e tests/ para a raiz do projeto
npm install
npm run doctor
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
real, driver NVIDIA com CUDA 12.8. O setup do TTS baixa ~10 GB na primeira vez;
`npm run voz:mock` permite testar sem GPU.

`npm run doctor` verifica a máquina; `npm run status` mostra o que ocupa espaço
e `npm run limpar` remove artefatos de trabalho (TTS/deps/output são opt-in).

## Dados fictícios

O demo e todos os exemplos usam dados fictícios. Nunca aponte a captura para
produção, credenciais ou backups.

## Versão

* `v1.1` — otimização para modelos menores: compilador de roteiro, `doctor`,
  `proximo`, `pipeline`, `check-sync`, `quadros`, self-test isolado, tema e
  safe area de legenda. Veja `CHANGELOG.md`.
* `v1.0` — baseline original (tag `v1.0`).
