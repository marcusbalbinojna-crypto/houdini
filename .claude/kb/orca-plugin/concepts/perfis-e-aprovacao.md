# Perfis de execução e aprovação

> **Propósito**: dizer qual perfil o plugin precisa, quais capacidades pedir e quando o usuário é chamado a aprovar.
> **Confiança**: 0.90
> **MCP Validated:** 2026-11-23
> **Fontes**: `orca skills get orca-plugin-authoring` e `--reference references/manifest.md`, `host-api.md`; BRAINSTORM §5; DESIGN (Decisão 1, "Capacidades pedidas pelo plugin").

## Visão geral

O perfil (`execution`) é o máximo de autoridade que o plugin declara. Quanto mais alto, mais o usuário precisa aprovar. O plugin do orquestrador é `trusted-worker`, porque precisa de worker, hooks e digitação em terminal (DESIGN, Decisão 1).

## Os quatro perfis (documentado)

| Perfil | Permite | Exemplo |
|--------|---------|---------|
| `data` | Temas, sintaxes, pacotes de idioma | Tema de cores |
| `declarative` | Comandos com `action`, atalhos, itens de barra de status, receitas | Atalho para ação do Orca |
| `sandboxed-ui` | Painéis e editores próprios | Aba `.orqboard` |
| `trusted-worker` | `main` (processo Node), eventos, hooks, comandos sem `action` | Worker do orquestrador |

Use o menor perfil que cobre o pedido. Coisa fora do perfil falha na validação.

## Capacidades usadas pelo plugin

O plugin de teste pediu `storage:own`, `workspace:read`, `agent:read`, `agent:launch`, `terminal:send`, `terminal:read` e todas funcionaram (testado 23/11/2026). O DESIGN acrescenta `workspace:write`.

| Capacidade | Libera | Situação |
|------------|--------|----------|
| `workspace:read` | `workspace.list`, `project.list`, `terminal.list`, eventos de workspace | Testado |
| `workspace:write` | `terminal.focus`, `editor.open`, `workspace.open`, `commands.run` | Só documentado |
| `agent:read` | `agents.list`, evento `agent.status.changed` | Testado (`agents.list`) |
| `agent:launch` | `agent.launch`, `agent.resume` | Testado |
| `terminal:send` | `terminal.sendText`, `terminal.create`, `terminal.close` | Testado |
| `terminal:read` | `terminal.read` | Testado |
| `storage:own` | `storage.*` | Usado no plugin de teste |

Hooks e eventos não são capacidades, mas ficam em `contributes.hooks` e `contributes.events` (no máximo 8 e 5).

## Aprovação (o que o usuário vê)

```text
orca plugin dev load ./plugin --json
  -> sai com código 3 (approval_required); error.data traz a lista de acessos e o fingerprint
orca plugin dev load ./plugin --approve <fingerprint> --json
```

| Fato | Situação |
|------|----------|
| Plugin que roda código falha com `approval_required` (exit 3) até o usuário aprovar | Testado: o plugin de teste foi carregado com aprovação do Marcus e removido ao final |
| Tema, ícone, sintaxe e idioma carregam sem aprovação | Só documentado |
| Acrescentar um **hook** ao plugin de desenvolvimento **não** pediu nova aprovação | Testado |
| Acrescentar **capacidade** ou mudar comando pede nova aprovação | Só documentado (`orca-plugin-authoring`, "Approval") |
| `plugin_system_disabled`: o usuário liga em Configurações, Plugins, "Turn on plugins" | Só documentado |

Consequência: durante o desenvolvimento o Orca não avisa o usuário de que um hook novo passou a observar agentes. Quem escreve o plugin deve avisar.

## Duas aprovações diferentes

| Aprovação | Quem decide | Onde |
|-----------|-------------|------|
| Do plugin (acesso na máquina) | Usuário | `plugin dev load --approve` |
| De permissão de um agente (permitir uma vez) | Usuário, ou o plugin via `orchestration approve` se a opção do Orca estiver ligada | Ver `concepts/cli-de-orquestracao.md` |

## Erros comuns

### Errado

```bash
# Aprovar sem o usuário ter pedido exatamente este plugin e este acesso
orca plugin dev load ./plugin --approve <fingerprint-copiado-de-outro-lugar> --json
```

### Certo

```bash
# Mostrar ao usuário a lista de error.data e o fingerprint que o Orca imprimiu; só então repetir com --approve
orca plugin inspect ./plugin --json
```

A documentação é explícita: nunca aprovar em nome do usuário e nunca passar um fingerprint que o Orca não deu.

## Limites do plugin (documentado)

2.000 arquivos e 50 MiB por plugin; 1 MiB por arquivo transpilado; `engines.orca` deve cobrir o `Since` mais novo usado (hooks e item de barra de status pedem `>=1.4.248`). Por isso o plugin vive em `plugin/` (DESIGN, Decisão 1).

## Relacionados

- [worker](worker.md)
- [eventos-e-hooks](eventos-e-hooks.md)
- [ciclo-de-desenvolvimento](../patterns/ciclo-de-desenvolvimento.md)
