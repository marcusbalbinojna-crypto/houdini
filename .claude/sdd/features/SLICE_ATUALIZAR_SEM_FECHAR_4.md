# SLICE: ATUALIZAR_SEM_FECHAR 4 - Atualizar não fecha os terminais

> O clique de "Reiniciar para atualizar" mantém os terminais, avisa antes o que fecha mesmo assim e, quando a versão nova traz um serviço de terminais novo, deixa os terminais no serviço anterior e dá ao Marcus o "Trocar para o serviço novo".

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [ATUALIZAR_SEM_FECHAR](./BRAINSTORM_ATUALIZAR_SEM_FECHAR.md) (unidade U4 da "Quebra em unidades", e a questão 6) |
| **Fatia** | 4 (U1 e U2: [DEFINE](./DEFINE_SERVICO_DE_TERMINAIS.md) e [DESIGN](./DESIGN_SERVICO_DE_TERMINAIS.md) do serviço de terminais; U3: [DEFINE](./DEFINE_ATUALIZACAO_DO_APP.md) e [DESIGN](./DESIGN_ATUALIZACAO_DO_APP.md) da atualização, com o "Contrato para a U4") |
| **Data** | 2026-11-26 |
| **Repo / Camada** | orquestrador / `app/` (main, shared, preload, renderer, scripts de release e de ensaio), `README.md` e três documentos SDD. `plugin/`, `app/src/servico/` e os scripts de gancho não mudam |
| **Status** | Construindo: código, testes e documentos prontos; falta o ensaio C passar de ponta a ponta (pausado pelo Marcus em 26/11/2026, 00:55). Depois, a conferência do Marcus com releases reais (README, "Ações externas do Marcus", passos 7 e 8) |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo, eixos 1A, 2A, 3A, 4A e 5B.

**Decisões do Marcus que esta fatia aplica:**

- D-001: os terminais vivem num daemon e sobrevivem à atualização.
- D-006 (a): "Sair" encerra tudo; "Reiniciar o Houdini" e a atualização mantêm os terminais.
- D-009 (a): numa mudança incompatível do serviço, os terminais seguem vivos e visíveis; o Marcus escolhe quando encerrá-los, e eles voltam por `--resume`.
- D-016: o clique pergunta antes quando há agente trabalhando dentro do app. A U4 junta isso à pergunta única.
- **D-020 (resposta do Marcus, 26/11/2026):** "um serviço por vez, com 'Trocar para o serviço novo' (a sua recomendação, inteira)":
  - troca automática quando o serviço anterior está sem terminais;
  - protocolo diferente: o app só lista e encerra;
  - aviso antes de atualizar via `releaseInfo.vendor`, perguntando sempre que algo fecha.

---

## Objetivo

O Marcus clica em "Reiniciar para atualizar" com orquestrador e workers no meio de um turno, e eles não param: o app fecha, instala e reabre, e os agentes estão nos mesmos processos, com as telas inteiras, e o turno segue. Se algo vai fechar mesmo assim, ele sabe antes e pode cancelar. Se a versão nova traz um serviço de terminais novo, os terminais seguem no anterior, o app diz isso e o que fazer, e ele escolhe quando trocar.

## O que existe hoje (lido em 26/11/2026, antes da fatia)

- **O clique da U3** (`app/src/main/atualizacao/servico.ts`, Decisão 110):
  - entrada única `instalar()` e o ponto de extensão `antesDeInstalar()`;
  - na U3, `antesDeInstalar` é `bandeja.confirmarReinicio('instalar')`, que só pergunta com agente **trabalhando** dentro do app (D-016);
  - o clique sai pela saída única no modo `manter` (`app/src/main/saida.ts`).
- **O serviço anterior** (Decisão 90):
  - o app adota o serviço vivo de qualquer geração e marca `Estado.servico.anterior`, e os terminais novos nascem nele;
  - "o deste build sobe quando ele ficar sem terminais".
