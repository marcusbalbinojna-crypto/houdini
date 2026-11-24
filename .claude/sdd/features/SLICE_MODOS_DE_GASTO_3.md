# SLICE: MODOS_DE_GASTO 3 - A skill orq segue o modo de gasto nos workers

> O texto da skill `orq` passa a ler o modo de gasto da conversa (frase de abertura, aviso de troca, `gasto` do `C-xxxxxx.json`) e a abrir cada worker no ponto de partida do modo para o tipo de trabalho, com a mesma tabela de `PERFIS` do app, o teto de um degrau, o Fable fora do Econômico e o Codex no mecânico do Econômico.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [MODOS_DE_GASTO](./BRAINSTORM_MODOS_DE_GASTO.md) (unidade U3 da "Quebra em unidades") |
| **Fatia** | 3 (U1 integrada na branch da conversa em `be9022d` e `4f510af`; U4 em construção em paralelo, branch `orq/modo-de-esforco-e-gasto-na-nova-conversa/u4`) |
| **Data** | 2026-11-24 |
| **Repo / Camada** | orquestrador / `plugin/skill/orq` (texto: `SKILL.md` e `references/**`; um teste novo em `scripts/`) e o `check` do `package.json` da raiz. Nada em `app/` |
| **Status** | Entregue (falta instalar a skill e conferir numa task real) |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo, perfis. Requisitos: U3-R1 a U3-R7 do [DEFINE](./DEFINE_MODOS_DE_GASTO.md), seção "Requisitos da U3". Decisões do Marcus que esta fatia aplica: D-002 (o modo controla modelo e effort de orquestrador e workers; paralelismo e revisões como hoje), D-003 (perfis), D-004 (um degrau acima com motivo; Fable nunca no Econômico), D-005 (troca vale para os próximos workers; o orquestrador fica no modelo em que abriu), D-008 (modo por conversa; subagentes livres; conversas antigas como hoje), D-009 (mecânico do Econômico no Codex).

---

## Objetivo

Numa conversa aberta pelo app em Econômico, o Marcus vê no Fluxo os workers do Claude no perfil Econômico (build Opus 5.5 `medium`, julgamento Sonnet 5.5 `high`, fatos Haiku 5.5 `low`), o trabalho mecânico num worker Codex, e cada motivo começando por "Econômico:". Trocando o modo no cabeçalho (U4), os workers abertos depois do aviso vêm no perfil novo.

## O que existe hoje (lido em 24/11/2026)

