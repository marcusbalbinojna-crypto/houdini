# Plugin do Orca: Base de Conhecimento

> **Propósito**: o que a documentação do Orca diz sobre plugins (com o comando que a imprime) e o que só se descobriu testando, para quem escreve ou mantém o plugin do orquestrador.
> **MCP Validated:** 2026-11-23
> **Fontes**: documentação do Orca 1.4.271 (API de plugin 1.10) lida por `orca skills get`; testes de 23/11/2026 (BRAINSTORM e DESIGN do ORQUESTRADOR); código do plugin de teste `orq-probe`. Nenhum servidor MCP foi consultado.

## Como ler as marcas

| Marca | Significa |
|-------|-----------|
| **Testado 23/11/2026** | Rodou no Orca 1.4.271 durante o brainstorm ou o design e o resultado está registrado |
| **Só documentado** | Está na documentação do Orca, ninguém testou aqui |
| **Doc. e teste divergem** | A documentação diz uma coisa e o teste mostrou outra; vale o teste |

O valor deste KB está no que foi testado. Para o resto, leia a documentação original (veja `reference/documentacao-do-orca.md`).

## Navegação

### Conceitos (< 150 linhas cada)

| Arquivo | Propósito |
|---------|-----------|
| [concepts/perfis-e-aprovacao.md](concepts/perfis-e-aprovacao.md) | Perfis de execução, capacidades e o que o usuário aprova |
| [concepts/worker.md](concepts/worker.md) | Processo Node do plugin: ambiente, ciclo de vida, o que o mantém vivo |
| [concepts/aba-de-editor.md](concepts/aba-de-editor.md) | Editor próprio: sem caminho de arquivo, edição não salva, conversa com o worker |
| [concepts/eventos-e-hooks.md](concepts/eventos-e-hooks.md) | O que cada evento e hook entrega, e o custo do hook "before" |
| [concepts/cli-de-orquestracao.md](concepts/cli-de-orquestracao.md) | O CLI de orquestração visto de dentro do worker |

### Padrões (< 200 linhas cada)

| Arquivo | Propósito |
|---------|-----------|
| [patterns/chamar-cli-no-worker.md](patterns/chamar-cli-no-worker.md) | Rodar `orca.exe` de dentro do worker sem cair nas armadilhas |
| [patterns/iniciar-agente-e-digitar-pedido.md](patterns/iniciar-agente-e-digitar-pedido.md) | Abrir a sessão e só depois digitar o pedido |
| [patterns/ultima-ferramenta-sem-atraso.md](patterns/ultima-ferramenta-sem-atraso.md) | Saber o que cada agente usou por último sem deixar ninguém lento |
| [patterns/aba-carrega-dados-antes-do-documento.md](patterns/aba-carrega-dados-antes-do-documento.md) | Ordem de carga da aba para a captura e o quadro funcionarem |
| [patterns/ciclo-de-desenvolvimento.md](patterns/ciclo-de-desenvolvimento.md) | `validate`, `dev load` com aprovação, `dev request`, `shot --editor`, `dev unload` |

### Referência

| Arquivo | Propósito |
|---------|-----------|
| [reference/armadilhas-confirmadas.md](reference/armadilhas-confirmadas.md) | Lista de armadilhas, com data e versão |
| [reference/nao-testado.md](reference/nao-testado.md) | O que ninguém testou ainda |
| [reference/documentacao-do-orca.md](reference/documentacao-do-orca.md) | Qual comando imprime qual documento |
| [reference/terminal-proprio.md](reference/terminal-proprio.md) | Claude Code no node-pty do app: ambiente, ganchos por --settings, canal local, espelho da tela |
| [reference/cli-pelo-app.md](reference/cli-pelo-app.md) | O CLI visto de um app de fora: formas das respostas, ligações sessão/terminal/worker, pedidos, custo |

---

## Leitura rápida

- [quick-reference.md](quick-reference.md): tabela "preciso de X, use Y", com capacidade e situação.

## Conceitos-chave

| Conceito | Em uma frase |
|----------|--------------|
| **Worker** | Único ponto que fala com o Orca; ambiente quase vazio; o item de barra de status o mantém vivo (só documentado) |
| **Aba de editor** | Só desenha e pede; não recebe caminho de arquivo; o que altera só marca "não salvo" |
| **Hook "after"** | Observa sem atrasar; o "before" faz o Claude Code esperar o plugin |
| **CLI de dentro do worker** | Caminho completo do `orca.exe`, `APPDATA` explícito e `--run` em toda leitura |

## Trilha de leitura

| Nível | Arquivos |
|-------|----------|
| **Começar** | `quick-reference.md`, `reference/armadilhas-confirmadas.md` |
| **Escrever o worker** | `concepts/worker.md`, `patterns/iniciar-agente-e-digitar-pedido.md`, `patterns/chamar-cli-no-worker.md` |
| **Escrever a aba** | `concepts/aba-de-editor.md`, `patterns/aba-carrega-dados-antes-do-documento.md` |
| **Antes de entregar** | `patterns/ciclo-de-desenvolvimento.md`, `reference/nao-testado.md` |

## Uso por agente

| Agente | Arquivos principais | Caso de uso |
|--------|---------------------|-------------|
| (geral, Build) | `quick-reference.md`, `concepts/worker.md`, `patterns/*` | Escrever `plugin/src/*` |
| Antigravity (UI) | `concepts/aba-de-editor.md`, `patterns/aba-carrega-dados-antes-do-documento.md` | Escrever `plugin/editor/*` |
| @code-reviewer | `reference/armadilhas-confirmadas.md` | Revisar o worker antes de pedir aprovação |
