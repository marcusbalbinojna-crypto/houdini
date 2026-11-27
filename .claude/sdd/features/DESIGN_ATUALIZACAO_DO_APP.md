# DESIGN: Atualização do app (U3 de "Atualizar sem fechar")

> Desenho técnico da U3: a versão que sobe a cada release, a consulta às releases do repositório privado no GitHub, o estado que a tela lê, o download no clique, o clique que sai pela saída única e instala em silêncio, o comando único de release e o ensaio que não publica nem toca no Houdini instalado. A U4 fica fora; o contrato que ela consome está em "Contrato para a U4".

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ATUALIZAR_SEM_FECHAR, unidade U3 (documentos `ATUALIZACAO_DO_APP`) |
| **Data** | 25/11/2026 |
| **Versão** | 1.0 |
| **Autor** | Claude (worker da task `atualizar-o-houdini-sem-fechar-os-terminais`) |
| **DEFINE** | [DEFINE_ATUALIZACAO_DO_APP.md](./DEFINE_ATUALIZACAO_DO_APP.md) (v1.0) |
| **Etapa anterior** | [DESIGN_SERVICO_DE_TERMINAIS.md](./DESIGN_SERVICO_DE_TERMINAIS.md) termina na Decisão 102; as deste documento começam na 103. A Decisão 96 (saída única) continua valendo e ganha um terceiro desfecho (Decisão 110) |
| **Repositório / Camada** | `orquestrador` / `app/` (main, shared, preload, renderer, scripts, configuração do instalador) e `README.md`. `plugin/` e `app/src/servico/` **não mudam** |
| **Status** | Pronto para o build. Dois valores esperam o Marcus e estão isolados num item do manifesto: o dono e o nome do repositório (questão 2 do DEFINE) |
| **Quem faz o build** | `/workflow:build` no `claude-opus-5-5` `high` (sugestão da quebra do brainstorm), numa sessão só |

"P1" a "P14" são as premissas conferidas do brainstorm; "A-A1" a "A-A12", as do DEFINE. As citações de `out/...` sem outro caminho são do `electron-updater` 6.8.12, lido de um `npm pack` numa pasta temporária em 25/11/2026: ele ainda não está em `app/node_modules`, e o passo 0 do build reconfere as linhas na versão que instalar.

---

## Visão geral

```text
 GITHUB (repositório privado, D-004)                    MÁQUINA DO MARCUS, PUBLICANDO
 ┌───────────────────────────────────┐   npm run release   ┌──────────────────────────────┐
 │ release vX.Y.Z                    │◄────────────────────│ app/scripts/release.mjs      │
 │   Houdini-Setup-X.Y.Z.exe         │  rascunho → confere │  confere, sobe a versão,     │
 │   Houdini-Setup-X.Y.Z.exe.blockmap│  → tag → promove    │  gera, publica, envia a tag  │
 │   latest.yml (versão, sha512)     │  (token de escrita, │  (token de escrita: só no    │
 └───────────────┬───────────────────┘   fora do git)      │   ambiente do comando)       │
                 │ api.github.com, token de leitura no cabeçalho
                 │ ao abrir + a cada 6 h: até 3 chamadas; download só no clique
 ┌───────────────▼──────────────────────────────────────────────────────────────────────┐
 │ Houdini.exe (processo principal)                                                     │
 │  atualizacao/updater.ts ── electron-updater (único arquivo que o importa)            │
 │  atualizacao/servico.ts ── agenda, ações, registro pendente                          │
 │      ├─ config.ts   (feed: build + atualizacao.local.json, só 127.0.0.1)             │
 │      ├─ maquina.ts  (estado: função pura)     ├─ motivos.ts (erro → frase, sem token)│
 │      └─ pendente.ts (atualizacao.json)                                               │
 │  estado.ts ── Estado.atualizacao ──► janela: item na faixa de status do topo (D-008) │
 │  ipc.ts ◄── procurar | baixar | reiniciarParaAtualizar                               │
 │  clique: servico.instalar → bandeja (pergunta) → saida.sair('manter', 'instalar')    │
 │            espera comandos (10 s) → prepararSaida('manter') → quitAndInstall(true,true)│
 └───────────────┬──────────────────────────────────────────────────────────────────────┘
                 │ o instalador (NSIS, silencioso) fecha o que roda de ...\Programs\Houdini,
                 │ troca os arquivos e reabre o app
 ┌───────────────▼──────────────────────────────────────────────────────────────────────┐
 │ terminais.exe (serviço de terminais, U1/U2)  %LOCALAPPDATA%\Houdini\servico\...      │
 │   fora da pasta instalada: o instalador não o procura. O app novo o adota e reanexa. │
 └──────────────────────────────────────────────────────────────────────────────────────┘
```

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Estado da atualização | O tipo que a tela lê e que a U4 consome | `app/src/shared/protocolo.ts` |
| Máquina de estados | Função pura: estado + evento → estado | `app/src/main/atualizacao/maquina.ts` (novo) |
| Motivos | Erro do updater → frase para o Marcus e etapa; apaga qualquer token do texto | `app/src/main/atualizacao/motivos.ts` (novo) |
| Configuração do feed | Dono e repositório do build, token, arquivo local, guarda de `127.0.0.1` | `app/src/main/atualizacao/feed.ts`, `config.ts` (novos) |
| Registro pendente | `atualizacao.json`: o que estava sendo instalado, conferido ao abrir | `app/src/main/atualizacao/pendente.ts` (novo) |
| Serviço da atualização | Agenda (ao abrir e a cada 6 h), ações, repetição quieta, notificação | `app/src/main/atualizacao/servico.ts` (novo) |
| Adaptador do updater | Único arquivo que importa o `electron-updater`; configura e traduz os eventos | `app/src/main/atualizacao/updater.ts` (novo) |
| Saída | Terceiro desfecho de `sair`: `instalar` | `app/src/main/saida.ts`, `bandeja.ts`, `terminais/sessoesDoApp.ts` |
| Tela | Item da versão e da atualização na faixa de status do topo | `app/src/renderer/src/App.tsx`, `estilo.css` |
| Release | O comando único e o modo de ensaio | `app/scripts/release.mjs`, `release-util.mjs` (novos) |
| Ensaio | Feed local e roteiro com o build de ensaio | `app/scripts/feed-local.mjs`, `ensaio-atualizacao.mjs` (novos) |

---

## Requisito → arquivo e função

| Req. | Arquivo | Função ou tipo que muda |
|---|---|---|
| M1 | `atualizacao/servico.ts`, `shared/protocolo.ts`, `App.tsx`, `bandeja.ts` | `EstadoDaAtualizacao.versao` (de `app.getVersion()`); `ItemDaAtualizacao`; dica do ícone |
| M2, M12 | `scripts/release.mjs`, `release-util.mjs`, `package.json` | `proximaVersao`, `conferirCondicoes`, passos do comando; scripts `release` e `release:ensaio` |
| M3 | `atualizacao/servico.ts` | `iniciar` (10 s depois de abrir), batida de 10 min que compara o relógio de parede com a última consulta |
| M4 | `shared/atualizacao.ts`, `App.tsx`, `estilo.css` | `textoDaAtualizacao` (pura, com teste), `ItemDaAtualizacao` |
| M5 | `atualizacao/updater.ts`, `servico.ts` | `autoDownload = false`; `baixar()`; evento `baixando` com o percentual |
| M6, M8 | `atualizacao/servico.ts`, `main/saida.ts`, `bandeja.ts`, `index.ts` | `instalar()`; `sair('manter', 'instalar')`; `reiniciar('instalar')` |
| M7 | `atualizacao/updater.ts` | `autoInstallOnAppQuit = false` |
| M9 | `main/saida.ts`, `index.ts` | Modo `manter`; o `before-quit` de hoje (`index.ts:715-725`) |
| M10 | `shared/protocolo.ts`, `main/estado.ts`, `ipc.ts`, `preload/index.ts` | `EstadoDaAtualizacao`; `Estado.atualizacao`; três métodos na `PonteOrq` |
| M11 | `atualizacao/motivos.ts`, `pendente.ts`, `servico.ts` | `motivoDe`; `conferirAoAbrir`; repetição quieta da consulta automática |
| M13 | `.gitignore`, `.env.example`, `atualizacao/config.ts`, `updater.ts`, `motivos.ts` | Token de `.env.local`; `setFeedURL` com o token; `semToken` |
| M14 | `README.md` | Requisitos (`README.md:10`) e seção "Versão e atualização" |
| M15 | `atualizacao/config.ts`, `scripts/feed-local.mjs`, `ensaio-atualizacao.mjs` | `resolverFeed`; `ehLocal`; build de ensaio |
| M16 | `atualizacao/config.ts` | `desligada` fora do app empacotado; erro sem token; nenhuma chamada nos dois |
| S1 | `App.tsx`, `ipc.ts` | Clique na versão chama `procurarAtualizacao` |
| S2 | `atualizacao/servico.ts`, `index.ts` | `notificar` (`index.ts:118-129`), uma vez por versão |
| S3 | `atualizacao/updater.ts` | `logger` gravando `atualizacao.log`, já sem token |
| S4 | `atualizacao/pendente.ts`, `App.tsx` | `atualizadaDe` |

---

## Decisões

### Decisão 103: A versão é a do `app/package.json`, sobe só pelo comando de release e nomeia a tag

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-005) |
| **Data** | 25/11/2026 |

**Contexto:** a versão está fixa em `0.1.0` (`app/package.json:4`) e é ela que o electron-builder põe no nome do instalador (`app/electron-builder.yml:40`) e no `latest.yml`. O updater só oferece uma versão maior que a instalada.

**Escolha:**

- A única fonte é o campo `version` de `app/package.json` (o `package-lock.json` acompanha). O app a lê com `app.getVersion()`, que no app empacotado devolve a do `package.json` que foi junto (`app/electron-builder.yml:12`).
- Formato `MAIOR.MENOR.CORREÇÃO`, sem sufixo. O comando de release aceita `patch` (padrão), `minor`, `major` ou um número explícito, e recusa um número que não seja maior que o atual ou cuja tag já exista, no repositório local ou no remoto.
- A tag é `v<versão>`, que é também o nome que o electron-builder dá à release (`app/node_modules/electron-publish/out/gitHubPublisher.js:38`).
- Ninguém edita o campo à mão: só `npm run release`.
- Primeira versão com a U3: `0.2.0`. A conferência real usa `0.2.0` (instalada à mão) e `0.2.1` (pelo botão).

**Motivo:** um número só, no lugar onde o electron-builder e o Electron já o leem; nada a sincronizar.

