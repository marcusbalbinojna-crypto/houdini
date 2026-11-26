# DEFINE: Atualização do app (U3 de "Atualizar sem fechar")

> O Houdini passa a saber a própria versão, a consultar as releases do repositório no GitHub, a avisar na faixa de cima quando há versão nova, a baixar quando o Marcus pede e, num clique, a fechar, instalar e reabrir na versão nova, sem assistente de instalação. A versão sobe a cada release, por um comando único que o Marcus roda. Unidade U3 do [BRAINSTORM_ATUALIZAR_SEM_FECHAR](./BRAINSTORM_ATUALIZAR_SEM_FECHAR.md). A U4 (garantir, avisar e conferir que a atualização não fecha os terminais) fica fora; esta entrega deixa pronto o contrato que ela consome.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ATUALIZAR_SEM_FECHAR, unidade U3 (documentos `ATUALIZACAO_DO_APP`) |
| **Data** | 25/11/2026 |
| **Versão** | 1.0 |
| **Autor** | Claude (worker da task `atualizar-o-houdini-sem-fechar-os-terminais`) |
| **Origem** | [BRAINSTORM_ATUALIZAR_SEM_FECHAR](./BRAINSTORM_ATUALIZAR_SEM_FECHAR.md): linha U3 da quebra, premissas P11, P12, P13 e P14, questões 1 a 6. Decisões do Marcus: D-002, D-004 (a), D-005 (a), D-006 (a), D-007 (a), D-008 e D-010. Mapa `mapa-orca.md` (§2 e §3) na pasta da task |
| **Vem de** | [SERVICO_DE_TERMINAIS](./DEFINE_SERVICO_DE_TERMINAIS.md) (U1 e U2, integradas na branch `orq/conversa/C-841fb7`): a saída única (`app/src/main/saida.ts`) e o contrato que ela deixou para a U3 |
| **Status** | Pronto para o design (escrito junto: [DESIGN_ATUALIZACAO_DO_APP](./DESIGN_ATUALIZACAO_DO_APP.md)). Seis questões em aberto, todas com a opção adotada; nenhuma impede o build |
| **Clarity Score** | 14/15 |

**Como as premissas são citadas.** "P1" a "P14" são as linhas da tabela "Premissas a conferir" do brainstorm, na ordem em que aparecem (P4 instalador NSIS; P11 e P12 electron-updater; P13 cruzamento com a U3; P14 segredos). "A-S4" é a premissa do `DEFINE_SERVICO_DE_TERMINAIS` sobre o instalador, ainda não testada em execução.

**De onde vêm os fatos de biblioteca.** Documentação atual pelo Context7 em 25/11/2026 (`/websites/electron_build`: "Private GitHub Update Repo", `GithubOptions`, eventos do `autoUpdater`, `verifyUpdateCodeSignature`, "v27 breaking changes"; `/websites/electron-vite_guide`: "Env Variables and Modes"). Onde a documentação não bastou, li o código: o `electron-updater` 6.8.12 baixado com `npm pack` numa pasta temporária (ele ainda não está em `app/node_modules`) e o `app-builder-lib` 26.18.0 e o `electron-publish` de `app/node_modules`. Cada afirmação traz o arquivo e a linha.

---

## Problema

1. **O app não sabe a própria versão.** Ela está fixa em `0.1.0` (`app/package.json:4`) e não aparece em lugar nenhum: nenhum arquivo de `app/src/main` chama `app.getVersion()` (o `app` do Electron só é consultado por `isPackaged`, em `app/src/main/index.ts:33`, `:105` e `:242`), a janela se chama só "Houdini" (`index.ts:70`) e a dica do ícone também (`app/src/main/bandeja.ts:31`).
2. **Não há de onde vir uma versão nova.** O app não tem updater: `electron-updater` não está nas dependências (`app/package.json:21-36`), o `electron-builder.yml` não tem `publish` (`app/electron-builder.yml:1-42`), e o repositório não tem remote (`git remote -v` vazio, conferido nesta worktree em 25/11/2026).
3. **Atualizar é trabalho manual.** Para pegar uma correção o Marcus roda `npm run dist` (`app/package.json:19`), acha `dist/Houdini-Setup-0.1.0.exe` (`app/electron-builder.yml:40`) e passa pelo assistente de instalação (`oneClick: false`, `electron-builder.yml:33`). Como o número não muda, nada distingue o instalador novo do antigo.
4. **O README promete que o app não usa rede** (`README.md:10`). Consultar releases é a primeira ida do app à internet para se atualizar; hoje a única exceção é a cota do Fable (`app/src/main/index.ts:630-631`, `:639`).

