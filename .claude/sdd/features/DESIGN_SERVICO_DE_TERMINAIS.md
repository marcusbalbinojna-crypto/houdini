# DESIGN: Serviço de terminais (U1 e U2 de "Atualizar sem fechar")

> Desenho técnico de U1 (os PTYs e as telas saem do processo principal e vão para um serviço separado, fora da pasta instalada; o app reanexa ao abrir) e de U2 (o pipe do canal e as fichas passam ao serviço; o que acontece com o app fora é guardado e entregue). Um protocolo só, build em duas ondas. U3 e U4 ficam fora.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ATUALIZAR_SEM_FECHAR, unidades U1 e U2 (documentos `SERVICO_DE_TERMINAIS`) |
| **Data** | 25/11/2026 |
| **Versão** | 1.0 |
| **Autor** | Claude (worker da task `atualizar-o-houdini-sem-fechar-os-terminais`) |
| **DEFINE** | [DEFINE_SERVICO_DE_TERMINAIS.md](./DEFINE_SERVICO_DE_TERMINAIS.md) (v1.0) |
| **Etapa anterior** | [DESIGN_MODOS_DE_GASTO.md](./DESIGN_MODOS_DE_GASTO.md) termina na Decisão 86; as deste documento começam na 87. Elas substituem as Decisões 15 a 18 do [DESIGN_ORQUESTRADOR_TERMINAL.md](./DESIGN_ORQUESTRADOR_TERMINAL.md) (tabela em "Decisões substituídas"); as Decisões 13, 14 e 19 a 22 continuam valendo |
| **Repositório / Camada** | `orquestrador` / só `app/` (processo novo em `src/servico/`, main, shared, renderer, scripts, aceite) e `README.md`. `plugin/` **não muda** |
| **Status** | Pronto para o build da onda 1. A ligação do menu da bandeja está marcada "pendente da D-006"; o aviso diante de protocolo incompatível, "pendente da D-009" |
| **Quem faz o build** | `/workflow:build` no `claude-opus-5-5` `xhigh` (unidades de risco), uma onda por vez, cada uma conferida pelo Marcus antes da seguinte |

"P1" a "P14" são as premissas conferidas do brainstorm, na ordem da tabela "Premissas a conferir" (ver o DEFINE). No código o processo novo se chama **serviço**: `Daemon` já é o segundo plano do Claude Code (`app/src/main/terminais/segundoPlano.ts`, importado em `app/src/main/index.ts:14`).

---

## Visão geral

```text
 PASTA INSTALADA  ...\Programs\Houdini\            (o instalador troca tudo aqui)
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │ Houdini.exe (processo principal)                                             │
 │   index.ts ── saida.ts (sair mantendo | sair encerrando)                     │
 │   sessoesDoApp.ts ── catálogo (sessoes.json: único escritor)                 │
 │     │  conferência: catálogo x vivos no serviço                              │
 │     ▼                                                                        │
 │   gerente.ts ── espelho local (cópia da tela, leituras locais)               │
 │     │ Spawn injetável                                                        │
 │     ├─ modo "app":     node-pty dentro do app (comportamento de hoje)        │
 │     └─ modo "servico": servico/cliente.ts ── processo remoto                 │
 │   servico/lancador.ts (geração, cópia, adoção)   servico/ponteDoCanal.ts (U2)│
 └───────────────────────────────┬──────────────────────────────────────────────┘
                                 │ pipe de controle  \\.\pipe\houdini-terminais-v1-<chave>
                                 │ JSON por linha, token, capacidades, núcleo congelado
 PASTA DA GERAÇÃO  %LOCALAPPDATA%\Houdini\servico\<chave>\<geração>\   (nunca sobrescrita)
 ┌───────────────────────────────▼──────────────────────────────────────────────┐
 │ terminais.exe servico.cjs   (cópia do executável rodando como Node, solto)   │
 │   servidor.ts ── um cliente por vez                                          │
 │   terminais.ts ── node-pty ── ConPTY ── claude.exe / codex / agy             │
 │        └─ espelho (@xterm/headless 5.000 linhas): a tela mora aqui           │
 │   canal.ts (U2) ── pipe do canal + fichas + fila do que chegou sem o app     │
 │   scripts\gancho.cjs  scripts\statusline.cjs  ganchos-<hash>.json            │
 └───────────────────────────────▲──────────────────────────────────────────────┘
                                 │ ORQ_APP_CANAL / ORQ_APP_TERMINAL / ORQ_APP_FICHA (ambiente do agente)
                   gancho.cjs, statusline.cjs, canal.mjs (orq.mjs)  ── sem mudança

 PASTA DE DADOS  %APPDATA%\orquestrador-app\   (ou --user-data-dir)
   sessoes.json   orquestrador.json   servico\vivo.json   servico\servico-v1.token   servico\servico.log
```

A regra que amarra tudo (brainstorm, Selected Approach): **o que um agente vivo usa pertence à geração em que ele nasceu e mora fora da pasta instalada.** O app fica só com o que pode reconstruir ao abrir.

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Protocolo e endereço | Versão, formas das mensagens, núcleo congelado, capacidades; nome do pipe e arquivos derivados da pasta de dados | `app/src/servico/protocolo.ts`, `app/src/servico/endereco.ts` (novos) |
| Serviço | Processo separado: PTYs, espelhos, saídas guardadas, pipe de controle, diário, saída por ociosidade; na onda 2, pipe do canal, fichas e fila | `app/src/servico/` (`index.ts`, `servidor.ts`, `terminais.ts`, `diario.ts`, `canal.ts`) |
| Lançador | Calcula a geração, monta a pasta dela, adota o serviço vivo ou sobe um, poda as antigas | `app/src/main/terminais/servico/lancador.ts` (novo) |
| Cliente | Conexão, aperto de mão, pedidos e eventos; entrega ao gerente um `Spawn` e um jeito de reanexar | `app/src/main/terminais/servico/cliente.ts` (novo) |
| Gerente | Continua dono do espelho local e do mapa de vivos; ganha `reanexar` | `app/src/main/terminais/gerente.ts` |
| Conferência | Função pura: catálogo x lista do serviço → o que reanexar, que saídas tratar, órfãos, se pode retomar | `app/src/main/terminais/servico/conferencia.ts` (novo) |
| Sessões do app | Aplica a conferência, reconstrói o estado de cada sessão reanexada, prepara a saída | `app/src/main/terminais/sessoesDoApp.ts` |
| Saída | Único caminho de saída do app, com dois modos | `app/src/main/saida.ts` (novo), `index.ts`, `bandeja.ts` |
| Ponte do canal (U2) | Recebe do serviço ganchos, statusline e comandos e chama as mesmas funções que o canal do app chama hoje | `app/src/main/terminais/servico/ponteDoCanal.ts` (novo) |
| Ferramentas | Listar e encerrar o serviço de uma pasta de dados; `npm run dev` isolado | `app/scripts/servico.mjs`, `app/scripts/dev-isolado.mjs` (novos) |

---

## Requisito → arquivo e função

| Req. | Arquivo | Função ou tipo que muda |
|---|---|---|
| M1, M6 | `servico/lancador.ts` | `geracaoDe`, `materializar`, `lancar` (`spawn` solto), `garantir` |
| M1 | `src/servico/index.ts`, `terminais.ts` | Processo que não depende do app; `abrir`, `escrever`, `redimensionar`, `encerrar` |
| M2 | `servico/conferencia.ts`, `sessoesDoApp.ts`, `gerente.ts` | `conferir(catalogo, lista, situacao)`; `reanexarSessao`; `gerente.reanexar` |
| M3 | `src/servico/terminais.ts`, `espelho.ts`, `servico/cliente.ts` | Operação `retrato` com `ate`, `cols`, `rows` e `acompanhar`; `criarEspelho(cols, rows, inicio)` |
| M4 | `src/servico/terminais.ts`, `sessoesDoApp.ts` | Saída guardada (`saiuEm`, `codigo`) até `esquecer`; `processarSaida`, extraída de `aoEncerrar` (`sessoesDoApp.ts:295-324`) |
| M5 | `servico/lancador.ts`, `servico/conferencia.ts` | `situacaoDoServico`: `ausente`, `ligado`, `nucleo`, `inalcancavel`; só `ausente` e `ligado` liberam o `--resume` |
| M6 | `servico/lancador.ts`, `terminais/ganchos.ts` | Pasta da geração; `gravarSettingsDaGeracao` (arquivo com o hash do conteúdo no nome) |
| M7 | `src/servico/endereco.ts` | `chaveDosDados`, `nomeDoPipe`, `arquivosDoServico`, `pastaBaseDoServico` |
| M8 | `src/servico/protocolo.ts`, `servidor.ts`, `servico/cliente.ts` | `PROTOCOLO`, `NUCLEO`, aperto de mão, token, capacidades, modo núcleo |
| M9 | `main/saida.ts`, `index.ts`, `bandeja.ts` | `prepararSaida(modo)`, `sair(modo, depois)`; `before-quit`, `session-end` e o menu passam por elas |
| M10 | `main/preferencias.ts`, `index.ts` | `DoTerminal.ondeRodam`; escolha do `Spawn` por terminal |
| M11 | `index.ts`, `sessoesDoApp.ts`, `shared/protocolo.ts` | Diálogo de falha do serviço; `SituacaoDeRetomada.tipo` ganha `sem-ligacao` e `em-outro-servico`; `Estado.servico` |
| M12 | `sessoesDoApp.ts` | `subagentes` semeados com `daTranscricao(lerTodosOsMetas(...), true)` ao reanexar |
| M13 | `servico/conferencia.ts` | Catálogo sem serviço: o caminho de hoje, sem mudança de formato |
| M14 | `src/servico/endereco.ts`, `scripts/dev-isolado.mjs`, `scripts/servico.mjs`, `test/aceite/servico.test.ts` | Tudo derivado da pasta de dados; ferramentas |
| M15, M20 | `src/servico/canal.ts`, `terminais.ts` | Pipe do canal e fichas no serviço; `abrir` com `canal: true` põe `ORQ_APP_*` |
| M16 | `src/servico/canal.ts`, `servico/ponteDoCanal.ts`, `sessoesDoApp.ts` | Fila numerada, `canalRecebido`, aplicação em ordem antes das saídas |
| M17, M18, M19 | `src/servico/canal.ts`, `main/canal/workers.ts` | Comandos segurados, reentrega dos de leitura, resposta "o app reiniciou", limites; `esperar` desconta o tempo já passado |
| M21 | `src/servico/terminais.ts`, `sessoesDoApp.ts` | Operação `digitarLinha`; `digitar` a usa quando o processo é do serviço |
| M22 | `servico/cliente.ts`, `sessoesDoApp.ts` | Sem a capacidade `canal`, o terminal novo usa o canal do app; `listar` sem `canal` vira ligação perdida |
| S1 | `shared/protocolo.ts`, `estado.ts`, `App.tsx` | `Estado.servico`; chip na `FaixaDeStatus` |
| S2 | `bandeja.ts` | Item de marcar "Terminais no serviço" |
| S3 | `servico/lancador.ts` | `podar` |
| S4 | `src/servico/diario.ts` | Diário em `servico\servico.log` |

---

## Decisões

### Decisão 87: Os terminais vivem num serviço separado; o app reanexa

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-001 do Marcus) |
| **Data** | 25/11/2026 |

**Contexto:** a Decisão 17 rejeitou o processo separado ("complexidade que a Decisão 18 dispensa", `DESIGN_ORQUESTRADOR_TERMINAL.md:205`) e a Decisão 18 fez do processo de fundo o que mantém os agentes (`:220`). O pedido novo, atualizar sem parar os agentes, exige trocar justamente esse processo.

**Escolha:** os PTYs, os espelhos e, na onda 2, o canal passam a um serviço que o app sobe e solta. O app guarda o catálogo, o estado, o motor e as telas; ao abrir, procura o serviço e reanexa o que está vivo. O `--resume` continua, sem código novo, como reserva para quando o serviço não está mais lá.

**Motivo:** é o único jeito de o processo do agente atravessar a troca do app (mapa-orca §4; P3 provou nesta máquina que o processo solto e o PTY dele sobrevivem ao fim do principal).

**Alternativas descartadas:** as do brainstorm, eixo 1 (`utilityProcess`, `claude --bg`, trocar só as telas).

**Consequências:** o serviço é a peça mais difícil de atualizar; por isso ele é pequeno, não conhece o catálogo e tem um núcleo que não muda (Decisão 91).

---

### Decisão 88: O serviço roda de uma cópia do executável, com outro nome, numa pasta por geração

| Atributo | Valor |
|---|---|
| **Status** | Aceita (eixo 1A da D-003; P1, P2, P4) |
| **Data** | 25/11/2026 |

**Contexto:** o instalador fecha os processos cujo caminho começa pela pasta instalada, com filtro `StartsWith` sem barra final, e sem PowerShell mata `Houdini.exe` por nome (P4). A cópia sobe como Node só com três arquivos de dados ao lado e pode ter outro nome (P1). O `node-pty` do pacote abre um ConPTY a partir dela (P2).

**Escolha:**

