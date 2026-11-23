# BRAINSTORM: Orquestrador, segunda etapa (sete frentes)

> Fase 0. Fechar o que estava em aberto em cada frente e a ordem, antes do define de cada uma.

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_ETAPA2 |
| **Data** | 23/11/2026 |
| **Autor** | Claude (orquestrador da task `proxima-etapa-do-app-seis-frentes`), com o Marcus |
| **Status** | Aprovado pelo Marcus em 23/11/2026 (D-002) |
| **Vem de** | [ORQUESTRADOR_TERMINAL](./DEFINE_ORQUESTRADOR_TERMINAL.md), já integrada em `feat/orquestrador-app` (commits `3134104` e `2359ee5`) |

---

## 1. Pedido

Na conversa C-706d8e o Marcus listou seis frentes, todas combinadas no mesmo dia como "para depois do terminal próprio":

1. Sair do Orca (cadastro de projetos e "Trazer para o app").
2. Fila de tasks por sessão.
3. Subagentes visíveis no Fluxo.
4. Modelo por worker.
5. Tracker de uso.
6. SSH, computer use e contas de provedor.

Durante a conversa ele juntou uma sétima: **"tb o copiar e colar no terminal de anexos"**.

## 2. Perguntas e respostas (formulário de 23/11/2026)

| Frente | Pergunta | Resposta do Marcus |
|---|---|---|
| Ordem | Em que ordem fazer | Anexos primeiro, depois sair do Orca, modelo por worker, subagentes, fila, tracker, e por último computer use e contas |
| Anexos | O que precisa funcionar no terminal | Todas as quatro: colar arquivo copiado do Explorer, arrastar arquivo, corrigir o colar imagem (está falhando) e corrigir o copiar do terminal |
| Tracker | O que ver primeiro | Os dois: consumo por sessão, worker e task, e cota restante do plano |
| Modelo por worker | Que modelo por papel | "Podemos usar o Fable também se necessário, então seria melhor você escolher na hora": o orquestrador escolhe o modelo de cada worker ao abrir, entre Opus 5.5, Sonnet 5.5, Haiku 5.5 e Fable 5.2 |
| SSH | O que espera | Não precisa agora. **Sai desta etapa** |
| Computer use | O que espera | "O mesmo que o Orca usa" |
| Contas de provedor | O que espera | Trocar conta por sessão: cadastrar contas do Claude e do Codex e escolher qual conta cada sessão ou worker usa |
| Fila de tasks | Quem reordena e cancela | Os dois: ele no painel e o orquestrador pela conversa |

Respostas anteriores sobre a fila (memória de 23/11, não perguntadas de novo): pedido do Marcus vira task sem cartão de confirmação; cartão só quando o orquestrador inventa a task ou o escopo é ambíguo; o orquestrador decide fila ou paralelo e registra o motivo; todo pedido vira task; painel ao lado da conversa, Quadro continua com todas.

## 3. As frentes

### 3.1 Anexos no terminal (primeira)

**Hoje:** `TerminalDaSessao.tsx` intercepta o `paste` e, se houver imagem na área de transferência, grava um arquivo temporário (`anexo.imagem`) e digita o caminho. Texto segue pelo xterm. Ctrl+C com seleção copia; Ctrl+V é deixado ao navegador. Não há tratamento de arquivo copiado do Explorer nem de arrastar.

**Precisa:**
- Colar arquivo(s) copiados no Explorer: digitar o caminho original de cada um, entre aspas quando tiver espaço.
- Arrastar um ou vários arquivos para o terminal: o mesmo.
- Achar e corrigir por que o colar imagem falha hoje (reproduzir antes de mexer).
- Achar e corrigir o problema do copiar do terminal (reproduzir; ele não detalhou qual é).

**Formato:** pequena e de uso diário, vai por `/slice` (um documento com requisitos, desenho e build) e estratégia `corrigir-ate-passar`, já que duas partes são falhas a reproduzir. O slice passa por ele antes do build.

### 3.2 Sair do Orca