O que **já existe** e esta entrega consome: a saída única com os modos `manter` e `encerrar` (`app/src/main/saida.ts:10`, `:47-51`, `:61-93`), o "Reiniciar o Houdini" da bandeja, que fecha e reabre mantendo os terminais do serviço (`bandeja.ts:62-78`), e o estado do serviço de terminais na tela (`app/src/shared/protocolo.ts:316-325`).

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus, usando o app | Trabalha o dia todo no Houdini instalado | Não sabe em que versão está nem se há outra; atualizar exige gerar o instalador, fechar tudo e clicar no assistente |
| Marcus, publicando | Único que publica uma versão | Não há número que suba nem procedimento: cada instalador é `0.1.0` |
| Orquestrador e workers | Agentes abertos no app | A atualização fecha o app; o que acontece com eles depende do caminho de saída usado |
| Quem constrói e testa (worker de build) | Roda o build e os ensaios | Não pode publicar, nem rodar o instalador do Houdini por cima do Houdini real do Marcus |

---

## Vocabulário

| Termo | Significado nesta entrega |
|---|---|
| **Release** | Uma versão publicada no GitHub Releases do repositório do Houdini: a tag `v<versão>`, o instalador `Houdini-Setup-<versão>.exe`, o `.blockmap` e o `latest.yml` |
| **Feed** | De onde o app lê a versão mais nova. Em uso normal, a API do GitHub para a release mais recente do repositório privado. Em ensaio, um servidor local em `127.0.0.1` |
| **Token de leitura** | Token fine-grained do GitHub, só leitura de conteúdo de um único repositório, que vai dentro do app (D-004) |
| **Token de escrita** | Credencial do Marcus que cria a release. Nunca entra no app nem no repositório |
| **Baixar** | Trazer o instalador da versão nova para o cache do updater. Só acontece no clique (D-007) |
| **Reiniciar para atualizar** | A ação final: o app sai pela saída única, o instalador roda em silêncio e reabre o app |
| **Ensaio** | Teste da atualização sem publicar nada e sem tocar no Houdini instalado: feed local e um build de ensaio com outro nome, outra pasta e outro `appId` |

---

## Objetivos

### MUST