- **Achado:** o serviço só sai sozinho sem terminal **e sem cliente** (`deveSairSozinho`, `app/src/servico/protocolo.ts`). O app fica sempre conectado, então, com o app aberto, o serviço anterior **nunca** sai. Reiniciar ou atualizar em menos de 60 s readota o anterior. Na prática, a geração nova não subia nunca.
- **Serviço de outro protocolo** (Decisão 91, AT-S11):
  - o mínimo seguro já existia (só lista e encerra; sessões "em outro serviço"; a caixa "Encerrar os terminais do serviço antigo");
  - o texto estava "pendente da D-009";
  - a caixa esperava o serviço antigo sair sozinho em até 90 s. Com a fila do canal por entregar, ele segura até 12 h (o app com só o núcleo nunca a confirma): o serviço novo não subia.
- **O app não tinha como saber, antes de instalar, o que a versão nova traz do serviço:** o `latest.yml` só tinha versão, arquivos e `sha512`.

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-U4-01 | Orquestrador e worker no serviço, os dois no meio de um turno (o worker num comando de 3 min, o orquestrador em `worker esperar`) | "Reiniciar para atualizar" para a versão N+1 | O app reabre em N+1; os PIDs dos dois `claude.exe` e o do serviço são os mesmos; as telas de antes estão nas de depois (≥ 90% das linhas); o `worker esperar` aberto antes do clique volta depois dele, sem erro, e os dois agentes terminam o turno ("ok, worker", "ok, orquestrador") nos mesmos processos. Falha se algum PID mudar ou se o esperar voltar com erro |
| AT-U4-02 | Um terminal de dentro do app, vivo (trabalhando ou parado) | O clique | Uma pergunta só: "A atualização fecha 1 terminal de dentro do app", com o nome dele, **Atualizar mesmo assim** e **Cancelar** (o padrão e o Esc). Cancelar: segue `pronta`, sem `atualizacao.json`, app aberto. Seguir: o terminal volta por `--resume`, um processo só |
| AT-U4-03 | A versão nova traz o serviço de outro protocolo (`latest.yml` com `vendor.servicoDeTerminais` de outro protocolo) e há terminais no serviço | O clique | A mesma pergunta diz "N terminais do serviço ficam fora do app", com o protocolo novo e o que fazer; junta com o item de AT-U4-02 se os dois valem |
| AT-U4-04 | Só terminais no serviço; a versão nova é do mesmo protocolo (mesma geração ou outra) | O clique | Nenhuma pergunta |
| AT-U4-05 | A versão nova traz outra geração do serviço (mesmo protocolo) | Reabrir em N+1 | O app adota o serviço anterior (`anterior`), os PIDs são os mesmos, e a faixa abaixo do topo diz que os terminais seguem no serviço de uma versão anterior, que os novos também abrem nele, e oferece **Trocar para o serviço novo** e **Depois** |
| AT-U4-06 | AT-U4-05 | **Trocar para o serviço novo** → **Trocar agora** | Pergunta com quantos terminais e quais trabalham. O serviço anterior sai, o da geração do build sobe, as sessões voltam por `--resume` (um processo cada, PID novo), nenhuma "falhou", e o chip volta a "terminais no serviço". **Agora não**: nada muda |
| AT-U4-07 | Serviço anterior (ou de outro protocolo) sem nenhum terminal vivo | Qualquer mudança das sessões, ou abrir o app | A troca é feita sozinha, sem perguntar, uma vez por serviço |
| AT-U4-08 | Serviço de outro protocolo com terminais | Abrir o app, ou a faixa | A caixa e a faixa com o texto da D-009 (a); encerrar passa pela mesma troca e não espera o serviço antigo sair sozinho |
| AT-U4-09 | A release | `npm run release` (e o ensaio) | O `latest.yml` leva `vendor.servicoDeTerminais: <protocolo>/<geração>`, a mesma geração que o app calcula (`geracaoDe`); sem o campo, a release não é promovida |

---

## Manifesto

