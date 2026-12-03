# DEFINE: Kanban de tasks por projeto (gerenciador local)

> Uma aba nova, "Kanban", em que o Marcus escolhe um projeto e vai anotando, organizando e entregando cartões em quatro colunas fixas (Ideias, A fazer, Fazendo, Entregue), sem acionar orquestrador nem worker. O kanban é gravado na pasta do projeto, fora do git, e sobrevive a reiniciar o app. Um botão no cartão, "Mandar ao orquestrador", só abre a janela Nova conversa já preenchida; quem envia é o Marcus.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | KANBAN_DE_PROJETOS |
| **Data** | 02/12/2026 |
| **Autor** | Claude (worker da task `tela-de-kanban-de-tasks-por-projeto`, etapa define e design) |
| **Origem** | [BRAINSTORM_KANBAN_DE_PROJETOS](./BRAINSTORM_KANBAN_DE_PROJETOS.md) (abordagem A) e a decisão do Marcus D-001 de 02/12/2026: "Seguir com todas as recomendações" (as dez perguntas do brainstorm, todas pela opção recomendada) |
| **Pedido original** | "Eu quero uma nova de tasks em que eu seleciono o projeto e eu vou criando umas tasks sem precisar que o orquestrador comece a gerar. [...] É como se fosse um kanban de projetos, parecido com o que a gente tem no Flow, só que aqui local." (Marcus, 02/12/2026) |
| **Status** | Aprovado (D-001, 02/12/2026) |
| **Clarity Score** | 15/15 |

---

## Problema

1. **Toda task do app nasce de uma conversa e gasta agente.** O único gatilho de trabalho é a Nova conversa (`app/src/main/ipc.ts:147-160` → `app/src/main/estado.ts:1004-1034`), que grava a conversa e abre o `claude` com a skill `orq`. Não há onde anotar "isto precisa ser feito no projeto X" sem que um orquestrador comece.
2. **O Quadro não serve de gerenciador.** A tela Quadro (`app/src/renderer/src/telas/Quadro.tsx:146-201`) mostra as tasks do orquestrador em colunas derivadas do que os agentes estão fazendo (`app/src/shared/andamento.ts:4-44`); não dá para criar um cartão, escrever uma ideia nem mover nada à mão.
3. **O registro do orquestrador não aceita rascunho.** `task.json` só aceita `proposta | confirmada | concluida | cancelada` (`plugin/skill/orq/scripts/registro.mjs:172`), e o orquestrador lê todas as tasks do projeto: um rascunho ali entraria no contexto dele.
4. **O planejamento fica fora do projeto.** Hoje o Marcus planeja de cabeça ou no Flow, que é do escritório e multiusuário, e perde a ligação com o projeto local em que o orquestrador trabalha.

---

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Dono dos projetos; planeja e pede trabalho ao orquestrador | Não tem onde ir pontuando ideias e entregas de um projeto sem abrir uma conversa; quer um kanban simples, como o do Flow, mas local e só dele |
| Orquestrador (skill `orq`) | Recebe pedidos pela Nova conversa | Não é usuário desta tela; só recebe o que o Marcus mandar pelo botão, como uma conversa nova comum |

---

## Objetivos

Os rótulos M, S e C são citados pelos testes de aceite e pelo DESIGN. A coluna "Unidade" diz em qual unidade do build o requisito é entregue (ver "Quebra em unidades" no DESIGN).

### MUST