**Alternativas descartadas:**
1. Versão pela data ou pelo hash do commit: o `electron-updater` compara por semver.
2. Subir a versão a cada merge: o Marcus decide quando publicar (D-005).

**Consequências:** o commit `chore(release): vX.Y.Z` e a tag são criados pelo comando, na máquina do Marcus (Decisão 112).

---

### Decisão 104: `electron-updater` 6.8, consultando sozinho e baixando e instalando só por pedido

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-002, D-007; P11, P12) |
| **Data** | 25/11/2026 |

**Contexto:** o Orca usa o `electron-updater` `^6.8.12` com `autoDownload` desligado (mapa-orca §1 e §2). Nos padrões da biblioteca, `autoDownload` e `autoInstallOnAppQuit` são verdadeiros (`out/AppUpdater.js:110`, `:115`): depois de baixar, qualquer saída do app com código 0 instalaria em silêncio, sem reabrir (`out/BaseUpdater.js:69-90`).

**Escolha:** dependência `electron-updater` `^6.8.12` (`dependencies`: é carregada pelo app instalado). Num arquivo só, `atualizacao/updater.ts`, o app configura:

| Propriedade | Valor | Por quê |
|---|---|---|
| `autoDownload` | `false` | D-007: baixa no clique |
| `autoInstallOnAppQuit` | `false` | M7: "Sair" e "Reiniciar o Houdini" nunca instalam |
| `disableDifferentialDownload` | `true` | YAGNI do brainstorm; no provedor privado o endereço do arquivo é o da API e o do `.blockmap` não se deriva dele: a tentativa só geraria um erro antes do download inteiro |
| `disableWebInstaller` | `true` | O instalador é completo; cala o aviso de `out/NsisUpdater.js:44-46` |
| `allowDowngrade`, `allowPrerelease` | `false` | Fora do escopo |
| `logger` | Adaptador próprio | S3: grava `atualizacao.log`, já sem token (Decisão 106) |

A linha 6.8 fica presa (`^6.8.12`): a 7 troca os argumentos de `quitAndInstall` por um objeto e ignora os booleanos em silêncio (P12; Context7 `/websites/electron_build`, "v27 breaking changes").

**Motivo:** é a biblioteca que acompanha o electron-builder do projeto (`app/package.json:43`) e a que o Orca prova nesta máquina.

**Alternativas descartadas:**
1. `autoUpdater` nativo do Electron: no Windows exige Squirrel; o instalador do Houdini é NSIS (`app/electron-builder.yml:30`).
2. Updater próprio (baixar o `.exe` e rodá-lo): refaz conferência de `sha512`, cache e disparo do instalador.

**Consequências:** o `electron-updater` traz `builder-util-runtime`, `js-yaml`, `semver`, `fs-extra`, `lazy-val`, `lodash.escaperegexp`, `lodash.isequal` e `tiny-typed-emitter` para dentro do app (lido do `package.json` da 6.8.12). Subir para a linha 7 é uma mudança deliberada, com a chamada de `quitAndInstall` revista.

---

### Decisão 105: O feed é a API do GitHub para o repositório privado, com o token passado ao configurar o feed

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-004 a) |
| **Data** | 25/11/2026 |

**Contexto:** a documentação oferece dois jeitos de ler um repositório privado: a variável `GH_TOKEN` na máquina com a opção `private`, ou o campo `token`, "só para `setFeedURL`" e "nunca em arquivo de configuração" (Context7 `/websites/electron_build`, "Private GitHub Update Repo" e `GithubOptions`). No código: com `private`, o updater lê `GH_TOKEN` ou `GITHUB_TOKEN` do ambiente antes do `token` das opções; havendo token, usa o `PrivateGitHubProvider` (`out/providerFactory.js:24-29`), que fala com `api.github.com` (`out/providers/PrivateGitHubProvider.js:13`), manda o token no cabeçalho `authorization` (`:49-54`) e lê `/repos/<dono>/<repo>/releases/latest` (`:55-63`, `:77-79`).

**Escolha:**

- `autoUpdater.setFeedURL({ provider: 'github', owner, repo, token })`, **sem** `private`. Assim o updater nunca lê `GH_TOKEN` do ambiente do Marcus (que pode ter outro alcance), e o app nunca põe o token em `process.env`.
- `owner` e `repo` são duas constantes em `atualizacao/feed.ts`, iguais ao `publish` do `app/electron-builder.yml`. Um teste lê o YAML e falha se divergirem. Enquanto valerem o marcador `DONO-A-DEFINIR`, o app mostra "o endereço das releases não foi configurado neste build" e não vai à rede.
- Sem token: nenhum `setFeedURL`, nenhuma chamada, estado `erro` com o motivo (M16).
- `/releases/latest` não devolve rascunho nem pré-release: a release só existe para o app depois de promovida (Decisão 112).

**Motivo:** o token não passa pelo ambiente, que todo agente aberto pelo app herdaria (brainstorm, questão 1 a), e a origem do token é uma só.

**Alternativas descartadas:**
1. `GH_TOKEN` com `private: true`: ambiente herdado pelos agentes e pelo serviço de terminais.
2. Ler dono e repositório do `app-update.yml` em tempo de execução: pede um leitor de YAML no app só para dois valores.
3. Provedor `generic` apontando para `releases/latest/download`, como o Orca: só funciona em repositório público.

**Consequências:** cada consulta faz até 3 chamadas à API (documentação, "Private GitHub Update Repo"), autenticadas na conta do Marcus, com limite de 5.000 por hora: quatro consultas por dia não chegam perto. O download sai de `api.github.com/repos/.../releases/assets/<id>` e é redirecionado para o armazenamento do GitHub; o provedor trata o redirecionamento à mão (`PrivateGitHubProvider.js:17-21`).

---

### Decisão 106: O token de leitura: que tipo é, onde fica, como se renova e o que o vazamento permite

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-004 a) |
| **Data** | 25/11/2026 |

**Que tipo é.** Um *fine-grained personal access token* do GitHub, com:

- **Resource owner:** a conta dona do repositório;
- **Repository access:** "Only select repositories", só o repositório do Houdini;
- **Repository permissions:** "Contents: Read-only" (o GitHub acrescenta "Metadata: Read-only"). Nada mais.

A documentação do electron-builder registra que "Contents" basta para as releases (Context7 `/websites/electron_build`, "publish"). A-A11 confere com o token de verdade.

**Onde fica no build, sem ir para o git.**

- Na máquina de quem gera o instalador: `app/.env.local`, com a linha `MAIN_VITE_ATUALIZACAO_TOKEN=github_pat_...`. O `app/.gitignore` ganha `.env.local` e `.env.*.local` (hoje ele só ignora `node_modules/`, `out/`, `dist/` e `*.tsbuildinfo`). Um `app/.env.example`, versionado e sem valor, diz o nome da variável.
- O electron-vite expõe as variáveis `MAIN_VITE_*` só ao processo principal (Context7 `/websites/electron-vite_guide`, "Env Variables and Modes"). O valor fica gravado em `out/main/index.js`, que vai dentro do `app.asar`. Não entra no preload nem no renderer (AT-A16).
- O código lê `import.meta.env.MAIN_VITE_ATUALIZACAO_TOKEN` num lugar só (`index.ts`) e passa por parâmetro: o resto do módulo não conhece a origem, e os testes rodam sem ela.

**Como se renova.** O token vence, e um token vencido dentro do app impede o app de baixar a versão que traria o token novo. Por isso existe o arquivo `atualizacao.local.json` na pasta de dados: se ele traz `token`, esse vale no lugar do embutido. O erro de token recusado diz isso. O arquivo nunca é escrito pelo app.

**Onde ele não aparece.** Nunca vai para `process.env`, para o `Estado`, para a tela, para a linha de comando de processo nenhum. Todo texto que sai do updater (diário e motivo de erro) passa por `semToken`, que troca por `[token]` qualquer sequência `github_pat_...` ou `gh?_...`. O `builder-util-runtime` já omite cabeçalhos sensíveis nas mensagens de erro; o `semToken` é a segunda barreira.

**O risco de alguém extraí-lo, e o que isso permite.**

- Extrair é fácil: o `app.asar` abre com uma ferramenta comum e o token está em texto no `out/main/index.js`. Esconder melhor não protege; o que protege é o alcance do token.
- Com ele, a pessoa **lê tudo o que está naquele repositório**: o código, o histórico (173 commits, com o nome e o e-mail do Marcus como autor, caminhos `C:\Users\<usuario>` e menções a outros projetos: P14), os 377 arquivos de `.claude/` e os instaladores das releases.
- Com ele, a pessoa **não** escreve nada, não publica release, não lê outros repositórios nem a conta, e não alcança nada na máquina do Marcus.
- Na máquina do Marcus o token não acrescenta nada: quem lê o `app.asar` dele já lê o clone do repositório no disco. A exposição real é uma cópia do instalador ou da pasta instalada sair da máquina (backup, envio a outra pessoa). Os instaladores só existem em `dist/` e nas releases privadas.
- Revogar é um clique no GitHub. O app passa a mostrar o erro de token recusado, e um token novo entra pelo arquivo local ou no build seguinte.
- Se um dia o instalador for entregue a outra pessoa, o caminho é outro: releases num repositório só com os instaladores, e o token só para ele. É troca de dois valores (Decisão 105); não é feito agora.