- **Base:** `%LOCALAPPDATA%\Houdini\servico\<chave>\`, com `<chave>` da pasta de dados (Decisão 89). **Pasta da geração:** `<base>\<geração>\`.
- **Geração:** os 12 primeiros hex do SHA-256 de: conteúdo de `servico.cjs`, de `gancho.cjs` e de `statusline.cjs`, versão do `node-pty`, `process.versions.electron` e o número do protocolo. Muda só quando muda algo que o agente vivo usa; uma atualização do app que não toca nisso reaproveita a pasta.
- **Conteúdo:** `terminais.exe` (cópia de `process.execPath`: o `Houdini.exe` instalado ou, em desenvolvimento, o `electron.exe`), `icudtl.dat`, `snapshot_blob.bin`, `v8_context_snapshot.bin`, `servico.cjs` (o serviço num arquivo só), `node_modules\node-pty\` (a árvore como vai no pacote, `app/electron-builder.yml:13-16`), `scripts\gancho.cjs`, `scripts\statusline.cjs` e `materializado.json` (geração, versão do Electron e SHA-256 de cada arquivo).
- **Montagem:** numa pasta `.montando-<pid>-<aleatório>` ao lado, renomeada para `<geração>` no fim. Pasta que já existe e confere com o `materializado.json` é reaproveitada; nunca é sobrescrita. Pasta que existe e não confere é renomeada para `.lixo-<aleatório>` antes de montar de novo (só acontece sem serviço vivo, porque o app só monta quando vai subir um).
- **Guardas antes de usar:** a pasta da geração não pode começar pela pasta instalada (`dirname(process.execPath)`, comparação sem diferenciar maiúsculas), o nome do executável não pode ser `Houdini.exe`, e o maior caminho dentro dela tem de ter até 250 caracteres (limite do ConPTY que o Orca respeita, mapa-orca §4.2). Falhou: o serviço fica indisponível, com o motivo (Decisão 102).
- **Poda (S3):** ao subir um serviço novo, o app apaga as outras gerações da mesma `<chave>` e as `.lixo-*`; falha ao apagar é ignorada e tentada na próxima. Ao adotar um serviço vivo, nada é apagado. Um arquivo `origem.json` em `<base>` guarda a pasta de dados; bases cuja pasta de dados não existe mais (testes) são apagadas na mesma hora.

**Motivo:** nada da pasta instalada fica em uso por processo de fora; o filtro do instalador não alcança `%LOCALAPPDATA%\Houdini\` (não começa por `...\Programs\Houdini`); o nome `terminais.exe` escapa do `taskkill` por nome (P4, ressalva 2); a geração por conteúdo evita copiar 260 MB a cada release.

**Alternativas descartadas:**
1. Node do sistema (eixo 1B): descartada na D-003.
2. Pasta da cópia dentro da pasta de dados: `%APPDATA%` é o perfil móvel; 260 MB por geração não cabem ali (o Orca também separa: cópia em `%LOCALAPPDATA%`, arquivos de execução em `%APPDATA%`, mapa-orca §1).
3. Uma pasta de geração compartilhada entre pastas de dados: a poda teria de saber de todos os serviços vivos da máquina.

**Consequências:** a primeira abertura de cada geração copia cerca de 260 MB (alguns segundos, em segundo plano). O código do serviço precisa sair num arquivo só e fora do `app.asar` (manifesto, item 9). A-S8 (em desenvolvimento a cópia do `electron.exe` sobe igual) é conferida no passo 0; se for falsa, em desenvolvimento o lançador usa o Node do sistema, que a P2 já provou.

---

### Decisão 89: Um serviço por pasta de dados; teste e desenvolvimento em pasta própria

| Atributo | Valor |
|---|---|
| **Status** | Aceita (P10) |
| **Data** | 25/11/2026 |

**Contexto:** tudo o que o app guarda sai de `app.getPath('userData')` (`index.ts:161`, `:196`, `:199`, `:206`) e a trava de instância única é por pasta de dados (`index.ts:35-36`; P10). Hoje o `npm run dev` e o instalado usam a mesma pasta (`index.ts:31-33`). A Decisão 18 dizia que parar o `npm run dev` encerra os terminais (`DESIGN_ORQUESTRADOR_TERMINAL.md:225`); com o serviço isso deixa de ser verdade.

**Escolha:**

- `chave = sha256(pastaDeDados em minúsculas).slice(0, 12)`. O pipe de controle, o token, o `vivo.json`, o diário e a base das cópias derivam dela (seção "Protocolo"). **Uma pasta de dados, um catálogo, um serviço.**
- A chave nunca é derivada de outra coisa. Um serviço separado para o mesmo catálogo seria o pior caso: o app veria sessões `viviaAoSair` que o "seu" serviço não tem e as retomaria por cima do processo vivo no outro.
- **App de teste:** `Houdini.exe --user-data-dir=<pasta>` (ou `dist\win-unpacked\Houdini.exe`, sem instalar) abre com catálogo, trava e serviço próprios, ao lado do instalado.
- **Desenvolvimento:** `npm run dev` não muda (continua na pasta de dados real, e a trava o impede de abrir com o instalado aberto). `npm run dev:isolado` roda `electron-vite dev -- --user-data-dir=<pasta>` (o electron-vite 6 repassa o que vem depois de `--`, P10), com a pasta em `%TEMP%\houdini-dev` ou a de `ORQ_DADOS`.
- **Fim do desenvolvimento:** parar o `npm run dev:isolado` deixa os terminais vivos no serviço daquela pasta, como no instalado. `npm run servico -- listar|encerrar --dados <pasta>` fala o núcleo do protocolo e encerra o que sobrou.
- **Testes:** sempre em `mkdtempSync(tmpdir())`, como os de aceite já fazem (`app/test/aceite/terminal.test.ts:27`). O teste de integração recusa rodar se a pasta de dados não estiver sob `os.tmpdir()`.

**Motivo:** o isolamento sai de uma regra só, que o endereço já carrega. O build da onda 1 é feito por um worker que roda dentro do Houdini real: com o instalado aberto, a trava já impede qualquer app na pasta real; o que faltava era um caminho fácil para a pasta própria.

**Alternativas descartadas:**
1. `npm run dev` passar a usar pasta própria por padrão: muda o que o Marcus tem hoje (lista de projetos e sessões no dev) sem ele ter pedido.
2. Chave com sufixo `-dev` na mesma pasta de dados: é o caso de dois serviços para um catálogo, descrito acima.

**Consequências:** cada pasta de dados de teste com app empacotado deixa uma cópia de 260 MB, que a poda apaga quando a pasta de teste some. O README passa a dizer que parar o desenvolvimento não encerra os terminais.

---

### Decisão 90: O app sobe o serviço solto, espera o pipe e adota o que estiver vivo

| Atributo | Valor |
|---|---|
| **Status** | Aceita (eixo 5B da D-003; P1, P3) |
| **Data** | 25/11/2026 |

**Escolha:**

- **Subir:** `child_process.spawn(terminais.exe, [servico.cjs, '--dados', <pasta>, '--geracao', <id>], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...ambiente, ELECTRON_RUN_AS_NODE: '1' } })` e `unref()`. É a forma que a P3 testou. Não há canal IPC nem leitura de stdout: o executável é gráfico e não escreve no console (P1).
- **Pronto:** o app tenta conectar no pipe e fazer o aperto de mão, a cada 200 ms, por até 10 s. Passou disso: indisponível, com o fim do diário no motivo.
- **Um vivo por vez:** o serviço escuta o pipe antes de qualquer outra coisa; se o nome já está ocupado, sai com código 20 sem tocar em nada. Depois de escutar, grava o token (novo a cada subida) e o `vivo.json`.
- **Adotar (`garantir`):** ao abrir, o app (1) lê `servico\vivo.json` e tenta o pipe que ele indica; (2) sem o arquivo, tenta o pipe do protocolo atual e os de versões menores; (3) conectou: adota, qualquer que seja a geração. Só quando não há serviço vivo (Decisão 94 diz como se prova) ele monta a geração do build atual e sobe um.
- **Geração anterior:** adotado um serviço de geração diferente da do build, com o mesmo protocolo, o app usa o que ele declarar nas capacidades, os terminais novos nascem nele, e `Estado.servico.anterior` fica verdadeiro. O serviço novo só sobe quando o antigo sair.
- **Sair sozinho:** o serviço sai quando não tem terminal vivo, não tem nada por entregar (saída guardada; na onda 2, fila do canal) e ficou 60 s sem cliente. Com algo por entregar e sem terminal vivo, espera o app por até 12 h. Ao sair, apaga o token e o `vivo.json`.
- **Quando sobe:** ao abrir o app, em segundo plano, se a preferência é `servico`. A abertura de um terminal espera o serviço ficar pronto.
- **Erros dentro do serviço:** exceção não tratada vai ao diário e o processo continua; erro numa conexão fecha só a conexão.

**Motivo:** adotar sempre o vivo é o que dispensa adaptadores e roteador (eixo 5B). Esperar o pipe, e não um aviso do filho, deixa o lançamento igual para o serviço recém-subido e para o adotado.

**Alternativas descartadas:**
1. Canal IPC com mensagem "pronto", como o Orca (mapa-orca §4.1): exige `stdio` com `ipc`, e a P3 só provou `stdio: 'ignore'`.
2. Subir só na primeira abertura de terminal: a primeira conversa do dia esperaria a cópia.

**Consequências:** "Finalizar árvore de processos" no app derruba o serviço, porque o filho solto guarda o PID do pai (P3). É limite aceito: os testes de aceite e o README dizem aba Detalhes e "Finalizar tarefa". Lançar por um processo intermediário (C1 do DEFINE) não foi testado e fica fora.

---

### Decisão 91: Protocolo pequeno que só cresce, com versão, token e núcleo congelado

| Atributo | Valor |
|---|---|
| **Status** | Aceita (eixo 5B da D-003). O aviso e a escolha diante de protocolo incompatível: D-009 (a), do Marcus; construídos na U4 com a D-020 (um serviço por vez, "Trocar para o serviço novo"), em [SLICE_ATUALIZAR_SEM_FECHAR_4.md](./SLICE_ATUALIZAR_SEM_FECHAR_4.md) |
| **Data** | 25/11/2026 |

**Escolha:** a seção "Protocolo" é o contrato. Em resumo:

- Mensagens JSON de uma linha, UTF-8, numa conexão que fica aberta; pedidos numerados e respostas com o mesmo número; eventos sem número.
- A versão (`PROTOCOLO = 1`) vai no nome do pipe e no aperto de mão. O token vai num arquivo da pasta de dados e é exigido no aperto de mão.
- **Só acrescentar não troca a versão:** o serviço lista o que sabe fazer em `capacidades`, campos desconhecidos são ignorados dos dois lados, e operação desconhecida recebe `ok: false`. A onda 2 entra assim (`canal`, `digitar-linha`), sem versão 2.
- **Núcleo congelado:** o aperto de mão, `listar`, `encerrar` e `encerrarTodos`, o formato do `vivo.json` e a regra de sair sozinho não mudam nunca, em versão nenhuma. O aperto de mão não recusa por versão diferente: responde com a versão dele e passa a aceitar só o núcleo.
- **Mínimo seguro diante de outra versão** (o que esta entrega constrói, testado com um serviço falso, AT-S11): o app não sobe outro serviço, não retoma o que o núcleo lista como vivo, mostra essas sessões com a situação `em-outro-servico`, recusa abrir terminal no serviço dizendo por quê, e oferece encerrar os terminais do serviço antigo (`encerrarTodos`). Depois disso o serviço antigo sai sozinho, o novo sobe, e as sessões voltam por `--resume`.

**Motivo:** com um vivo por vez e o núcleo fixo, ninguém fica vivo e inalcançável, e a maioria das atualizações do app não toca no serviço.

**Alternativas descartadas:** o modelo completo do Orca (eixo 5A) e encerrar tudo a cada mudança (5C), no brainstorm.

**Consequências:** uma correção no serviço só vale depois que todos os terminais dele fecham. Um app **mais antigo** que encontre um serviço mais novo o acha pelo `vivo.json` (que não tem versão no nome) e cai no mesmo mínimo seguro; sem o `vivo.json` ele não o acharia, e esse resto de risco está em "Riscos". O texto do aviso, quando avisar e o que o Marcus escolhe são da D-009 e da U4.

---

### Decisão 92: A tela mora no serviço; o app guarda uma cópia que continua exatamente de onde o retrato parou

| Atributo | Valor |
|---|---|
| **Status** | Aceita (eixo 4A da D-003; P7). Substitui a Decisão 15 |
| **Data** | 25/11/2026 |

**Contexto:** hoje o espelho vive no gerente do processo principal (`gerente.ts:99`, `:117-123`) e três leituras dependem dele o tempo todo: o estado pela tela (`sessoesDoApp.ts:515-520`), a tela antes de um aviso (`:767-772`, `:822-843`) e o retrato para a janela (`:1396-1419`). O retrato reproduzido em outro tamanho reflui e muda as linhas (P7).

**Escolha:**

- O serviço mantém, por terminal, o mesmo espelho de hoje (`@xterm/headless`, 5.000 linhas, `SerializeAddon`; `app/src/main/terminais/espelho.ts:30-33`), alimentado pela saída do PTY com ou sem app conectado.
- O app mantém um espelho local por terminal, no gerente, como hoje. Para um terminal aberto nesta execução ele nasce vazio e recebe o fluxo desde a posição 0. Para um terminal reanexado ele nasce **no tamanho que veio com o retrato**, recebe o retrato, e só então recebe o fluxo.
- **Operação `retrato` com `acompanhar`:** devolve `{ texto, ate, cols, rows }` e, na mesma conexão, o serviço passa a mandar a saída daquele terminal a partir exatamente de `ate`, sem buraco e sem repetição. O corte é feito no serviço, que é quem conhece a posição; o cliente não precisa descartar nem juntar pedaços.
- **Posição:** unidades UTF-16 da saída desde a abertura do processo, o mesmo contador de hoje (`espelho.ts:36-45`). `criarEspelho(cols, rows, inicio?)` ganha o retrato inicial e a posição de partida, para `recebidos()` e `retratoComPosicao().ate` continuarem na mesma régua que a janela usa (`sessoesDoApp.ts:1402`, `:1409`).
- **Redimensionar:** o app pede, o serviço redimensiona o PTY e o espelho dele e emite `redimensionado` no meio do fluxo; o espelho local redimensiona **quando esse evento chega**, não na hora do pedido. Os dois espelhos aplicam a mudança no mesmo ponto da saída.
- **Saída de todos os terminais vai ao app** (não só a do anexado à janela), porque o estado pela tela e os avisos leem qualquer um. A janela continua recebendo só o anexado, agrupado a cada 12 ms (`sessoesDoApp.ts:42`, `:257-266`, `:288-294`).

**Motivo:** as leituras de tela continuam locais e síncronas com o que o app já tem; a tela e a rolagem voltam iguais depois de um reinício, inclusive o que saiu com o app fora (M3).

**Alternativas descartadas:**
1. Tela só no serviço, com uma ida e volta por leitura (eixo 4B): cada leitura viraria operação congelada no protocolo.
2. Corte no cliente, pela posição de cada pedaço: funciona, mas espalha por todo cliente a lógica que hoje está num lugar só (`anexar`).
3. Bytes crus guardados e reproduzidos (eixo 4C): a Decisão 15 já recusou (`DESIGN_ORQUESTRADOR_TERMINAL.md:157`).

**Consequências:** dois espelhos por terminal, e o serviço manda ao app a saída de todos. A-S9 mede o custo; se a digitação atrasar, a saída ganha enquadramento binário como capacidade nova. A P7 mediu tela parada e sintética; com o Claude Code trabalhando o teste de integração compara os dois espelhos depois de um reanexo no meio de saída contínua.

---

### Decisão 93: O app fala com o serviço pelo `Spawn` do gerente; os dois modos convivem

| Atributo | Valor |
|---|---|
| **Status** | Aceita (rede de segurança do brainstorm) |
| **Data** | 25/11/2026 |

**Contexto:** o gerente já recebe o `spawn` de fora e só conhece a interface `ProcessoDeTerminal` (`gerente.ts:10-22`, `:35-40`; `index.ts:167`). `sessoesDoApp.ts` chama o gerente de forma síncrona em dezenas de pontos e tem 2.009 linhas de teste em cima de um `node-pty` falso (`gerente.test.ts:5-25`).

**Escolha:**

- O cliente do serviço entrega um `Spawn` que devolve um **processo remoto**: um `ProcessoDeTerminal` cujo `write`, `resize` e `kill` viram mensagens, e cujo `onData` e `onExit` são alimentados pelos eventos `saida` e `saiu`. O gerente continua limpando o ambiente (`gerente.ts:45-51`, `:113`), montando a linha (`:90-93`) e mantendo o espelho local.
- O `Spawn` ganha `id` nas opções (o id do terminal no app, `T-xxxxxxxx`), que o `node-pty` ignora e o serviço usa para reanexar. O ambiente vai inteiro no pedido de abrir: o serviço não soma o dele (que tem `ELECTRON_RUN_AS_NODE`; o filtro `FORA_DO_AMBIENTE`, `gerente.ts:43`, já tira `ELECTRON_*`).
- `gerente.reanexar({ id, processo, cols, rows, retrato })` registra um terminal que já existe: mesmo mapa de vivos, espelho a partir do retrato, sem `spawn`.
- **Falha ao abrir no serviço** (executável não achado, pasta inválida) chega depois, como saída do processo com código -1 e o motivo escrito no espelho local. `localizarAgente` continua conferindo o executável antes (`sessoesDoApp.ts:601-602`).
- **Preferência `terminal.ondeRodam`** (`'servico'` padrão, ou `'app'`), em `DoTerminal` (`app/src/main/preferencias.ts:21`, `:38`, `:41-49`). Cada terminal novo usa o `Spawn` do modo em vigor; um terminal reanexado é sempre remoto. Os dois tipos convivem no mesmo gerente. Em `'app'`, tudo é como hoje: `pty.spawn`, canal do app, `ganchos.json` na pasta de dados, scripts na pasta instalada.
- **Serviço indisponível não troca de modo sozinho** (o brainstorm tirou o modo degradado automático): Decisão 102.
- **Queda do serviço com o app aberto:** todos os processos remotos disparam `onExit` com código -1, as sessões ficam encerradas com a situação "o serviço de terminais caiu", e o **Retomar** de cada uma sobe um serviço novo. Sem retomada automática (pergunta 3 do DEFINE).
- **Reconexão:** se a conexão cai e o serviço responde de novo com a mesma identidade (PID e `iniciadoEm`), o cliente refaz o que faz ao abrir: `listar` e `retrato` com `acompanhar` de cada terminal.

**Motivo:** a mudança fica na borda que já era trocável; `sessoesDoApp.ts` e os testes dele continuam síncronos, e o modo antigo fica inteiro, sem ramo novo dentro dele.

**Alternativas descartadas:**
1. Um segundo gerente, remoto, com a mesma interface e métodos assíncronos: propaga `await` por `iniciarProcesso` e por todos os caminhos de abrir e retomar, num arquivo de 1.468 linhas.
2. Preferência que vale só depois de reiniciar o app e para todos os terminais: deixaria órfãos no serviço ao trocar para `'app'`.

**Consequências:** a falha de abertura deixa de ser exceção síncrona e vira saída do processo; o `worker abrir` devolve o id e o worker aparece encerrado em seguida, com o motivo na tela.

---

### Decisão 94: A conferência entre o catálogo e o serviço; retomar só com o serviço comprovadamente ausente

| Atributo | Valor |
|---|---|
| **Status** | Aceita (eixo 3A da D-003). Substitui a escolha da Decisão 17 ("Nada é retomado sozinho", `DESIGN_ORQUESTRADOR_TERMINAL.md:199`, já desatualizada pelo código) |
| **Data** | 25/11/2026 |

**Contexto:** o catálogo tem um escritor só (`app/src/main/terminais/catalogo.ts:88-101`) e continua assim. Retomar por `--resume` uma conversa cujo processo está vivo no serviço abre a mesma conversa duas vezes: é o erro que esta decisão existe para impedir.

**Escolha:** a seção "Conferência entre o catálogo e o serviço" traz a regra completa. Em resumo: primeiro a situação do serviço (`ligado`, `ausente`, `nucleo`, `inalcancavel`), depois cada terminal. Vivo no serviço e no catálogo: reanexa. Saiu com o app fora: trata a saída. Vivo sem registro: órfão, não é encerrado sozinho. Marcado `viviaAoSair` e fora do serviço: retoma pelo caminho de hoje, mas **só** nas situações `ligado` e `ausente`. A ordem é fixa: reanexar tudo, depois as saídas, depois retomar.

**Motivo:** o `--resume` fica como está (`sessoesDoApp.ts:1310-1354`), e a única novidade é a porta antes dele.

**Alternativas descartadas:** serviço dono do catálogo (3B) e os dois gravando (3C), no brainstorm.

**Consequências:** o catálogo não ganha campo. `ausente` tem de ser provado (A-S10); na dúvida vale `inalcancavel`, que não retoma.

---

### Decisão 95: O que o app reconstrói ao reanexar

| Atributo | Valor |
|---|---|
| **Status** | Aceita (P8) |
| **Data** | 25/11/2026 |

**Contexto:** o catálogo guarda o que a sessão é; o que é só de memória se perde com o app: o estado vivo de cada terminal (`sessoesDoApp.ts:91-100`, `:215`), os subagentes (`:236`), as esperas (`:242`), as fichas (`:218`), o terminal anexado (`:219`). `subagentesDe` devolve lista vazia para sessão viva sem memória (`:470`), e a transcrição só é lida na retomada (`:414`), marcando como interrompido o que não terminou (`:409`).

**Escolha:** a seção "O que o app reconstrói ao reabrir" traz a tabela inteira. Os três pontos que são decisão:

1. **Subagentes (P8):** ao reanexar, a lista parte de `daTranscricao(lerTodosOsMetas(pastaDe(r)), true)`: o que não terminou fica "trabalhando" (`app/src/shared/subagentes.ts:165-173`). A reserva do fim que já existe (`sessoesDoApp.ts:447-464`) fecha os que o `.meta.json` marca como terminados; na onda 2, os `SubagentStop` guardados fecham na ordem. O que morre com o processo continua sendo interrompido na saída (`sessoesDoApp.ts:302-303`).
2. **Estado:** parte do `estado` do catálogo. Na onda 2, os ganchos guardados o trazem até o presente. Sem ligação, vale a tela, já carregada: a espera do primeiro gancho (`sessoesDoApp.ts:41`, `:531`) e a de abertura (`:107`, `:764`) não se aplicam a terminal reanexado.
3. **Ligação:** cada terminal vivo tem uma de três: `app` (canal do app, aberto nesta execução), `servico` (canal do serviço, onda 2) ou `perdida` (reanexado, e o canal dele era de um app que não existe mais). Com ligação perdida o estado vem da tela para sempre, e a sessão ganha a situação `sem-ligacao`.

**Motivo:** nada disso precisa de dado novo em disco, e o que não dá para saber com certeza (subagente que morreu sem marcar o fim) erra para o lado de "segue trabalhando", como a P8 pediu.

**Alternativas descartadas:**
1. O serviço guardar e reenviar todos os ganchos desde a abertura do terminal: memória sem teto, para um dado que a transcrição já tem.
2. Marcar como interrompido o subagente sem fim ao reanexar: é o comportamento que a P8 apontou como errado.

**Consequências:** um subagente que morreu com o app fora sem gravar o fim fica "trabalhando" até a sessão dele encerrar. Aceito.

---

### Decisão 96: A saída do app passa por um caminho só, com dois modos

| Atributo | Valor |
|---|---|
| **Status** | Aceita (P9, P13). Substitui a Decisão 18 no que ela diz do "Sair". Quais itens da bandeja chamam cada modo: **pendente da D-006**, opção (a) recomendada no brainstorm |
| **Data** | 25/11/2026 |

**Contexto:** hoje três pontos encerram os terminais: o "Sair" da bandeja (`index.ts:253`, `app/src/main/bandeja.ts:38-40`), o `session-end` (`index.ts:259`) e o `before-quit` (`index.ts:268-275`), todos por `encerrarTodos` (`sessoesDoApp.ts:1450-1456`), que marca `viviaAoSair` e `estadoAoSair`, liga `saindo` (que cala os avisos de worker parado, `:234`, `:318`) e mata os processos (P9). A U3 vai mexer no mesmo `before-quit` (P13).

**Escolha:** `app/src/main/saida.ts`, dono do ciclo de saída:

```typescript
export type ModoDeSaida = 'manter' | 'encerrar'
/** Síncrono: marca viviaAoSair/estadoAoSair de quem está vivo, liga `saindo`, grava o catálogo. Não mata ninguém. */
prepararSaida(modo: ModoDeSaida): void
/** Prepara, encerra os terminais se o modo pede (esperando o serviço confirmar, até 3 s), e sai; 'reabrir' relança o app. */
sair(modo: ModoDeSaida, depois?: 'reabrir'): Promise<void>
```

- `manter`: os terminais do serviço seguem. Os do modo `app` morrem com o processo e voltam por `--resume`, como hoje.
- `encerrar`: `encerrarTodos` no serviço (uma mensagem, com confirmação) e `gerente.encerrarTodos()` para os do modo `app`.
- **`before-quit` sem preparo** (o `app.quit()` do instalador, do `window-all-closed`, `index.ts:279`, ou da captura de teste, `index.ts:141`): vale `prepararSaida('manter')`. Quem não pediu para encerrar não encerra.
- **`session-end`** (Windows desligando): `prepararSaida('manter')`. O Windows leva o serviço; na volta as sessões retomam por `--resume`.
- **Bandeja, pendente da D-006.** Com a opção (a): "Sair" chama `sair('encerrar')`, com a confirmação de hoje (`bandeja.ts:22-41`), e o item novo "Reiniciar o Houdini" chama `sair('manter', 'reabrir')`. Com (b): "Sair" chama `sair('manter')` e "Sair e encerrar os agentes", `sair('encerrar')`. Com (c): como (a), sem o item de reiniciar. Os três cabem nas duas funções; a resposta muda só o menu (manifesto, item 19).
- **Contrato para a U3 (P13):** o clique de atualizar chama `prepararSaida('manter')` e só depois dispara o instalador (que fecha o app em cerca de 1,3 s, P11). A U3 nunca chama `encerrarTodos`, e a conferência dela não pode supor que os terminais voltam por `--resume`.

**Motivo:** uma função para os três pontos de hoje e para o da U3; o modo padrão é o que não destrói.

**Alternativas descartadas:**
1. `before-quit` continuar encerrando por padrão, com um sinal "não encerre" ligado antes: qualquer saída que esqueça o sinal mata os agentes, que é o contrário do que a feature promete.

**Consequências:** fechar a janela continua só escondendo o app (`bandeja.ts:54-62`). Para a U1 há gatilho de teste que não depende da D-006: matar o app (AT-S02) e o instalador por cima (AT-S03); o reinício pelo menu (AT-S01) usa o item que a D-006 definir. Na onda 2, `sair('manter')` espera até 10 s os comandos com efeito em andamento terminarem (Decisão 99).

---

### Decisão 97: Scripts de gancho e arquivo do `--settings` na pasta da geração, só acrescentando

| Atributo | Valor |
|---|---|
| **Status** | Aceita (P4, ressalva 3; P6). Entra na onda 1 (ver "Ajuste em relação à quebra" no DEFINE) |
| **Data** | 25/11/2026 |

**Contexto:** hoje o `--settings` é `ganchos.json` na pasta de dados, regravado a cada abertura do app, apontando para os scripts em `app.asar.unpacked\scripts` (`index.ts:28`, `:162-164`; `app/src/main/terminais/ganchos.ts:21-37`). O Claude Code lê esse arquivo só ao abrir a sessão (P6), então o caminho dos scripts fica cravado no agente; e o instalador apaga e regrava a pasta dos scripts (P4).

**Escolha:**

- `gancho.cjs` e `statusline.cjs` são copiados para `<pasta da geração>\scripts\` na montagem (Decisão 88).
- O arquivo do `--settings` de um terminal do serviço fica na **pasta da geração do serviço vivo** (que o aperto de mão informa), com o nome `ganchos-<8 hex do SHA-256 do conteúdo>.json`. O app monta o conteúdo com `montarSettings` (o Node do sistema e os scripts daquela pasta), e grava o arquivo se ele ainda não existe. Nunca regrava um que existe.
- Sem Node no PATH: nenhum arquivo, nenhum `--settings`, estado pela tela, como hoje (`index.ts:164-165`).
- No modo `app`, tudo como hoje.

**Motivo:** um agente vivo nunca vê o arquivo dele mudar nem os scripts dele sumirem; e um caminho de Node que mudou (o `ganchos.json` de hoje acompanha isso a cada abertura) gera um arquivo novo, que só os terminais novos usam.

**Alternativas descartadas:**
1. Deixar para a onda 2: o AT-S03 da onda 1 (instalador por cima) esbarraria nos scripts em uso de dentro da pasta instalada (P4).
2. Um `ganchos.json` por geração, regravado: é sobrescrever arquivo de agente vivo.

**Consequências:** agentes que nasceram num serviço de geração anterior continuam usando os scripts da geração deles depois de uma atualização do app. O electron-builder continua levando os scripts no pacote (`app/electron-builder.yml:10-11`, `:22`): é de lá que a montagem copia.

---

### Decisão 98: O pipe do canal e as fichas passam ao serviço (onda 2)

| Atributo | Valor |
|---|---|
| **Status** | Aceita (eixo 2A da D-003). Substitui a Decisão 16 |
| **Data** | 25/11/2026 |

**Contexto:** hoje o processo de fundo abre o pipe `orquestrador-app-<aleatório>` e guarda as fichas (`app/src/main/canal/servidor.ts:27`, `:30`, `:116-120`); `iniciarProcesso` pede a ficha e a põe no ambiente (`sessoesDoApp.ts:605-615`).

**Escolha:**

- O serviço com a capacidade `canal` abre um segundo pipe, `\\.\pipe\houdini-canal-<chave>-<12 hex aleatórios>`, novo a cada subida do serviço. O formato para o agente é o de hoje, sem mudança: uma mensagem JSON por conexão, limite de 256 KB, 10 s para a linha chegar (`servidor.ts:7-8`, `:85-87`), resposta JSON e fim.
- `abrir` com `canal: true`: o serviço gera a ficha (24 bytes aleatórios, como `servidor.ts:117`), guarda só em memória, e põe `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL` e `ORQ_APP_FICHA` no ambiente do processo. O app não manda essas variáveis nesse caso. A ficha some quando o terminal é esquecido.
- O serviço confere `terminal` e `ficha` e responde "ficha desconhecida" como hoje (`servidor.ts:47`). **Tudo o mais é do app:** papel, task e permissão continuam vindo de `vinculoDoTerminal` (`app/src/main/canal/workers.ts:185-203`).
- Do corpo de cada mensagem o serviço lê só `tipo`, `terminal`, `ficha` e, em `tipo: "worker"`, `comando` e `limite` (Decisão 99). O resto passa sem ser interpretado.
- No app, `ponteDoCanal.ts` recebe os eventos e chama as mesmas três funções de `DepsDoCanal` (`servidor.ts:12-25`): `aoGancho`, `aoStatusline` e `aoComando`. O canal do app (`servidor.ts`) continua existindo: é o do modo `app` e o dos terminais de um serviço sem a capacidade (M22).
- `ambienteDoTerminal` (`sessoesDoApp.ts:1439-1442`, usado só pelo aceite) continua síncrono: o app guarda o que veio na resposta de `abrir`; para um terminal reanexado, pede `ambiente` ao serviço uma vez.

**Motivo:** o serviço não reinicia, então o ambiente do agente continua válido; `gancho.cjs`, `statusline.cjs` e `canal.mjs` não mudam e a skill não precisa ser reinstalada (M15). "A ficha vale enquanto o terminal vive" (`DESIGN_ORQUESTRADOR_TERMINAL.md:186`) continua verdadeira.

**Alternativas descartadas:** o app dono do pipe, com nome estável e fichas em disco (eixo 2B), no brainstorm.

**Consequências:** o serviço ganha uma fila e um repasse (Decisão 99). A ficha passa pelo pipe de controle nas respostas de `abrir` e `ambiente`, para quem apresentou o token.

---

### Decisão 99: O que o serviço guarda e o que ele segura com o app fora (onda 2)

| Atributo | Valor |
|---|---|
| **Status** | Aceita (P5) |
| **Data** | 25/11/2026 |

**Contexto:** o gancho sai em até 300 ms e não lê a resposta (`app/scripts/gancho.cjs:7`, `:26-27`); a statusline também (`app/scripts/statusline.cjs:9`, `:34-35`). O `canal.mjs` manda um comando e espera a resposta JSON até a conexão fechar, e desiste sozinho depois de 60 s, ou do limite mais 30 s no `esperar` (`plugin/skill/orq/scripts/canal.mjs:15-32`; `plugin/skill/orq/scripts/orq.mjs:123`). Hoje, quando quem pediu fecha a conexão, o servidor aborta o que o app fazia (`servidor.ts:82-92`; `workers.ts:293`).

**Escolha:**

| Mensagem | Com o app conectado | Com o app fora |
|---|---|---|
| `gancho` | Responde `ok` ao agente na hora e manda ao app o evento `canal`, numerado | Responde `ok` e põe na **fila**, em ordem. Teto: 20.000 itens ou 64 MB; estourou, sai o mais antigo e o terminal dele é marcado com `perdidos` |
| `statusline` | O mesmo | Guarda só a última de cada terminal |
| `worker`, de leitura (`esperar`, `ler`, `listar`) | Entrega ao app como pedido; a resposta do app volta ao agente | **Segura a conexão.** Entrega quando o app voltar. Se o app sai com o pedido em andamento, entrega de novo ao app que voltar |
| `worker`, com efeito (`abrir`, `enviar`, `encerrar`, `mover`, e qualquer comando que o serviço não conheça) | O mesmo | Segura e entrega quando o app voltar. Se o app sai **depois de receber** e antes de responder, responde ao agente: "o app reiniciou enquanto atendia este comando; confira com orq.mjs worker listar antes de repetir". Nunca entrega duas vezes |

- **Limite da espera sem app:** 50 s para os comandos comuns e `limite + 20` s para o `esperar` (com o `limite` do pedido, 540 quando ausente, até 3.600), contados da chegada. Passou: "o Houdini não voltou em N s; o comando não foi executado". Os dois ficam abaixo do tempo em que o `canal.mjs` desiste, para a mensagem clara chegar antes da genérica.
- **Agente desistiu** (a conexão dele fechou): o serviço tira o comando e avisa o app com `comandoAbandonado`, que aborta o sinal como hoje.
- **`esperar` reentregue:** o pedido leva `recebidoEm`; o app desconta o tempo já passado do limite, de modo que a resposta sai no prazo original (`workers.ts:284-285` passa a partir desse instante).
- **Entrega:** todo evento `canal` tem um número crescente; o app confirma com `canalRecebido { ate }` e o serviço só então descarta. Ao reconectar, o serviço reenvia o que não foi confirmado, na ordem. Aplicar um gancho duas vezes é inofensivo: `mudarEstado` só age na transição (`sessoesDoApp.ts:331-333`).
- **Ordem ao voltar:** ganchos e statusline guardados, depois as saídas de processo, depois os comandos que esperavam (seção "Conferência").
- **Saída planejada:** `sair('manter')` espera até 10 s os comandos com efeito em andamento terminarem antes de desconectar.

**Motivo:** o `worker esperar` aberto no meio da atualização não quebra o turno do orquestrador (M17); o `worker abrir` nunca roda duas vezes (M18); e o que aconteceu com o app fora chega na ordem (M16).

**Alternativas descartadas:**
1. O app dizer ao serviço, ao receber cada comando, se ele pode ser repetido: o serviço ficaria sem regra para o comando que chega com o app fora.
2. O `canal.mjs` informar quanto espera: muda a skill instalada, que a U2 promete não tocar.
3. Um limite só para todos: ou corta o `esperar` cedo demais, ou deixa os outros caírem na mensagem genérica dos 60 s.

**Consequências:** a lista de comandos de leitura e os dois limites fazem parte do contrato da capacidade `canal`. É a única leitura que o serviço faz do corpo de uma mensagem. Um comando novo que a skill ganhe depois é tratado por um serviço antigo como comando com efeito e com 50 s: o lado seguro.

---

### Decisão 100: O aviso é digitado inteiro pelo serviço (onda 2)

| Atributo | Valor |
|---|---|
| **Status** | Aceita (risco da U2 na quebra) |
| **Data** | 25/11/2026 |

**Contexto:** `digitar` escreve o texto, espera 300 ms e escreve o Enter em três chamadas separadas (`sessoesDoApp.ts:783-814`). Se o app morre entre o texto e o Enter, o texto fica no campo; na volta, o app o leria como rascunho do Marcus (`sessoesDoApp.ts:822-843`), mandaria o aviso de novo e devolveria a metade ao campo.

**Escolha:** capacidade `digitar-linha` e operação `digitarLinha { id, texto, depois? }`: o serviço escreve `texto`, espera 300 ms, escreve `\r` e, se veio `depois`, espera 300 ms e o escreve sem Enter (o rascunho de volta). O processo remoto ganha `digitarLinha?`; `digitar` o usa quando existe e mantém a sequência de hoje quando não (modo `app`, ou serviço sem a capacidade). A limpeza do campo e a conferência de que ele esvaziou (`sessoesDoApp.ts:787-798`) continuam no app, antes, porque leem a tela.

**Motivo:** com o terminal sobrevivendo ao app, a sequência tem de terminar em quem sobrevive.

**Alternativas descartadas:**
1. Texto e Enter numa escrita só: "colado junto, vira parte do texto" (`sessoesDoApp.ts:775`).

**Consequências:** se o app morre depois de limpar o campo e antes do `digitarLinha`, o rascunho do Marcus se perde. Para não sumir sem rastro, o app grava o rascunho no log antes de limpar.

---

### Decisão 101: O serviço não importa nada do Electron

| Atributo | Valor |
|---|---|
| **Status** | Aceita (condição do eixo 1 no brainstorm) |
| **Data** | 25/11/2026 |

**Escolha:** tudo em `app/src/servico/` e o que ele importa (`app/src/main/terminais/espelho.ts`, que só usa o xterm, `espelho.ts:3-4`) roda no Node comum. O cliente, o lançador e a conferência também não importam o Electron: recebem por parâmetro o que vem dele (`process.execPath`, a pasta de dados, a pasta dos scripts). Um teste percorre os imports a partir de `src/servico/index.ts` e falha se achar `electron`.

**Motivo:** os testes de vitest e o teste de integração sobem o serviço com o Node do sistema, sem empacotar nada; e trocar quem lança (eixo 1A por 1B) continua sendo mudar só o lançador.

**Consequências:** o serviço é empacotado por um build próprio, num arquivo só (`out/servico/servico.cjs`), com o `node-pty` de fora.

---

### Decisão 102: O que fica visível, e a falha que pede escolha

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 25/11/2026 |

**Escolha:**

- `Estado.servico` (ao lado de `terminaisDoApp`, `app/src/shared/protocolo.ts:305-308`): `{ modo: 'servico' | 'app', situacao: 'ligado' | 'subindo' | 'indisponivel' | 'outra-versao' | 'inalcancavel', motivo, geracao, geracaoDoApp, anterior, vivos, orfaos }`. A `FaixaDeStatus` (`app/src/renderer/src/App.tsx:14`, `:99-102`) ganha um chip só de leitura (S1). A U4 monta o aviso dela em cima desse estado.
- **Sessão:** `SituacaoDeRetomada.tipo` (`protocolo.ts:149-156`) ganha `sem-ligacao` e `em-outro-servico`. A faixa que já existe no cabeçalho da conversa mostra o texto (`app/src/renderer/src/telas/ConversaNoTerminal.tsx:134-136`).
- **Situações que param o app e pedem escolha**, por caixa nativa no processo principal, como a do "Sair" (`bandeja.ts:35`):

| Situação | Texto | Escolhas |
|---|---|---|
| Serviço indisponível (a pasta não monta, guarda da Decisão 88, não sobe em 10 s) | O motivo e o fim do diário | "Tentar de novo"; "Usar os terminais dentro do app nesta execução" (vale até o app fechar; a preferência não muda) |
| Serviço vivo e inalcançável (token recusado, pipe mudo) | "Há um serviço de terminais vivo com o qual o app não consegue falar; as sessões dele não foram retomadas" | "Tentar de novo"; "Encerrar o serviço à força e retomar" (mata o PID do `vivo.json`; os terminais dele fecham) |
| Terminais vivos sem registro no catálogo | Quantos são | "Encerrar"; "Deixar" |
| Serviço de outro protocolo | Mínimo seguro da Decisão 91; texto da D-009 (a), na U4 ([SLICE_ATUALIZAR_SEM_FECHAR_4.md](./SLICE_ATUALIZAR_SEM_FECHAR_4.md)) | "Encerrar os terminais do serviço antigo"; "Deixar" |

**Motivo:** uma falha nunca aparece como sucesso, e nenhum terminal muda de modo sem o Marcus escolher.

**Alternativas descartadas:**
1. Cair sozinho para os terminais dentro do app: é o modo degradado automático que o brainstorm tirou.
2. Uma tela de serviço no app: são quatro situações raras; a caixa nativa não pede ponte nem componente novo.

---

## Decisões substituídas

O `DESIGN_ORQUESTRADOR_TERMINAL` ganha a marca "substituída por" na U4 (quebra do brainstorm). Aqui fica o registro do que troca o quê.

| Onde | Dizia | Passa a valer |
|---|---|---|
| Decisão 15 (`DESIGN_ORQUESTRADOR_TERMINAL.md:151`) | A tela mora no processo de fundo | Decisão 92: mora no serviço, com cópia no app |
| Decisão 16 (`:172`) | O processo de fundo abre o pipe e guarda as fichas | Decisão 98: o serviço abre o pipe e guarda as fichas; a tabela de papéis e "a ficha vale enquanto o terminal vive" continuam |
| Decisão 17, escolha (`:199`) | "Nada é retomado sozinho" | Decisão 94: reanexa o que está vivo, depois retoma o que não está |
| Decisão 17, alternativa 2 (`:205`) | Processo separado rejeitado | Decisão 87 (D-001) |
| Decisão 18, motivo (`:220`) | Esconder a janela "é o que mantém os agentes trabalhando sem um processo separado" | Decisão 87: quem mantém é o serviço. Fechar a janela continua escondendo o app |
| Decisão 18, escolha (`:218`) | "Sair" encerra | Decisão 96: dois modos de saída; o que o "Sair" faz, pendente da D-006 |
| Decisão 18, consequência (`:225`) | Parar o `npm run dev` encerra os terminais | Decisão 89: deixa de encerrar; `npm run servico -- encerrar` |

---

## Protocolo entre o app e o serviço (contrato, versão 1)

### Endereço

| Item | Valor |
|---|---|
| `chave` | 12 primeiros hex do SHA-256 da pasta de dados, em minúsculas |
| Pipe de controle | `\\.\pipe\houdini-terminais-v<P>-<chave>` (`P` = versão do protocolo) |
| Token | `<pasta de dados>\servico\servico-v<P>.token`: 32 bytes aleatórios em hex, novo a cada subida do serviço |
| `vivo.json` **(congelado)** | `<pasta de dados>\servico\vivo.json`: `{ "pid", "protocolo", "pipe", "token" (caminho do arquivo), "iniciadoEm", "geracao" }`, gravado por rename; apagado quando o serviço sai |
| Diário | `<pasta de dados>\servico\servico.log`, uma linha JSON por evento, 5 MB e uma volta |
| Cópias | `%LOCALAPPDATA%\Houdini\servico\<chave>\<geração>\` |

### Formato

- Uma mensagem JSON por linha (`\n`), UTF-8; linha de até 64 MB (o retrato cabe); JSON inválido fecha a conexão.
- Pedido: `{ "t": "<operação>", "n": <número>, ... }`. Resposta: `{ "re": <número>, "ok": true, ... }` ou `{ "re": <número>, "ok": false, "motivo": "..." }`. Evento: `{ "t": "<evento>", ... }`, sem `n`.
- Campos desconhecidos são ignorados dos dois lados. Operação desconhecida recebe `ok: false`.
- **Um cliente por vez.** Um aperto de mão válido numa conexão nova fecha a anterior (evento `substituido`).
- Antes do aperto de mão, só `ola` é aceito; 5 s sem ele fecham a conexão.

### Núcleo congelado

Não muda em versão nenhuma. É o que um app de qualquer versão consegue fazer com um serviço de qualquer versão.

| Mensagem | Forma |
|---|---|
| `ola` (cliente) | `{ "t": "ola", "protocolo": <do cliente>, "token": "<hex>" }` |
| `ola` (serviço) | `{ "t": "ola", "ok": true, "protocolo": <do serviço>, "servico": { "pid", "iniciadoEm", "geracao", "pasta" }, "capacidades": [...] }` ou `{ "t": "ola", "ok": false, "motivo": "..." }` (só por token errado), seguido do fim da conexão |
| `listar` | `{ "t": "listar", "n" }` → `{ "re", "ok": true, "terminais": [{ "id", "pid", "vivo", "cols", "rows", "abertoEm", "saiuEm", "codigo" }] }`. Traz os vivos e os que saíram e ainda não foram esquecidos |
| `encerrar` | `{ "t": "encerrar", "n", "id" }` → `{ "re", "ok": true }`. Pede o fim do processo; o fim chega depois, em `listar` ou no evento `saiu` |
| `encerrarTodos` | `{ "t": "encerrarTodos", "n" }` → `{ "re", "ok": true, "encerrados": <quantos> }`, respondido quando todos saíram ou em 3 s. Os terminais que ele encerrou e saíram são esquecidos (somem de `listar`; o `saiu` de cada um foi antes da resposta); saídas anteriores ainda não lidas ficam |

Regras do núcleo: com `protocolo` diferente do dele, o serviço aceita o `ola` e passa a responder só às operações do núcleo ("protocolo diferente: só o núcleo" para as demais). O serviço sai sozinho pela regra da Decisão 90.

### Operações de terminal (onda 1, capacidade `terminais`)

| Operação | Pedido | Resposta e efeito |
|---|---|---|
| `abrir` | `{ id, arquivo, argumentos, pasta, env, cols, rows }` | `{ pid }`. Abre o PTY com exatamente esse ambiente; a conexão passa a acompanhar o terminal desde a posição 0. `ok: false` com o motivo se o id já existe ou o processo não abre |
| `escrever` | `{ id, dados }`, sem `n` | Sem resposta. Terminal que não existe: ignorado |
| `redimensionar` | `{ id, cols, rows }`, sem `n` | Sem resposta. Limita a 20 a 500 colunas e 5 a 300 linhas (como `gerente.ts:135-136`), redimensiona o PTY e o espelho e emite `redimensionado` |
| `retrato` | `{ id, acompanhar }` | `{ texto, ate, cols, rows }`. Com `acompanhar`, a conexão recebe a saída a partir de `ate`, sem buraco nem repetição. Vale também para terminal que já saiu e não foi esquecido |
| `esquecer` | `{ id }` | Descarta o registro, o espelho e (onda 2) a ficha de um terminal que já saiu. Recusado para terminal vivo |

| Evento | Forma |
|---|---|
| `saida` | `{ id, de, dados }`: `de` é a posição do primeiro caractere, em unidades UTF-16 desde a abertura |
| `redimensionado` | `{ id, em, cols, rows }`: `em` é a posição da saída em que a mudança valeu |
| `saiu` | `{ id, codigo, em }`. O registro e o espelho ficam até `esquecer` |
| `substituido` | Outro cliente assumiu; a conexão fecha |

### Canal e digitação (onda 2, capacidades `canal` e `digitar-linha`)

| Operação ou evento | Forma |
|---|---|
| `abrir` com `canal: true` | Resposta `{ pid, canal: { caminho, ficha } }`; o serviço põe `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL` e `ORQ_APP_FICHA` no ambiente |
| `listar` | Cada terminal ganha `canal: true` quando o canal dele é o do serviço |
| `ambiente` | `{ id }` → `{ ORQ_APP_CANAL, ORQ_APP_TERMINAL, ORQ_APP_FICHA }` |
| `canalEntregar` | O app está pronto: o serviço manda o que guardou, em ordem, e passa a mandar ao vivo |
| evento `canal` | `{ seq, terminal, tipo: "gancho" \| "statusline", corpo, perdidos? }`, com `corpo` igual à mensagem do agente sem a ficha |
| `canalRecebido` | `{ ate }`, sem `n`: o serviço descarta até `seq = ate` |
| evento `comando` | `{ seq, terminal, corpo, recebidoEm }`: um comando de worker esperando resposta |
| `comandoResposta` | `{ seq, ok, resultado? , motivo? }`: o serviço escreve a resposta ao agente e fecha a conexão dele |
| evento `comandoAbandonado` | `{ seq }`: quem pediu desistiu |
| `digitarLinha` | `{ id, texto, depois? }` → `{ ok }` quando a sequência terminou |

### Capacidades

| Capacidade | Onda | O app sem ela |
|---|---|---|
| `terminais` | 1 | Não usa o serviço para abrir |
| `canal` | 2 | Põe `ORQ_APP_*` do canal do app no ambiente; o terminal fica com ligação `app` e, depois de um reinício, `perdida` |
| `digitar-linha` | 2 | `digitar` usa a sequência de hoje |

---

## Conferência entre o catálogo e o serviço

Roda uma vez ao abrir o app, dentro de `criarSessoesDoApp`, antes de o motor emitir o primeiro retrato e antes de `retomarOQueEstavaAberto` (`index.ts:262-264`). Roda de novo depois de uma reconexão.

### 1. Situação do serviço

| Situação | Como se chega | O que libera |
|---|---|---|
| `ligado` | Aperto de mão aceito, mesmo protocolo | Reanexar, tratar saídas, retomar o resto |
| `ausente` | **Provado:** o pipe do `vivo.json` (ou, sem ele, os pipes do protocolo atual e dos menores) recusa a conexão, **e** o `vivo.json` não existe ou o PID dele não existe ou não é de um `terminais.exe`, `electron.exe` ou `node.exe` (`tasklist`) | Retomar tudo o que está marcado, como hoje; subir um serviço novo |
| `nucleo` | Aperto de mão aceito com outro protocolo | Só listar e encerrar. Não retoma o que está vivo lá; não sobe outro |
| `inalcancavel` | O processo do `vivo.json` está vivo e o app não conclui o aperto de mão (token recusado, pipe mudo, tempo esgotado) | Nada. Caixa da Decisão 102 |

Com a preferência em `app`, o app ainda procura um serviço vivo: se houver, vale a tabela; se não houver, não sobe nenhum.

### 2. Cada terminal

`lista` é a resposta de `listar`; `catálogo` é `catalogo.lista()`.

| No serviço | No catálogo | Ação |
|---|---|---|
| Vivo | Registro existe | **Reanexar** (seção seguinte). Nunca `--resume`. Se o registro tinha `encerradaEm`, vale o serviço: o campo é limpo. `viviaAoSair` continua verdadeiro e `estadoAoSair` volta a nulo |
| Saiu, não esquecido | Registro existe | **Tratar a saída** com o `codigo` e o `em` guardados: o que `aoEncerrar` faz hoje (`sessoesDoApp.ts:295-324`), com o estado anterior tirado do catálogo. Worker que não tinha parado gera o aviso (`:318`, `:496-508`). Depois, `esquecer` |
| Vivo | Sem registro | **Órfão.** Não reanexa (não há sessão para mostrar) e não encerra. Entra em `Estado.servico.orfaos` e na caixa da Decisão 102 |
| Saiu, não esquecido | Sem registro | `esquecer` |
| Ausente | `viviaAoSair` verdadeiro | **Retomar** por `retomarOQueEstavaAberto`, sem mudança (`sessoesDoApp.ts:1310-1354`), só nas situações `ligado` e `ausente`. É o caso do serviço que morreu, do terminal do modo `app` e do catálogo de antes desta entrega (M13) |
| Ausente | Sem a marca | Nada: sessão encerrada, com o **Retomar** de sempre |

### 3. Ordem

1. Situação do serviço.
2. Reanexar todos os vivos, um por vez, esperando o retrato de cada um. Nenhum aviso é digitado e nenhum estado pela tela é calculado para um terminal antes de o espelho local dele estar carregado.
3. (Onda 2) Marcar como presentes os que saíram com o app fora, pedir `canalEntregar` e aplicar a fila na ordem: os ganchos de um terminal vêm antes da saída dele.
4. Tratar as saídas e `esquecer`.
5. (Onda 2) Atender os comandos que esperavam.
6. `retomarOQueEstavaAberto`, que já pula quem está vivo (`sessoesDoApp.ts:1320`) e recusa conversa aberta em outro terminal (`:1059`).

### 4. A invariante

Nenhum caminho chama `--resume` para um `claudeSessionId` (ou sessão do Codex ou do agy) que esteja em processo vivo. Três barreiras: a situação `inalcancavel` e `nucleo` não liberam a retomada; a ordem reanexa antes de retomar; e `motivoParaNaoRetomar` e `retomarDireto` continuam recusando sessão já aberta (`sessoesDoApp.ts:1056-1059`, `:1097`).

---

## O que o app reconstrói ao reabrir

Para cada terminal reanexado:

| O que | De onde vem | Observação |
|---|---|---|
| Processo no gerente | Processo remoto do cliente, por `gerente.reanexar` | Mesmo mapa de vivos; `gerente.vivo(id)` volta a responder verdadeiro |
| Espelho local | `retrato` com `acompanhar`: nasce em `cols` x `rows` do retrato, recebe o texto e parte da posição `ate` | Só depois disso o app redimensiona, quando a janela anexar (P7) |
| Sessão (papel, task, conversa, `claudeSessionId`, modelo, effort, gasto, worktree) | Catálogo | Sem mudança |
| Estado | `estado` do catálogo (até 500 ms atrasado, `catalogo.ts:102-104`); onda 2: os ganchos guardados o atualizam; sem ligação: a tela | `desde` passa a ser a hora do reanexo |
| Marca de ganchos (`Vivo.ganchos`) | Verdadeira se a ligação é `servico`; falsa se é `perdida` | Com `perdida`, a espera do primeiro gancho não se aplica: a tela vale já |
| `ultimaSaida` | Zero até chegar saída nova | O rodapé "esc to interrupt" na tela já diz se trabalha (`sessoesDoApp.ts:134-141`) |
| Subagentes | Transcrição, com o que não terminou como "trabalhando" (Decisão 95) | A reserva do fim e, na onda 2, os ganchos guardados fecham |
| Ligação e ficha | `listar` (`canal`) e, na onda 2, `ambiente` | `perdida` gera a situação `sem-ligacao` |
| Esperas de subagente, `classificando`, `retomadas`, `situacoes`, `saidasSemAviso`, `digitando` | Vazios | São de uma operação em andamento; nenhuma atravessa o reinício |
| Workers esperados (`esperados`, `workers.ts:170`) | Vazio; onda 2: o `esperar` reentregue registra de novo | Sem `esperar` em andamento, o worker que para gera aviso, como hoje |
| Terminal anexado à janela | A janela pede de novo ao abrir a conversa (`sessoesDoApp.ts:1396-1419`) | A preferência já lembra a sessão aberta |
| Avisos na fila, decisões, modo de gasto pendente | Disco (pasta da task e `C-xxxxxx.json`) | Já sobrevivem hoje; o ciclo do motor os entrega (`app/src/main/estado.ts:638-645`) |

O que **não** volta e é aceito: o `SessionStart` que trocou a sessão do Claude Code com o app fora, na onda 1 (com ligação perdida, a sessão é encerrada e retomada para voltar a ter ganchos); o eco do que o Marcus estava digitando na janela.

---

## Manifesto de arquivos

Ordem de construção. Sem banco, sem dependência nova. Onda 1 é a U1; onda 2 é a U2, que consome os contratos da onda 1 (protocolo, endereço, pasta da geração, conferência). Cada onda é conferível sozinha: a 1 pelos AT-S01 a AT-S16, a 2 pelos AT-S17 a AT-S25.

| # | Arquivo | Ação | Função | Agente | Depende de | Unidade | Onda | Contrato |
|---|---|---|---|---|---|---|---|---|
| 1 | `app/src/servico/protocolo.ts` + `protocolo.test.ts` | Criar | `PROTOCOLO`, formas do núcleo e das operações de terminal, `CAPACIDADES`, limites, validação de mensagem | (geral) | - | U1 | 1 | Entrega à U2 e à U4 o protocolo e o núcleo congelado |
| 2 | `app/src/servico/endereco.ts` + `endereco.test.ts` | Criar | `chaveDosDados`, `nomeDoPipe`, `arquivosDoServico`, `pastaBaseDoServico` | (geral) | - | U1 | 1 | Entrega o endereço derivado da pasta de dados (P10) |
| 3 | `app/src/main/terminais/espelho.ts` + `espelho.test.ts` | Alterar | `criarEspelho(cols, rows, inicio?)`: retrato inicial e posição de partida; teste de que as linhas saem iguais no mesmo tamanho (P7) | (geral) | - | U1 | 1 | - |
| 4 | `app/src/servico/terminais.ts` + `terminais.test.ts` | Criar | PTYs do serviço: abrir, escrever, redimensionar, encerrar, espelho, retrato com `acompanhar`, saída guardada, `esquecer` | (geral) | 1, 3 | U1 | 1 | Entrega as operações de terminal |
| 5 | `app/src/servico/diario.ts` | Criar | Diário em linhas JSON, com volta aos 5 MB (S4) | (geral) | 2 | U1 | 1 | - |
| 6 | `app/src/servico/servidor.ts` + `servidor.test.ts` | Criar | Pipe de controle: linhas, aperto de mão, token, núcleo, modo núcleo com outro protocolo, um cliente por vez, despacho | (geral) | 1, 2, 4 | U1 | 1 | - |
| 7 | `app/src/servico/index.ts` + `semElectron.test.ts` | Criar | Entrada do processo: argumentos, escutar ou sair com 20, token, `vivo.json`, saída por ociosidade; teste que percorre os imports | (geral) | 4, 5, 6 | U1 | 1 | - |
| 8 | `app/scripts/servico.mjs` | Criar | `listar` e `encerrar` o serviço de uma pasta de dados, só pelo núcleo | (geral) | 1, 2 | U1 | 1 | - |
| 9 | `app/vite.servico.config.mts`, `app/package.json`, `app/tsconfig.node.json`, `app/electron-builder.yml`, `app/scripts/dev-isolado.mjs` | Criar / Alterar | Build do serviço num arquivo só (`out/servico/servico.cjs`, `node-pty` de fora), encadeado em `build`, `dev` e `dist`; scripts `dev:isolado` e `servico`; `src/servico` no `include`; `out/servico/**` no `asarUnpack` | (geral) | 7 | U1 | 1 | - |
| 10 | `app/src/main/terminais/servico/lancador.ts` + `lancador.test.ts` | Criar | `geracaoDe`, `materializar` (montagem, conferência, guardas), `podar`, `lancar`, `garantir` (adotar ou subir), `situacaoDoServico` | (geral) | 1, 2, 9 | U1 | 1 | Entrega a pasta da geração |
| 11 | `app/src/main/terminais/servico/cliente.ts` + `cliente.test.ts` | Criar | Conexão, pedidos e eventos; `spawn` com processo remoto; `reanexar`; `listar`, `encerrarTodos`, `esquecer`; queda e reconexão | (geral) | 1, 2 | U1 | 1 | - |
| 12 | `app/src/main/terminais/gerente.ts` + `gerente.test.ts` | Alterar | `id` nas opções do `Spawn`; `reanexar`; espelho redimensionado pelo evento do processo remoto; `pid` opcional | (geral) | 3 | U1 | 1 | - |
| 13 | `app/src/main/terminais/servico/conferencia.ts` + `conferencia.test.ts` | Criar | `conferir(catalogo, lista, situacao)`: função pura que devolve o plano (reanexar, saídas, órfãos, esquecer, pode retomar) | (geral) | 1 | U1 | 1 | Entrega a regra de conferência |
| 14 | `app/src/main/terminais/ganchos.ts` + `ganchos.test.ts` | Alterar | `gravarSettingsDaGeracao(pasta, node)`: arquivo com o hash no nome, nunca regravado | (geral) | - | U1 | 1 | - |
| 15 | `app/src/main/preferencias.ts` + `preferencias.test.ts` | Alterar | `DoTerminal.ondeRodam`, validação, padrão `servico` | (geral) | - | U1 | 1 | - |
| 16 | `app/src/main/terminais/sessoesDoApp.ts` + `sessoesDoApp.test.ts` | Alterar | Deps `servico` e `ondeRodam`; `reanexarSessao`; `processarSaida` (extraída de `aoEncerrar`); subagentes ao reanexar (P8); ligação e situação `sem-ligacao`; `--settings` por terminal; `prepararSaida` no lugar de `encerrarTodos`; queda do serviço | (geral) | 11, 12, 13, 14, 15 | U1 | 1 | - |
| 17 | `app/src/main/saida.ts` + `saida.test.ts` | Criar | `prepararSaida`, `sair` | (geral) | 16 | U1 | 1 | Entrega à U3 e à U4 o ponto de saída (P13) |
| 18 | `app/src/main/index.ts` | Alterar | Sobe ou adota o serviço; escolhe o `Spawn`; `before-quit` e `session-end` por `saida.ts`; caixas da Decisão 102 | (geral) | 10, 11, 16, 17 | U1 | 1 | - |
| 19 | `app/src/main/bandeja.ts` | Alterar | Menu: os itens chamam `sair(modo)`. **D-006 respondida (a)**: "Sair" encerra e "Reiniciar o Houdini" mantém e reabre. Item de marcar "Terminais no serviço" (S2) | (geral) | 17 | U1 | 1 | - |
| 20 | `app/src/shared/protocolo.ts`, `app/src/main/estado.ts` | Alterar | `Estado.servico`; `SituacaoDeRetomada.tipo` com `sem-ligacao` e `em-outro-servico` | (geral) | 16 | U1 | 1 | Entrega à U4 o estado do serviço |
| 21 | `app/src/renderer/src/App.tsx`, `telas/ConversaNoTerminal.tsx`, `estilo.css` | Alterar | Chip do serviço na faixa de baixo; texto das duas situações novas | (geral) | 20 | U1 | 1 | - |
| 22 | `app/test/aceite/servico.test.ts` | Criar | Integração com o serviço real em pasta de dados temporária (parte da onda 1) | (geral) | 1 a 18 | U1 | 1 | - |
| 23 | `README.md` | Alterar | "Serviço de terminais": o que sobrevive, "Finalizar tarefa" e não "Finalizar árvore", a preferência, `dev:isolado`, `npm run servico`; `README.md:44` e `:46` reescritos; aviso de que na onda 1 a sessão reanexada fica sem ligação | (geral) | 1 a 22 | U1 | 1 | - |
| 24 | `app/src/servico/protocolo.ts` + teste | Alterar | Capacidades `canal` e `digitar-linha`; formas das mensagens do canal; comandos de leitura e limites | (geral) | 1 | U2 | 2 | Entrega o envelope do canal |
| 25 | `app/src/servico/canal.ts` + `canal.test.ts` | Criar | Pipe do canal, fichas, fila com teto, última statusline, comandos segurados, reentrega, limites, abandono | (geral) | 24 | U2 | 2 | Entrega a regra do que é guardado e do que espera |
| 26 | `app/src/servico/terminais.ts`, `servidor.ts`, `index.ts` + testes | Alterar | `abrir` com `canal`; `ambiente`; `digitarLinha`; `canalEntregar`, `canalRecebido`, `comandoResposta`; ociosidade conta a fila | (geral) | 24, 25 | U2 | 2 | - |
| 27 | `app/src/main/terminais/servico/cliente.ts` + teste | Alterar | Eventos `canal`, `comando`, `comandoAbandonado`; confirmações; `digitarLinha` no processo remoto | (geral) | 24 | U2 | 2 | - |
| 28 | `app/src/main/terminais/servico/ponteDoCanal.ts` + `ponteDoCanal.test.ts` | Criar | Liga os eventos do serviço a `aoGancho`, `aoStatusline` e `aoComando` (com sinal de abandono) | (geral) | 27 | U2 | 2 | - |
| 29 | `app/src/main/canal/workers.ts` + `workers.test.ts` | Alterar | `esperar` desconta o tempo desde `recebidoEm` | (geral) | - | U2 | 2 | - |
| 30 | `app/src/main/terminais/sessoesDoApp.ts`, `servico/conferencia.ts`, `main/saida.ts` + testes | Alterar | `abrir` com canal do serviço quando há a capacidade; ordem ao voltar (fila, saídas, comandos); ligação `servico`; `digitar` por `digitarLinha`; `ambienteDoTerminal`; `sair('manter')` espera os comandos com efeito | (geral) | 26, 27, 28, 29 | U2 | 2 | - |
| 31 | `app/test/aceite/servico.test.ts` | Alterar | Parte da onda 2: `gancho.cjs` e `canal.mjs` reais contra o serviço, com o cliente fora | (geral) | 24 a 30 | U2 | 2 | - |
| 32 | `README.md` | Alterar | A ligação sobrevive; o que chega depois; limites dos comandos; fim do aviso da onda 1 | (geral) | 24 a 31 | U2 | 2 | - |

**Total:** 32 itens. Nenhum arquivo de `plugin/` muda; `app/scripts/gancho.cjs` e `statusline.cjs` não mudam (só passam a ser copiados).

**Cruzamento com a U3 (P13):** em `index.ts` esta entrega mexe em `:5`, `:24-28`, `:160-191`, `:250-259` e `:268-275`. A U3, se rodar em paralelo (D-010), não toca o `before-quit`: usa `saida.ts`.

---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral), no `claude-opus-5-5` `xhigh` | 1 a 32 | É a sessão de build. Não há especialista em Electron nem em Windows entre os agentes do projeto. Os itens dependem uns dos outros pelos tipos do protocolo e mexem no processo de que o Marcus depende para trabalhar: uma sessão só por onda, sem lote para o Codex |

---

## Padrões de código

### Padrão 1: endereço (`app/src/servico/endereco.ts`)

```typescript
import { createHash } from 'node:crypto'
import { join } from 'node:path'

/** Uma pasta de dados, um catálogo, um serviço (Decisão 89). Nunca derive a chave de outra coisa. */
export const chaveDosDados = (dados: string): string => createHash('sha256').update(dados.toLowerCase()).digest('hex').slice(0, 12)