| ID | Objetivo | Unidade |
|---|---|---|
| M1 | **Aba "Kanban" na navegação.** Uma quarta aba no topo, "Kanban", com o atalho Ctrl+4, ao lado de Conversas, Quadro e Fluxo; a aba escolhida continua escolhida ao reabrir o app | U1 |
| M2 | **Seletor de projeto.** A tela tem um seletor com todos os projetos cadastrados no app (o mesmo `estado.projetos` da Nova conversa). Projeto com a pasta não encontrada aparece marcado e não abre o kanban (mensagem com o caminho). O último projeto escolhido é lembrado ao reabrir o app, pelo caminho da pasta | U1 |
| M3 | **Quatro colunas fixas:** Ideias, A fazer, Fazendo, Entregue, nessa ordem, cada uma com o contador de cartões no cabeçalho. Não se cria, renomeia nem apaga coluna | U1 |
| M4 | **Criar, editar e excluir cartão.** Criar pede só o título (a coluna padrão é Ideias; cada coluna tem o seu "+"). O cartão tem título e descrição em markdown, mostrada formatada no detalhe. Excluir pede confirmação | U1 |
| M5 | **Mover cartão pelo "Mover para…"** no cartão: escolhe a coluna de destino; o cartão vai para o fim dela | U1 |
| M6 | **Nada nesta tela abre terminal, conversa, orquestrador ou worker.** Criar, editar, mover, reordenar e excluir só gravam o arquivo do kanban; nenhum terminal novo aparece e nenhum agente é chamado. A única saída para o orquestrador é M14, e ela só abre uma janela | U1 a U4 |
| M7 | **Gravado por projeto, na pasta do projeto, fora do git.** Cada projeto tem o seu kanban em `<projeto>/.claude/orq/kanban/`; neste repositório a pasta está no `.gitignore`. O kanban é ligado ao projeto pela pasta, não pelo id `P-` do app: remover e adicionar de novo a mesma pasta reencontra os cartões | U1 |
| M8 | **Sobrevive a reiniciar o app.** Fechar e abrir o app mostra os mesmos cartões, nas mesmas colunas e na mesma ordem, em cada projeto | U1 |
| M9 | **Nunca perde o que está gravado.** Gravação atômica (arquivo temporário e troca de nome). Arquivo ilegível, inválido ou de versão mais nova não é sobrescrito: a tela mostra o problema com o caminho do arquivo e não grava nada nele até o Marcus resolver | U1 |
| M10 | **Arrastar com mouse e com teclado.** Arrastar um cartão muda a coluna e a posição dentro da coluna; o mesmo se faz só com o teclado. O "Mover para…" (M5) continua existindo | U2 |
| M11 | **Ordem manual gravada.** A ordem dos cartões dentro de cada coluna é a que o Marcus deixou arrastando; ela fica gravada e volta igual depois de reiniciar | U2 |
| M12 | **Atualização otimista com volta.** O cartão muda na tela na hora; se a gravação falhar, ele volta ao lugar de antes e aparece um aviso com o motivo | U1 (operações) e U2 (arrastar) |
| M13 | **Campos do gerenciador no cartão:** entregas (lista de itens que se marcam como feitos; o cartão mostra "2/5"), prioridade (alta, média, baixa, ou nenhuma), etiquetas livres e prazo (data) com chip "venceu", "hoje" ou "amanhã". Todos opcionais. Sem pontos de esforço | U3 |
| M14 | **"Mandar ao orquestrador".** Botão no cartão que abre a janela Nova conversa com o projeto do kanban (travado) e o pedido montado do cartão (título, descrição e entregas), que o Marcus pode editar. Nada é enviado até o Marcus clicar no botão da janela. Fechar a janela sem enviar não muda o cartão | U4 |
| M15 | **O cartão mandado guarda a conversa e mostra o andamento.** Depois que a conversa abre, o cartão grava o id `C-xxxxxx` e mostra uma etiqueta com o andamento das tasks dessa conversa (por exemplo "Esperando você", "Em andamento", "Concluída"). O cartão **não muda de coluna sozinho**; a coluna é do Marcus | U4 |
| M16 | **Entregues ficam na coluna.** A coluna Entregue mostra todos os cartões entregues, com o contador; não há arquivar nem esconder por data | U1 |
| M17 | **`npm run check` em `app/` passa**, com testes novos (vitest) do formato, da validação, das operações e da gravação | U1 a U4 |

### SHOULD