**Alternativas descartadas:**
1. Token num arquivo solto em `resources\`: mesma exposição, e fora do mecanismo de variáveis que o electron-vite já tem.
2. Token só na pasta de dados, sem ir no build: contraria a D-004 ("dentro do app") e exigiria um passo manual em cada instalação nova.
3. Token clássico (`repo`): alcança todos os repositórios da conta, com escrita.

**Consequências:** um build sem `.env.local` não se atualiza e diz por quê. O comando de release recusa gerar uma versão assim.

---

### Decisão 107: Instalador sem assinatura: a conferência de assinatura do updater é desligada de propósito

| Atributo | Valor |
|---|---|
| **Status** | Aceita (YAGNI do brainstorm; P11) |
| **Data** | 25/11/2026 |

**Contexto:** no Windows, o updater confere a assinatura do instalador baixado contra o `publisherName` do `app-update.yml` (`out/NsisUpdater.js:84-100`). O electron-builder só grava esse campo quando a conferência está ligada e há certificado (`app/node_modules/app-builder-lib/out/publish/PublishManager.js:202-207`; `out/winPackager.js:26-28`). O Houdini não tem certificado (`app/electron-builder.yml:29-31`). A documentação diz para desligar a opção só quando as atualizações não são assinadas (Context7 `/websites/electron_build`, `verifyUpdateCodeSignature`).

**Escolha:** `win.verifyUpdateCodeSignature: false` no `app/electron-builder.yml`, com um comentário dizendo que o instalador não é assinado.

**O que isso muda para o updater no Windows:**

- **Ele aceita o instalador.** Sem `publisherName`, `verifySignature` devolve nulo e o download vale (`out/NsisUpdater.js:86-90`). Hoje já seria assim sem a linha; ela torna a escolha explícita e a mantém se o padrão da biblioteca mudar.
- **A integridade vem de outro lugar:** o `sha512` do `latest.yml`, conferido pelo updater no arquivo baixado (um arquivo diferente falha com `ERR_CHECKSUM_MISMATCH`, `app/node_modules/builder-util-runtime/out/httpExecutor.js:431`), e o HTTPS com o GitHub.
- **Quem pode publicar uma release pode rodar código na máquina.** Só o token de escrita do Marcus publica; o de leitura, que vai no app, não.
- **Sem pedido de administrador:** a instalação é por usuário (`perMachine: false`, `electron-builder.yml:34`).
- **SmartScreen:** o instalador baixado pelo navegador mostra o aviso do Windows, como hoje. O baixado pelo próprio app e executado por ele não deveria mostrar (A-A10, não testado).

**Alternativas descartadas:**
1. Assinar: exige certificado pago (brainstorm, YAGNI).
2. Não escrever a opção: o comportamento dependeria de um padrão implícito.

---

### Decisão 108: Consulta ao abrir e a cada 6 horas; falha de rede automática não vira alerta de primeira

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-007 a) |
| **Data** | 25/11/2026 |

**Escolha:**

- **Ao abrir:** a primeira consulta sai 10 s depois de `motor.iniciar()` (`app/src/main/index.ts:702`), para não disputar com a conferência do serviço de terminais e com a retomada.
- **A cada 6 horas:** uma batida a cada 10 minutos compara `Date.now()` com a hora da última consulta que terminou; passadas 6 h, consulta. Um `setInterval` de 6 h não contaria o tempo em que o computador dormiu.
- **Só uma por vez:** não consulta em `consultando`, `baixando` nem `instalando`. Em `pronta`, consulta: se achar uma versão diferente da baixada, o estado volta a `disponivel` com ela.
- **Falha de rede numa consulta automática:** o estado não muda; o app tenta de novo em 1, 5 e 15 minutos. Só depois da terceira falha o estado vira `erro`. Uma falha que não é de rede (token recusado, não encontrado, release incompleta) vira `erro` na hora.
- **Consulta pedida pelo Marcus** ("Procurar atualização agora", "Tentar de novo"): qualquer falha vira `erro` na hora.
- **Fora do app empacotado** (`npm run dev`) e com `ORQ_CAPTURA`: `desligada`, sem agenda.

**Motivo:** é o que a D-007 pede; a batida curta resolve a suspensão sem depender de evento do sistema; a repetição quieta evita um alerta porque o Wi-Fi ainda não tinha voltado.

**Alternativas descartadas:**
1. Lembrar a última consulta entre aberturas e pular a de abertura: a D-007 diz "ao abrir".
2. Consultar quando a janela ganha foco: mais chamadas, sem pedido.

---

### Decisão 109: O estado da atualização é uma máquina pequena, pura, que chega à tela pelo retrato

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 25/11/2026 |

**Contexto:** a tela recebe um retrato único, `Estado`, do motor (`app/src/main/estado.ts:446-463`), que só o reenvia quando ele muda (`:459-463`). O estado do serviço de terminais já entra assim, por uma dependência opcional (`estado.ts:123-124`, `:457`; `index.ts:666`).

**Escolha:** o tipo `EstadoDaAtualizacao` (em "Contrato para a U4") entra em `Estado.atualizacao`, opcional como `servico` (`app/src/shared/protocolo.ts:331-332`). A transição é uma função pura, `reduzir(estado, evento)`:

| De | Evento | Para |
|---|---|---|
| `sem-novidade`, `disponivel`, `pronta`, `erro` | consulta começou | `consultando` (guarda de onde veio) |
| `consultando` | não há versão maior | `sem-novidade` |
| `consultando` | há a versão N | `disponivel` com N; ou `pronta`, se N é a que já estava baixada |
| `disponivel`, `erro` na etapa de download | o Marcus clicou em baixar | `baixando`, 0% |
| `baixando` | progresso | `baixando`, com o percentual |
| `baixando` | terminou e confere | `pronta` |
| `pronta` | o Marcus confirmou o clique | `instalando` |
| `instalando` | o instalador não foi disparado | `erro`, etapa `instalacao` |
| qualquer | falha | `erro`, com o motivo e a etapa (`consulta`, `download` ou `instalacao`) |
| `consultando` | falha de rede em consulta automática, antes da terceira | volta ao estado guardado |

O serviço chama `motor.marcarApp()` a cada mudança, como o serviço de terminais faz (`index.ts:273-276`). O progresso do download é arredondado para inteiro, e só uma mudança de inteiro gera retrato novo: no máximo 100 por download.

**Motivo:** a regra inteira fica num arquivo testável sem Electron nem rede; a tela não ganha canal novo.

**Alternativas descartadas:**
1. Um canal de IPC próprio para a atualização: segunda fonte de verdade na tela.
2. Guardar o estado em disco: a consulta de abertura o refaz; o que precisa atravessar a saída é só o registro pendente (Decisão 110).

**Consequências:** depois de reiniciar o app com um download pronto, o estado volta por `sem-novidade` → `disponivel`; ao clicar em "Baixar", o updater acha o instalador no cache, confere o `sha512` e responde na hora. Não baixa de novo.

---

### Decisão 110: O clique sai pela saída única, no modo `manter`; o instalador é o terceiro desfecho de `sair`

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-006 a; P13; contrato da Decisão 96; D-016, do Marcus: o clique faz a mesma pergunta do "Reiniciar o Houdini" quando há agente trabalhando num terminal de dentro do app) |
| **Data** | 25/11/2026 |

**Contexto:**

- A saída única deixou escrito o contrato para a U3: `prepararSaida('manter')` antes de disparar o instalador, nunca `encerrarTodos`, e nada de supor `--resume` (`app/src/main/saida.ts:7-8`).
- `sair` espera até 10 s os comandos com efeito do orquestrador (`saida.ts:77-78`), prepara a saída (`:79`), encerra os terminais de dentro do app (`:89`) e então relança (`:90`) e sai (`:91`). O "Reiniciar o Houdini" pergunta antes se há agente trabalhando dentro do app (`app/src/main/bandeja.ts:62-78`).
- `quitAndInstall` dispara o instalador **na hora** e só então agenda o `app.quit()` (`out/BaseUpdater.js:13-23`). Se não há arquivo, ele emite um erro e não sai (`:50-53`, `:24-26`). O instalador espera 0,3 s, procura processos de dentro da pasta instalada, espera 1 s e os fecha (`app/node_modules/app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh:108-118`, `:127`).
- O `before-quit` do app libera a janela para fechar e chama `prepararSaida('manter')`, que não faz nada se a saída já foi preparada (`app/src/main/index.ts:715-718`; `saida.ts:48`).

**Escolha:**

1. **Uma entrada só:** `atualizacao.instalar()`, no processo principal, chamada pelo IPC `atualizacao.instalar`.
2. **Sequência:**
   1. Só em `pronta`, e só se o arquivo do instalador ainda existe no cache. Fora disso devolve o motivo e não sai.
   2. `antesDeInstalar()`: a pergunta. Nesta unidade é a do "Reiniciar o Houdini", extraída para `bandeja.confirmarReinicio('instalar')`. "Cancelar" encerra aqui, em `pronta`.
   3. Estado `instalando`; grava o registro pendente `{ de, para, em }` em `atualizacao.json`.
   4. `bandeja.reiniciar('instalar', jaConfirmado)`, que liga a marca de saída da janela e chama `saida.sair('manter', 'instalar')`.
   5. Dentro de `sair`: espera os comandos com efeito (até 10 s), `prepararSaida('manter')` e `deps.instalar()`, que é `autoUpdater.quitAndInstall(true, true)`.
   6. O updater dispara `Houdini-Setup-X.Y.Z.exe --updated /S --force-run` (`out/NsisUpdater.js:107-113`) e chama `app.quit()`. O `before-quit` de hoje faz o resto.
3. **No desfecho `instalar`, `sair` não chama `encerrarOsDoApp()` nem `sairDoApp()`:** os terminais de dentro do app morrem no `before-quit` (`index.ts:720`), depois que o instalador já foi disparado. Se ele não disparar, nenhum agente foi encerrado à toa.
4. **Se o instalador não dispara** (`deps.instalar()` devolve falso: o adaptador escuta o evento `error` durante a chamada), a saída é **desfeita**: `saida` volta a não ter saída preparada, `sessoesDoApp.desfazerSaida()` desliga o `saindo` que cala os avisos de worker parado (`app/src/main/terminais/sessoesDoApp.ts:1568-1573`), a bandeja desliga a marca de saída (`bandeja.ts:76-77` já faz isso), o registro pendente é apagado e o estado vira `erro`, etapa `instalacao`.
5. **Ao abrir, o registro pendente é conferido:** se a versão do app é a `para`, a atualização deu certo (`atualizadaDe = de`, S4). Se continua a `de`, o estado nasce `erro`: "a instalação da versão X não terminou". Nos dois casos o registro é apagado.

**Modo:** sempre `manter`. O clique nunca usa `encerrar`.

**O que acontece com os terminais quando o instalador roda:**

| Onde o terminal roda | Durante a instalação | Ao reabrir |
|---|---|---|
| **No serviço de terminais** (padrão; `terminais.exe` em `%LOCALAPPDATA%\Houdini\servico\<chave>\<geração>\`, Decisão 88) | Continua vivo, trabalhando. O instalador procura processos cujo caminho começa pela pasta instalada (`allowOnlyOneInstallerInstance.nsh:66`, `:94`); o serviço roda de fora dela e com outro nome, e os agentes (`claude.exe`) e os `conhost.exe` também estão fora (P4). Os scripts de gancho e o `--settings` que o agente usa estão na pasta da geração (Decisão 97), não na que é trocada. Ganchos e comandos do `orq.mjs` do intervalo ficam guardados no serviço (Decisões 98 e 99) | O app novo adota o serviço vivo, mesmo de geração anterior (Decisão 90), e reanexa cada terminal sem `--resume` (Decisão 94); o que ficou guardado é entregue na ordem |
| **Dentro do app** (preferência `terminal.ondeRodam = "app"`, ou "usar os terminais dentro do app nesta execução") | Morre com o app | Volta por `--resume`, parado, com o aviso ao orquestrador, como em qualquer reinício |
| **Serviço que não está mais lá ao reabrir** (se a P4 for falsa na prática e o instalador o derrubar) | Os agentes morrem com ele (A-S11) | As sessões marcadas voltam por `--resume` (M5 da U1). Nada se perde nem se duplica; perde-se o turno em andamento |

O que é **fato lido** e o que é **fato rodado:** que o instalador não alcança o serviço vem da leitura do script do NSIS e de uma listagem com o mesmo filtro (P4). O instalador nunca foi rodado sobre o serviço vivo: o AT-S03 da U1 segue pendente com o Marcus (A-S4). Por isso a U3 **usa** o caminho que mantém os terminais e **não promete**, no Houdini instalado, o mesmo processo: o critério dela é nenhuma sessão perdida e nenhuma duplicada (M9). O ensaio com instalador de verdade (AT-A09) é a primeira execução, sobre o build de ensaio.

**Se a release traz um serviço de terminais novo:** nada muda no clique. O serviço antigo segue vivo, o app novo o adota e mostra "serviço de terminais de uma versão anterior" (`app/src/renderer/src/App.tsx:27`); a geração nova sobe quando a antiga ficar sem terminais (Decisão 90).

**O que a U4 muda neste caminho:**

- **A pergunta do passo 2.2.** Passa a ser a regra do que vai fechar: terminais de dentro do app, serviço de protocolo incompatível, serviço sem resposta, serviço indisponível. Ela usa `Estado.servico` e o ponto de extensão `antesDeInstalar`.
- **A promessa.** A U4 confere no Houdini instalado, com releases reais, que os PIDs dos agentes são os mesmos antes e depois, inclusive com uma release que muda o serviço.
- **O aviso depois de atualizar.** Com `atualizadaDe` e `Estado.servico.anterior`, a U4 diz que os terminais seguem no serviço da versão anterior e o que fazer.
- **O que a U4 não muda:** o modo (`manter`), a sequência de `sair`, os argumentos de `quitAndInstall`, o registro pendente e o tipo do estado.

**Motivo:** o clique é o "Reiniciar o Houdini" com o instalador no lugar do relançamento, como a D-006 pediu; tudo o que o reinício já resolve (comandos em andamento, marca no catálogo, pergunta) vale sem código novo.

**Alternativas descartadas:**
1. Chamar `prepararSaida('manter')` e `quitAndInstall` direto, fora de `sair`: pula a espera dos comandos com efeito, e um `worker abrir` em andamento receberia "o app reiniciou".
2. `autoUpdater.install(true, true)` (público, devolve se disparou: `out/BaseUpdater.d.ts:13`) seguido de `app.quit()`: refaz por fora o que `quitAndInstall` faz por dentro.
3. Não desfazer a saída quando o instalador falha: o app ficaria aberto com os avisos de worker parado calados.
4. `quitAndInstall()` sem argumentos: abre o assistente e não reabre o app (P11).

**Consequências:** `saida.ts` e `bandeja.ts` ganham um valor em `depois`; `sessoesDoApp.ts` ganha `desfazerSaida`. O texto da pergunta muda de "Reiniciar mesmo assim" para "Atualizar mesmo assim" conforme o caso.

---

### Decisão 111: A versão e o botão ficam na faixa de status do topo, como o último item

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-008; D-013, do Marcus: na faixa de status do topo, como último item à direita, onde hoje aparece "ORCA fechado") |
| **Data** | 25/11/2026 |

**Contexto:** a resposta do Marcus foi "na faixa de cima onde está informando que o orca está fechado". Hoje isso é o item `ORCA fechado` de `FaixaDeStatus` (`app/src/renderer/src/App.tsx:49-51`, `:42-66`), dentro da barra do topo (`:202-217`). A faixa larga "O Orca não está aberto" saiu em 24/11/2026 (commit `9055886`). `FaixaDeStatus` alinha à direita e corta o que não cabe (`app/src/renderer/src/estilo.css:286-298`): com a janela estreita, quem some é o que está à esquerda. Os itens `.opcional` somem até 1.600 px (`estilo.css:2852-2857`), e a janela chega a 960 px (`app/src/main/index.ts:67`).

**Escolha:** um componente `ItemDaAtualizacao`, o último filho de `FaixaDeStatus`, que não encolhe (`flex: none`) e não é `.opcional`. O texto sai de uma função pura, `textoDaAtualizacao(estado)`, no molde de `textoDoServico` (`App.tsx:19-29`), mas em `app/src/shared/atualizacao.ts`, com teste: `textoDoServico` mora no `App.tsx` e não tem teste, e os testes do projeto rodam sem navegador (`app/vitest.config.mts`).

| Situação | O que aparece | Ação |
|---|---|---|
| `sem-novidade` | `v0.2.0`; a dica traz a hora da consulta e da próxima | Clique: procurar agora (S1) |
| `consultando` | `v0.2.0 · procurando…` | - |
| `disponivel` | `v0.3.0 disponível` e o botão **Baixar** | Baixar |
| `baixando` | `baixando v0.3.0 · 42%` | - |
| `pronta` | Botão em destaque **Reiniciar para atualizar**; a dica diz que instala a v0.3.0, reabre o app, que os terminais do serviço seguem e que os de dentro do app voltam parados | Reiniciar para atualizar |
| `instalando` | `reiniciando para instalar a v0.3.0…` | - |
| `erro` | Em alerta, `atualização: <motivo curto>`; a dica traz o motivo inteiro e o que fazer; botão **Tentar de novo** | Refaz a etapa que falhou |
| `desligada` | `v0.1.0`; a dica traz o motivo | - |

Com o feed vindo do arquivo local (ensaio), o item mostra também `feed local`, para um feed de teste nunca passar por real. A dica do ícone perto do relógio passa a `Houdini <versão>` (`app/src/main/bandeja.ts:31`). O visual reaproveita o do `chip-servico` (`estilo.css:313-324`) e as cores de alerta que a faixa já tem.

**Motivo:** é onde o Marcus pediu; a posição à direita garante que o botão não seja cortado.

**Alternativas descartadas:**
1. Faixa larga abaixo do topo, em `AvisosGlobais` (`App.tsx:137-161`): opção (b) da questão 1.
2. Rodapé, junto da cota: era a recomendação do brainstorm; o Marcus escolheu outra.
3. Item na bandeja: fora da D-008.

**Consequências:** o build confere o topo em 960, 1.280 e 1.600 px com `ORQ_CAPTURA` (`index.ts:131-162`), nos estados `disponivel`, `pronta` e `erro`. O README chama a faixa de status do topo de "faixa de baixo" em dois lugares (`README.md:58`, `:62`); o item do README corrige.

---

### Decisão 112: Um comando único de release: rascunho, conferência, tag e promoção

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-005 a) |
| **Data** | 25/11/2026 |

**Contexto:** o electron-builder cria a release como rascunho por padrão e reaproveita um rascunho da mesma tag (`app/node_modules/electron-publish/out/gitHubPublisher.js:53-55`, `:63-70`); lê o token de escrita de `GITHUB_RELEASE_TOKEN` ou `GH_TOKEN` (`:24-25`); e só publica quando isso é pedido (Context7 `/websites/electron_build`, "publish"). Uma release criada já publicada ficaria visível para o app antes de os arquivos terminarem de subir.

**Escolha:** `npm run release -- [patch|minor|major|X.Y.Z]`, em `app/`, que roda `node scripts/release.mjs`. **Só o Marcus roda.** Passos, nesta ordem; qualquer falha para e diz onde parou:

| # | Passo | Se falhar |
|---|---|---|
| 1 | **Confere, sem mudar nada:** árvore limpa; branch `main` igual a `origin/main`; `publish` com dono e repositório preenchidos; `app/.env.local` com o token de leitura; token de escrita disponível; versão nova maior que a atual e sem tag `v<nova>`, local ou remota; `npm run check` passa | Nada mudou |
| 2 | Sobe a versão: `npm version <nova> --no-git-tag-version` (`package.json` e `package-lock.json`) | `git checkout -- package.json package-lock.json` |
| 3 | Gera: `npm run build` e `electron-builder --win --publish always`, com o token de escrita só no ambiente desse processo filho. Resultado: release `v<nova>` em **rascunho**, com `Houdini-Setup-<nova>.exe`, o `.blockmap` e o `latest.yml` | O rascunho fica; `--retomar` continua daqui |
| 4 | Confere o rascunho pela API: os três arquivos, com o tamanho dos locais, e o `latest.yml` com a versão e o `sha512` do instalador local | Nada é promovido |
| 5 | `git commit -m "chore(release): v<nova>"`, `git tag v<nova>`, `git push origin main` e `git push origin v<nova>` | `--retomar` continua daqui |
| 6 | Promove: `PATCH` na release com `draft: false` e `make_latest: true`. A partir daqui o app enxerga a versão | Rodar de novo com `--retomar` |
| 7 | Mostra o endereço da release e avisa que o Houdini instalado a acha em até 6 h, ou em "Procurar atualização agora" | - |

- **Token de escrita, fora do repositório (D-018, do Marcus):** o comando usa `GITHUB_RELEASE_TOKEN`, se ela existir; senão, pede ao GitHub CLI (`gh auth token`; o `gh` 2.92.0 está instalado nesta máquina). Não grava nem imprime o valor. Ele não tem o prefixo `MAIN_VITE_`, então o electron-vite não o põe no build.
- **`--ensaio`:** faz os passos 1 a 3 com `--publish never`, sem exigir remote nem token de escrita, mostra o que foi gerado em `dist/` e devolve `package.json` e `package-lock.json` à versão anterior. Nunca cria commit, tag ou release. É o que um worker pode rodar.
- **`--retomar`:** para uma parada depois do passo 3: se há rascunho da versão do `package.json`, reenvia o que faltar (o electron-builder substitui um arquivo que já existe, `gitHubPublisher.js:114-125`, `:153-154`) e segue do passo 4.
- `npm run dist` ganha `--publish never` explícito: com `publish` no YAML, gerar o instalador local nunca publica por engano.
- As funções puras (próxima versão, comparação, validação das condições, conferência do rascunho) ficam em `release-util.mjs`, testadas com `node --test` contra uma API falsa.

**Motivo:** um comando, uma pessoa, e a release só aparece inteira. A tag é enviada antes da promoção para que ela aponte para o commit que gerou o instalador; promover um rascunho sem a tag faria o GitHub criá-la na ponta da branch padrão.

**Alternativas descartadas:**
1. `releaseType: release` direto: o app veria a release sem o `latest.yml` durante o envio.
2. GitHub Actions ao criar a tag: fora do escopo (D-005).
3. Token de escrita num arquivo do projeto: um segredo a mais no disco, com escrita.

**Consequências:** o commit de versão vai para a `main` do Marcus e para o remoto pelo comando; por isso ele recusa rodar fora da `main` limpa e sincronizada (D-017, do Marcus: a release sai só da `main`, limpa e igual ao remoto).

---

### Decisão 113: O feed é configuração; o arquivo local só aponta para `127.0.0.1`

| Atributo | Valor |
|---|---|
| **Status** | Aceita (contrato da U3 na quebra: "o endereço do feed como configuração") |
| **Data** | 25/11/2026 |

**Escolha:** `resolverFeed`, função pura, decide nesta ordem:

1. Fora do app empacotado, ou com `ORQ_CAPTURA`: `desligada`.
2. `atualizacao.local.json` na pasta de dados com `feed`: o endereço tem de ser `http://127.0.0.1:<porta>/` ou `http://localhost:<porta>/`. Se for, provedor `generic` com esse endereço e origem `local`. Se não for, `erro`, sem consulta.
3. Dono ou repositório com o marcador `DONO-A-DEFINIR`: `erro`, sem consulta.
4. Token: o do arquivo local, se houver; senão o do build. Sem nenhum: `erro`, sem consulta.
5. Provedor `github` com dono, repositório e token; origem `github`.

