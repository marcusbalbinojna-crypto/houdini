# Divergências do pacote axion-sdd

> Arquivos do SDD deste projeto que foram editados aqui e não batem mais com o pacote `axion-sdd` (`~/Documents/Projetos/SDD`). Leia antes de atualizar o pacote neste projeto.

## Aviso sobre o instalador

O instalador do pacote, sem `--force`, pula todo arquivo que já existe: as mudanças abaixo ficam, mas nada do pacote chega a esses arquivos. Com `--force`, ele sobrescreve os arquivos e **apaga estas mudanças sem avisar**. O hash em `.claude/.agentspec-rdd.json` só protege na desinstalação.

Antes de rodar `--force` aqui, leve as mudanças ao pacote (camada `.axion`) ou refaça-as depois.

## Arquivos

| Arquivo | O que mudou |
|---|---|
| `.claude/sdd/templates/BRAINSTORM_TEMPLATE.md` | Seção nova "Quebra em unidades" (tabela de unidades, formato de cada unidade, premissas a conferir), entre "Features Removed (YAGNI)" e "Suggested Requirements for /define" |
| `.claude/commands/workflow/brainstorm.md` | Passo novo "Break into Units" com as regras da quebra; quality gate com unidade testável com dado real, quebra sem ciclo e premissas conferidas por um leitor que não escreveu a quebra |
| `.claude/agents/workflow/brainstorm-agent.md` | Capability 4 "Unit Breakdown" com as mesmas regras; mesmos itens no quality gate; dois anti-padrões novos |
| `.claude/sdd/templates/DESIGN_TEMPLATE.md` | File Manifest com as colunas Unidade, Onda e Contrato |

## Por quê

Decisões D-002 e D-003 da task `brainstorm-planeja-grande-build-executa-pequeno` (pasta `.claude/orq/tasks/brainstorm-planeja-grande-build-executa-pequeno/`): o brainstorm planeja grande, quebrando a feature em unidades, e a execução roda uma unidade por worker. O formato e as regras estão em `contrato-quebra.md`, na mesma pasta. A execução por unidade fica na skill `orq`; `/build` continua como no pacote.

Pela D-002, a mudança fica só neste projeto até dois builds reais bons; depois vai para o pacote, na camada `.axion`, e este arquivo pode ser apagado.