export const nomeDoPipe = (dados: string, protocolo: number): string => `\\\\.\\pipe\\houdini-terminais-v${protocolo}-${chaveDosDados(dados)}`

export function arquivosDoServico(dados: string, protocolo: number) {
  const pasta = join(dados, 'servico')
  return { pasta, vivo: join(pasta, 'vivo.json'), token: join(pasta, `servico-v${protocolo}.token`), diario: join(pasta, 'servico.log') }
}

/** Base das cópias: fora da pasta instalada e do perfil móvel. */
export const pastaBaseDoServico = (localAppData: string, dados: string): string => join(localAppData, 'Houdini', 'servico', chaveDosDados(dados))
```

### Padrão 2: o processo remoto e o `Spawn` (`servico/cliente.ts`)

```typescript
/** O Spawn que o gerente recebe no modo "servico" (Decisão 93). Devolve na hora; o pedido de abrir vai em seguida. */
const spawn: Spawn = (arquivo, argumentos, opcoes) => {
  const id = opcoes.id as string
  const processo = criarProcessoRemoto(id) // onData/onExit alimentados pelos eventos `saida` e `saiu`
  void pedir('abrir', { id, arquivo, argumentos, pasta: opcoes.cwd, env: opcoes.env, cols: opcoes.cols, rows: opcoes.rows })
    .then((r) => processo.definirPid(r.pid))
    // Falha ao abrir vira saída do processo, com o motivo na tela (o gerente já ligou onData e onExit).
    .catch((erro) => processo.falhar(`[serviço de terminais] não consegui abrir: ${(erro as Error).message}`))
  return processo
}