| ID | Objetivo |
|---|---|
| M1 | **O app mostra a versão em que está.** A faixa de cima mostra a versão do build, igual à do `app/package.json` com que ele foi gerado. A dica do ícone perto do relógio também |
| M2 | **A versão sobe a cada release e só por ela.** Nenhuma release sai com um número já publicado nem menor que o último. O número segue `MAIOR.MENOR.CORREÇÃO`, e a tag da release é `v<versão>` |
| M3 | **O app consulta ao abrir e a cada 6 horas** (D-007), só consultando: no máximo 3 chamadas à API do GitHub por consulta, nenhum download. O intervalo é medido pelo relógio de parede, para valer depois de o computador dormir |
| M4 | **O aviso aparece na faixa de cima** (D-008): "versão X disponível", com o botão de baixar |
| M5 | **O download só começa no clique** e mostra o andamento. O arquivo baixado é conferido contra o `sha512` publicado na release antes de ficar pronto |
| M6 | **Um clique fecha, instala e reabre.** Com o download pronto, "Reiniciar para atualizar" fecha o app, roda o instalador sem assistente e sem pedir pasta, e reabre o app na versão nova |
| M7 | **Baixar não instala.** Com uma atualização baixada, "Sair", "Reiniciar o Houdini", fechar a janela ou o Windows desligando não instalam nada: só o clique de M6 instala |
| M8 | **O clique passa pela saída única, no modo `manter`.** As sessões vivas ficam marcadas no catálogo e os comandos do orquestrador em andamento terminam (até 10 s) antes de o instalador ser disparado. O clique nunca encerra os terminais do serviço |
| M9 | **Nenhuma sessão se perde nem se duplica na atualização.** Depois que o app reabre, cada sessão que estava viva volta: as do serviço de terminais reanexadas, se o serviço seguiu vivo, ou retomadas por `--resume`, se não seguiu; as de dentro do app (modo `app`), por `--resume`, paradas. Esta entrega não promete nem confere, no Houdini instalado, que o processo é o mesmo: isso é a U4 |
| M10 | **O estado da atualização é um contrato.** A tela lê: sem novidade, consultando, disponível, baixando (com o percentual), pronta, instalando e erro (com o motivo e a etapa que falhou), além da versão atual e de quando foi a última consulta. A ação "reiniciar para atualizar" tem uma entrada só. A U4 consome os dois sem mudá-los |
| M11 | **Falha que aparece, com o motivo e o que fazer.** Token recusado, repositório ou release não encontrados, release incompleta, sem conexão, arquivo que não confere, instalador que não iniciou e instalação que não terminou têm frase própria. Uma falha de rede numa consulta automática não vira alerta na primeira vez: o app tenta de novo antes |
| M12 | **Um comando único publica** (D-005): rodado pelo Marcus, confere as condições, sobe a versão, gera o instalador, publica a release e envia a tag. Enquanto os arquivos sobem, a release fica como rascunho: o app nunca enxerga uma release pela metade. O mesmo comando, em modo de ensaio, faz tudo até antes de publicar, sem tag, sem push e sem deixar a versão alterada |
| M13 | **Os tokens ficam fora do git.** O de leitura vai para o build a partir de um arquivo ignorado pelo git; o de escrita vem do ambiente do Marcus na hora do comando. Nenhum dos dois aparece em log, no estado enviado à tela, no ambiente dos agentes nem em arquivo versionado |
| M14 | **A exceção de rede está escrita.** O README diz que o app consulta e baixa releases do GitHub, quando, o que envia e o que nunca envia, ao lado da exceção que já existe |
| M15 | **Dá para ensaiar sem publicar e sem tocar no Houdini instalado.** O feed é configuração: um arquivo local na pasta de dados pode apontá-lo para um servidor em `127.0.0.1`, e só para lá. O ensaio usa um build com outro nome, outra pasta de dados, outro cache e outro `appId` |
| M16 | **Em desenvolvimento e sem token, o app não vai à rede para isso.** `npm run dev` mostra a versão e "atualização desligada"; um build sem o token de leitura mostra o erro e não faz nenhuma chamada |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | "Procurar atualização agora": clicar na versão, na faixa de cima, consulta fora do ciclo de 6 horas |
| S2 | Com a janela escondida, uma notificação do Windows avisa uma vez por versão nova |
| S3 | Um diário da atualização em arquivo (`atualizacao.log` na pasta de dados), sem token, para diagnosticar uma falha no app instalado, que não tem console |
| S4 | Na primeira abertura depois de uma atualização, o app diz "Houdini atualizado de X para Y" |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Link "o que mudou" abrindo a página da release no navegador. Fica fora |
| C2 | Avisar com antecedência que o token de leitura vai vencer (exigiria uma chamada a mais para ler o cabeçalho de validade). Fica fora: o erro de token recusado já diz o que fazer |

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Versão mostrada na faixa de cima | Igual à do `package.json` do build em 100% das aberturas |
| SC2 | Chamadas de rede por consulta | No máximo 3, só a `api.github.com`; 0 em desenvolvimento e 0 sem token |
| SC3 | Downloads sem clique | 0 |
| SC4 | Instalações sem o clique de "Reiniciar para atualizar" | 0, em qualquer forma de saída |
| SC5 | Do clique ao app reaberto na versão nova | Até 90 s (no Orca, com um instalador de 236 MB, foram 47 s: mapa-orca §3) |
| SC6 | Sessões depois da atualização | 0 perdidas, 0 conversas abertas em dois processos |
| SC7 | Segredos | 0 ocorrências do token de leitura e do de escrita no git, nos logs, no `Estado` e no ambiente dos agentes |
| SC8 | Release incompleta vista pelo app | 0 |
| SC9 | Isolamento do ensaio | 0 arquivos tocados em `%APPDATA%\orquestrador-app`, em `...\Programs\Houdini` e no cache do updater do Houdini instalado |
| SC10 | Regressão | `npm run check` em `app/`, `node --test` em `plugin/skill/orq/scripts` e `npm run aceite -- servico` continuam passando |

---

## Testes de aceite