| ID | Objetivo | Unidade |
|---|---|---|
| S1 | O seletor de projeto, ao abrir a aba pela primeira vez, sugere o projeto da sessão escolhida na tela Conversas; sem sessão, o primeiro projeto com pasta existente (a mesma regra da Nova conversa, `NovaConversa.tsx:15-17`) | U1 |
| S2 | Gravar o kanban não faz o motor reler o registro do orquestrador (o vigia de `.claude/orq` ignora a subpasta `kanban`) | U1 |
| S3 | Coluna vazia mostra uma frase curta ("Nenhum cartão. Use + para criar.") em vez de um espaço em branco | U1 |
| S4 | O detalhe do cartão mostra quando foi criado, editado pela última vez e movido pela última vez | U1 |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Busca por texto no kanban do projeto (só se fizer falta; YAGNI do brainstorm) |
| C2 | O chip de prazo também na linha de entrega |

---

## Critérios de sucesso

- [ ] **SC1. Tela nova com seletor.** A aba "Kanban" existe, abre com Ctrl+4 e o seletor lista todos os projetos cadastrados (os quatro critérios da `task.json` da task: este é o primeiro).
- [ ] **SC2. Zero agentes.** Criar, editar, mover (pelo "Mover para…" e arrastando) e excluir 10 cartões não abre nenhum terminal, conversa, orquestrador nem worker: a lista de sessões da tela Conversas tem o mesmo número de sessões antes e depois, e nenhuma pasta nova aparece em `.claude/orq/conversas/` nem em `.claude/orq/tasks/` (segundo critério da task).
- [ ] **SC3. Persistência por projeto.** Cartões criados em dois projetos continuam nos seus projetos, nas mesmas colunas e na mesma ordem, depois de fechar e abrir o app (terceiro critério da task).
- [ ] **SC4. Git limpo.** Neste repositório, depois de usar o kanban, `git status` não mostra arquivo novo nem mudado por causa dele.
- [ ] **SC5. Check verde.** `npm run check` em `app/` passa ao fim de cada unidade (quarto critério da task).
- [ ] **SC6. Nada se perde.** Com o arquivo do kanban corrompido à mão, a tela mostra o erro com o caminho e nenhuma ação sobrescreve o arquivo (hash igual antes e depois de tentar criar um cartão).

---

## Testes de aceite