- **Contrato da U1** (`app/src/shared/gasto.ts`): `PERFIS` com orquestrador e quatro tipos de trabalho (`build`, `julgamento`, `fatos`, `mecanico`), cada um `{ agente: 'claude', modelo, effort, alternativa? }` ou `{ agente: 'codex' }`; regra do Fable `nunca` / `excecao` / `liberado`. `fraseDoGasto(g)` = `Modo de gasto: <Rótulo> (gasto=<valor>).`, posta antes de "Leia o pedido" (`app/src/main/orca/envio.ts`).
- **Contrato da U4** (branch `u4`, `app/src/main/registro/gasto.ts:12-14`): `avisoDeGasto(conversa, g)` = `O Marcus trocou o modo de gasto da conversa C-xxxxxx para <Rótulo> (gasto=<valor>). Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.` Igual ao M17 do DEFINE.
- **Skill hoje**: `contrato-worker.md`, "Modelo e effort do worker", diz "Não há tabela" e tem um critério único (= coluna Padrão). `SKILL.md` não fala de modo. `executar-por-unidade.md:33` manda usar o "Worker e modelo sugerido" da quebra como ponto de partida; `planejar-grande.md:31` põe a síntese no Opus 5.5. As duas contradizem o Econômico (julgamento no Sonnet) e ganham uma frase cada.
- **Testes**: `npm run check` na raiz roda `tsc -p plugin`, `orca plugin validate`, `registro.test.mjs` e `orca plugin test` (que acha todo `*.test.mjs` de `plugin/`). Nenhum teste lê o texto da skill.
- O app compara só `SKILL.md`, `orq.mjs` e `registro.mjs` para avisar que a skill instalada está velha (`app/src/main/registro/skill.ts:8`); esta fatia muda `SKILL.md`, então o aviso aparece.

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | O repositório depois desta fatia | `npm run check` na raiz | Passa, com `test:perfis` verde: a tabela "Perfis" do `contrato-worker.md` é a de `PERFIS`, célula a célula, inclusive "Codex" sem modelo nem effort no mecânico do Econômico e as variações entre parênteses do Padrão; a frase de abertura citada pela skill é a de `fraseDoGasto`. Falha se alguém mudar `gasto.ts` ou a tabela sem mudar o outro |
| AT-2 | O mesmo, com a U4 integrada | `npm run test:perfis` | O terceiro teste deixa de ser pulado e passa: o aviso citado pela skill é o que `avisoDeGasto` digita |
| AT-3 | Skill instalada; conversa nova em **Econômico** com uma task que tenha um leitor, um escritor de documento SDD, um escritor de código e um ajuste mecânico com teste | O orquestrador abre os workers | Fatos `claude-haiku-5-5` `low`; SDD `claude-sonnet-5-5` `high`; build `claude-opus-5-5` `medium`; o mecânico abre com `--agente codex`, sem a recusa "o Codex fica no modelo e no effort padrão". Todo `--motivo-modelo` começa por "Econômico". Nenhum worker no Fable. Falha se algum worker do Claude passar de um degrau sem motivo |
| AT-4 | Skill instalada; conversa nova em **All In** com a mesma task | O orquestrador abre os workers | Build `xhigh`, julgamento `claude-fable-5-2` `high`, fatos `claude-sonnet-5-5` `high`; motivos começam por "All In" |
| AT-5 | Conversa Padrão com task em andamento (U4 integrada) | Trocar para Econômico no cabeçalho e, depois do aviso, o orquestrador abrir um worker novo | O worker novo vem no perfil Econômico; os abertos antes não são reabertos; o orquestrador não digita `/model` nem `/effort`; o `registro.md` anota a troca |
| AT-6 | Conversa antiga, sem `gasto` | O orquestrador abre um worker | Critério de antes (coluna Padrão), motivo sem modo, sem erro |
| AT-7 | Conversa retomada depois de uma troca feita com o app fechado | O orquestrador retoma e vai abrir um worker antes de o aviso chegar | Ele lê o `gasto` do `C-xxxxxx.json` e abre no modo do arquivo |

Como o Marcus confere: AT-1 e AT-2 são comandos. AT-3 a AT-7 pedem instalar a skill ("Instalar a skill" no app) e rodar conversas novas; a conferência é no Fluxo (node de cada worker), no painel (motivos) e no `registro.md`.

---

## Manifesto

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `plugin/skill/orq/references/contrato-worker.md` | Modify | "Modelo e effort do worker" reescrita: como saber o modo, tipos de trabalho, tabela "Perfis", regras do modo, conversa sem modo | worker Claude (Opus 5.5) | - |
| 2 | `plugin/skill/orq/SKILL.md` | Modify | Gatilho do aviso de troca na `description`; a frase na seção 1; parágrafo "Modo de gasto" na seção 4 | idem | 1 |
| 3 | `plugin/skill/orq/references/estrategias/executar-por-unidade.md` | Modify | Passo 4: com modo, vale o perfil; a quebra só diz o tipo de trabalho | idem | 1 |
| 4 | `plugin/skill/orq/references/estrategias/planejar-grande.md` | Modify | Passo 4: com modo, leitor = fatos, síntese = julgamento | idem | 1 |
| 5 | `plugin/skill/orq/scripts/perfis.test.mjs` | Create | Compara a tabela com `PERFIS`, a frase com `fraseDoGasto` e (com a U4) o aviso com `avisoDeGasto` | idem | 1 |
| 6 | `package.json` (raiz) | Modify | `test:perfis` no `check` | idem | 5 |

## Decisões