Conforme [proxima-etapa-sair-do-orca]: cadastro próprio de projetos ("Adicionar pasta") em vez de `orca repo list`, e botão "Trazer para o app" (fecha a sessão no Orca e retoma com `claude --resume` num terminal do app). A remoção completa do Orca continua para depois de uma ou duas semanas de uso. As perdas conhecidas (terminais que sobrevivem ao app fechado, diff, navegador embutido, celular) entram no define como "fora" ou "a decidir".

### 3.3 Modelo por worker

`worker abrir` ganha `--modelo`, repassado ao `claude --model` (e o equivalente do Codex). A skill `orq` passa a pedir que o orquestrador escolha o modelo de cada worker e registre o motivo em uma linha; o app mostra o modelo no node do worker. Sem tabela fixa por papel: a regra do build no Opus 5.5 continua valendo como padrão do build.

### 3.4 Subagentes no Fluxo

Subagentes que uma sessão do app dispara (ferramenta Agent, com tipo e descrição) aparecem como nodes filhos da sessão, com estado trabalhando/terminou. Fonte: ganchos do Claude Code nas sessões do app; conferir na documentação atual quais ganchos marcam início e fim. Sessões que ainda vivem no Orca ficam sem isso.

### 3.5 Fila de tasks por sessão

Uma conversa passa a ter várias tasks com estados pendente, em andamento e concluída. Painel ao lado da conversa com a lista; o Marcus reordena e cancela ali, e o orquestrador também, quando pedido na conversa. Muda a skill `orq` (pedido do Marcus não gera cartão de confirmação) e o registro (estado "pendente" e ordem). Em aberto para o define: como manter a lista curta se todo pedido vira task.

### 3.6 Tracker de uso

Duas partes: consumo (tokens e custo estimado) por sessão, worker e task, lido das transcrições em `~/.claude/projects` que o app já lê; e cota restante do plano do Claude e do Codex. A fonte da cota precisa ser confirmada na documentação atual antes de prometer; se não houver fonte confiável, o define diz o que dá para mostrar.

### 3.7 Computer use e contas de provedor (por último)

- **Computer use, "o mesmo que o Orca usa":** no Orca, o agente controla janelas de outros apps em segundo plano, sem tomar o teclado e o mouse: árvore de acessibilidade, cliques, digitação, menus, diálogos e capturas de tela, em apps nativos e navegadores externos. Fazer isso sem o Orca exige um backend próprio de automação de interface do Windows. O define compara: reaproveitar o executável do Orca (rápido, mas mantém a dependência) ou backend próprio (UI Automation do Windows). Mexe com controle da máquina: permissão por sessão, como as fichas do terminal.
- **Contas de provedor, por sessão:** cadastrar contas do Claude e do Codex e escolher a conta de cada sessão ou worker (por exemplo quando uma cota acaba). Conversa com o tracker (cota por conta). Guarda credenciais: o design define onde e como ficam protegidas.

### Fora desta etapa

- **SSH**, por decisão do Marcus em 23/11/2026.
- Remoção completa do Orca (plugin, chat lido do Orca, caminho antigo de workers na skill), que depende do uso.

## 4. Ordem e dependências

| # | Frente | Formato | Depende de |
|---|---|---|---|
| 1 | Anexos no terminal | `/slice` | nada |
| 2 | Sair do Orca | define + design + build | nada |
| 3 | Modelo por worker | define + design + build | nada (curta) |
| 4 | Subagentes no Fluxo | define + design + build | sessões no app (2) |
| 5 | Fila de tasks por sessão | define + design + build | nada; mexe na skill `orq` |
| 6 | Tracker de uso | define + design + build | modelo por worker (3), para mostrar consumo por modelo |
| 7 | Computer use e contas | define + design + build, um para cada | tracker (6), para cota por conta |

Cada frente só entra em build com o documento aprovado pelo Marcus; build no Opus 5.5, em `feat/orquestrador-app`, com typecheck e o passo a passo de como conferir no app.

## Próximo passo

Com este brainstorm aprovado: `SLICE` dos anexos no terminal.