O arquivo local tem dois campos opcionais, `token` e `feed`, é lido ao abrir e nunca é escrito pelo app.

**Motivo:** o mesmo arquivo resolve a renovação do token (Decisão 106) e o ensaio (M15). A guarda de `127.0.0.1` impede que ele vire um jeito de apontar o app para um servidor remoto.

**Alternativas descartadas:**
1. Variável de ambiente para o feed: os agentes herdam o ambiente do app, e o app reaberto pelo instalador não a teria.
2. Opção de linha de comando: o app reaberto pelo instalador só recebe `--updated` (`app/node_modules/app-builder-lib/templates/nsis/common.nsh:123-131`).

**Consequências:** quem escreve na pasta de dados pode apontar o feed para um servidor local e, com o clique do Marcus, rodar um instalador. É o nível de confiança de hoje: quem escreve ali já troca o token do serviço de terminais e os arquivos do app. A marca `feed local` na tela (Decisão 111) torna isso visível.

---

### Decisão 114: A exceção de rede fica escrita no README

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-002) |
| **Data** | 25/11/2026 |

**Escolha:** a frase "O app não usa rede" (`README.md:10`) passa a "O app só usa rede em dois casos", com os dois: a cota do Fable, que já existe e não estava nessa frase (`app/src/main/index.ts:630-631`), e a atualização. Sobre a atualização o README diz:

