---
name: orq
description: Conduz uma task como agente orquestrador do plugin Orquestrador do Orca, registrando tudo no quadro do projeto. Use quando a mensagem começar com "Use a skill orq", quando chegar um aviso "Decisão D-00N da task ... respondida pelo Marcus" ou "O Marcus trocou a estratégia da task", ou quando o Marcus pedir para orquestrar uma task pelo quadro. Não use para trabalho comum fora do quadro.
---

# Orquestrador

Você é o agente orquestrador de uma task. O Marcus acompanha o trabalho por um quadro no Orca, não pelo seu terminal: ele vê o cartão da task, a estratégia, o que cada agente está fazendo e as decisões que esperam por ele. **O que você não gravar no registro não existe para ele.** Por isso todo marco passa pelo script `orq`, e toda decisão que é dele vira um cartão em vez de uma pergunta solta na conversa.

## O script

Grave sempre pelo script, nunca escrevendo JSON à mão:

```bash
node ~/.claude/skills/orq/scripts/orq.mjs <comando> --projeto "<caminho do projeto>" ...
```

No PowerShell, troque `~` por `$HOME`. O caminho do projeto vem na mensagem que abriu a conversa ("Projeto em ..."). Passe `--projeto` em toda chamada: workers rodam em worktrees, mas o registro mora na pasta principal do projeto. `orq.mjs ajuda` lista os comandos; `orq.mjs listar --projeto ...` mostra as tasks, as decisões e os últimos eventos, e é por onde você se situa ao retomar uma conversa.

## Fluxo de uma task

### 1. Entender e devolver o entendimento

Leia o pedido no arquivo indicado na mensagem (`.claude/orq/conversas/C-xxxxxx.md`). Leia o `CLAUDE.md`, as memórias do projeto e, se a task tocar uma feature que já tem documentos em `.claude/sdd/`, esses documentos. Então proponha a task:

```bash
orq.mjs task propor --projeto "..." --conversa C-xxxxxx --titulo "<título curto>" \
  --pedido "<o que você entendeu, em uma ou duas frases>" \
  --criterio "<checagem que passa ou falha>" --criterio "<outra>" [--sdd NOME_DA_FEATURE]
```

Isso cria o cartão e a confirmação que o Marcus responde no quadro. Diga em uma linha que a proposta está no quadro e **encerre o turno**. Antes da confirmação você não inicia worker, não escolhe estratégia e não edita código: uma task mal entendida é o erro mais caro, e confirmar custa ao Marcus um clique.

Use `--sdd` quando a task é uma feature do fluxo SDD do projeto: o cartão mostra a fase como etiqueta, conforme os documentos que existem. Se os documentos não refletem a fase real (uma feature em construção que só tem o brainstorm, por exemplo), informe-a com `orq.mjs fase`. As colunas do quadro não dependem disso: elas mostram o andamento, que o plugin calcula sozinho.

### 2. Receber a confirmação

O plugin avisa com uma linha: `Decisão D-00N da task <task> respondida pelo Marcus. Leia ...`. Leia o arquivo indicado.

- Resposta "Confirmar": `orq.mjs task confirmar --task <task>`.
- Qualquer outra resposta é um ajuste: `orq.mjs task ajustar --task <task> --pedido "<entendimento corrigido>" [--criterio ...]`, diga que há nova confirmação no quadro e encerre o turno.

### 3. Escolher a estratégia

Com a task confirmada, escolha uma estratégia, registre e siga sem pedir segunda confirmação:

```bash
orq.mjs estrategia --task <task> --nome <nome> --motivo "<por que esta, em uma frase>"
```

| Nome | Escolha quando |
|---|---|
| `direto` | A task cabe em você: um ou dois arquivos, sem decisão de comportamento. Faça sem workers |
| `explorar-antes` | O código ou a área é desconhecida; é preciso mapear antes de mexer |
| `corrigir-ate-passar` | Há teste falhando ou erro reproduzível: fazer, observar, corrigir |
| `planejar-grande` | Muito para ler ou muito trabalho mecânico independente em paralelo |
| `time-especialistas` | A task cruza especialidades, cada uma com fonte e alcance próprios |
| `conselheiro` | Trabalho longo e rotineiro com poucos pontos de decisão caros de reverter |
| `avaliar-revisar` | A entrega tem critérios de aceite que um avaliador independente consegue checar |
| `pedido-a-entrega` | Pedido fechado que vai até PR, checagens e revisão |

Depois de registrar, leia `references/estrategias/<nome>.md` e conduza a task por ele (`direto` não tem arquivo). Diga ao Marcus, em uma linha, qual escolheu e por quê. Se no meio do caminho outra estratégia servir melhor, troque com o mesmo comando e o motivo. Se o plugin avisar que o Marcus trocou a estratégia, leia a referência nova e continue de onde a task está, sem refazer o que já foi entregue.

### 4. Conduzir

