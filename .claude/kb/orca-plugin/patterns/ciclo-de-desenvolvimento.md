# Ciclo de desenvolvimento do plugin

> **Propósito**: a sequência de comandos para validar, carregar, exercitar, fotografar e descarregar o plugin em desenvolvimento.
> **MCP Validated:** 2026-11-23
> **Fontes**: DESIGN (Decisão 1, "Estratégia de testes"); BRAINSTORM §5; `orca skills get orca-plugin-authoring` e `references/cli.md`, `workflow.md`, `testing.md`; `orca plugin list`.

## Quando usar

- Toda vez que `plugin/` mudar e for preciso ver o efeito no Orca real.
- Antes de pedir ao Marcus a aprovação do plugin.

## Quem roda o quê

`dev load`, `dev unload` e qualquer comando que mude o estado do Orca só rodam com o Marcus ciente. Aprovar acesso é decisão dele: mostre a lista que o Orca imprime e só repita com `--approve` se ele pediu exatamente este plugin e este acesso. Nunca passe um fingerprint que o Orca não deu.

## Sequência

Rode a partir da raiz do repositório; `<chave>` é `<publisher>.<id>` (publisher `local` para pasta).

```bash
# 1. Antes de carregar (não mexe no Orca)
npx tsc -p plugin                                  # a transpilação do Orca não checa tipos
node --test plugin/skill/orq/scripts/              # testes do registro
orca plugin test plugin --json                     # testes do worker (orca/testing)
orca plugin check plugin --json                    # editor lido sem rodar, painéis renderizados
orca plugin validate plugin --json                 # igual ao que o Orca fará ao carregar
orca plugin inspect plugin --json                  # o que contribui e que acesso pede

# 2. Carregar como plugin de desenvolvimento
orca plugin dev load ./plugin --json               # sai com 3: approval_required; error.data traz a lista
orca plugin dev load ./plugin --approve <fingerprint> --json   # só depois de o Marcus ver a lista

# 3. Exercitar sem abrir aba
orca plugin dev request ./plugin quadro.estado --data '{}' --json
orca plugin dev emit ./plugin agent.status.changed --data '{...}'
orca plugin logs <chave> --json

# 4. Ver a aba
orca plugin shot ./plugin --editor <arquivo.orqboard> --theme dark --width 1500 --json
# ler o PNG gerado (por padrão em .orca/shots/)

# 5. Descarregar ao terminar
orca plugin dev unload ./plugin
```

`plugin dev watch ./plugin --check --shot <pasta>` junta carregar, recarregar a cada salvamento, checar e fotografar; ao receber Ctrl-C descarrega o que carregou.

## O que foi testado

| Passo | Situação |
|-------|----------|
| Carregar como plugin de desenvolvimento com aprovação do Marcus e remover ao final | Testado 23/11/2026 |
| Chamar handler do worker com o plugin carregado | O plugin de teste foi escrito para isso (README); resultado não registrado separadamente |
| Fotografar o quadro em aba cheia | O BRAINSTORM registra o quadro de cinco colunas em 1500 px; o comando exato não está registrado |
| `plugin test`, `check`, `validate` | Só documentados |

## Cuidados

| Cuidado | Detalhe |
|---------|---------|
| Mudar o plugin | Acrescentar **hook** em desenvolvimento não pediu nova aprovação (testado); acrescentar **capacidade** ou mudar comando pede (`dev reload --approve`) |
| `--act` | Exige a janela do Orca escondida ou minimizada; nunca clica por baixo do usuário |
| `--theme` | Só vale com a janela escondida; com ela visível `themeApplied` é falso e `themeReason` explica |
| Tela do Orca em Configurações | A captura falha com `no_workspace` |
| Salvar o worker | Reinicia e perde a memória |
| Editor | A captura só termina quando a aba pede o documento |

## Exemplo de uso (ordem curta para uma mudança)

```bash
npx tsc -p plugin && orca plugin check plugin --json && orca plugin dev reload ./plugin --json
```

Se `dev reload` imprimir `approval`, pare e mostre ao Marcus o comando com `--approve`.

## Veja também

- [perfis-e-aprovacao](../concepts/perfis-e-aprovacao.md)
- [aba-carrega-dados-antes-do-documento](aba-carrega-dados-antes-do-documento.md)
- [reference/documentacao-do-orca.md](../reference/documentacao-do-orca.md)