/** Reanexar: o retrato e o fluxo a partir dele, no tamanho em que o serviço está (P7). */
async function reanexar(id: string): Promise<{ processo: ProcessoDeTerminal; cols: number; rows: number; retrato: { texto: string; ate: number } }> {
  const processo = criarProcessoRemoto(id)
  const { texto, ate, cols, rows } = await pedir('retrato', { id, acompanhar: true })
  return { processo, cols, rows, retrato: { texto, ate } }
}
```

### Padrão 3: a conferência (`servico/conferencia.ts`)

```typescript
export type SituacaoDoServico = 'ligado' | 'ausente' | 'nucleo' | 'inalcancavel'
export type Plano = {
  reanexar: string[]
  saidas: { id: string; codigo: number; em: number }[]
  orfaos: string[]
  esquecer: string[]
  /** Vivos num serviço de outro protocolo: situação `em-outro-servico`, sem retomar. */
  emOutroServico: string[]
  /** Só com o serviço ligado ou comprovadamente ausente (Decisão 94). */
  podeRetomar: boolean
}

export function conferir(catalogo: Pick<RegistroDeSessao, 'id'>[], lista: TerminalNoServico[], situacao: SituacaoDoServico): Plano {
  const noCatalogo = new Set(catalogo.map((r) => r.id))
  const plano: Plano = { reanexar: [], saidas: [], orfaos: [], esquecer: [], emOutroServico: [], podeRetomar: situacao === 'ligado' || situacao === 'ausente' }
  for (const t of lista) {
    const conhecido = noCatalogo.has(t.id)
    if (situacao === 'nucleo') {
      if (t.vivo && conhecido) plano.emOutroServico.push(t.id)
      continue
    }
    if (t.vivo) (conhecido ? plano.reanexar : plano.orfaos).push(t.id)
    else if (conhecido) plano.saidas.push({ id: t.id, codigo: t.codigo ?? -1, em: t.saiuEm ?? 0 })
    else plano.esquecer.push(t.id)
  }
  return plano
}
```

### Padrão 4: a saída (`app/src/main/saida.ts` e `index.ts`)

```typescript
export function criarSaida(deps: { terminais(): SessoesDoApp | null; servico(): ClienteDoServico | null; sairDoApp(): void; relancar(): void }) {
  let preparada: ModoDeSaida | null = null
  function prepararSaida(modo: ModoDeSaida): void {
    if (preparada) return
    preparada = modo
    deps.terminais()?.prepararSaida() // marca viviaAoSair/estadoAoSair, liga `saindo`, grava o catálogo
  }
  return {
    prepararSaida,
    async sair(modo: ModoDeSaida, depois?: 'reabrir'): Promise<void> {
      prepararSaida(modo)
      if (modo === 'encerrar') {
        await deps.servico()?.encerrarTodos().catch(() => undefined) // até 3 s; sem resposta, sai assim mesmo
        deps.terminais()?.encerrarOsDoApp()
      }
      if (depois === 'reabrir') deps.relancar()
      deps.sairDoApp()
    },
    preparada: (): ModoDeSaida | null => preparada
  }
}