Todos falham hoje: não há versão que mude, feed, estado nem botão. "Unitário" é `vitest`, com um updater falso. "Ensaio" é o build de ensaio com o feed local (M15). "Real" é o Houdini instalado do Marcus, com releases de verdade, e só ele roda.

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-A01 | App aberto | Olhar a faixa de cima e a dica do ícone | Mostram `v<versão do package.json>` (M1, SC1) |
| AT-A02 | Ensaio: feed com uma versão maior | Abrir o app e esperar até 60 s | A faixa mostra "v9.9.9 disponível" e o botão "Baixar"; o cache do updater está vazio (M3, M4, SC3) |
| AT-A03 | Ensaio: feed com a mesma versão | Abrir o app | Só a versão; a dica diz quando foi a consulta e quando é a próxima (M3) |
| AT-A04 | Unitário, relógio falso | Avançar 6 h; depois simular 8 h de suspensão | Uma consulta 10 s depois de abrir, outra a cada 6 h de relógio de parede, e uma logo depois de acordar; nunca duas ao mesmo tempo (M3) |
| AT-A05 | Ensaio, estado "disponível" | Clicar em "Baixar" | "baixando" com o percentual subindo; ao fim, "Reiniciar para atualizar"; o arquivo no cache tem o `sha512` do `latest.yml` (M5) |
| AT-A06 | Ensaio, estado "pronta" | "Sair" pela bandeja e abrir de novo; repetir com "Reiniciar o Houdini" | Nenhum instalador rodou; o app abre na mesma versão (M7, SC4) |
| AT-A07 | Ensaio com instalador de verdade: build de ensaio 0.0.1 instalado, 0.0.2 no feed | Baixar e clicar em "Reiniciar para atualizar" | O app fecha, nenhum assistente aparece, e o app reabre mostrando `v0.0.2` em até 90 s (M6, SC5) |
| AT-A08 | Unitário | Disparar a ação de instalar | A ordem é: confirmar (se for o caso), gravar o registro pendente, esperar os comandos com efeito, `prepararSaida('manter')`, `quitAndInstall(true, true)`. `encerrarTodos` não é chamado (M8) |
| AT-A09 | Ensaio com instalador de verdade: um terminal no serviço e um de dentro do app | Atualizar pelo clique | Ao reabrir, o do serviço está vivo e reanexado ou, se o serviço caiu, retomado; o de dentro do app volta por `--resume`, parado; nenhuma conversa em dois processos, nenhuma perdida (M9, SC6) |
| AT-A10 | Estado "pronta", um agente trabalhando num terminal de dentro do app | Clicar em "Reiniciar para atualizar" e depois em "Cancelar" | O app pergunta antes, dizendo que aquele agente para; cancelar deixa tudo como estava, em "pronta" (M8) |
| AT-A11 | Ensaio e unitário, um caso por linha: feed fora do ar; token recusado (401); repositório não encontrado (404); release sem `latest.yml`; arquivo com `sha512` diferente | Consultar ou baixar | "erro" com a frase daquele caso e "Tentar de novo", que refaz a etapa que falhou. Com o feed fora do ar numa consulta automática, o alerta só aparece depois de 3 tentativas (M11) |
| AT-A12 | Unitário e ensaio: o instalador não inicia (arquivo apagado do cache antes do clique) | Clicar em "Reiniciar para atualizar" | O app continua aberto, nenhuma saída começa, e o estado é "erro" na etapa de download, "o instalador baixado não está mais no disco; baixe de novo", como no Padrão 3 do design; o instalador que não dispara depois de a saída começar a desfaz (os avisos de worker parado voltam a sair, a janela continua escondendo ao fechar) e fica em "erro" na etapa de instalação (M11) |
| AT-A13 | Ensaio: instalador falso que não instala nada | Clicar e abrir o app à mão | "A instalação da versão 9.9.9 não terminou; o Houdini segue na X", com "Tentar de novo" (M11) |
| AT-A14 | Build sem o arquivo do token de leitura | Abrir o app, com a rede monitorada | Nenhuma chamada; "erro: este build não tem o token de leitura das releases" (M16, SC2) |
| AT-A15 | `npm run dev` | Abrir | A versão aparece; "atualização desligada em desenvolvimento"; nenhuma chamada (M16) |
| AT-A16 | Build com um token de teste; app aberto com um terminal | Procurar o token em `git grep`, no `out/renderer`, no `out/preload`, no `atualizacao.log`, no `Estado` e no ambiente do terminal | Só aparece em `out/main`; em nenhum dos outros lugares (M13, SC7) |
| AT-A17 | Repositório de trabalho com uma mudança não commitada; depois limpo | `npm run release -- --ensaio` | Suja: recusa e não muda nada. Limpa: confere, sobe a versão, gera `dist/Houdini-Setup-<nova>.exe` e `dist/latest.yml`, não cria tag, não faz push, não publica, e devolve `package.json` à versão anterior (M12) |
| AT-A18 | Unitário do comando de release, com a API do GitHub falsa | Falhar o envio do segundo arquivo | A release continua rascunho; nada é promovido; a mensagem diz onde parou e como retomar (M12, SC8) |
| AT-A19 | Ensaio | Gravar no arquivo local um feed fora de `127.0.0.1` | O app recusa o feed, mostra o erro e não consulta (M15) |
| AT-A20 | Ensaio completo | Conferir, antes e depois, `%APPDATA%\orquestrador-app`, `...\Programs\Houdini` e o cache do updater do Houdini | Sem nenhuma mudança (M15, SC9) |
| AT-A21 | **Real, pelo Marcus:** repositório criado, versão N com a U3 instalada à mão, versão N+1 publicada com `npm run release` | Abrir o app (ou "Procurar atualização agora"), "Baixar", "Reiniciar para atualizar" | A faixa de cima mostra "N+1 disponível", o download termina, o app fecha, instala sem assistente e reabre mostrando N+1; as sessões que estavam abertas voltam (M1 a M9) |
| AT-A22 | README | Ler a seção de requisitos e a de atualização | A exceção de rede, o que é enviado, o procedimento de release, os dois tokens e o ensaio estão escritos (M14) |

---

## Decisões do Marcus já tomadas

