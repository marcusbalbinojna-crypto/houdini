# Revisão a cada modelo novo

> Leia quando sair um modelo novo de Claude, Codex, Antigravity ou OpenCode, ou quando os perfis dos modos de gasto forem mudar. Não faz parte da condução de uma task: fora desses dois casos, não leia. Os caminhos partem da raiz do repositório do Houdini.

Parte das regras do harness compensa limite de um modelo e envelhece quando sai um melhor. Passe por cada item e tire ou afrouxe o que o modelo novo já faz sozinho. Mudar perfil, teto ou trava é decisão do Marcus (`skill/orq/references/filtro-decisao.md`).

## Modelos e effort

- **Perfis dos modos de gasto.** `app/src/shared/gasto.ts` (as quatro constantes e `PERFIS`), repetido na tabela "Perfis" de `skill/orq/references/contrato-worker.md`. Decidir: qual modelo e qual effort em cada tipo de trabalho e no orquestrador. O build num modelo só é regra do Marcus.
- **Regras em volta dos perfis.** Em `contrato-worker.md`: "Tipos de trabalho", "Levantar fatos com subagentes", "Regras do modo", "Conversa sem modo" e "Codex e Antigravity"; em `skill/orq/SKILL.md`, os parágrafos "Todo worker abre com modelo" e "Modo de gasto". Decidir: se ainda valem o degrau único, as exceções do Fable e o que vai para o Codex ou o Antigravity.
- **Modo OpenCode.** `app/src/shared/modoOpencode.ts`, repetido na tabela "Modo OpenCode" de `contrato-worker.md`. Decidir: principal e reserva de cada trabalho, e se a retenção de dados do modelo ainda vale (uma delas tem data para acabar).
- **Modelos aceitos.** `app/src/shared/modelos.ts` (Claude, níveis de effort e as listas fixas dos outros três) e a ajuda do `worker abrir` em `skill/orq/scripts/orq.mjs`. Decidir: o que entra. O modelo antigo do Claude fica como aceito, porque sessão aberta retoma com ele.
- **Preços.** `app/src/shared/precos.ts`. Decidir: a linha do modelo novo e a data da conferência; sem ela, o custo sai "parcial".
- **Título das conversas.** `app/src/main/terminais/titulos.ts` chama o apelido `haiku`. Decidir: se o modelo por trás do apelido ainda serve.
- **Kit SDD.** O `model:` no cabeçalho de `.claude/agents/**/*.md` e de `.claude/commands/workflow/build.md` (que também o cita no texto, na revisão final), `.claude/sdd/architecture/WORKFLOW_CONTRACTS.yaml` e `.claude/sdd/templates/AGENT_TEMPLATE.md`. Decidir: id fixo ou apelido, e qual. Se mudar, acerte "O que o modelo do worker não controla" em `contrato-worker.md`.

## Tetos, armadilhas e trava

- **3 workers escrevendo ao mesmo tempo** e **revisão sem re-revisão em loop:** passos 4 e 7 de `skill/orq/references/estrategias/executar-por-unidade.md`, repetidos em "Armadilhas" e "O que não se aplica aqui" do mesmo arquivo; a revisão única também está no "Step 8" de `.claude/commands/workflow/build.md`. Decidir: se o orquestrador novo confere mais entregas por vez.
- **3 rodadas de avaliação e 3 voltas de correção:** "Critério de parada" de `skill/orq/references/estrategias/avaliar-revisar.md` e de `corrigir-ate-passar.md`, na mesma pasta. Decidir: se o autor novo acerta em menos.
- **3 tentativas por tarefa do build:** "Execution Loop" de `.claude/commands/workflow/build.md`, repetido em `.claude/agents/workflow/build-agent.md`, `.claude/sdd/architecture/WORKFLOW_CONTRACTS.yaml` (`retry_limit`) e `.claude/sdd/templates/AGENT_TEMPLATE.md` ("Retry Limits"). Decidir: o mesmo.
- **8 workers por task:** `limiteDeWorkers` em `app/src/main/preferencias.ts`, repetido em "Paralelismo" do `SKILL.md`, no fim de `executar-por-unidade.md` e no `README.md`. Decidir: se o número ainda serve.
- **Armadilhas das estratégias:** seção "Armadilhas" de `skill/orq/references/estrategias/*.md`, e os dois casos de calibração em "Brief de revisor ou avaliador" de `contrato-worker.md` (e no passo 1 de `avaliar-revisar.md`). Decidir: quais descrevem erro que o modelo novo não comete mais, a começar pelas que citam número, versão ou agente.
- **Trava dos workers:** comandos e ferramentas MCP negados em `app/scripts/gancho.cjs`, com os casos em `app/src/main/terminais/__fixtures__/gate-eventos.json`; segredos que a leitura nega em `SEGREDOS_DO_WORKER`, de `app/src/main/terminais/ganchos.ts` (vale também na trava do modo escritório). O `README.md` descreve as duas listas. Decidir: o que ficou de fora, como comando novo de deploy ou arquivo de credencial novo.