// index.ts
app.on('before-quit', () => {
  bandeja.marcarSaida()
  saida.prepararSaida('manter') // não faz nada se alguém já preparou; quem não pediu para encerrar não encerra
  motor.parar()
  terminais?.fechar()
  uso.fechar()
  thread.fechar()
})
janela.on('session-end', () => saida.prepararSaida('manter'))
```

### Padrão 5: comando segurado (`app/src/servico/canal.ts`, onda 2)

```typescript
const DE_LEITURA = new Set(['esperar', 'ler', 'listar']) // faz parte do contrato da capacidade `canal` (Decisão 99)
const ESPERA_COMUM_S = 50
const limiteSemApp = (corpo: { comando?: unknown; limite?: unknown }): number =>
  corpo.comando === 'esperar' ? Math.min(3_600, Math.max(1, Number(corpo.limite) || 540)) + 20 : ESPERA_COMUM_S

/** O app saiu: o que já tinha sido entregue e tem efeito recebe resposta; o resto espera o app voltar. */
function aoPerderOApp(): void {
  for (const c of pendentes.values()) {
    if (!c.entregue) continue
    if (DE_LEITURA.has(String(c.corpo.comando))) c.entregue = false // volta a esperar e é reentregue
    else responder(c, { ok: false, motivo: 'o app reiniciou enquanto atendia este comando; confira com "orq.mjs worker listar" antes de repetir' })
  }
}
```

---

## Fluxos

```text
Abrir o app (onda 1)
1. index.ts: preferência ondeRodam; garantir() → vivo.json → pipe → ola
   ├─ ligado: adota (geração igual ou anterior)
   ├─ ausente (provado): monta a geração (se faltar), sobe solto, espera o pipe (até 10 s)
   ├─ nucleo / inalcancavel: caixa da Decisão 102; nada é retomado
   └─ não subiu: caixa "Tentar de novo" | "Usar os terminais dentro do app nesta execução"
