# project-stack: Houdini

> Fatos do projeto lidos por todas as fases do SDD. Ao copiar o kit para outro
> projeto, reescreva este arquivo com as mesmas seções.

## Repos

| Repo | O que é |
|------|---------|
| este (`houdini`) | Um repo só, com duas partes: `app/` e `plugin/` |

## Camadas

| Camada | Pasta | Linguagem |
|--------|-------|-----------|
| Processo principal do Electron | `app/src/main` | TypeScript (Node) |
| Preload | `app/src/preload` | TypeScript |
| Telas | `app/src/renderer` | React + TypeScript |
| Serviço de terminais (processo à parte) | `app/src/servico` | TypeScript (Node) |
| Código compartilhado | `app/src/shared` | TypeScript |
| Scripts de build, release e aceite | `app/scripts` | Node (`.mjs`) |
| Plugin do Orca e skill `orq` | `plugin/` | TypeScript, Node (`.mjs`) |

Não há banco de dados: o registro das tasks são arquivos em `.claude/orq/` de
cada projeto. "Schema impact" de uma feature é mudança no formato desses
arquivos (`plugin/skill/orq/scripts/registro.mjs`).

## Verificação

| Gate | Comando | Onde |
|------|---------|------|
| Typecheck + testes do app | `npm run check` | `app/` |
| Só o typecheck do app | `npm run typecheck` (o `tsconfig.json` da raiz do app tem `"files": []`; o script roda `tsconfig.node.json` e `tsconfig.web.json`) | `app/` |
| Testes unitários | `npx vitest run {arquivo}` | `app/` |
| Teste de aceite contra o Orca e o Claude Code reais (alguns gastam cota; veja o cabeçalho de `scripts/aceite.mjs`) | `npm run aceite` | `app/` |
| E2E (Playwright, janela real) | `npm run e2e` | `app/` |
| Plugin e skill `orq` | `npm run check` | raiz |

`electron-vite build` não é typecheck: compila sem conferir tipos.

## Regras

- Mudança no formato do registro (`.claude/orq/`) precisa ler o formato antigo:
  o app abre projetos com tasks criadas por versões anteriores.
- O processo principal e o serviço de terminais são processos diferentes; o que
  um grava, o outro lê pelo disco ou pelo protocolo, nunca por memória comum.
- Não fazer push nem release sem pedido do dono do projeto.

## Armadilhas medidas

As armadilhas do Orca estão em `kb/orca-plugin/reference/armadilhas-confirmadas.md`.
Acrescente aqui as do app, uma linha cada, com a data em que foi medida.