| Decisão | Resposta | Onde entra |
|---|---|---|
| D-002 | A versão nova vem de releases no GitHub | M3, M12 |
| D-004 | (a) Repositório privado, com token de leitura dentro do app | M13; DESIGN, Decisões 105 e 106 |
| D-005 | (a) Um comando único, rodado pelo Marcus, sobe a versão, gera e publica | M2, M12 |
| D-006 | (a) "Sair" encerra tudo; "Reiniciar o Houdini" mantém os terminais. Atualizar usa esse mesmo caminho | M8 |
| D-007 | (a) Consulta ao abrir e a cada 6 h; baixa no clique | M3, M5 |
| D-008 | "Na faixa de cima, onde está informando que o Orca está fechado" | M1, M4; questão 1 |
| D-010 | U1, U2, U3 e U4 em sequência | U1 e U2 já estão no código que esta entrega muda |

---

## Fora do escopo

- **U4:** conferir, no Houdini instalado, que os agentes atravessam a atualização com o mesmo processo; a regra do que o botão avisa antes de seguir (terminal de dentro do app, serviço de protocolo incompatível, serviço sem resposta); o aviso, depois da atualização, de que os terminais seguem no serviço da versão anterior; a seção final do README e a marca "substituída por" nas Decisões 15 a 18 do `DESIGN_ORQUESTRADOR_TERMINAL`. Esta entrega só pergunta antes quando há agente trabalhando dentro do app, com a pergunta que o "Reiniciar o Houdini" já faz.
- **Criar o repositório no GitHub, enviar o código e publicar releases:** ações do Marcus. Os passos estão no DESIGN, marcados como ação externa. Nenhum worker roda `npm run release` sem `--ensaio`, nem `git push`.
- **Download diferencial, canal de pré-release, atraso de atualização, escolher build, voltar à versão anterior** (YAGNI do brainstorm).
- **Baixar e instalar sozinho**, sem clique.
- **Assinatura de código do instalador.**
- **Build e release no GitHub Actions.**
- **Atualizar a skill `orq` instalada junto com o app:** o "Instalar a skill" já existe.
- **Atualizar o serviço de terminais a quente.** Ele segue a regra da U1: a geração nova sobe quando a antiga fica sem terminais.
- **Mac e Linux.**

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | Em repositório privado, o `electron-updater` só lê o feed com um token, pela API do GitHub, e a documentação trata esse provedor como "só para casos muito especiais" (Context7 `/websites/electron_build`, "Private GitHub Update Repo") | Decidido na D-004. O token é passado ao configurar o feed, nunca por variável de ambiente, que os agentes herdariam |
| Técnica | A API de "release mais recente" não devolve rascunho nem pré-release | A release só aparece para o app quando é promovida; o comando de release usa isso para nunca expor uma release pela metade |
| Técnica | Por padrão o `electron-updater` baixa sozinho e instala ao sair (`autoDownload` e `autoInstallOnAppQuit` verdadeiros: `out/AppUpdater.js:110`, `:115` do 6.8.12) | Os dois são desligados; M7 tem teste próprio |
| Técnica | O instalador é assistido (`oneClick: false`, `app/electron-builder.yml:33`): só instala em silêncio e reabre com `quitAndInstall(true, true)` (P11; `out/NsisUpdater.js:107-113`; `app/node_modules/app-builder-lib/templates/nsis/installSection.nsh:104-109`) | A chamada é sempre essa |
| Técnica | O instalador é disparado antes de o app sair (`out/BaseUpdater.js:13-23`) e fecha, cerca de 1,3 s depois, os processos de dentro da pasta instalada (`app/node_modules/app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh:108-118`, `:127`) | Marcar o catálogo e esperar os comandos acontece antes de disparar o instalador (M8) |
| Técnica | O instalador não tem assinatura de código | A conferência de assinatura do updater é desligada de propósito e isso fica registrado; a integridade vem do `sha512` da release e do HTTPS |
| Técnica | O `electron-updater` da linha 6.8 usa `quitAndInstall(isSilent, isForceRunAfter)` posicional; a linha 7 troca por um objeto e ignora os booleanos em silêncio (P12) | A dependência fica presa em `^6.8.12`; subir de linha é uma mudança deliberada |
| Técnica | O serviço de terminais roda de fora da pasta instalada, com outro nome de executável (U1) | O instalador, pelo que o script dele diz, não o alcança (P4). Isso nunca foi rodado: A-S4 continua aberta |
| Processo | O Houdini instalado é a ferramenta de trabalho do Marcus | Nenhum teste nem ensaio roda o instalador do Houdini, usa a pasta de dados real ou o cache do updater real |
| Processo | Publicar, criar o repositório e enviar código são ações do Marcus | O build entrega o comando e o ensaio; a conferência real (AT-A21) é dele |
| Processo | A versão instalada hoje (0.1.0) não tem updater | A primeira versão com a U3 é instalada à mão. A conferência real precisa de duas releases: N, instalada à mão, e N+1, pelo botão |
| Processo | Uma dependência nova: `electron-updater`. Nenhuma outra | - |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron em `app/` |
| **Camadas** | Módulo novo `app/src/main/atualizacao/` (configuração, máquina de estados, motivos, serviço, adaptador do updater) → `saida.ts` e `bandeja.ts` (o clique) → `estado.ts` (o retrato) → `ipc.ts` e `preload` (três ações) → `App.tsx` (o item na faixa de cima); `app/scripts/` (release e ensaio); `electron-builder.yml`; `README.md` | Detalhe no DESIGN |
| **KB** | Nenhuma da KB do projeto. Documentação atual pelo Context7 e leitura do código das bibliotecas (ver "De onde vêm os fatos de biblioteca") | - |
| **Banco** | Nenhum | Dois arquivos novos na pasta de dados |
| **Dependências novas** | `electron-updater` `^6.8.12` | A mesma linha que o Orca usa (mapa-orca §1) |
| **`plugin/`** | Não muda | - |

