# houdini-computer (cópia do app)

Servidor MCP de computer use dos agentes do Houdini. Nasceu do protótipo em `prototipos/houdini-computer/` (que fica
como está, para a bateria ao vivo) e aqui ganha as travas da feature `COMPUTER_USE_NO_APP`
(`.claude/sdd/features/DESIGN_COMPUTER_USE_NO_APP.md`).

| Arquivo | O que é |
|---|---|
| `servidor.mjs` | O servidor MCP (JSON-RPC 2.0 por linha, Node puro). Confere cada chamada antes de mandar ao runtime |
| `travas.mjs` | Regras puras: lista negada, pastas do `launch_app`, protegidos, caminhos protegidos, teclas, `chaveDoApp`, `cortarArgs`, instrução por papel |
| `canalDoApp.mjs` | Cliente do pipe do app (`ORQ_APP_CANAL`): `pedir` (tipo `worker`, `comando: "computer"`) e `linha` (tipo `gancho`, `HoudiniComputer`) |
| `runtime.ps1` | O motor do Orca (UI Automation + Win32), sem mudança em relação ao protótipo |
| `tela.ps1` | Captura, mouse e teclado por coordenada, e as conferências: `sessao`, `resolver`, `processoDoApp`, `alvoNoPonto`, `focoEhSenha`, `areaDeTransferencia`, `esperado` |
| `runtime-falso.mjs` | Imita o `runtime.ps1 -Serve` e o `tela.ps1 -Serve` nos testes; não toca no Windows. Fica fora do instalador |
| `*.test.mjs` | Testes com `node --test` (rodam no `npm test` do app). Ficam fora do instalador |

## Como roda

O app nunca aponta o `claude` para esta pasta. A cada sessão com computer use, `src/main/computer/pasta.ts` confere esta
fonte contra o hash do build (`__COMPUTER_HASHES__`), copia os cinco arquivos para
`%LOCALAPPDATA%\Houdini\servico\<chave>\computer\<hash12>\` e grava o `computer\mcp-<hash>.json` na pasta de dados, que
vai na linha do `claude` como `--mcp-config=<arquivo>`. As variáveis que o servidor lê:

| Variável | De onde vem |
|---|---|
| `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL`, `ORQ_APP_FICHA` | O canal da sessão; sem elas, toda ação com alvo é recusada (C4) |
| `ORQ_APP_PAPEL` | Escolhe a instrução do `initialize` (Decisão 149) |
| `HOUDINI_COMPUTER_DADOS` | `<userData>\computer`: `estado.json` (lido pela catraca) e `acoes\<terminal>.jsonl` (escrito aqui) |
| `HOUDINI_COMPUTER_APP_EXE` | O executável do Houdini, que entra nos protegidos |
| `ORQ_APP_PROTEGIDOS` | Os caminhos protegidos, separados por `;` (os mesmos do gancho) |
| `HOUDINI_COMPUTER_RUNTIME_CMD`, `HOUDINI_COMPUTER_TELA_CMD` | Só nos testes: trocam o PowerShell pelo runtime falso |

`HOUDINI_COMPUTER_MOUSE`, `HOUDINI_COMPUTER_SYSTEM_SHORTCUTS` e `HOUDINI_COMPUTER_PROTEGIDOS` do protótipo não existem
aqui: o grupo real vale com o MCP ligado, os atalhos de sistema vêm do `estado.json` e os protegidos são fixos.

## O que cada chamada confere, nesta ordem

1. Argumentos.
2. A cópia (`runtime.ps1` e `tela.ps1` com o mesmo SHA-256 da subida), o canal e o `estado.json` pela catraca: o que
   aperta vale na hora; o que afrouxa só vale com o app devolvendo o mesmo hash (`pedido: "estado"`).
3. Tela bloqueada (só o grupo real).
4. Atalhos de sistema (R4).
5. O processo alvo, pelo `tela.ps1`, e os protegidos (R8).
6. Lista negada e pastas do `launch_app` (R2); 6b, caminho protegido no texto, na área de transferência, no título ou
   na árvore (R8).
7. Aprovado: nesta entrega, só os apps em "Sempre permitir" (R1).
8. Campo de senha (R3).
9. (A vez do mouse vem na U2.)
10. O runtime ou o `tela.ps1`, com o processo conferido (`pid:N`) e o `esperado`.
11. Uma linha no JSONL e no canal, também em cada recusa (C8, R7).

## Recusas que vêm do runtime (R9)

Gerenciadores de senha e apps rodando como administrador são recusados pelo próprio `runtime.ps1`
(`appBlocked("<processo>")`), sem mudança em relação ao Orca. O servidor repassa a mensagem ao agente e grava a linha
como `erro`.

## Testes

```text
node --test app/scripts/houdini-computer/
```

Rodam com o runtime falso e um canal falso por pipe; nada toca no desktop.

## Origem e licença do runtime

O `runtime.ps1` é o do protótipo: `native/computer-use-windows/runtime.ps1` de <https://github.com/stablyai/orca>,
commit `2ff1e9c70641d4929bcdc72a0ae8c77984618043`, com o bloco `noObserve` (procure "houdini-computer: noObserve").
Licença MIT, `Copyright (c) 2026 Lovecast Inc.`; o aviso está em `THIRD_PARTY_NOTICES.md`, na raiz.