Todos falham hoje: não há aba Kanban, nem arquivo de kanban, nem botão no cartão.

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-K01 | App aberto com três projetos cadastrados | O Marcus aperta Ctrl+4 | A aba "Kanban" fica selecionada; o seletor lista os três projetos; as quatro colunas aparecem com contador 0 (M1, M2, M3) |
| AT-K02 | Projeto A escolhido, kanban vazio | O Marcus cria "Revisar a tela de login" pelo "+" de Ideias e "Trocar o ícone" pelo "+" de A fazer | Os dois cartões aparecem nas colunas certas; os contadores mostram 1 e 1; existe `<A>/.claude/orq/kanban/kanban.json` com `v: 1` e os dois cartões; nenhum terminal novo na lista de sessões (M4, M6, M7) |
| AT-K03 | Cartão "Revisar a tela de login" em Ideias | O Marcus edita a descrição com `**negrito**` e uma lista, e salva | O detalhe mostra o texto formatado; o arquivo tem a descrição em markdown cru (M4) |
| AT-K04 | Cartão em Ideias | "Mover para…" → Fazendo | O cartão vai para o fim de Fazendo; os contadores mudam; o arquivo grava a coluna nova (M5) |
| AT-K05 | Dois projetos com cartões | O Marcus fecha e abre o app | A aba Kanban volta aberta no último projeto escolhido; trocando de projeto, cada um mostra os seus cartões, nas mesmas colunas e ordem (M2, M7, M8, SC3) |
| AT-K06 | Projeto A com cartões; o Marcus remove a pasta A da lista de projetos e a adiciona de novo (o id `P-` muda) | Ele escolhe A no seletor | Os mesmos cartões aparecem (M7) |
| AT-K07 | Projeto com a pasta renomeada no disco | O Marcus escolhe esse projeto | A tela diz que a pasta não foi encontrada, com o caminho; nada é criado no disco (M2) |
| AT-K08 | `kanban.json` editado à mão com JSON quebrado | O Marcus abre o kanban do projeto e tenta criar um cartão | A tela mostra "o arquivo do kanban não pôde ser lido" com o caminho; a criação é recusada com o mesmo motivo; o arquivo fica com o mesmo hash (M9, SC6) |
| AT-K09 | `kanban.json` com `v: 2` | Abrir o kanban | Mensagem "gravado por uma versão mais nova do app"; nada é gravado (M9) |
| AT-K10 | Falha de gravação simulada (arquivo somente leitura) | O Marcus move um cartão | O cartão volta para a coluna de antes e aparece o aviso com o motivo (M12) |
| AT-K11 | Neste repositório | O Marcus usa o kanban do projeto `orquestrador` | `git status` continua sem mudança por causa do kanban (`.claude/orq/kanban/` ignorado) (M7, SC4) |
| AT-K12 | Três cartões em A fazer: X, Y, Z | O Marcus arrasta Z para o topo de A fazer e X para o meio de Fazendo | A fazer fica Z, Y; Fazendo ganha X na posição solta; depois de reiniciar, a ordem é a mesma (M10, M11) |
| AT-K13 | Kanban com cartões, foco no teclado | O Marcus põe o foco num cartão, pega com o teclado, move com as setas para outra coluna e solta | O cartão muda de coluna e posição como pelo mouse; Esc no meio do arraste devolve o cartão ao lugar (M10) |
| AT-K14 | Arrastar com falha de gravação simulada | Soltar o cartão em outra coluna | O cartão volta à coluna e à posição de antes; aviso com o motivo (M12) |
| AT-K15 | Cartão com cinco entregas | O Marcus marca duas | O cartão mostra "2/5"; reiniciado, continua "2/5" (M13) |
| AT-K16 | Cartões com prazo de ontem, de hoje, de amanhã e de daqui a uma semana | Abrir o kanban | Chips "venceu", "hoje", "amanhã" nos três primeiros; o quarto mostra a data, sem alerta (M13) |
| AT-K17 | Cartão sem prioridade, sem etiquetas, sem prazo e sem entregas | Abrir o kanban | O cartão mostra só o título; nenhum chip vazio (M13) |
| AT-K18 | Cartão com etiquetas "bug" e "tela" e prioridade alta | Abrir o kanban | O cartão mostra a marca de prioridade alta e as duas etiquetas (M13) |
| AT-K19 | Cartão com título, descrição e três entregas, uma feita | O Marcus clica "Mandar ao orquestrador" | Abre a janela Nova conversa com o projeto do kanban travado e o pedido com o título, a descrição e as entregas (a feita marcada); nenhum terminal novo enquanto ele não clica no botão da janela (M6, M14) |
| AT-K20 | Janela aberta pelo AT-K19 | O Marcus fecha com Esc | Nada é aberto; o cartão continua sem conversa (M14) |
| AT-K21 | Janela aberta pelo AT-K19 | O Marcus clica no botão de abrir da janela | A conversa abre como qualquer Nova conversa; o cartão grava `C-xxxxxx` e mostra a etiqueta do andamento ("Sem task ainda" até o orquestrador criar a task); o cartão continua na mesma coluna (M14, M15) |
| AT-K22 | Cartão ligado a uma conversa cuja task foi concluída | Abrir o kanban | A etiqueta mostra "Concluída"; o cartão continua onde o Marcus deixou (M15) |
| AT-K23 | Coluna Entregue com 30 cartões | Abrir o kanban | Os 30 aparecem na coluna e o contador mostra 30 (M16) |
| AT-K24 | Fim de cada unidade | `npm run check` em `app/` | Passa (M17, SC5) |

---

## Fora do escopo

Vindo da tabela YAGNI do brainstorm e das opções não escolhidas na D-001:

| Item | Por quê | Pode entrar depois? |
|---|---|---|
| Responsáveis, avatares, pool "Geral", reatribuir | Um usuário só, na máquina dele | Não faz sentido local |
| Comentários e linha do tempo no cartão | A descrição em markdown e as entregas cobrem o uso pessoal | Sim |
| Anexos no cartão | Ninguém pediu; o caminho do arquivo pode ir na descrição | Sim |
| Recorrência e templates | Específico do Flow | Sim |
| Lentes por prazo, visões salvas, filtros avançados | Um projeto por vez cabe na tela (C1 cobre busca simples, se fizer falta) | Sim |
| Kanban de todos os projetos ao mesmo tempo | O pedido é "seleciono o projeto" | Sim |
| Sincronizar com o Flow ou com o GitHub Issues | O pedido é "aqui local" | Sim |
| Limite WIP por coluna | Nem o Flow tem | Sim |
| Criar cartões pela conversa com o orquestrador | Inverte o pedido ("sem precisar que o orquestrador comece") | Sim, depois da ponte |
| Colunas editáveis (criar, renomear, apagar) | D-001: quatro fixas | Sim |
| Pontos de esforço e soma por coluna | D-001: "pontuar" é anotar ideias, não estimar | Sim |
| Prioridade só como "urgente" | D-001: três níveis | — |
| Ordem automática por prioridade e prazo | D-001: ordem manual | Sim, como opção de vista |
| Mover o cartão sozinho quando a task do orquestrador anda | D-001: a coluna é do Marcus; só a etiqueta muda | Sim |
| Esconder entregues antigos ou arquivar | D-001: ficam na coluna, com contador | Sim |
| Kanban versionado no git ou na pasta de dados do app | D-001: `.claude/orq/kanban/` fora do git | — |
| Escrever no `.gitignore` de outros projetos | Nenhum código do app mexe no `.gitignore` alheio; em outros projetos `.claude/orq/` já aparece como não rastreado | Sim, se o Marcus pedir |
| Cartão como task do orquestrador em estado "rascunho" (abordagem B) | Mudaria `registro.mjs`, a skill e o plugin juntos | — |
| Teste de componente React | O projeto não tem (vitest em ambiente node); a lógica fica em módulos puros testáveis | Sim |

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | O kanban não entra no retrato `Estado` empurrado a cada mudança de terminal (`main/estado.ts:495-512`) | IPC próprio de leitura e de mudança |
| Técnica | No código, o item do kanban não se chama `task` (nome do registro do orq: `ID_DE_TASK`, `TaskCartao`) | Tipos `Kanban`, `CartaoDoKanban`; na tela, "cartão" |
| Técnica | O renderer só fala com o main pela ponte (`window.orq`); todo IPC novo toca `PonteOrq`, preload, `ipc.ts` (com validação) e o motor | Quatro lugares por IPC (DESIGN) |
| Técnica | `npm run check` = `tsc` estrito (com `noUnusedLocals`) + `vitest` em ambiente node, sem teste de componente | Lógica em `shared/`, `main/` ou módulos `.ts` puros do renderer |
| Técnica | Dependência nova só a de arrastar, com versão fixa | `@dnd-kit/react` (DESIGN, Decisão 120) |
| Processo | Não muda `registro.mjs`, `orq.mjs` nem a `SKILL.md` | Sem reinstalar a skill |
| Pessoa | Nada pode disparar agente sem clique explícito do Marcus no botão da Nova conversa | M6, M14 |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | Só `app/` e uma linha no `.gitignore` da raiz |
| **Camadas** | `app/src/shared` (formato, validação, operações), `app/src/main` (arquivo, motor, IPC, preferências), `app/src/preload`, `app/src/renderer` (tela, componentes, CSS) | |
| **KB** | Nenhum domínio da KB; documentação do `@dnd-kit` pelo Context7 (`/websites/dndkit`) | |
| **Impacto em schema** | Nenhum banco. Arquivo novo `<projeto>/.claude/orq/kanban/kanban.json`; campo opcional novo nas preferências do app | |
| **Ordem de entrega** | Quatro unidades em três ondas: U1; U2 e U3 em paralelo; U4 | Detalhe no DESIGN |

---

## Contrato de dados

### Inventário de origem

| Origem | Tipo | Quem grava | Quem lê |
|---|---|---|---|
| `<projeto>/.claude/orq/kanban/kanban.json` | JSON, um por projeto | Só o main do app, a pedido da tela | Só o app (nem a skill `orq`, nem o plugin do Orca, nem o orquestrador) |
| `%APPDATA%\orquestrador-app\orquestrador.json` (`preferencias`) | JSON | Main do app | Main do app |
| Retrato `Estado` (`projetos`, `tasks`, `conversas`) | Em memória | Motor | Tela (seletor e etiqueta de andamento de U4) |