A fatia passa dos cerca de 5 arquivos do formato. Ela fica como slice porque o brief e a quebra pediram assim, e porque não há decisão de arquitetura nova: as escolhas que mudam o que o Marcus vê foram dele (D-009 a, D-016, D-020). A peça nova é a troca de serviço. Ela usa o que já existia: o núcleo do protocolo, `encerrarAForca` e a conferência.

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `app/scripts/servico-do-build.mjs` + `.test.mjs` | Create | Protocolo e geração do build, com a regra de `geracaoDe`; o argumento do electron-builder; a leitura do `latest.yml` | worker Claude (Opus 5.5) | - |
| 2 | `app/scripts/release.mjs` | Modify | Grava o serviço da versão no `latest.yml` (`releaseInfo.vendor`) e confere antes de promover | idem | 1 |
| 3 | `app/src/main/atualizacao/antes.ts` + `antes.test.ts`; `servicoDoBuild.test.ts` | Create | A regra do que fecha e a pergunta única (pura); a conta da geração dos dois lados é a mesma | idem | 1 |
| 4 | `app/src/main/atualizacao/updater.ts`, `servico.ts` + testes | Modify | O updater lê o `vendor` na consulta; `antesDeInstalar(versao)`; `servicoDaNova()` | idem | 3 |
| 5 | `app/src/main/terminais/sessoesDoApp.ts` + teste | Modify | `terminaisVivos(app \| servico)`; `prepararTroca`/`desfazerTroca`; a saída de quem está em troca guarda a marca e não avisa parada | idem | - |
| 6 | `app/src/main/terminais/servico/troca.ts` + `troca.test.ts` | Create | A troca para o serviço desta versão: manual (pergunta), automática (sem terminais), também para outro protocolo | idem | 5 |
| 7 | `app/src/main/index.ts`, `ipc.ts`, `app/src/preload/index.ts`, `app/src/shared/protocolo.ts` | Modify | Liga o aviso antes e a troca; a situação `trocando`; o terminal novo espera a troca; `servico.trocar` na ponte | idem | 3, 4, 6 |
| 8 | `app/src/shared/servico.ts` + `servico.test.ts`; `app/src/renderer/src/App.tsx`, `estilo.css`; `app/src/shared/atualizacao.ts` + teste | Create / Modify | Chip (movido do `App.tsx`, com `trocando`) e o aviso largo depois de atualizar, puros; a faixa com **Trocar para o serviço novo** e **Depois**; a dica de "pronta" | idem | 7 |
| 9 | `app/scripts/feed-local.mjs` + teste; `app/scripts/ensaio-atualizacao.mjs` | Modify | O feed grava o `vendor`; o ensaio C (abaixo) | idem | 1 a 8 |
| 10 | `README.md`; `DESIGN_ORQUESTRADOR_TERMINAL.md` (Decisões 15 a 18); `DESIGN_SERVICO_DE_TERMINAIS.md` (Decisões 91 e 102) | Modify | A seção de atualização, os passos do Marcus e as marcas "substituída" | idem | 1 a 9 |

**Total:** 10 itens, 29 arquivos (12 novos).

## Decisões

Nenhuma de arquitetura: as escolhas que mudam o que o Marcus vê são da D-020, registradas acima. Detalhes de implementação para conferir:

1. **O campo do `latest.yml` é uma string `<protocolo>/<geração>`, não um objeto com número.**
   - O CLI do electron-builder (yargs) lê como número uma geração só de dígitos. Uma geração como `1234567890e1` viraria outro valor.
   - Com a barra, nunca é número.
   - Alternativa descartada: um arquivo de configuração temporário com `extends`, porque o CLI mistura `--config <arquivo>` com os `-c.x=y` do ensaio de um jeito frágil.
2. **A troca encerra o processo do serviço anterior, depois de confirmar que ele está sem terminal vivo, em vez de esperar ele sair sozinho.**
   - Isso só acontece se a linha de comando dele for a do serviço desta pasta de dados (`encerrarAForca`, o mesmo da caixa de serviço inalcançável).
   - Esperar 60 s sem cliente deixaria o Marcus sem abrir terminal por um minuto.
   - No caso de outro protocolo, a fila do canal que o app (só com o núcleo) nunca confirma segura o serviço por até 12 h. Era um defeito latente da caixa de outra versão.
   - Sem confirmar quem é o PID, a troca espera até 90 s e, se ele não sair, diz que não saiu.