2. criarSessoesDoApp: listar → conferir(catálogo, lista, situação)
   → reanexar (retrato + fluxo, subagentes da transcrição, ligação) → saídas guardadas → esquecer
3. motor.iniciar → retomarOQueEstavaAberto (só o que não está vivo, e só com podeRetomar)

Abrir um terminal
sessoesDoApp.iniciarProcesso → gerente.abrir → Spawn do modo em vigor
   ├─ servico: processo remoto; `abrir` com o ambiente limpo e o --settings da geração
   └─ app: pty.spawn, como hoje

O app some (kill, falha, instalador, "sair mantendo")
serviço: a conexão cai → PTYs e espelhos seguem; saída de processo fica guardada
   onda 2: ganchos entram na fila; comandos são segurados
serviço sem terminal vivo, sem nada por entregar e 60 s sem cliente → sai e apaga vivo.json

Sair encerrando
saida.sair('encerrar') → prepararSaida → encerrarTodos no serviço (espera até 3 s) → gerente.encerrarTodos (modo app) → app.quit
serviço: todos saíram, cliente foi embora → sai sozinho

Um gancho com o app fora (onda 2)
gancho.cjs → pipe do canal → ficha confere → "ok" ao agente → fila (seq)
app volta: ola → listar → reanexar → canalEntregar → canal(seq...) em ordem → aplicarGancho → canalRecebido(ate)