### Contrato entregue

| Campo | Onde | Significado |
|---|---|---|
| `v` | `kanban.json` | Versão do formato; esta feature grava `1` |
| Cartão | `kanban.json` | `id`, `titulo`, `descricao`, `coluna`, `ordem`, datas; U3: `entregas`, `prioridade`, `etiquetas`, `prazo`; U4: `conversa` |
| Projeto escolhido | `preferencias.kanbanProjeto` | Caminho da pasta do último projeto escolhido na aba |

### Atualidade, completude e linhagem

- A tela lê o arquivo ao abrir a aba e ao trocar de projeto; cada mudança devolve o kanban gravado, que substitui o da tela.
- Só o app grava o arquivo; não há outro escritor previsto (o arquivo editado à mão vale na próxima leitura).

---

## Premissas

| ID | Premissa | Se estiver errada | Validada? |
|---|---|---|---|
| A-K1 | `@dnd-kit/react` 0.5.3 funciona com React 19.3 no Electron 45 | Troca para `@dnd-kit/core` 6.3.1 + `@dnd-kit/sortable` (mesma família do Flow) | [ ] peerDependencies `react ^18 \|\| ^19` conferido no npm em 02/12/2026; rodar só no build de U2 |
| A-K2 | Só o app grava o `kanban.json` | Gravação editada à mão no meio de uma sessão pode ser sobrescrita pela próxima ação | [x] nenhum outro código lê nem grava `.claude/orq/kanban/` |
| A-K3 | A janela Nova conversa aceita projeto e pedido iniciais sem mudar o que ela grava | U4 precisaria de outra janela | [x] `NovaConversa.tsx:15-23` guarda projeto e pedido em estado local; `window.orq.novaConversa` devolve `{ conversa, sessao? }` |
| A-K4 | O id `C-xxxxxx` devolvido pela Nova conversa é o mesmo que aparece em `TaskCartao.conversa` | A etiqueta de andamento não acharia a task | [x] `protocolo.ts:315` e `ConversaSemTask.id` (`:343-355`) |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Quatro lacunas com arquivo e linha |
| Usuários | 3 | Marcus; o orquestrador só como destino do botão |
| Objetivos | 3 | Dez perguntas decididas na D-001; requisitos com unidade |
| Sucesso | 3 | Conferível por contagem de sessões, `git status`, hash e `npm run check` |
| Escopo | 3 | Fora do escopo explícito, com as opções não escolhidas |
| **Total** | **15/15** | |

---

## Decisões do Marcus

D-001, 02/12/2026: "Seguir com todas as recomendações". Valem as opções recomendadas das dez perguntas do brainstorm:

1. Kanban separado das tasks do orquestrador, com o botão "Mandar ao orquestrador" que abre a Nova conversa preenchida (projeto e texto do cartão); o cartão guarda a conversa e mostra o andamento da task dela.
2. Colunas fixas: Ideias, A fazer, Fazendo, Entregue.
3. Gravado em `<projeto>/.claude/orq/kanban/`, fora do git (linha no `.gitignore` deste repositório).
4. Cartão: título, descrição em markdown, entregas (checklist, "2/5"), prioridade alta/média/baixa, etiquetas livres, prazo com chip venceu/hoje/amanhã. Sem pontos de esforço.
5. "Pontuar coisas" é anotar ideias que viram entregas.
6. Ordem dentro da coluna manual (arrastar), gravada.
7. Arrastar com `@dnd-kit`, com teclado, mais um "Mover para…" no cartão.
8. Cartão mandado ao orquestrador não muda de coluna sozinho; só mostra a etiqueta do andamento.
9. A aba se chama "Kanban".
10. Entregues ficam na coluna, com contador.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 02/12/2026 | Claude (worker) | Versão inicial, a partir do brainstorm aprovado e da D-001 |

## Próximo passo

[DESIGN_KANBAN_DE_PROJETOS](./DESIGN_KANBAN_DE_PROJETOS.md); depois o build por unidades, uma por worker, na ordem das ondas.