1. **O que fazer se o `codex` não abrir** (ponto em aberto do DEFINE, "Requisitos da U3"; o brief não trouxe resposta). Escolha: o orquestrador **não** cai sozinho para o Claude; grava nota e sobe uma decisão (`tecnica`) com "abrir no Claude, `claude-sonnet-5-5` `low`" e "esperar o Codex ser instalado", e as outras frentes seguem. Motivo: é o que o filtro de decisão da skill já manda para pergunta sem resposta nos documentos, e não gasta cota do Claude que o Marcus tirou do Econômico (D-009). Alternativa: cair para Sonnet 5.5 `low` com nota, sem parar. Se o Marcus preferir, é trocar uma frase em "Regras do modo".
2. **O que é um degrau (D-004).** Um effort a mais no mesmo modelo, ou um modelo acima no mesmo effort; nunca os dois, nunca dois. O D-004 cita "Sonnet→Opus"; a fatia lê Haiku→Sonnet como o mesmo degrau. Opus→Fable não é degrau: o Fable tem regra própria por modo (linha "Fable 5.2"). A variação entre parênteses (Padrão: build `xhigh` em risco, fatos Haiku em volume) já é ponto de partida; o degrau conta a partir dela.
3. **Conversa sem modo** fica com o critério de antes, escrito como "a coluna Padrão, sem o teto de um degrau" (Padrão = hoje, D-003). O texto antigo do critério único sai, para não ter duas tabelas.
4. **O motivo cita o modo começando pelo rótulo** ("Econômico: ..."). Cabe nos 300 caracteres e o Marcus lê o modo na dica do node sem abrir nada. O Codex não tem motivo (o app recusa), e o node já diz "Codex".
5. **O teste lê o `gasto.ts` direto**, com o type stripping do Node 24 e um gancho de `resolve` para o `./modelos` sem extensão, sem compilar nem copiar a tabela. Fica em `plugin/skill/orq/scripts/` ao lado dos outros testes da skill e se pula sozinho na cópia instalada (sem `app/` ao lado). A alternativa, um teste no `app/` (vitest), mexeria na pasta que a U4 está editando. O terceiro teste (aviso) confere o texto no fonte da U4 e fica pulado até ela entrar nesta branch.
6. **Troca registrada no `registro.md`**, não em evento: o app já grava `gastoTrocadoEm`, e o evento duplicaria. O `registro.md` é onde o Marcus lê depois por que os workers mudaram de perfil no meio da task.

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | `references/contrato-worker.md` | worker Claude (Opus 5.5), 24/11/2026 | nenhum |
| 2 | `SKILL.md` | idem | nenhum |
| 3 | `references/estrategias/executar-por-unidade.md` | idem | nenhum |
| 4 | `references/estrategias/planejar-grande.md` | idem | nenhum |
| 5 | `scripts/perfis.test.mjs` | idem | nenhum |
| 6 | `package.json` | idem | Fora da lista "Pode alterar" do brief; é só a ligação do teste ao `check` |

## Verificação

```text
# npm run check (raiz, com junções de node_modules e plugin/.orca para a pasta principal, desfeitas no fim)
typecheck (tsc -p plugin): ok
validate: "ok": true, "valid": true, "errors": []
test:registro: 22 de 22
test:perfis: 2 pass, 1 skipped (aviso: U4 ainda não está nesta branch)
test:plugin (orca plugin test): 52 tests, 51 pass, 1 skipped, 0 fail
exit 0

# O teste pega divergência (mutação da tabela, desfeita depois): falha em cada caso
Build Econômico medium -> high
Mecânico Econômico Codex -> claude-sonnet-5-5 low
Fatos Padrão sem a variação Haiku
Fable Econômico Nunca -> Liberado

# Cópia instalada simulada (skill copiada sem app/ ao lado): 3 skipped, 0 fail

# Aviso da U4 lido na worktree dela (app/src/main/registro/gasto.ts:12-14): mesmo texto que a skill cita
```

| Check | Resultado |
|-------|-----------|
| Typecheck | `tsc -p plugin` ok |
| Testes | `npm run check` verde; `test:perfis` 2 pass, 1 pulado até a U4 |
| AT-1 | passa |
| AT-2 | pendente: depois de integrar a U4 |
| AT-3 a AT-7 | ficam para o Marcus, com a skill instalada |

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | pendente | branch `orq/modo-de-esforco-e-gasto-na-nova-conversa/u3` na branch da conversa |
| Migration | nenhuma | |
| Front / Back | nenhum | o app não muda |
| Skill | pendente | "Instalar a skill" no app, pelo Marcus |

## Sobrou para depois

- O Marcus confirmar ou trocar a Decisão 1 (Codex que não abre).
- O app só compara `SKILL.md`, `orq.mjs` e `registro.mjs` para avisar que a skill está velha (`skill.ts:8`); mudança só em `references/**` passa sem aviso (já registrado no SLICE_MODELO_POR_WORKER_2).
- `node --test plugin/skill/orq/scripts` (forma citada no SC7 do DEFINE) não roda no Node 24: ele trata a pasta como módulo. A forma que funciona é `node --test plugin/skill/orq/scripts/*.test.mjs` ou o `npm run check`.
- Modelo e effort do Codex: frente 7.