- **quando:** ao abrir e a cada 6 horas, até 3 chamadas a `api.github.com`; o download do instalador só no clique em "Baixar";
- **o que envia:** o token de leitura do repositório, no cabeçalho, e o que o cliente HTTP do Electron manda sozinho;
- **o que nunca envia:** conversa, sessão, projeto, caminho de arquivo ou uso;
- **quando não acontece:** em `npm run dev` e num build sem token.

**Motivo:** é a primeira ida do app à internet para se atualizar; a promessa do README precisa continuar verdadeira.

---

### Decisão 115: O ensaio usa um build com outro nome, feed local e, com o ok do Marcus, o instalador de verdade

| Atributo | Valor |
|---|---|
| **Status** | Aceita. Ensaio B autorizado pelo Marcus (D-015): pode instalar e desinstalar o "Ensaio Houdini" |
| **Data** | 25/11/2026 |

**Contexto:** o instalador do Houdini acha a pasta instalada pelo registro do usuário (`app/node_modules/app-builder-lib/templates/nsis/multiUser.nsh:26-28`) e fecha tudo o que roda dela. Rodá-lo num teste trocaria o Houdini de trabalho do Marcus. A pasta de dados sai do `name` do `package.json` (por isso é `%APPDATA%\orquestrador-app`), e o cache do updater sai do mesmo nome (`app/node_modules/app-builder-lib/out/appInfo.js:126`): um build comum, mesmo aberto com `--user-data-dir`, baixaria para o cache do Houdini real.

**Escolha:** `npm run ensaio:atualizacao` (`app/scripts/ensaio-atualizacao.mjs`) gera um **build de ensaio** só com opções de linha de comando do electron-builder, sem mudar arquivo versionado:

| O que muda | Valor no ensaio | Efeito |
|---|---|---|
| `appId` | `com.marcus.houdini.ensaio` | Outra chave de instalação no registro |
| `productName` | `Ensaio Houdini` | Pasta `...\Programs\Ensaio Houdini` e executável `Ensaio Houdini.exe`. O nome **não começa** por "Houdini": o filtro do instalador real é por prefixo e sem barra final (P4, ressalva 1), e pegaria uma pasta `Houdini Ensaio` |
| `extraMetadata.name` | `houdini-ensaio` | Pasta de dados `%APPDATA%\houdini-ensaio`, cache `houdini-ensaio-updater`, serviço de terminais com outra chave (Decisão 89) |
| `extraMetadata.version` | `0.0.1` e `0.0.2` | Duas versões sem tocar no `package.json` |
| `directories.output`, `nsis.artifactName` | Pasta em `os.tmpdir()`; `Ensaio-Houdini-Setup-${version}.${ext}` | Nada em `app/dist` |
| `nsis.createDesktopShortcut` | `false` | Só a entrada do menu Iniciar, que o instalador usa para reabrir o app |

O feed é `app/scripts/feed-local.mjs`: um servidor de arquivos em `127.0.0.1`, numa porta livre, servindo uma pasta de `os.tmpdir()` (recusa qualquer outra) e contando as chamadas. O `atualizacao.local.json` do ensaio aponta para ele.

- **Ensaio A (sem instalar nada):** o `win-unpacked` do build de ensaio 0.0.1, com um feed que anuncia a 9.9.9 e, como "instalador", uma cópia de um executável inofensivo do Windows (por exemplo `whoami.exe`), com o `latest.yml` calculado para ele. Cobre AT-A02, A03, A05, A06, A11, A12, A13, A19 e A20. O clique dispara o executável inofensivo, o app sai, nada é instalado, e a abertura seguinte mostra "a instalação não terminou".
- **Ensaio B (instalador de verdade, do build de ensaio):** instala a 0.0.1 do ensaio, serve a 0.0.2 e atualiza pelo clique, com um terminal no serviço e um de dentro do app. Cobre AT-A07 e AT-A09 e é a primeira execução de A-A1, A-A5 e A-A10. No fim: desinstala em silêncio, encerra o serviço da pasta de ensaio (`npm run servico -- encerrar --dados ...`) e apaga a pasta de dados, o cache e o feed.

**Guardas do roteiro:** para antes de abrir qualquer coisa se o `package.json` do build de ensaio não tiver o nome `houdini-ensaio`, se o `app-update.yml` dele não tiver `houdini-ensaio-updater` (A-A7), ou se a pasta de dados calculada for a real. Abre o app de ensaio sem `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL`, `ORQ_APP_FICHA`, `CLAUDECODE`, `NO_COLOR` e `ELECTRON_RUN_AS_NODE` no ambiente (`README.md:123`).

**Motivo:** exercita o updater de verdade, o disparo do instalador e, no B, o instalador silencioso com o serviço de terminais vivo, sem release, sem rede externa e sem tocar no Houdini instalado.

**Alternativas descartadas:**
1. `dist\win-unpacked\Houdini.exe --user-data-dir=...`, como no ensaio da U1: divide o cache do updater com o Houdini real, e o app reaberto pelo instalador perderia o `--user-data-dir` e abriria a pasta de dados real.
2. Só testes com updater falso: o disparo do instalador, o que o NSIS faz e a reabertura ficariam para a primeira release real.
3. Servidor que imita a API do GitHub: o provedor privado tem `api.github.com` fixo (`PrivateGitHubProvider.js:13`).

**Consequências:** o que o ensaio **não** cobre é o provedor privado do GitHub e o token: isso só a conferência real mostra (A-A11, A-A12). Cada build de ensaio leva alguns minutos; o serviço de terminais do ensaio copia cerca de 260 MB, apagados no fim. O terminal no serviço do ensaio B abre uma conversa real do Claude Code: gasta um pouco de cota.

---

## Decisões substituídas

| Onde | Dizia | Passa a valer |
|---|---|---|
| Brainstorm, linha U3 da quebra | "Nesta unidade os terminais ainda voltam por `--resume`, como hoje" | Decisão 110: o clique sai no modo `manter`; os terminais do serviço seguem vivos; `--resume` só para os de dentro do app ou se o serviço cair |
| Brainstorm, questão 5 (a) | Versão e botão na faixa de baixo, junto da cota | Decisão 111 (D-008): faixa de status do topo |
| `README.md:10` | "O app não usa rede" | Decisão 114: duas exceções, escritas |
| Decisão 96, assinatura de `sair` (`DESIGN_SERVICO_DE_TERMINAIS`) | `sair(modo, depois?: 'reabrir')` | Decisão 110: `depois` ganha `'instalar'`; o resto da Decisão 96 continua |

---

## Contrato para a U4

### O estado

```typescript
// app/src/shared/protocolo.ts
export type SituacaoDaAtualizacao = 'desligada' | 'sem-novidade' | 'consultando' | 'disponivel' | 'baixando' | 'pronta' | 'instalando' | 'erro'
export type EtapaDaAtualizacao = 'consulta' | 'download' | 'instalacao'

export type EstadoDaAtualizacao = {
  /** A versão deste app (`app.getVersion()`). */
  versao: string
  situacao: SituacaoDaAtualizacao
  /** A versão achada: em disponivel, baixando, pronta e instalando; em erro, a que falhou, se havia. */
  nova: string | null
  /** 0 a 100, inteiro; só em baixando. */
  progresso: number | null
  /** Em erro e em desligada: a frase para o Marcus, já sem token. */
  motivo: string | null
  /** Em erro: o que "Tentar de novo" refaz. */
  etapa: EtapaDaAtualizacao | null
  /** Última consulta que terminou e a próxima prevista (ms); nulos em desligada. */
  consultadaEm: number | null
  proximaConsultaEm: number | null
  /** De onde vem o feed: o repositório no GitHub ou o arquivo local de ensaio. */
  origem: 'github' | 'local' | null
  /** Primeira execução depois de uma atualização: a versão de antes. Nulo nas outras. */
  atualizadaDe: string | null
}

export type Estado = {
  // ...
  /** Versão e atualização (Decisão 109). Opcional: retrato antigo, ou motor sem o serviço (testes). */
  atualizacao?: EstadoDaAtualizacao | null
}
```