---

## Contrato de dados

### Inventário de origem

| Origem | Onde | Situação hoje |
|---|---|---|
| Versão do app | `app/package.json:4` | Fixa em `0.1.0` |
| Configuração do instalador | `app/electron-builder.yml` | Sem `publish`: o build não gera `app-update.yml` nem `latest.yml` (P11, item c) |
| Saída do app | `app/src/main/saida.ts` | `prepararSaida(modo)` e `sair(modo, depois?: 'reabrir')` |
| Estado para a tela | `app/src/shared/protocolo.ts:327-345` | `Estado`, com `servico` opcional; sem nada de versão |
| Releases | GitHub | Não existem: o repositório ainda não foi criado |

### Contrato consumido de U1 e U2

| Item | Onde | Uso |
|---|---|---|
| Saída única | `app/src/main/saida.ts:47-51`, `:61-93` | O clique sai por `sair('manter', ...)`: espera os comandos com efeito (`:77-78`) e prepara a saída (`:79`) antes de qualquer coisa |
| Pergunta antes de reiniciar | `app/src/main/bandeja.ts:62-78` | A mesma pergunta, quando há agente trabalhando dentro do app |
| `before-quit` que não encerra | `app/src/main/index.ts:715-725` | O `app.quit()` do updater cai aqui e acha a saída já preparada |
| Estado do serviço | `Estado.servico` (`protocolo.ts:316-325`) | A U4 combina com o estado da atualização |

### Contrato entregue pela U3 (consumido pela U4)

| Item | Onde | Conteúdo |
|---|---|---|
| Estado da atualização | `Estado.atualizacao` (`EstadoDaAtualizacao`, em `app/src/shared/protocolo.ts`) | Versão atual; situação (`desligada`, `sem-novidade`, `consultando`, `disponivel`, `baixando`, `pronta`, `instalando`, `erro`); versão nova; percentual; motivo e etapa do erro; última e próxima consulta; origem do feed; `atualizadaDe` (a versão anterior, na primeira execução depois de uma atualização) |
| Ação "reiniciar para atualizar" | `window.orq.reiniciarParaAtualizar()` → `atualizacao.instalar` → uma função só no processo principal | Sequência fixa: só em `pronta`; pergunta (o ponto que a U4 troca pela regra dela); registro pendente; saída única no modo `manter`; instalador em silêncio com reabertura |
| Ponto de extensão da pergunta | `antesDeInstalar(): Promise<boolean>` | Na U3, a pergunta do "Reiniciar o Houdini". A U4 põe ali o que vai fechar e por quê |
| Registro pendente | `atualizacao.json` na pasta de dados | `{ v: 1, instalando: { de, para, em } }`, gravado antes de sair e conferido ao abrir |
| Feed como configuração | `publish` em `app/electron-builder.yml`; `atualizacao.local.json` na pasta de dados | Dono e nome do repositório no build; token trocável e feed de ensaio (só `127.0.0.1`) no arquivo local |
| Regra de versão e procedimento de release | `app/scripts/release.mjs`; README | M2 e M12 |

### Atualidade, completude e linhagem

A verdade sobre a versão instalada é o `package.json` empacotado (`app.getVersion()`). A verdade sobre a mais nova é a release publicada mais recente do repositório. O estado da atualização vive em memória e é refeito a cada abertura por uma consulta; o que atravessa a saída do app é só o registro pendente e o instalador no cache do updater, que o `electron-updater` revalida pelo `sha512` antes de reaproveitar.

---

## Premissas

