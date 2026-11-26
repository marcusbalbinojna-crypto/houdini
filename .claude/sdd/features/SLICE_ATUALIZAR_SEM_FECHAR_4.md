# SLICE: ATUALIZAR_SEM_FECHAR 4 - Atualizar não fecha os terminais

> O clique de "Reiniciar para atualizar" mantém os terminais, avisa antes o que fecha mesmo assim e, quando a versão nova traz um serviço de terminais novo, deixa os terminais no serviço anterior e dá ao Marcus o "Trocar para o serviço novo".

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [ATUALIZAR_SEM_FECHAR](./BRAINSTORM_ATUALIZAR_SEM_FECHAR.md) (unidade U4 da "Quebra em unidades", e a questão 6) |
| **Fatia** | 4 (U1 e U2: [DEFINE](./DEFINE_SERVICO_DE_TERMINAIS.md) e [DESIGN](./DESIGN_SERVICO_DE_TERMINAIS.md) do serviço de terminais; U3: [DEFINE](./DEFINE_ATUALIZACAO_DO_APP.md) e [DESIGN](./DESIGN_ATUALIZACAO_DO_APP.md) da atualização, com o "Contrato para a U4") |
| **Data** | 2026-11-26 |
| **Repo / Camada** | orquestrador / `app/` (main, shared, preload, renderer, scripts de release e de ensaio), `README.md` e três documentos SDD. `plugin/`, `app/src/servico/` e os scripts de gancho não mudam |
| **Status** | Entregue. Falta a conferência do Marcus com releases reais (README, "Ações externas do Marcus", passos 7 e 8) |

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
| AT-U4-01 | Orquestrador e worker no serviço, os dois no meio de um turno (o worker num comando de 3 min, o orquestrador em `worker esperar`) | "Reiniciar para atualizar" para a versão N+1 | O app reabre em N+1; os PIDs dos dois `claude.exe` e o do serviço são os mesmos; toda linha da tela de antes acima da área viva está na de depois (a área viva são as 8 últimas linhas: contador do comando, spinner, caixa de texto e rodapé, que mudam sozinhos a cada segundo; o "●" da ferramenta em andamento pisca e não conta); o `worker esperar` aberto antes do clique volta depois dele, sem erro, e os dois agentes terminam o turno ("ok, worker", "ok, orquestrador") nos mesmos processos. Falha se algum PID mudar ou se o esperar voltar com erro |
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
| R | Retrabalho da revisão independente (FAIL, revisao-u4.md) | worker Claude | `cliente.ts`, `troca.ts` (+ `trocaComCliente.test.ts`), `index.ts`, `shared/servico.ts`, `updater.ts`, `release-util.mjs`/`release.mjs`/`servico-do-build.mjs`, `ensaio-atualizacao.mjs`. Achados 1 e 3: o portão da troca passou do `conexao()` para o `spawn` do cliente (`antesDeAbrir`), fechado do "Trocar agora" ao fim do `procurarDeNovo`; terminal ainda não aberto não é derrubado por `cair()`. Achado 2: a troca não espera a si mesma; erro ou queda no meio soltam tudo. Achado 4: consulta que falha mantém o serviço da versão achada. Achado 5: ao abrir, troca automática antes da retomada (`retomarAoAbrir`). Achado 6: testes do `tentadas`, do portão e com o cliente real. Achado 7: texto do AT-U4-01. Achado 8: limpeza do ensaio pela árvore de processos. Achado 9: textos com a preferência "app", `naoSaiu` e o fim do "trocando". AT-U4-09: a release não promove sem o campo no rascunho. Achado novo, no ensaio do retrabalho: logo depois de o processo do anterior sair, o pipe dele ainda fechava no aperto de mão; a procura dava "sem resposta" e o app ficava sem serviço e sem caixa. Agora a troca espera o pipe sumir (até 5 s) e, se não sumir, mostra a caixa. Verificação: `npm run check` 1.056 + 45; aceite 17/17; plugin 72/72; ensaio completo (A, B e C) com A e B passando e a troca falhando pelo pipe; depois da correção, ensaio C 23/23, com limpeza completa e o Houdini no PID 17016. Relato: `retrabalho-u4-relato.md` |

## Verificação

Rodadas finais (26/11/2026, depois da pausa da noite):

```text
$ cd app && npm run check
> tsc -p tsconfig.node.json --noEmit && tsc -p tsconfig.web.json --noEmit
 Test Files  69 passed (69)
      Tests  1045 passed (1045)
ℹ tests 40   ℹ pass 40   ℹ fail 0          (node --test "scripts/*.test.mjs")

$ npm run build && npm run aceite -- servico
 Test Files  1 passed (1)
      Tests  17 passed (17)

$ node --test plugin/skill/orq/scripts/*.test.mjs
ℹ tests 72   ℹ pass 72   ℹ fail 0

$ npm run ensaio:atualizacao            (A, B e C, rodada completa 4)
47 de 47 conferências passaram
```