worker esperar atravessando o reinício (onda 2)
canal.mjs ──(conexão aberta)──► serviço ──comando(seq, recebidoEm)──► app A   … app A some
serviço: comando de leitura, volta a esperar (conexão do agente segue aberta)
app B: ola … comando(seq, recebidoEm) → workers.esperar com o limite descontado → comandoResposta → agente
```

---

## Como cada teste de aceite é verificado

"Integração" é `app/test/aceite/servico.test.ts` (`npm run aceite -- servico`): sobe o serviço de verdade, com o Node do sistema, numa pasta de dados temporária, abrindo `cmd.exe` (não gasta cota). "Isolado" é o app empacotado com `--user-data-dir`. "Instalado" é o Houdini do Marcus, e só ele roda.

| AT | Verificação |
|---|---|
| AT-S01 | Instalado, pelo Marcus: PID do `claude.exe` antes e depois (`Get-CimInstance Win32_Process`), tela e rolagem, digitação. Integração: fechar o cliente, produzir saída (`ping -n 5`), reconectar, `listar` com o mesmo PID, retrato com a saída do intervalo. Unitário: `sessoesDoApp.test` (reanexar não chama `spawn` nem `--resume`) |
| AT-S02 | Instalado, pelo Marcus, na aba Detalhes com "Finalizar tarefa". Antes, no isolado, pelo build: `Stop-Process -Id <principal>` (sem `/T`) |
| AT-S03 | Instalado, só pelo Marcus (o instalador fecha o Houdini real). É a única prova em execução da P4 (A-S4) |
| AT-S04 | Isolado: matar o `terminais.exe` da pasta de teste pelo PID do `vivo.json`, que simula a falha do serviço e deixa o `vivo.json` para trás (o `npm run servico -- encerrar` fecharia os terminais pelo caminho normal e não prova a queda). Unitário: `conferencia.test` com `ausente` e `lancador.test` (a prova de ausência com `vivo.json` de PID morto) |
| AT-S05 | Instalado, pelo Marcus, depois de reiniciar o Windows |
| AT-S06 | Isolado e unitário: `lancador.test` (`situacaoDoServico` devolve `inalcancavel` com token recusado e PID vivo) e `conferencia.test` (`podeRetomar` falso) |
| AT-S07 | Integração: processo sai com o cliente fora; `listar` traz `vivo: false`, `codigo` e `saiuEm`; `retrato` ainda responde; `esquecer` remove. Unitário: `sessoesDoApp.test` (`processarSaida` com o estado do catálogo gera o aviso do worker) |
| AT-S08 | Unitário: com `ondeRodam: 'app'` o `Spawn` usado é o local e os testes de hoje passam sem mudança. Isolado: `claude.exe` filho do `Houdini.exe` |
| AT-S09 | Integração: duas pastas temporárias, dois serviços, pipes diferentes; nenhum lista o terminal do outro; o teste recusa pasta fora de `os.tmpdir()`. Isolado, com o instalado aberto |
| AT-S10 | Unitário: `lancador.test` (serviço vivo com outra `geracao` é adotado; `materializar` não é chamado) e `estado.test` (`servico.anterior`) |
| AT-S11 | Unitário: `cliente.test` contra um servidor falso com `protocolo: 2` (só o núcleo responde) e `conferencia.test` (`emOutroServico`, `podeRetomar` falso). Integração: `scripts/servico.mjs` lista e encerra |
| AT-S12 | Unitário: `lancador.test` (guardas: pasta dentro da instalada recusada, nome `Houdini.exe` recusado, caminho acima de 250 recusado; `materializado.json` confere). Isolado: `Get-CimInstance Win32_Process` filtrando módulos e caminhos |
| AT-S13 | Unitário: `sessoesDoApp.test` (reanexar com `.meta.json` sem fim → "trabalhando"; com fim → "terminou" pela reserva). Isolado, com um subagente em segundo plano |
| AT-S14 | Unitário: `conferencia.test` e `sessoesDoApp.test` com um catálogo no formato de hoje. Instalado, pelo Marcus, na instalação da onda 1 |
| AT-S15 | Unitário: `lancador.test` (falha ao montar e ao subir devolve o motivo). Isolado: renomear o executável na pasta da geração |
| AT-S16 | Unitário: `sessoesDoApp.test` (terminal reanexado sem `canal` → situação `sem-ligacao`, `estadoAproximado`, estado pela tela na primeira volta do ciclo) |
| AT-S17 | Instalado, pelo Marcus, numa task real. Integração: `canal.mjs` real com `esperar`, cliente A some, cliente B recebe o mesmo `seq` com `recebidoEm`. Unitário: `workers.test` (limite descontado) |
| AT-S18 | Instalado, pelo Marcus. Unitário: `sessoesDoApp.test` (fila com `Stop` do worker aplicada na volta → aviso guardado) |
| AT-S19 | Integração: `gancho.cjs` e `statusline.cjs` reais com o cliente fora; na volta, a ordem dos `seq` e a última statusline. Isolado, com o Claude Code real |
| AT-S20, AT-S21 | Integração: `canal.mjs` real com `listar`, cliente fora; reconectar aos 20 s responde; sem reconectar, a mensagem do limite chega em até 50 s (relógio do serviço encurtado por parâmetro de teste). Unitário: `canal.test` com relógio falso |
| AT-S22 | Unitário: `canal.test` (`abrir` entregue, cliente some → resposta "o app reiniciou"; cliente novo não recebe o `seq`) |
| AT-S23 | Unitário: `canal.test` (ficha errada, sem ficha, ficha de outro terminal → "ficha desconhecida"; nada na fila) |
| AT-S24 | Unitário: `terminais.test` do serviço (`digitarLinha` completa a sequência com o cliente desconectado no meio). Integração: fechar o cliente logo depois do pedido |
| AT-S25 | Unitário: `cliente.test` contra servidor sem a capacidade `canal` e `sessoesDoApp.test` (ambiente com o canal do app; reanexado vira `sem-ligacao`) |
| SC4, SC5 | Integração: tempo de reanexar 10 terminais e atraso do eco com 10 terminais produzindo saída, impressos no fim do teste |
| SC10 | `npm run check` em `app/`, `node --test plugin/skill/orq/scripts`, `npm run aceite:terminal` |

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Serviço de terminais | Pipe nomeado local, JSON por linha | Token em arquivo na pasta de dados |
| Agentes (Claude Code, Codex, agy) | Processos abertos pelo serviço, por `node-pty` e ConPTY; ambiente montado pelo app | Login do Marcus em cada CLI |
| Claude Code, ganchos e statusline | `--settings` da pasta da geração; scripts rodados pelo Node do sistema | Ficha por terminal |
| Skill `orq` (`canal.mjs`) | Sem mudança; na onda 2 fala com o pipe do serviço | Ficha por terminal |
| Instalador NSIS | Nenhuma mudança no `electron-builder.yml` além do `asarUnpack`; a pasta do serviço fica fora do alcance dele | - |

O app continua sem usar rede por causa desta entrega.

---

## Impacto em schema

Nenhum banco.

| Objeto | Mudança | Volta atrás |
|---|---|---|
| `sessoes.json` | Nenhuma | - |
| `orquestrador.json` | `terminal.ondeRodam` (`servico` ou `app`) | A versão anterior ignora o campo |
| Pasta de dados | Pasta `servico\` com `vivo.json`, o token e o diário | A versão anterior ignora. **Atenção:** uma versão anterior do app, aberta com um serviço vivo, não sabe dele e retomaria as sessões por cima; antes de voltar a uma versão sem o serviço, encerrar os terminais (`npm run servico -- encerrar` ou "sair encerrando") |
| `%LOCALAPPDATA%\Houdini\servico\` | Pastas de geração (cerca de 260 MB cada) | Apagar a pasta, sem serviço vivo |
| `Estado` (retrato para a janela) | Campo `servico` | - |
| `SituacaoDeRetomada.tipo` | Dois valores novos | - |
| `ganchos.json` da pasta de dados | Continua, só para o modo `app` | - |

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | App inteiro, com `src/servico` | - | `npm run typecheck` em `app/` |
| Unitário, serviço | Terminais com `node-pty` falso (o mesmo de `gerente.test.ts:5-25`): abrir, fluxo com posição, retrato com `acompanhar` sem buraco nem repetição, redimensionar no meio do fluxo, saída guardada sem cliente, `esquecer`. Servidor num pipe de verdade, em processo: aperto de mão, token errado, núcleo com outro protocolo, cliente substituído, linha inválida, ociosidade com relógio falso | `servico/terminais.test.ts`, `servico/servidor.test.ts`, `servico/protocolo.test.ts`, `servico/endereco.test.ts`, `servico/semElectron.test.ts` | `vitest` (`npm run test`) |
| Unitário, app | Cliente contra o servidor em processo (processo remoto, reanexar, queda vira `onExit`, reconexão); lançador com arquivos pequenos no lugar do executável (montagem, reaproveitar, nunca sobrescrever, guardas, poda, adotar, prova de ausência); conferência (todas as linhas das duas tabelas); gerente (`reanexar`, `id` no `Spawn`); espelho a partir do retrato; settings por hash; saída; sessões (reanexar, saída com o app fora, subagentes, ligação, queda) | `terminais/servico/*.test.ts`, `gerente.test.ts`, `espelho.test.ts`, `ganchos.test.ts`, `saida.test.ts`, `sessoesDoApp.test.ts`, `preferencias.test.ts`, `estado.test.ts` | `vitest` |
| Unitário, onda 2 | Canal do serviço com relógio falso: fichas, fila e teto, última statusline, comando segurado, reentrega, "o app reiniciou", limites, abandono; ponte do canal; `esperar` com o tempo descontado; ordem ao voltar | `servico/canal.test.ts`, `terminais/servico/ponteDoCanal.test.ts`, `canal/workers.test.ts`, `sessoesDoApp.test.ts` | `vitest` |
| Integração | Serviço real (`out/servico/servico.cjs` rodado pelo Node do sistema, solto), pasta de dados em `mkdtempSync(tmpdir())`, `cmd.exe` no PTY. Onda 1: endereço derivado da pasta; abrir, escrever, saída; **cliente some e volta** (mesmo PID, retrato com a saída do intervalo, digitação); os dois espelhos com as mesmas linhas depois de reanexar no meio de saída contínua; saída guardada; duas pastas, dois serviços; `encerrarTodos` e saída sozinho (pipe e `vivo.json` somem); `scripts/servico.mjs`. Onda 2: `gancho.cjs`, `statusline.cjs` e `canal.mjs` reais com o cliente fora. `afterAll` mata por PID o que sobrar e apaga a pasta | `app/test/aceite/servico.test.ts` | `npm run aceite -- servico` (precisa de `npm run build`; não abre o Claude Code, não gasta cota) |
| Aceite existente | Terminais do app com o Claude Code real, **sem mudança**: o teste continua injetando o `pty.spawn` (`app/test/aceite/terminal.test.ts:12`, `:27`), que é o modo `app`, e prova que o caminho de hoje não regrediu (SC10). O caminho pelo serviço com o Claude Code real fica no ensaio isolado | `app/test/aceite/terminal.test.ts` | `npm run aceite:terminal` (gasta cota) |
| Ensaio isolado | O app empacotado sem instalar: `npm run dist` e `dist\win-unpacked\Houdini.exe --user-data-dir=%TEMP%\houdini-teste`, ao lado do instalado. AT-S01, S02, S04, S06, S09, S12, S13, S15, S16 e os da onda 2 | - | Manual, pelo build, antes de entregar a onda |
| No instalado | AT-S01, S02, S03, S05, S14 (onda 1); AT-S17, S18 (onda 2) | - | Manual, pelo Marcus |

**Passo 0 de cada onda** (antes de escrever código): onda 1 confere A-S8 (cópia do `electron.exe` em desenvolvimento), A-S10 (prova de ausência por `tasklist`) e A-S11 (matar o serviço leva o `cmd.exe` do PTY), num rascunho em `%TEMP%`; onda 2 confere A-S12.

**O que nenhum teste automático faz:** rodar o instalador, tocar em `%APPDATA%\orquestrador-app`, ou conectar num pipe que não seja o da pasta temporária do próprio teste.

---

## Tratamento de erros

| Erro | Tratamento | Tenta de novo? |
|---|---|---|
| A pasta da geração não monta (disco, permissão, guarda da Decisão 88) | Serviço indisponível, com o motivo; caixa com as duas escolhas | Manual |
| O serviço não responde em 10 s depois de subir | O mesmo, com o fim do diário | Manual |
| Pipe ocupado ao subir | O serviço novo sai com código 20; o app adota o que está vivo | Automático |
| Token recusado, pipe mudo, PID vivo | `inalcancavel`: nada é retomado; caixa "Tentar de novo" ou "Encerrar à força e retomar" | Manual |
| Serviço de outro protocolo | Mínimo seguro da Decisão 91 | Manual (D-009) |
| Falha ao abrir um processo no serviço | Saída com código -1 e o motivo na tela do terminal | Manual (**Retomar**) |
| A conexão cai e o serviço segue vivo | Reconecta e refaz `listar` e `retrato` de cada terminal | Automático |
| O serviço cai com o app aberto | Todas as sessões dele encerradas, situação "o serviço de terminais caiu"; `viviaAoSair` é limpo como em qualquer saída com o app aberto | Manual (**Retomar** sobe um serviço novo) |
| Terminal vivo sem registro no catálogo | Não é encerrado; contagem e caixa | Manual |
| `encerrarTodos` sem resposta em 3 s ao sair | O app sai; as sessões ficam marcadas e, se ainda vivas, são reanexadas na próxima abertura | - |
| A fila do canal estoura (onda 2) | Sai o mais antigo; o terminal fica com `perdidos`; ao aplicar, o app relê o estado pela tela e os subagentes pela transcrição desse terminal | - |
| Comando sem app além do limite (onda 2) | Resposta "o Houdini não voltou em N s; o comando não foi executado" | Do orquestrador |
| Comando com efeito interrompido pelo reinício (onda 2) | Resposta "o app reiniciou enquanto atendia este comando; confira com `worker listar` antes de repetir" | Do orquestrador, depois de conferir |
| Exceção dentro do serviço | Vai ao diário; o processo continua | - |

Uma falha nunca aparece como sucesso: a sessão sem ligação está marcada, o serviço de geração anterior aparece no estado, e nada é retomado sem a prova de que não está vivo.

---

## Segurança

- **Pipe de controle com token.** Ele abre processos com o ambiente e a linha que recebe: sem o token do arquivo da pasta de dados, o aperto de mão é recusado. O arquivo fica no perfil do usuário; o nível de confiança é o de hoje (qualquer processo do mesmo usuário já alcança a pasta de dados e os processos do app).
- **O token e as fichas nunca vão ao diário**, nem o conteúdo das telas ou das mensagens.
- **A ficha continua só em memória** (do serviço e, quando pedida, do app) e por terminal; a tabela de papéis da Decisão 16 continua valendo, porque quem autoriza é o app.
- **O serviço não interpreta o que repassa**, fora os cinco campos do envelope (Decisão 98). Ele não lê o catálogo nem o registro dos projetos.
- **Nada de texto livre novo na linha de comando:** a linha do agente continua sendo montada no app, pelas mesmas funções (`gerente.ts:90-93`; `sessoesDoApp.ts:585-594`).
- **O ambiente do agente é o que o app manda**, já sem `CLAUDE_CODE_*`, `ORCA_*` e `ELECTRON_*` (`gerente.ts:43`): o `ELECTRON_RUN_AS_NODE` do serviço não chega ao agente.
- **A pasta da geração é conferida** pelo `materializado.json` antes de subir um serviço dela.

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| O instalador por cima do serviço vivo (A-S4) | Lido no script do NSIS, nunca rodado | AT-S03, pelo Marcus, na conferência da onda 1 |
| Na onda 1, o app que cai ou é reiniciado deixa os agentes do Claude Code sem ganchos e sem `orq.mjs` | Previsto na quebra: até a onda 2, o reinício que mantém terminais serve para conferir. A sessão fica marcada (`sem-ligacao`) e o README avisa | Onda 2 |
| "Finalizar árvore de processos" derruba o serviço (P3); o que a aba Processos do Gerenciador faz com o grupo do app não foi testado | Limite aceito e documentado | C1 do DEFINE, se o Marcus pedir |
| Custo de mandar a saída de todos os terminais por JSON (A-S9) | Não medido | SC5 na integração da onda 1; saída binária como capacidade nova, se preciso |
| Retrato com o Claude Code trabalhando (P7 mediu só tela parada) | Não medido | Integração: reanexar no meio de saída contínua; ensaio isolado com o Claude Code real |
| `--settings` em sessão interativa e statusline (P6 testou `-p`) | Não testado; a pasta por geração vale de qualquer jeito | Ensaio isolado da onda 1 |
| Prova de que o serviço está ausente (A-S10) e de que os agentes morrem com ele (A-S11) | A conferir | Passo 0 da onda 1. Se A-S11 for falsa, a prova de ausência passa a incluir os PIDs dos agentes |
| App mais antigo com serviço mais novo e sem `vivo.json` | Retomaria por cima do que está vivo. Só acontece voltando versão à mão e apagando o arquivo | Aceito; o README diz para encerrar os terminais antes de voltar de versão |
| Subagente que morreu com o app fora sem gravar o fim | Fica "trabalhando" até a sessão encerrar (Decisão 95) | Aceito |
| Rascunho do Marcus perdido se o app morre entre limpar o campo e digitar o aviso | Vai ao log antes de limpar (Decisão 100) | Aceito |
| 260 MB por geração e por pasta de dados de teste | Poda ao subir serviço novo e quando a pasta de teste some | S3 |
| O Node do sistema muda de lugar | Arquivo de `--settings` novo para os terminais novos; os vivos seguem com o caminho antigo, e o gancho deles falha sem bloquear (P6) | Aceito |
| A resposta da D-006 muda o menu | Isolada no item 19 do manifesto | Antes do build do item 19; o resto da onda 1 não depende |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 25/11/2026 | Claude (worker) | Versão inicial de U1 e U2: Decisões 87 a 102, protocolo versão 1, conferência, manifesto em duas ondas, verificação de AT-S01 a AT-S25 |

---

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_SERVICO_DE_TERMINAIS.md`, onda 1 (itens 1 a 23), começando pelo passo 0. O item 19 espera a D-006. Depois da conferência do Marcus no instalado (AT-S01, S02, S03, S05, S14), a onda 2 (itens 24 a 32).