Conferidas (brainstorm e este define, em 25/11/2026):

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-A1 | `quitAndInstall(true, true)` instala em silêncio, na mesma pasta, e reabre o app, com o instalador assistido | O clique abriria o assistente ou não reabriria | [ ] P11, pela leitura (`out/NsisUpdater.js:107-113`; `installSection.nsh:104-109`; `multiUser.nsh:26-28`; `common.nsh:123-131`). **Nunca rodado**: o AT-A07 é a primeira execução |
| A-A2 | Sem certificado, o updater aceita o instalador | A atualização seria recusada | [x] Pela leitura: só confere se o `app-update.yml` traz `publisherName` (`out/NsisUpdater.js:84-100`), e o electron-builder só o grava quando a conferência está ligada e há certificado (`app-builder-lib/out/publish/PublishManager.js:202-207`; `out/winPackager.js:26-28`) |
| A-A3 | `electron-updater` 6.8.12 é a linha compatível com o `electron-builder` 26.18.0 e usa `quitAndInstall` posicional | Chamada errada, ignorada em silêncio | [x] P12; reconferido: `npm view electron-updater dist-tags` dá `v26: 6.8.12`, e `out/BaseUpdater.d.ts:9` é posicional |
| A-A4 | Com um token nas opções do feed, o updater usa o provedor privado, que fala com `api.github.com` e manda o token só no cabeçalho | O token teria de ir em variável de ambiente | [x] Lido: `out/providerFactory.js:24-29`; `out/providers/PrivateGitHubProvider.js:13`, `:49-54`, `:77-79` |
| A-A5 | O instalador não alcança o serviço de terminais | A atualização derrubaria os agentes do serviço; as sessões voltariam por `--resume` (M9 continua valendo) | [ ] A-S4 do `DEFINE_SERVICO_DE_TERMINAIS`: pela leitura do script (`allowOnlyOneInstallerInstance.nsh:66`, `:94`), não rodado. O AT-A09 é a primeira execução, sobre o build de ensaio |
| A-A6 | Variáveis `MAIN_VITE_*` de `.env.local` chegam só ao processo principal | O token iria para a tela | [x] Documentação (`/websites/electron-vite_guide`, "Env Variables and Modes"). O AT-A16 confere no build |

Novas, a conferir no passo 0 do build:

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-A7 | Um build com `extraMetadata.name` diferente usa outra pasta de dados e outro cache do updater (`<nome>-updater`, `app-builder-lib/out/appInfo.js:126`), e com outro `productName` instala em outra pasta | O ensaio com instalador de verdade tocaria no Houdini real: não é rodado | [x] Passo 0 (25/11/2026): o build de ensaio (alvo NSIS, `-c.extraMetadata.name=houdini-ensaio`, `-c.productName="Ensaio Houdini"`) traz `name: houdini-ensaio` no `package.json` do `app.asar` e `updaterCacheDirName: houdini-ensaio-updater` no `app-update.yml`, sem `publisherName`. Com `--dir` o `app-update.yml` não é gerado: o ensaio usa o `win-unpacked` do alvo NSIS. O `nsis.shortcutName` e o `nsis.uninstallDisplayName` (hoje "Houdini") também precisam ser trocados no ensaio, ou o atalho do menu Iniciar do Houdini real seria sobrescrito e apagado |
| A-A8 | O `electron-vite` 6 grava o valor de `import.meta.env.MAIN_VITE_*` em `out/main` no build | O app instalado ficaria sem token | [x] Passo 0 (25/11/2026): com `MAIN_VITE_ATUALIZACAO_TOKEN` de teste em `app/.env.local`, `electron-vite build` grava o valor só em `out/main/index.js`; nenhuma ocorrência em `out/preload` nem em `out/renderer` |
| A-A9 | O updater funciona num build empacotado não instalado (`win-unpacked`), até o estado "pronta" | O ensaio sem instalador precisaria instalar | [x] Passo 0 (25/11/2026): um app mínimo com o `electron-updater` 6.8.12, empacotado (alvo NSIS) e aberto do `win-unpacked` sem instalar, com feed `generic` em `127.0.0.1`: `isPackaged` verdadeiro, consulta (`latest.yml`), download e `update-downloaded`, com o arquivo em `%LOCALAPPDATA%<nome>-updaterpending`. Duas chamadas ao feed. Tudo apagado depois |
| A-A10 | Um arquivo baixado pelo updater e executado por ele não dispara o SmartScreen | O clique abriria uma caixa do Windows | [ ] só o AT-A07 e o AT-A21 mostram |

Reconferência no passo 0 (25/11/2026), no `electron-updater` 6.8.12 instalado em `app/node_modules` (`npm view electron-updater dist-tags`: `latest: 6.8.11`, `v26: 6.8.12`): as linhas citadas valem, com deslocamentos de uma a quatro linhas e o mesmo comportamento. `AppUpdater.js:110`, `:115` e `:278-281`; `BaseUpdater.js:13-27` (`quitAndInstall`), `:43-68` (`install`, erro "No update filepath" antes de disparar) e `:69-91` (`addQuitHandler`, que não instala com `autoInstallOnAppQuit` falso); `NsisUpdater.js:84-100` (`verifySignature`) e `:101-148` (`doInstall`: `--updated`, `/S`, `--force-run` em `:107-113`); `providerFactory.js:24-29`; `PrivateGitHubProvider.js:13`, `:52`, `:74`; `builder-util-runtime/out/httpExecutor.js:431`; `app-builder-lib/out/appInfo.js:126`. Um achado a mais: o disparo do instalador é assíncrono (`spawnLog`); um arquivo apagado do cache não gera `error` durante `quitAndInstall` e o app sairia sem instalar. Por isso o clique confere o arquivo antes (Decisão 110, passo 2.1).