| Check | Resultado |
|-------|-----------|
| Typecheck | ✅ sem erro |
| Testes | ✅ vitest 1.045 de 1.045; scripts 40 de 40; aceite do serviço 17 de 17; plugin 72 de 72. O AT-U22 (tempo do tracker de uso) falhou uma vez com o ensaio rodando ao lado; isolado, 21 de 21, e passou nas rodadas seguintes do `check` |
| AT-U4-01 | ✅ Ensaio C, com o Claude Code de verdade: orquestrador no `worker esperar` e worker num `ping` de 200 s. "Reiniciar para atualizar" 0.0.1 → 0.0.2 em 13,3 s; serviço 42952 → 42952, orquestrador 55888 → 55888, worker 55972 → 55972; nas telas, só mudaram linhas da área viva (contador e spinner), e as duas telas estão no relatório; o `worker esperar` aberto antes do clique voltou depois dele, sem erro, e os dois responderam "ok, worker" e "ok, orquestrador" nos mesmos processos |
| AT-U4-02 | ✅ Ensaio C: "A atualização fecha 1 terminal de dentro do app (1 com agente trabalhando)."; Cancelar deixa em `pronta`, sem `atualizacao.json`, app aberto; seguir: o terminal volta por `--resume`, um processo só. Ensaio B: a mesma pergunta com o terminal de dentro do app **parado** (D-020) |
| AT-U4-03 | ✅ Ensaio C, com o `latest.yml` dizendo protocolo 2: "A atualização fecha 1 terminal de dentro do app. Depois da atualização, 2 terminais do serviço ficam fora do app."; cancelado, segue `pronta` |
| AT-U4-04 | ✅ `antes.test.ts` (nenhuma pergunta com só terminais no serviço e o mesmo protocolo). No ensaio C, com um terminal de dentro do app, a pergunta da 0.0.3 traz só ele e a nota do serviço novo |
| AT-U4-05 | ✅ Ensaio C: a 0.0.3 (serviço `18d288cad0aa`) adotou o anterior (`2163acd95d3d`), serviço e agentes nos mesmos processos, faixa com **Trocar para o serviço novo** e **Depois** (fotos `c-reaberto-0.0.3.png`, com "Atualizado da v0.0.2 para a v0.0.3.", e `c-aviso-servico-anterior.png`) |
| AT-U4-06 | ✅ Ensaio C: "Trocar para o serviço de terminais desta versão encerra 3 terminais do serviço anterior." → Trocar agora; o anterior saiu, o `18d288cad0aa` subiu, as três sessões voltaram por `--resume`, uma cada, nenhuma "falhou". "Agora não": `troca.test.ts` |
| AT-U4-07 | ✅ `troca.test.ts` (automática só sem terminal vivo, sem perguntar, uma tentativa por serviço). Não exercitada no app de ensaio |
| AT-U4-08 | ✅ `troca.test.ts` (outro protocolo pela mesma troca, sem marcar de novo) e `servico.test.ts` (faixa); AT-S11 do serviço. Não exercitada com um serviço de outro protocolo de verdade |
| AT-U4-09 | ✅ `servicoDoBuild.test.ts` (a mesma geração dos dois lados) e os três builds de ensaio: o `latest.yml` do electron-builder levou `vendor.servicoDeTerminais` (`1/2163acd95d3d` na 0.0.1 e na 0.0.2, `1/18d288cad0aa` na 0.0.3) |
| Ensaios A e B (U3) | ✅ Todos os AT de antes passaram na rodada completa, com a pergunta nova no B (AT-A07 em 13,8 s; AT-A09) |
| Limpeza | ✅ Ensaio Houdini desinstalado; nenhuma pasta, chave, atalho, processo ou serviço do ensaio; `%LOCALAPPDATA%\Houdini` não existe mais. Houdini instalado no PID 17016 do começo ao fim |

Rodadas que falharam no caminho, todas por causa do roteiro, não do app:

1. Procurava a saída do `ping` na tela, que o Claude Code só mostra no fim.
2. Comparava as linhas da área viva da tela (contador e spinner).
3. O ensaio B não respondia a pergunta nova, que aparece mesmo com o terminal parado.
4. O "●" da ferramenta em andamento pisca.
5. Um `worker abrir` feito 0,1 s depois de criar a task foi recusado. O vínculo do orquestrador vem do último retrato do motor; esse comportamento é anterior à U4 (ver "Sobrou para depois").

Cada uma está em `capturas-u4/`, na pasta da task.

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
- Anterior à U4, visto no ensaio: o vínculo do orquestrador vem do último retrato do motor (`estado.ts`, `vinculoDoTerminal`). Um `worker abrir` feito logo depois de `task criar`, antes do próximo ciclo, é recusado com "só o orquestrador de uma task confirmada...". Um orquestrador real leva mais que um ciclo entre os dois; se aparecer, o motor pode reler a task na hora.