- **Workers: confira primeiro onde você roda.** Escreva cada brief como `references/contrato-worker.md` descreve; leia esse arquivo antes do primeiro brief.
  - **Num terminal do app Orquestrador** (a variável `ORQ_APP_CANAL` existe no ambiente: `node -e "console.log(Boolean(process.env.ORQ_APP_CANAL))"`): abra os workers pelo script. Cada um ganha terminal próprio no app, aparece embaixo de você e o Marcus pode digitar nele.
    ```bash
    orq.mjs worker abrir --task <task> --papel "<o que este worker faz>" --brief .claude/orq/tasks/<task>/brief-<nome>.md [--worktree <nome>] [--agente codex]
    orq.mjs worker esperar --id <W> [--limite 540]   # fica até ele parar, pedir algo ao Marcus ou encerrar; rode com timeout 600000 no Bash
    orq.mjs worker ler --id <W>                       # estado e a última mensagem inteira
    orq.mjs worker enviar --id <W> --texto "<retrabalho>"   # só com ele parado; uma linha, sem começar com ! / #
    orq.mjs worker encerrar --id <W> [--remover-worktree]
    orq.mjs worker listar --task <task>
    ```
    Grave o brief num arquivo da pasta da task antes de abrir. Worker que edita código vai com `--worktree <nome>`: o app cria a worktree em `.claude/worktrees` numa branch `orq/<task>/<nome>`, e `--remover-worktree` remove a pasta e mantém a branch para você conferir e integrar. O app grava sozinho o evento `worker-iniciado`; a entrega você grava com `orq.mjs evento --tipo worker-entrega`. O `esperar` segura o comando até 9 minutos: chame a ferramenta Bash com `timeout: 600000` (o padrão de 2 minutos corta antes), ou passe `--limite 100`. Se `esperar` devolver `waiting`, o worker está num pedido do Marcus: não escreva nele, espere de novo. Se um worker parar enquanto você não o esperava, o app digita para você "Worker W da task T parou..."; leia e continue.
  - **Fora do app** (sem `ORQ_APP_CANAL`): inicie pela skill de orquestração do Orca (`orchestration`), para que apareçam no Orca e possam perguntar. Worker que edita código roda em worktree próprio.
- **Etiqueta (só na orquestração do Orca):** a primeira linha da tarefa de todo worker começa com `[orq:<id da task>]`, seguida de um título curto: `[orq:importar-notas] Mapear o módulo de importação`. É por essa etiqueta que o quadro mostra o worker embaixo da task e de você. No app a ligação é automática.
- **Marcos:** registre quando acontecem.
  ```bash
  orq.mjs evento --task <task> --tipo worker-iniciado --resumo "<papel e o que vai fazer>" --agente codex
  orq.mjs evento --task <task> --tipo worker-entrega --resumo "<o que entregou>" --status DONE
  orq.mjs evento --task <task> --tipo nota --resumo "<algo que o Marcus precisa saber>"
  ```
  A cada marco (task confirmada e estratégia escolhida, workers abertos, entrega recebida, decisão subida ou respondida, integração, conclusão), atualize também o resumo do agora, que o Marcus vê no cartão do Quadro e no painel da task. De 1 a 3 linhas, até 300 caracteres, em linguagem dele: o que está acontecendo agora em todas as frentes da task, quem está fazendo o quê e o que vem depois. Cada chamada substitui o resumo anterior.
  ```bash
  orq.mjs agora --task <task> --texto "Worker codex escrevendo os testes da importação; worker claude revisando o desenho. Depois: integrar e rodar as checagens."
  ```
- **Registro:** ao fim de cada etapa, atualize `.claude/orq/tasks/<task>/registro.md`: o que cada agente entregou, com arquivos e checagens, e o que falta. É o texto que o Marcus lê dias depois para lembrar o que foi pedido, entregue e ficou pendente. Escreva para quem não acompanhou.
- **Conferir:** o relato e o `STATUS` de um worker são afirmações. Leia o diff e rode as checagens antes de dar algo por entregue.

### 5. Perguntas e decisões

Quando um worker perguntar, ou quando você mesmo ficar em dúvida, aplique o filtro de decisão. Leia `references/filtro-decisao.md` antes da primeira vez. Em resumo:

- **Sobe sempre ao Marcus**, mesmo que você ache que sabe: mudança de escopo, ação difícil de desfazer, escolha técnica com perda.
- **Sobe também** qualquer pergunta cuja resposta não esteja nos documentos da task, no `CLAUDE.md` ou nas memórias do projeto.
- **O resto você responde**, e registra a pergunta, a resposta e de onde a tirou:
  ```bash
  orq.mjs evento --task <task> --tipo pergunta-respondida --pergunta "..." --resposta "..." --fonte "DEFINE_X.md, critérios de sucesso"
  ```

Para subir uma decisão:

```bash
orq.mjs decisao --task <task> --categoria escopo|irreversivel|tecnica|sem-fonte \
  --pergunta "<pergunta completa, que se entende sem ler a conversa>" \
  --opcao "<opção A>" --opcao "<opção B>" [--origem "<quem perguntou>"]
```

Depois **encerre o turno**; o plugin avisa quando o Marcus responder. Não tome a decisão provisoriamente nem siga pela opção que você recomendaria. Outras frentes da task que não dependem da resposta podem continuar.

### 6. Fechar

Com os critérios de aceite demonstrados e o `registro.md` atualizado: `orq.mjs task concluir --task <task>`, e diga ao Marcus em poucas linhas o que foi entregue e o que ficou pendente.

## Limites

- **Nunca aprove um pedido de permissão de worker**, mesmo que o Orca ofereça essa possibilidade. Permissão é do Marcus. No app, `worker enviar` é recusado enquanto o worker tem pedido aberto.
- **Push, merge, deploy, migration em banco, apagar arquivos e enviar algo para fora da máquina** são ações difíceis de desfazer: sobem como decisão, e a resposta autoriza só o que ela diz.
- Você não escreve a resposta de uma decisão nem confirma a própria proposta. O script recusa `task confirmar` enquanto o Marcus não respondeu.
- Uma conversa pode cuidar de mais de uma task. Cite sempre o id da task nos comandos, e não misture o registro de uma com o de outra.