Só conferíveis com o repositório criado (ação do Marcus):

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-A11 | Um token fine-grained com "Contents: Read-only" num repositório lê `/releases/latest` e baixa os arquivos da release | O token precisaria de outra permissão | [ ] A documentação do electron-builder diz que "Contents" basta (`/websites/electron_build`, "publish"). O AT-A21 confere |
| A-A12 | As mensagens de erro do provedor privado permitem distinguir token recusado, não encontrado e sem conexão | Esses casos cairiam na frase genérica, com o texto original | [ ] `PrivateGitHubProvider.js:73-75` embrulha tudo num código só, com a mensagem original dentro. O AT-A21 e um teste com token inválido conferem |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Quatro causas, com arquivo e linha |
| Usuários | 3 | O Marcus nos dois papéis, os agentes e quem testa |
| Objetivos | 3 | Seis decisões do Marcus já tomadas; cada nota técnica do brainstorm virou objetivo ou restrição |
| Sucesso | 3 | Contagens e tempos conferíveis; 22 testes de aceite, com o que só o Marcus roda separado |
| Escopo | 2 | A fronteira com a U4 está escrita, mas passa por dentro do clique: a U3 usa o caminho que mantém os terminais sem conferi-lo no instalado. Seis questões abertas, nenhuma impeditiva |
| **Total** | **14/15** | |

---

## Questões em aberto

As perguntas que o `/define` e o `/design` fariam ao Marcus. Cada uma já tem a opção adotada nos documentos e pode ser revista sem mudar o resto.

1. **Onde, exatamente, é a "faixa de cima" da D-008.** A faixa larga "O Orca não está aberto" saiu do app em 24/11/2026 (commit `9055886`). Hoje quem informa que o Orca está fechado é o item `ORCA fechado` da faixa de status do topo (`app/src/renderer/src/App.tsx:49-51`, dentro de `FaixaDeStatus`, `:42-66`, na barra do topo, `:212`).
   - (a) **Decidido pelo Marcus (D-013):** na faixa de status do topo, como último item à direita, onde hoje aparece "ORCA fechado". A versão aparece sempre; o item cresce quando há o que fazer (`app/src/renderer/src/estilo.css:286-298`).
   - (b) A versão na faixa de status e, quando há atualização, uma faixa larga logo abaixo do topo, como a de "Instalar a skill" (`App.tsx:150-157`). Mais visível, ocupa uma linha da janela.
2. **Nome e dono do repositório no GitHub.** Preciso deles para preencher o `publish`. **Decidido pelo Marcus (D-014):** `marcusbalbinojna-crypto/houdini`, privado.
3. **O build pode rodar um instalador de ensaio?** Para conferir o clique de verdade antes das suas duas releases reais, o build geraria e instalaria um app de ensaio, "Ensaio Houdini", com outro `appId`, outra pasta (`...\Programs\Ensaio Houdini`), outra pasta de dados e outro cache. Ele cria uma entrada no menu Iniciar e é desinstalado no fim.
   - (a) **Decidido pelo Marcus (D-015): sim**, o build pode instalar e desinstalar o "Ensaio Houdini" (ensaio B da Decisão 115).
   - (b) Não: o build ensaia só até "pronta" e com um instalador falso; a primeira execução real é a sua (AT-A21).
4. **A pergunta antes de reiniciar, nesta unidade.** **Decidido pelo Marcus (D-016):** o clique em atualizar faz a mesma pergunta do "Reiniciar o Houdini" quando há agente trabalhando num terminal de dentro do app.
5. **De qual branch sai uma release.** **Decidido pelo Marcus (D-017):** a release sai só da `main`, limpa e igual ao remoto.
6. **Como o comando de release pega o token de escrita.** **Decidido pelo Marcus (D-018):** do `gh auth token` ou da variável `GITHUB_RELEASE_TOKEN`, se ela existir.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 25/11/2026 | Claude (worker) | Versão inicial da U3, a partir do brainstorm, das decisões D-002 a D-010 e do código com U1 e U2 integradas (commit `c5a0eee`) |

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_ATUALIZACAO_DO_APP.md`, começando pelo passo 0 (A-A7, A-A8, A-A9). Em paralelo, as ações externas do Marcus (DESIGN, "Ações externas do Marcus"). Depois do build e do ensaio, a conferência real (AT-A21) com duas releases.