O tipo não traz token, caminho de arquivo nem endereço.

### As ações

```typescript
// PonteOrq (app/src/shared/protocolo.ts), ao lado de recarregarCota (:480-481)
/** Consulta agora, fora do ciclo de 6 h. Também é o "Tentar de novo" da etapa de consulta. */
procurarAtualizacao(): Promise<Resultado>
/** Baixa a versão achada. Só em `disponivel`, ou em `erro` na etapa de download. */
baixarAtualizacao(): Promise<Resultado>
/** "Reiniciar para atualizar". Só em `pronta`. `ok` falso com motivo nulo: o Marcus cancelou a pergunta. */
reiniciarParaAtualizar(): Promise<Resultado>
```

Nenhuma recebe argumento da tela, como `cota.recarregar` (`app/src/main/ipc.ts:194-195`): quem valida a transição é o processo principal.

### O que a U4 pode contar como fixo

| Item | Garantia |
|---|---|
| Entrada da instalação | Uma função, `atualizacao.instalar()`; a tela e qualquer outro gatilho passam por ela |
| Ponto de extensão | `antesDeInstalar(): Promise<boolean>`, chamado em `pronta`, antes de qualquer efeito; devolver falso deixa tudo em `pronta` |
| Modo da saída | `manter`, sempre |
| Ordem | Pergunta, registro pendente, espera dos comandos com efeito, `prepararSaida('manter')`, `quitAndInstall(true, true)` |
| Falha ao disparar | A saída é desfeita e o app segue aberto, em `erro` na etapa `instalacao` |
| Registro pendente | `atualizacao.json`: `{ v: 1, instalando: { de, para, em } \| null }`; conferido e apagado ao abrir |
| `atualizadaDe` | Preenchido na primeira execução depois de uma atualização que deu certo |
| Estado do serviço | `Estado.servico`, sem mudança (`protocolo.ts:316-325`) |

---

## Manifesto de arquivos

Ordem de construção. Sem banco. Uma dependência nova. Uma onda só: a unidade é conferida inteira pelos AT-A01 a AT-A20, e pelo Marcus no AT-A21.

| # | Arquivo | Ação | Função | Agente | Depende de | Unidade | Onda | Contrato |
|---|---|---|---|---|---|---|---|---|
| 1 | `app/package.json`, `app/package-lock.json` | Alterar | Dependência `electron-updater` `^6.8.12`; scripts `release`, `release:ensaio`, `ensaio:atualizacao`; `dist` com `--publish never`; `test` também roda `node --test scripts` | (geral) | - | U3 | 1 | - |
| 2 | `app/.gitignore`, `app/.env.example`, `app/src/main/env.d.ts` | Alterar / Criar | Ignora `.env.local` e `.env.*.local`; nome da variável sem valor; tipo de `import.meta.env.MAIN_VITE_ATUALIZACAO_TOKEN` | (geral) | - | U3 | 1 | - |
| 3 | `app/electron-builder.yml` | Alterar | `publish` (GitHub, dono, repositório, `releaseType: draft`) e `win.verifyUpdateCodeSignature: false`, com comentário. **Dono e repositório: D-014, do Marcus: `marcusbalbinojna-crypto/houdini`, privado (no lugar do marcador `DONO-A-DEFINIR`, aqui e nas constantes do feed)** | (geral) | - | U3 | 1 | Entrega o endereço do feed como configuração |
| 4 | `app/src/shared/protocolo.ts` | Alterar | `SituacaoDaAtualizacao`, `EtapaDaAtualizacao`, `EstadoDaAtualizacao`, `Estado.atualizacao`, três métodos na `PonteOrq` | (geral) | - | U3 | 1 | Entrega à U4 o estado e a assinatura das ações |
| 5 | `app/src/main/atualizacao/maquina.ts` + `maquina.test.ts` | Criar | `reduzir(estado, evento)`: a tabela da Decisão 109 | (geral) | 4 | U3 | 1 | - |
| 6 | `app/src/main/atualizacao/motivos.ts` + `motivos.test.ts` | Criar | `motivoDe(erro, etapa)`, `ehFalhaDeRede`, `semToken` | (geral) | 4 | U3 | 1 | - |
| 7 | `app/src/main/atualizacao/feed.ts`, `config.ts` + `config.test.ts` | Criar | Constantes do dono e do repositório; teste de que batem com o YAML; `resolverFeed`, `lerLocal`, `ehLocal` | (geral) | 3 | U3 | 1 | - |
| 8 | `app/src/main/atualizacao/pendente.ts` + `pendente.test.ts` | Criar | Leitura e gravação atômica de `atualizacao.json`; `conferirAoAbrir(versao, registro)` | (geral) | 4 | U3 | 1 | Entrega à U4 o registro pendente e `atualizadaDe` |
| 9 | `app/src/main/atualizacao/servico.ts` + `servico.test.ts` | Criar | `criarAtualizacao(deps)`: `estado`, `iniciar`, `procurar`, `baixar`, `instalar`, `fechar`; agenda; repetição quieta; notificação; `antesDeInstalar` | (geral) | 5, 6, 7, 8 | U3 | 1 | Entrega à U4 a ação e o ponto de extensão |
| 10 | `app/src/main/atualizacao/updater.ts` | Criar | Único arquivo que importa `electron-updater`: propriedades da Decisão 104, `setFeedURL`, eventos traduzidos, `instalar()` com `quitAndInstall(true, true)` e detecção de falha, diário `atualizacao.log` | (geral) | 1, 6, 7 | U3 | 1 | - |
| 11 | `app/src/main/saida.ts` + `saida.test.ts`; `app/src/main/terminais/sessoesDoApp.ts` + teste | Alterar | `depois: 'reabrir' \| 'instalar'`; `deps.instalar`; desfazer a saída; `desfazerSaida()` nas sessões | (geral) | - | U3 | 1 | Consome de U1 a saída única |
| 12 | `app/src/main/bandeja.ts` | Alterar | `confirmarReinicio(para)` extraída de `reiniciar`; `reiniciar(depois, jaConfirmado)`; dica `Houdini <versão>` | (geral) | 11 | U3 | 1 | - |
| 13 | `app/src/main/estado.ts` + `estado.test.ts` | Alterar | Dependência `atualizacao`; `Estado.atualizacao` | (geral) | 4 | U3 | 1 | - |
| 14 | `app/src/main/ipc.ts`, `app/src/preload/index.ts` | Alterar | `atualizacao.procurar`, `atualizacao.baixar`, `atualizacao.instalar` | (geral) | 4, 9 | U3 | 1 | - |
| 15 | `app/src/main/index.ts` | Alterar | Cria o updater e o serviço da atualização; liga `saida.instalar`, a bandeja e o motor; `fechar` no `before-quit` | (geral) | 9 a 14 | U3 | 1 | - |
| 16 | `app/src/shared/atualizacao.ts` + `atualizacao.test.ts`; `app/src/renderer/src/App.tsx`, `estilo.css` | Criar / Alterar | `textoDaAtualizacao` (pura); `ItemDaAtualizacao` como último item de `FaixaDeStatus`; aviso "atualizado de X para Y" | (geral) | 4, 14 | U3 | 1 | - |
| 17 | `app/scripts/release-util.mjs` + `release-util.test.mjs` | Criar | Próxima versão, comparação, condições, conferência do rascunho, contra uma API falsa | (geral) | - | U3 | 1 | - |
| 18 | `app/scripts/release.mjs` | Criar | O comando da Decisão 112, com `--ensaio` e `--retomar` | (geral) | 3, 17 | U3 | 1 | Entrega a regra de versão e o procedimento de release |
| 19 | `app/scripts/feed-local.mjs` | Criar | Servidor em `127.0.0.1` de uma pasta de `os.tmpdir()`; gera o `latest.yml` de um arquivo | (geral) | - | U3 | 1 | - |
| 20 | `app/scripts/ensaio-atualizacao.mjs` | Criar | Build de ensaio, guardas, ensaios A e B, limpeza | (geral) | 1 a 16, 19 | U3 | 1 | - |
| 21 | `README.md` | Alterar | Requisitos (`:10`); "Versão e atualização": o item do topo, quando consulta, o que envia, os dois tokens e a renovação, o comando de release, a primeira instalação à mão, o ensaio; "faixa de baixo" corrigida (`:58`, `:62`) | (geral) | 1 a 20 | U3 | 1 | - |

**Total:** 21 itens. `plugin/`, `app/src/servico/` e os scripts de gancho não mudam.

**Cruzamento com U1 e U2 (P13):** já integradas. Em `index.ts` esta entrega acrescenta um bloco ao lado do serviço de uso (`:630-643`), uma dependência do motor (`:666`), uma dependência da saída (`:617-629`) e uma linha no `before-quit` (`:715-725`). Em `saida.ts`, só o desfecho novo.

---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral), no `claude-opus-5-5` `high` | 1 a 21 | É a sessão de build. Os itens se ligam pelo tipo do estado e mexem na saída do app, de que o Marcus depende; uma sessão só, sem lote para o Codex |

---

## Padrões de código

### Padrão 1: o adaptador (`app/src/main/atualizacao/updater.ts`)

```typescript
import { autoUpdater } from 'electron-updater'

export function criarUpdater(feed: FeedResolvido, log: (linha: string) => void): Atualizador {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.disableDifferentialDownload = true
  autoUpdater.disableWebInstaller = true
  autoUpdater.allowDowngrade = false
  autoUpdater.logger = { info: (m) => log(semToken(String(m))), warn: (m) => log(semToken(String(m))), error: (m) => log(semToken(String(m))) }
  // Sem `private`: o updater não lê GH_TOKEN do ambiente (providerFactory.js:24).
  autoUpdater.setFeedURL(feed.tipo === 'local' ? { provider: 'generic', url: feed.url } : { provider: 'github', owner: feed.dono, repo: feed.repo, token: feed.token })
  return {
    consultar: async () => void (await autoUpdater.checkForUpdates()),
    baixar: async () => void (await autoUpdater.downloadUpdate()),
    /** Falso se o instalador não foi disparado: o updater emite `error` durante a chamada e não sai. */
    instalar(): boolean {
      let falhou = false
      const aoErrar = () => (falhou = true)
      autoUpdater.once('error', aoErrar)
      autoUpdater.quitAndInstall(true, true) // silencioso e reabre (P11); dispara o instalador e agenda o app.quit()
      autoUpdater.removeListener('error', aoErrar)
      return !falhou
    },
    ouvir(ouvinte) { /* update-available, update-not-available, download-progress, update-downloaded, error → EventoDoUpdater */ }
  }
}
```

