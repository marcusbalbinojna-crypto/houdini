# Onde ler a documentação do Orca

> A documentação do Orca é a fonte de verdade da API. Este KB não a copia: aponta o comando que a imprime. Versão lida: Orca 1.4.271, API de plugin 1.10.
> **MCP Validated:** 2026-11-23

Todos os comandos abaixo só leem. No Windows, rode `orca` pelo nome a partir de um terminal comum (dentro do worker de plugin isso não vale: veja `patterns/chamar-cli-no-worker.md`).

## Plugins

| Preciso saber | Comando |
|---------------|---------|
| Visão geral, perfis, laço de trabalho, aprovação, armadilhas | `orca skills get orca-plugin-authoring` |
| Campos de `orca-plugin.json`, `engines.orca`, `Since` de cada campo | `orca skills get orca-plugin-authoring --reference references/manifest.md` |
| Métodos do host, capacidades, hooks, códigos de erro, variáveis `--orca-*` | `... --reference references/host-api.md` |
| Eventos do worker e dos painéis, com payload | `... --reference references/events.md` |
| Painel com worker, storage, status bar, hooks, editor rico | `... --reference references/recipes.md` |
| `dev watch`, `shot`, `open`, `dev emit`, `dev request`, `test`, `check` | `... --reference references/workflow.md` |
| Kit `orca/testing` (`mount`, `mountWorker`, `mockHost`, `mockEditorHost`) | `... --reference references/testing.md` |
| Todos os comandos `orca plugin ...` e códigos de saída | `... --reference references/cli.md` |
| Componentes de painel (não usados pelo quadro, que é editor) | `... --reference references/components.md` |

Lista das referências: `orca skills get orca-plugin-authoring --references`. Se `--reference` for recusado, use `--full`.

## Orquestração

| Preciso saber | Comando |
|---------------|---------|
| Recipe de workers, `send`, `ask`, `reply`, quando o Orca acorda o coordenador | `orca skills get orchestration` |
| Uso e notas de um comando | `orca orchestration <comando> --help` (`approve`, `deny`, `gate-list`, `inbox`, `run-list`) |

## Estado do ambiente

| Preciso saber | Comando |
|---------------|---------|
| O Orca está de pé? | `orca status` |
| Que plugins existem e em que estado? | `orca plugin list` |

Em 23/11/2026 só havia plugins oficiais de dados (`stablyai.orca-*`); o plugin de teste `orq-probe` foi removido ao final do teste.

## Comandos que mudam estado (não rode ao ler)

`plugin dev load`, `plugin install`, `plugin enable`, `orchestration run-create`, `worker-start`, `send`, `approve`, `deny`, `open`. Só com o Marcus ciente.

## Fonte pública

O README do plugin de teste aponta a página de referência: `https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md`. Exemplos de plugins: `examples/plugins/` em `github.com/stablyai/orca`. Esses endereços vêm do próprio Orca; não foram abertos aqui.

## Relacionados

- [index.md](../index.md)
- [reference/armadilhas-confirmadas.md](armadilhas-confirmadas.md)
