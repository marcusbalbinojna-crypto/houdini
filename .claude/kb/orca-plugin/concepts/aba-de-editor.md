# A aba de editor próprio

> **Propósito**: como o quadro vira uma aba cheia, o que a aba pode e não pode fazer e como fala com o worker.
> **Confiança**: 0.90
> **MCP Validated:** 2026-11-23
> **Fontes**: BRAINSTORM §5; DESIGN (Decisão 2, Padrão 4); `orq-probe/editor/main.ts`, `sync.ts`; `references/manifest.md`, `recipes.md`, `workflow.md`, `host-api.md`.

## Visão geral

Só um editor próprio (`contributes.customEditors`) abre em aba cheia; painéis ficam na barra lateral e não comportam cinco colunas (DESIGN, Decisão 2). O quadro é o editor de `quadro.orqboard`. O arquivo guarda só a identidade do projeto; todo o resto vem do worker.

## Manifesto

```json
"customEditors": [{
  "id": "orq-board", "title": "Quadro",
  "extensions": [".orqboard"],
  "entry": "editor/main.ts",
  "frame": "isolated"
}]
```

Exige perfil `sandboxed-ui` ou mais. `frame: "isolated"` roda só no app desktop; no navegador o arquivo abre em Source (documentado; `engines.orca >=1.4.248`). Quadro de cinco colunas em 1500 px, com cartões e campo de resposta, no tema do Orca: testado 23/11/2026.

## O que a aba recebe e pode fazer

| Fato | Situação |
|------|----------|
| Recebe o documento aberto e devolve edições; **nunca recebe caminho nem sistema de arquivos** | Só documentado (`manifest.md`, `entry`) |
| O que a aba altera no documento só deixa a aba "não salva" até um Ctrl+S | Testado 23/11/2026 |
| Por isso toda ação do usuário vai da aba ao worker, que grava e despacha | Decisão do DESIGN, a partir do teste |
| Aba pede dados ao worker com `orca.plugin.request` e recebe | Testado 23/11/2026 |
| Aba tem global `orca` (não há import); `orca.document.session()` sincroniza o texto | Testado (código do plugin de teste) |
| Estilo por variáveis `--orca-*` (`--orca-background`, `--orca-card`, `--orca-border`...); redesenhar em `orca.on('theme')` | Testado (as variáveis); `theme` só documentado |
| Orca não guarda histórico de desfazer; Ctrl+Z chega ao frame | Só documentado |
| Sem rede, sem `eval`, bibliotecas só copiadas para dentro do plugin | Só documentado |

Como a aba não sabe o caminho, o `.orqboard` guarda `projectId`, nome e caminho (DESIGN, Decisão 2). Se o projeto mudar de pasta, o worker o procura pelo `projectId`.

## Captura e carga

A captura (`plugin shot --editor`) dispara quando o editor **pede o documento** (`orca.document.get` ou `onDidChange`); sem pedido em 5 s ela falha, mas o PNG sai assim mesmo. Carregue os dados antes de pedir o documento: [aba-carrega-dados-antes-do-documento](../patterns/aba-carrega-dados-antes-do-documento.md). Testado 23/11/2026 e confirmado no `workflow.md`.

## Mesclar escrita de fora

`document.session({ merge })` junta o que o agente grava no disco com o que a aba tem. O plugin de teste usou um `mergeText` simples. Se a aba nunca edita, o conflito não existe (DESIGN, Decisão 2); `merge` por id, nunca por posição, vale só se algum dia houver edição.

## Erros comuns

### Errado

```ts
// Guardar tasks dentro do .orqboard e editar pela aba
doc.change(JSON.stringify(tasks))   // fica "não salvo"; exige Ctrl+S e conflita com o orquestrador
```

### Certo

```ts
await orca.plugin.request('decisao.responder', { task, id, resposta })  // o worker grava e avisa
```

## Testar a aba

`mockEditorHost({ text })` de `orca/testing` testa a sincronização em Node (`replace`, `conflictNext`, `flush`, `edits`). `orca plugin check` lê o editor sem rodá-lo e falha em erro de sintaxe, arquivo faltando ou import recusado (documentado).

## Relacionados

- [worker](worker.md)
- [aba-carrega-dados-antes-do-documento](../patterns/aba-carrega-dados-antes-do-documento.md)
- [ciclo-de-desenvolvimento](../patterns/ciclo-de-desenvolvimento.md)