### Padrão 2: a saída (`app/src/main/saida.ts`)

```typescript
export type DepoisDeSair = 'reabrir' | 'instalar'
// DepsDaSaida ganha:
//   instalar?(): boolean                                   // dispara o instalador, que fecha o app sozinho
//   terminais(): { ...; desfazerSaida?(): void } | null

async sair(modo: ModoDeSaida, depois?: DepoisDeSair): Promise<boolean> {
  // ... como hoje até prepararSaida(modo) (saida.ts:62-79)
  if (depois === 'instalar') {
    if (deps.instalar?.()) return true                      // o updater chama app.quit(); o before-quit acha a saída preparada
    preparada = null                                        // o instalador não disparou: o app segue aberto
    saindo = false
    deps.terminais()?.desfazerSaida?.()
    return false
  }
  // ... encerrar o serviço se o modo pede, encerrarOsDoApp, relancar, sairDoApp (saida.ts:80-92)
}
```

### Padrão 3: o clique (`app/src/main/atualizacao/servico.ts`)

```typescript
async function instalar(): Promise<Resultado> {
  if (estado.situacao !== 'pronta') return { ok: false, motivo: 'não há atualização pronta para instalar' }
  if (!deps.instaladorExiste()) return falhar('download', 'o instalador baixado não está mais no disco; baixe de novo')
  if (!(await deps.antesDeInstalar())) return { ok: false, motivo: null }          // U3: bandeja.confirmarReinicio; U4: a regra dela
  aplicar({ tipo: 'instalando' })
  deps.pendente.gravar({ de: estado.versao, para: estado.nova as string, em: deps.agora() })
  if (await deps.sairParaInstalar()) return { ok: true, motivo: null }             // bandeja.reiniciar('instalar', true)
  deps.pendente.limpar()
  return falhar('instalacao', 'o instalador não iniciou')
}
```

### Padrão 4: o feed (`app/src/main/atualizacao/config.ts`)

```typescript
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/$/

export function resolverFeed(e: { empacotado: boolean; captura: boolean; dono: string; repo: string; tokenDoBuild: string | null; local: { token?: unknown; feed?: unknown } | null }): FeedResolvido {
  if (!e.empacotado || e.captura) return { tipo: 'desligada', motivo: 'em desenvolvimento o app não se atualiza' }
  const feed = e.local?.feed
  if (feed !== undefined) {
    if (typeof feed !== 'string' || !LOCAL.test(feed)) return { tipo: 'erro', motivo: 'atualizacao.local.json: o feed só pode apontar para http://127.0.0.1:<porta>/' }
    return { tipo: 'local', url: feed }
  }
  if (e.dono === 'DONO-A-DEFINIR' || !e.repo) return { tipo: 'erro', motivo: 'o endereço das releases não foi configurado neste build' }
  const token = typeof e.local?.token === 'string' && e.local.token.trim() ? e.local.token.trim() : e.tokenDoBuild
  if (!token) return { tipo: 'erro', motivo: 'este build não tem o token de leitura das releases' }
  return { tipo: 'github', dono: e.dono, repo: e.repo, token }
}
```

### Padrão 5: a configuração do instalador (`app/electron-builder.yml`)

```yaml
# Releases no GitHub (Decisão 105). O token nunca fica aqui: o de leitura vem de app/.env.local, o de escrita do ambiente.
publish:
  provider: github
  owner: DONO-A-DEFINIR
  repo: houdini
  # A release nasce rascunho e só é promovida depois de conferida (Decisão 112).
  releaseType: draft
win:
  target: nsis
  icon: resources/icone.ico
  # O instalador não é assinado: sem isto o updater compararia a assinatura com um certificado que não existe (Decisão 107).
  verifyUpdateCodeSignature: false
```

---

## Fluxos

```text
Abrir o app
index.ts: resolverFeed → criarUpdater (só com feed github ou local) → criarAtualizacao
  pendente.conferirAoAbrir: versão == para → atualizadaDe; versão == de → estado erro "a instalação não terminou"
  motor.iniciar → 10 s → consulta
     ├─ sem versão maior → sem-novidade
     ├─ versão N → disponivel (notificação do Windows se a janela está escondida, uma vez por N)
     └─ falha: de rede → quieta, de novo em 1, 5 e 15 min; outra → erro com o motivo
  batida de 10 min: passaram 6 h desde a última consulta? → consulta

Baixar (clique)
ipc atualizacao.baixar → só em disponivel → updater.baixar → baixando 0..100 → confere o sha512 → pronta
  falha → erro, etapa download ("Tentar de novo" baixa de novo)

Reiniciar para atualizar (clique)
ipc atualizacao.instalar → só em pronta, com o arquivo no cache
  → antesDeInstalar (pergunta se há agente trabalhando dentro do app) ── Cancelar → continua pronta
  → instalando; grava atualizacao.json {de, para, em}
  → bandeja.reiniciar('instalar') → saida.sair('manter', 'instalar')
       espera os comandos com efeito (até 10 s) → prepararSaida('manter') → quitAndInstall(true, true)
       ├─ disparou: instalador no ar; app.quit() → before-quit (janela liberada, terminais de dentro do app encerrados)
       └─ não disparou: saída desfeita; registro apagado; erro, etapa instalacao; o app segue aberto
instalador (NSIS, /S --updated --force-run): 0,3 s + 1 s → fecha o que restar da pasta instalada
  → troca os arquivos → reabre o app pelo atalho, com --updated
app novo: adota o serviço de terminais, reanexa, entrega o que ficou guardado → confere o registro pendente → v<nova>

Publicar (Marcus)
npm run release → confere → sobe a versão → gera → rascunho com os 3 arquivos → confere → commit, tag, push → promove
```

---

## Ações externas do Marcus

Tudo aqui é **AÇÃO EXTERNA**: só o Marcus faz. Nenhum worker cria repositório, envia código, gera token nem publica. O build não depende das ações 1 a 4 para terminar e ensaiar; a conferência real (AT-A21) depende de todas.

| # | Ação | Como | Observação |
|---|---|---|---|
| 1 | **Criar o repositório** | No GitHub: novo repositório **privado** (adotado: `houdini`), vazio, sem README | Dizer ao orquestrador o usuário e o nome, para o item 3 do manifesto |
| 2 | **Enviar o código** | Na pasta principal do repositório: `git remote add origin https://github.com/<usuário>/<repositório>.git` e `git push -u origin main` | Vai o histórico inteiro, para um repositório privado. A P14 não achou credencial real nele; o único padrão de chave é um token falso de teste (`app/src/main/uso/oauth.test.ts`). Se a proteção de push do GitHub o apontar, é esse |
| 3 | **Criar o token de leitura** | GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token. "Only select repositories": só o do Houdini. Repository permissions → "Contents: Read-only". Validade: a mais longa que o GitHub oferecer | Gravar em `app/.env.local`: `MAIN_VITE_ATUALIZACAO_TOKEN=github_pat_...`. O arquivo é ignorado pelo git |
| 4 | **Ter o token de escrita** | `gh auth login` uma vez (o `gh` já está instalado); ou um segundo token fine-grained, "Contents: Read and write" no mesmo repositório, posto em `GITHUB_RELEASE_TOKEN` só no terminal em que for publicar | Nunca em arquivo do projeto |
| 5 | **Primeira release com a U3** | Com a U3 integrada na `main`: `npm run release -- minor` em `app/` (0.1.0 → 0.2.0) | Publica a `v0.2.0` |
| 6 | **Instalar a 0.2.0 à mão** | Rodar `app/dist/Houdini-Setup-0.2.0.exe` por cima do Houdini instalado | A 0.1.0 instalada não tem updater. Com o serviço de terminais vivo, esta instalação também é o AT-S03 da U1 |
| 7 | **Segunda release e a conferência** | `npm run release` (0.2.1); no Houdini: "Procurar atualização agora", "Baixar", "Reiniciar para atualizar" | AT-A21 |
| 8 | **Quando o token de leitura vencer** | Gerar outro (ação 3) e gravar em `%APPDATA%\orquestrador-app\atualizacao.local.json`: `{ "token": "github_pat_..." }`; atualizar o `app/.env.local` para os próximos builds | O app mostra "o GitHub recusou o token de leitura" quando isso acontecer |

---

## Como cada teste de aceite é verificado