## Versões dos CLIs

Modelo novo costuma pedir CLI novo. Decidir, em cada um, se o número sobe e se o que foi observado na versão antiga ainda vale:

- **Claude Code:** `VERSAO_MINIMA_DO_CLAUDE` em `app/src/shared/escritorio.ts`, repetida no `README.md`; e as ferramentas tiradas do orquestrador (`FERRAMENTAS_FORA_DO_ORQUESTRADOR`, em `app/src/main/terminais/sessoesDoApp.ts`) e dos workers (`FERRAMENTAS_FORA_DO_WORKER`, em `ganchos.ts`).
- **Antigravity:** `VERSAO_MINIMA_DO_AGY` em `app/src/shared/uso.ts`, repetida no `README.md` e no comentário de `app/src/main/uso/agy.ts`.
- **OpenCode:** a versão no `README.md` e na lista fixa de `modelos.ts` (que também diz a do Codex), a leitura da tela em `app/src/main/terminais/opencode.ts` e `app/src/shared/menu.ts`, e o corte de 2 minutos em `skill/orq/references/orquestrador-no-opencode.md`.

## Como achar o que sobrou

`node --test skill/orq/scripts/perfis.test.mjs` acusa tabela diferente da do app e id `claude-*` fora de `gasto.ts` na skill e no kit SDD. Ele não vê versão escrita em prosa, id de outro agente fora das tabelas nem os testes da skill. Para esses, na raiz do repositório:

```bash
git grep -nE "(Opus|Sonnet|Haiku|Fable|Gemini) [0-9]|GPT-[0-9]" -- skill .claude app/src ':!.claude/kb' ':!.claude/sdd/features' ':!app/src/**/*.test.*' ':!app/src/**/__fixtures__/*'
git grep -nE "claude-[a-z]+-[0-9]|gpt-[0-9]|gemini-[0-9]|opencode-go/" -- skill app/src app/scripts ':!app/src/**/*.test.*' ':!app/src/**/__fixtures__/*'
```

As buscas pulam os testes do app, que ficam por conta do `npm run check`. `.claude/kb` fica de fora de propósito: os ids ali são exemplos de prompt, não modelos em uso.

Ao mudar um número, procure por ele no repositório inteiro, também por extenso ("três voltas"): quase todos têm cópia, e nenhum teste compara os tetos.

## Para a mudança valer

As conversas usam a cópia instalada da skill, em `~/.claude/skills/orq`, e o botão "Instalar a skill" a compara com a skill que veio no pacote do Houdini (`process.resourcesPath`, em `app/src/main/index.ts`), não com a do repositório. Por isso a mudança só vale depois de publicar e atualizar o Houdini. Com ele atualizado:

- **O botão apareceu:** clique nele.
- **O botão não apareceu, porque só `references/` mudou** (ele só confere `SKILL.md`, `orq.mjs` e `registro.mjs`, em `app/src/main/registro/skill.ts`): copie o conteúdo de `resources/skill/orq`, da pasta do Houdini instalado (`%LOCALAPPDATA%\Programs\Houdini`, se ninguém a trocou), por cima da cópia instalada.

Não copie do repositório: um `SKILL.md` ainda não publicado deixa a skill "desatualizada", o app recusa conversa nova, e o clique no botão traz de volta a versão do pacote, sem avisar que a mudança se perdeu.
