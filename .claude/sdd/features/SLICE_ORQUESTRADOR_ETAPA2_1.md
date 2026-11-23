# SLICE: ORQUESTRADOR_ETAPA2 1 - Anexos e área de transferência no terminal

> Colar e arrastar arquivos e imagens para o terminal do app, e copiar dele, funcionam como num terminal do Windows.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [ORQUESTRADOR_ETAPA2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md) |
| **Fatia** | 1 |
| **Data** | 2026-11-23 |
| **Repo / Camada** | orquestrador / `app/src/renderer` (terminal) e `app/src/main` (IPC de anexos) |
| **Status** | Entregue (falta o Marcus conferir no app) |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo.

---

## Objetivo

O Marcus cola um print, cola arquivos copiados no Explorer ou arrasta arquivos para o terminal de uma sessão do app, e o agente recebe aquilo como anexo. Ele também copia texto do terminal para fora sem esforço.

## O que existe hoje (lido no código em 23/11/2026)

`app/src/renderer/src/telas/TerminalDaSessao.tsx`:
- **Colar imagem:** o `paste` é interceptado; a imagem vira arquivo em `PASTA_DE_ANEXOS` (`gravarImagem`, `main/orca/envio.ts`) e o **caminho é digitado** no terminal. O agente recebe texto, não um anexo.
- **Colar arquivo do Explorer:** não tratado. O item da área de transferência é `kind: 'file'` sem tipo de imagem e é ignorado; o xterm não cola nada.
- **Arrastar:** existe (`soltarArquivos`, com `webUtils.getPathForFile`) e digita os caminhos. O Marcus diz que não funciona: falta reproduzir.
- **Copiar:** só Ctrl+C com seleção. Não há copiar ao selecionar, Ctrl+Shift+C/V, nem botão direito (a janela não tem menu e o app não tem menu de contexto).

## Hipóteses a confirmar na reprodução

| Falha | Hipótese principal |
|---|---|
| Colar imagem | O Claude Code no Windows anexa imagem quando ele mesmo lê a área de transferência (Alt+V); um caminho digitado chega como texto e não vira `[Image #1]`. Correção provável: com imagem na área de transferência, mandar ao terminal a tecla de colar imagem do agente da sessão (Alt+V no Claude, Ctrl+V no Codex), e manter o caminho digitado só como alternativa |
| Colar arquivo do Explorer | Ler os caminhos dos arquivos copiados (formato de lista de arquivos do Windows, pelo processo principal) e digitá-los |
| Arrastar | O xterm ou o canvas pode estar consumindo o `dragover`/`drop` antes do contêiner; reproduzir com arquivo de verdade |
| Copiar | Falta o jeito do Windows Terminal/Orca: botão direito copia a seleção (ou cola, sem seleção) e Ctrl+Shift+C/V |

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | Sessão Claude no terminal do app, print na área de transferência (Win+Shift+S) | Ctrl+V no terminal | O campo do Claude mostra `[Image #1]` e, ao enviar "descreva a imagem", o agente descreve o print |
| AT-2 | Dois arquivos (um com espaço no nome) copiados no Explorer | Ctrl+V no terminal | Os dois caminhos completos aparecem no campo, o com espaço entre aspas |
| AT-3 | Um PDF e uma imagem selecionados no Explorer | Arrastar para o terminal | O caminho do PDF aparece no campo e a imagem vira anexo do agente (`[Image #N]` no Claude) |
| AT-4 | Texto selecionado no terminal | Ctrl+C, Ctrl+Shift+C ou botão direito | O texto vai para a área de transferência e cola certo no Bloco de Notas; Ctrl+C sem seleção continua interrompendo o agente |
| AT-5 | Texto comum na área de transferência | Ctrl+V, Ctrl+Shift+V ou botão direito sem seleção | O texto entra no campo uma vez só (sem colar duas vezes) |
| AT-6 | Terminal de outra sessão aberto em somente leitura | Qualquer um dos acima | Nada é escrito no terminal |

---

## Manifesto

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `app/src/renderer/src/telas/TerminalDaSessao.tsx` | Modify | Colar imagem pela tecla do agente, colar arquivos, arrastar, copiar e colar pelo botão direito e Ctrl+Shift | worker corretor | - |
| 2 | `app/src/main/ipc.ts` | Modify | Ler da área de transferência a lista de arquivos copiados no Explorer | worker corretor | - |
| 3 | `app/src/preload/index.ts` e `ponte.d.ts` | Modify | Expor a leitura dos arquivos copiados | worker corretor | 2 |
| 4 | teste do item 2 (`app/src/main/*.test.ts`) | Create | Parser da lista de arquivos copiados | worker corretor | 2 |

**Total:** 5 arquivos

## Decisões

Nenhuma prevista. Se a reprodução mostrar que o colar imagem exige mudar como as sessões são abertas (por exemplo, opções do Claude Code), isso sobe ao Marcus antes do build.

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | `app/src/renderer/src/telas/TerminalDaSessao.tsx` | worker corretor (T-d01e0a8e) | nenhum |
| 2 | `app/src/main/ipc.ts` | worker corretor | Não lê a lista de arquivos no main: o evento paste já traz os arquivos do Explorer com caminho. Ganhou `area.copiar` (copiar pelo main) e `area.colar` (colar do sistema) |
| 3 | `app/src/preload/index.ts`, `app/src/shared/protocolo.ts` | worker corretor | O tipo da ponte mora em `protocolo.ts`, não em `ponte.d.ts` |
| 4 | `app/src/shared/areaDeTransferencia.ts` + `app/src/main/areaDeTransferencia.test.ts` | worker corretor | Lógica pura (caminhos, tecla de colar imagem, OSC 52) em `shared`, para o vitest |

Causas encontradas na reprodução (segunda instância do app, dirigida por CDP):
- **Colar imagem:** o caminho digitado chegava como texto. Com Alt+V (`ESC v`) o próprio Claude lê a área de transferência e mostra `[Image #1]`. Codex: Ctrl+V.
- **Ctrl+C duas vezes:** o Claude Code liga o mouse do terminal; o arrasto seleciona dentro dele e, ao soltar, ele copia por OSC 52, que o xterm ignorava. O segundo Ctrl+C era o Claude copiando. Agora o app atende o OSC 52 (só escrita; consulta `?` é recusada; limite de 1 MB).
- **Arrastar:** não reproduziu falha de entrega dos caminhos; a falha provável era o caminho digitado não virar anexo. Agora entra como colagem (bracketed paste).

## Verificação

```text
npm --prefix app run check (reexecução do orquestrador, commit 7806801)
typecheck node + web: ok
Test Files  21 passed (21)
     Tests  171 passed (171)
```

| Check | Resultado |
|-------|-----------|
| Typecheck | ✅ |
| Testes | ✅ 171/171 (9 novos) |
| AT-1 a AT-6 | ✅ pelo worker na segunda instância (AT-1: o agente descreveu o print). Falta o Marcus conferir no app dele. Ctrl+V do Codex só em teste unitário |

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | feito (D-004) | merge `871093b` em `feat/orquestrador-app`; check com typecheck ok e 178/178 testes. Vale depois de reiniciar o app |

## Sobrou para depois

- Anexos no campo de mensagem (Compositor) já funcionam e não mudam aqui.
- OSC 52 deixa qualquer programa que escreve no terminal gravar na área de transferência (só escrever, nunca ler), como no Windows Terminal.