| AT | Verificação |
|---|---|
| AT-A01 | Unitário: `textoDaAtualizacao` e `estado.test` (`Estado.atualizacao.versao`). Ensaio A: captura da janela |
| AT-A02, A03 | Ensaio A, com o contador de chamadas do feed local e a listagem do cache. Unitário: `maquina.test` |
| AT-A04 | Unitário: `servico.test` com relógio falso (10 s, 6 h, salto de 8 h, sem consulta dupla) |
| AT-A05 | Ensaio A: percentual na tela; `sha512` do arquivo no cache igual ao do `latest.yml`. Unitário: `maquina.test` |
| AT-A06 | Ensaio A: "Sair" e "Reiniciar o Houdini" em `pronta`; nenhum processo do instalador; mesma versão. Unitário: o adaptador é criado com `autoInstallOnAppQuit` falso (teste do item 10 com o módulo `electron-updater` trocado por um falso) |
| AT-A07 | Ensaio B: tempo do clique até a janela com `v0.0.2`; nenhuma janela do instalador |
| AT-A08 | Unitário: `servico.test` e `saida.test` registram a ordem das chamadas; `encerrarTodos` e `encerrarOsDoApp` não são chamados antes de `instalar` |
| AT-A09 | Ensaio B: PID do agente do terminal do serviço antes e depois; contagem de processos por conversa; o terminal de dentro do app volta por `--resume`, parado |
| AT-A10 | Unitário: `servico.test` (pergunta devolve falso → `pronta`, nada gravado, `sair` não chamado). Ensaio A |
| AT-A11 | Unitário: `motivos.test` com as mensagens lidas do código do updater e, depois da conferência real, com as capturadas; `servico.test` (três tentativas quietas). Ensaio A: feed parado, `latest.yml` ausente, `sha512` trocado |
| AT-A12 | Unitário: `saida.test` (desfaz: `preparada` nula, `desfazerSaida` chamado) e `sessoesDoApp.test` (`saindo` desligado). Ensaio A: apagar o arquivo do cache em `pronta` |
| AT-A13 | Ensaio A, com o instalador inofensivo. Unitário: `pendente.test` |
| AT-A14, A15 | Unitário: `config.test` (sem token, não empacotado: o updater não é criado). Ensaio A: build de ensaio sem `.env.local`, contador do feed em zero |
| AT-A16 | Roteiro do ensaio: build com um token de teste; busca em `out/`, `git grep`, `atualizacao.log`, no retrato de `estado.obter` e no ambiente de um terminal aberto |
| AT-A17 | `npm run release -- --ensaio` numa cópia de trabalho suja e numa limpa; `git status` e a versão antes e depois |
| AT-A18 | `node --test scripts`: `release-util.test.mjs` com a API falsa |
| AT-A19 | Unitário: `config.test` (endereços fora de `127.0.0.1` recusados). Ensaio A |
| AT-A20 | Roteiro do ensaio: datas de modificação e listagem das três pastas reais antes e depois |
| AT-A21 | Real, pelo Marcus (ações 5 a 7) |
| AT-A22 | Leitura do README |
| SC10 | `npm run check` em `app/`, `node --test plugin/skill/orq/scripts`, `npm run aceite -- servico` |

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| GitHub Releases, leitura | HTTPS a `api.github.com` e ao armazenamento de arquivos do GitHub, pelo `electron-updater` | Token de leitura, no cabeçalho |
| GitHub Releases, escrita | HTTPS, pelo electron-builder e pelo `release.mjs`, na máquina do Marcus | Token de escrita, só no ambiente do comando |
| Instalador NSIS | Processo disparado pelo updater: `--updated /S --force-run` | - |
| Serviço de terminais | Sem mudança: segue vivo durante a instalação e é adotado pelo app novo | Token em arquivo (U1) |
| Feed local de ensaio | HTTP em `127.0.0.1` | Nenhuma |

Esta entrega é a segunda exceção ao "o app não usa rede" (Decisão 114).

---

## Impacto em schema

Nenhum banco.

| Objeto | Mudança | Volta atrás |
|---|---|---|
| `app/package.json` | `version` passa a subir; dependência nova | - |
| `Estado` (retrato para a janela) | Campo opcional `atualizacao` | Uma tela antiga ignora |
| Pasta de dados | `atualizacao.json` (registro pendente), `atualizacao.log` (diário), `atualizacao.local.json` (opcional, do Marcus) | Uma versão anterior ignora os três |
| `%LOCALAPPDATA%\orquestrador-app-updater\` | Cache do updater: o instalador baixado | Apagar a pasta |
| `app/.env.local` | Arquivo novo, fora do git | - |
| `sessoes.json`, `orquestrador.json` | Nenhuma | - |

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | App inteiro | - | `npm run typecheck` |
| Unitário | Máquina de estados (todas as linhas da tabela); motivos e `semToken`; `resolverFeed`; registro pendente; serviço com updater e relógio falsos (agenda, repetição quieta, ordem do clique, cancelar, falha ao disparar); saída com o desfecho `instalar` e o desfazer; estado; texto do item da tela | `atualizacao/*.test.ts`, `saida.test.ts`, `sessoesDoApp.test.ts`, `estado.test.ts`, `shared/atualizacao.test.ts` | `vitest` |
| Unitário, scripts | Próxima versão, recusas, conferência do rascunho com a API falsa | `scripts/release-util.test.mjs` | `node --test scripts` |
| Ensaio A | Updater de verdade, build de ensaio não instalado, feed local, instalador inofensivo | `scripts/ensaio-atualizacao.mjs`, `feed-local.mjs` | Roteiro, pelo build |
| Ensaio B | Instalador de verdade do build de ensaio, 0.0.1 → 0.0.2, com terminais | Os mesmos | Roteiro, pelo build; depende da questão 3 |
| Release em ensaio | `npm run release -- --ensaio` | `scripts/release.mjs` | Pelo build |
| Real | Duas releases, no Houdini instalado | - | Pelo Marcus (AT-A21) |

**Passo 0** (antes de escrever código): A-A7, A-A8 e A-A9, com um build de ensaio mínimo; e reconferir, no `electron-updater` instalado, as linhas citadas neste documento.

**O que nenhum teste nem ensaio faz:** rodar o instalador do Houdini; tocar em `%APPDATA%\orquestrador-app`, em `...\Programs\Houdini` ou em `%LOCALAPPDATA%\orquestrador-app-updater`; falar com o GitHub; criar tag, commit de versão ou release.

---

## Tratamento de erros

| Erro | O que o Marcus lê | Tenta de novo? |
|---|---|---|
| Build sem token | "Este build não tem o token de leitura das releases" | Não; token no arquivo local ou build novo |
| Dono ou repositório não configurados | "O endereço das releases não foi configurado neste build" | Não |
| Feed local fora de `127.0.0.1` | "atualizacao.local.json: o feed só pode apontar para http://127.0.0.1:<porta>/" | Não |
| Sem conexão, na consulta automática | Nada, até a terceira falha; depois "sem conexão com o GitHub" | Automático: 1, 5 e 15 min |
| Sem conexão, numa ação pedida | "Sem conexão com o GitHub" | Manual |
| Token recusado (401) | "O GitHub recusou o token de leitura (vencido ou revogado). Gere outro e grave em `atualizacao.local.json`, na pasta de dados" | Manual |
| Não encontrado (404) | "Repositório ou release não encontrados: o token não enxerga `<dono>/<repo>`, ou ainda não há release publicada" | Manual |
| Limite de chamadas (403) | "Limite de consultas do GitHub atingido" | Na próxima consulta |
| Release sem `latest.yml` (`ERR_UPDATER_CHANNEL_FILE_NOT_FOUND`) ou sem o instalador (`ERR_UPDATER_ASSET_NOT_FOUND`) | "A release mais recente está incompleta" | Manual |
| Arquivo que não confere (`ERR_CHECKSUM_MISMATCH`) | "O arquivo baixado não confere com a release; baixe de novo" | Manual |
| Disco ou permissão no download | "Não consegui gravar o instalador: <código>" | Manual |
| Instalador ausente no clique | "O instalador baixado não está mais no disco; baixe de novo" | Manual |
| Instalador não disparou | "O instalador não iniciou"; o app segue aberto, com a saída desfeita | Manual |
| O app saiu e a versão não mudou | Ao abrir: "A instalação da versão X não terminou; o Houdini segue na Y" | Manual |
| Qualquer outro | "Falha na atualização:" e a primeira linha da mensagem, sem token, até 200 caracteres | Manual |

O provedor privado embrulha as falhas da consulta num código só, com a mensagem original dentro (`PrivateGitHubProvider.js:73-75`): 401, 404 e rede são separados pelo texto. O que não for reconhecido cai na última linha, que mostra o texto original (A-A12).

---

## Segurança

- **Token de leitura:** tipo, lugar, renovação e risco na Decisão 106. Nunca em `process.env`, no `Estado`, na tela, em linha de comando ou em log.
- **Token de escrita:** só no ambiente do processo filho do comando de release. O app não o conhece.
- **Instalador sem assinatura:** Decisão 107. A integridade é o `sha512` da release mais o HTTPS; quem publica é só o Marcus.
- **O feed não é escolhido pela tela:** as três ações não recebem argumento. O arquivo local só aceita `127.0.0.1`, e a tela mostra `feed local`.
- **Nada do agente vira comando:** nenhum texto de terminal, gancho ou `orq.mjs` chega ao updater ou ao comando de release.
- **O instalador roda com o usuário do Marcus,** sem elevação (`perMachine: false`).
- **O diário** (`atualizacao.log`) guarda versões, etapas e erros já sem token; nada de sessão, conversa ou caminho de projeto.

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| `quitAndInstall(true, true)` com o instalador assistido: silêncio, mesma pasta, reabertura (A-A1) | Lido no código, nunca rodado | Ensaio B (AT-A07). Sem o ok da questão 3, só no AT-A21 |
| O instalador sobre o serviço de terminais vivo (A-A5, A-S4) | Lido no script do NSIS, nunca rodado | Ensaio B (AT-A09), no build de ensaio; no Houdini real, a ação 6 do Marcus e a U4 |
| Provedor privado do GitHub com token fine-grained (A-A11) e a forma das mensagens de erro dele (A-A12) | Só conferível com o repositório criado | AT-A21; os erros não reconhecidos mostram o texto original |
| SmartScreen ou antivírus no instalador baixado pelo app (A-A10) | Não testado | Ensaio B e AT-A21. Se o arquivo sumir ou for bloqueado, o erro é "o instalador não iniciou" ou "a instalação não terminou" |
| Falha do instalador depois de o app sair (o disparo falha de forma assíncrona, ou o NSIS para no meio) | O app fica fechado, na versão antiga | O registro pendente mostra o erro na abertura seguinte; a instalação à mão sempre funciona |
| O token de leitura vence | Certo de acontecer | Erro com a instrução; arquivo local (ação 8) |
| A linha 7 do `electron-updater` muda a chamada de instalação | Dependência presa em `^6.8.12` | Subir de linha com a chamada revista |
| A documentação descreve o provedor privado como "só para casos muito especiais" | Decidido na D-004 | Se der trabalho, releases num repositório público só de instaladores é troca de configuração (Decisão 105) |
| O nome do build de ensaio e o filtro por prefixo do instalador real | Tratado: "Ensaio Houdini" não começa por "Houdini" | Guarda do roteiro |
| O app de ensaio usa o mesmo identificador de janela do Windows que o Houdini (`index.ts:242`) | Pode agrupar na barra de tarefas durante o ensaio | Aceito; dura o ensaio |
| Uma release promovida com defeito | Não há volta de versão automática (YAGNI) | Publicar a correção com número maior; instalar a anterior à mão |
| Dono e repositório ainda não definidos | Marcador `DONO-A-DEFINIR` | Ação 1 do Marcus; item 3 do manifesto |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 25/11/2026 | Claude (worker) | Versão inicial da U3: Decisões 103 a 115, contrato para a U4, manifesto de 21 itens, ações externas do Marcus, verificação de AT-A01 a AT-A22 |

---

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_ATUALIZACAO_DO_APP.md`, começando pelo passo 0. O item 3 espera o dono e o nome do repositório (o resto não depende). O ensaio B espera a questão 3 do DEFINE. Depois do build: as ações 5 a 7 do Marcus (AT-A21) e, com as três unidades integradas, a U4 por `/slice`.