3. **A pergunta antes de atualizar e a da troca têm "Cancelar"/"Agora não" como padrão.**
   - A caixa nativa do app usava o primeiro botão como padrão.
   - Para uma pergunta sobre fechar terminal, o Enter não deve seguir.
4. **A troca automática conta uma tentativa por serviço (pid e subida) só quando de fato começou.**
   - Com terminal vivo listado no serviço (um órfão, ou um que ainda está saindo), ela não começa e não marca.
   - A próxima mudança das sessões confere de novo.
5. **A pergunta do "Reiniciar o Houdini" (bandeja) não mudou.** Só o clique de atualizar passou à regra nova. A D-020 fala da atualização.

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | `servico-do-build.mjs` | worker Claude | nenhum |
| 2 | `release.mjs` | worker Claude | nenhum. A conferência do `latest.yml` fica depois do upload do rascunho: o electron-builder gera e publica na mesma chamada. Enquanto é rascunho, o Houdini instalado não a vê |
| 3 | `antes.ts` | worker Claude | nenhum |
| 4 | `updater.ts`, `servico.ts` | worker Claude | `antesDeInstalar` passou a receber a versão. O contrato da U3 dizia `antesDeInstalar(): Promise<boolean>`; o argumento é a mais, e o tipo do estado não mudou |
| 5 | `sessoesDoApp.ts` | worker Claude | nenhum |
| 6 | `troca.ts` | worker Claude | nenhum |
| 7 | `index.ts` e ponte | worker Claude | A caixa de outra versão passou a usar a troca. Antes, esperava o serviço sair sozinho: ver a decisão 2 |
| 8 | Tela | worker Claude | `textoDoServico` saiu do `App.tsx` para `shared/servico.ts`, para ter teste |
| 9 | Ensaio | worker Claude | Ver "Verificação" |
| 10 | Documentos | worker Claude | Decisões 91 e 102 do design do serviço, além das 15 a 18: as duas diziam "pendente da D-009" |

## Verificação

Até a pausa (26/11/2026, 00:55):

| Check | Resultado |
|-------|-----------|
| Typecheck (`tsc -p tsconfig.node.json` e `tsconfig.web.json`) | ✅ sem erro |
| `npm run check` | ✅ vitest 1.045 de 1.045 (69 arquivos); scripts 37 de 37. Numa rodada anterior, com o ensaio rodando ao lado, o AT-U22 (tempo do tracker de uso) falhou; isolado, passou: 21 de 21 |
| `npm run build && npm run aceite -- servico` | ✅ 17 de 17 |
| Testes do plugin | ✅ 72 de 72 |
| Ensaio C | ⏳ Rodada 1: builds, instalação, orquestrador e worker reais no meio do turno ok; parou numa condição do roteiro (procurava a saída do ping na tela, que só aparece no fim), já corrigida. Rodada 2: builds ok (`latest.yml` com `vendor.servicoDeTerminais` nos três; 0.0.1 e 0.0.2 com `1/2163acd95d3d`, 0.0.3 com `1/18d288cad0aa`), interrompida pela pausa. Limpeza completa depois das duas, Houdini instalado no PID 17016 |
| AT-U4-01 a AT-U4-09 no app de ensaio | ⏳ falta a rodada inteira |

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | pendente | branch `orq/atualizar-o-houdini-sem-fechar-os-terminais/u4`; o orquestrador integra |
| Migration | nenhuma | - |
| Back / Edge Function | não se aplica | - |
| Front | não se aplica | O app sai numa release do Marcus (README, ações externas) |
| Flag ou cron | nenhum | - |

## Sobrou para depois

- A conferência real, com releases no GitHub (README, passos 7 e 8). O ensaio cobre o mesmo caminho com o build de ensaio e o feed local, não o provedor privado.
- O serviço de outro protocolo de verdade: o ensaio só exercita a pergunta antes, com um `latest.yml` que diz outro protocolo. O "depois" segue coberto pelo AT-S11 (serviço falso) e pelos testes da troca.
- A troca automática no app de verdade: só os testes da troca. O ensaio faz a troca manual.
