# Explorar antes de agir

> Um worker de leitura mapeia o código desconhecido e confere a documentação contra o código real antes de qualquer mudança (origem: `CMA_explore_unfamiliar_codebase`).

## Quando usar

- O código (ou a área dele) é novo e os documentos da task não bastam para dizer onde mexer.
- A documentação do repositório (arquitetura, README) pode estar defasada e a task depende dela.
- Uma resposta errada sobre a estrutura custaria uma mudança no lugar errado.

## Quando não usar (e qual estratégia usar no lugar)

- Você já conhece o código e a task é pontual: use `direto` (você mesmo executa, sem worker nem rodadas de revisão).
- Há um teste ou erro que aponta o lugar: use `corrigir-ate-passar`.
- Muito para ler, em partes independentes e de mesmo formato: use `planejar-grande`.
- O mapa já está pronto e agora é executar até o PR: use `pedido-a-entrega`. Explorar costuma ser a fase 1 de outra estratégia; neste caso, registre a troca.

## Papéis

| Papel | Quem faz | Recebe | Devolve |
|---|---|---|---|
| Explorador | Worker, somente leitura | Brief com a pergunta sobre a estrutura e a ordem de trabalho | Mapa da arquitetura real, pontos em que a documentação diverge do código e o arquivo de notas; termina com `STATUS:` e `SUMMARY:` |
| Condutor | Orquestrador | O mapa | Decide o que fazer a seguir, com a estratégia de execução |

## Passo a passo

1. Formule a pergunta de forma específica: "qual é a arquitetura real, em termos de diretórios e responsabilidades? Confira se a documentação está correta". O notebook pede exatamente isso: ser específico sobre a estrutura de pastas e checar os documentos.
2. Escreva o brief do explorador: onde a pergunta se encaixa na task, objetivo e pronto como afirmações verificáveis ("cada afirmação sobre estrutura cita o caminho que a sustenta"), caminhos que ele pode ler, o que não pode tocar (tudo: é somente leitura, exceto o arquivo de notas), decisões anteriores que ele não descobre sozinho e comandos de checagem (listar, buscar, ler).
3. Área grande, com vários módulos ou pastas independentes: continue com um explorador só, e diga no brief que ele reparte a leitura em subagentes em paralelo, um por módulo, dizendo quantos, o tipo (`Explore`) e o formato de cada devolução. Ele junta os achados no mapa e confere a evidência do que o sustenta (`references/contrato-worker.md`, "Levantar fatos com subagentes"). Não abra um explorador por módulo. Peça que explore antes de responder, que verifique o que lê contra a estrutura real e que mantenha notas enquanto trabalha. O notebook usa um arquivo de notas para mostrar como o entendimento se formou; aqui, peça as notas no relato, mesmo que sejam curtas, e diga onde gravar.
4. Grave o brief num arquivo da pasta da task e abra o worker com `orq.mjs worker abrir --task <id> --papel "Explorar <área>" --brief <arquivo> --modelo <id> --effort <nível> --motivo-modelo "..."`; o app grava o `worker-iniciado` sozinho. Fora do app (sem `ORQ_APP_CANAL`), inicie pela skill de orquestração do Orca e registre: `node ~/.claude/skills/orq/scripts/orq.mjs evento --task <id> --tipo worker-iniciado --resumo "explorar <área>"`.
5. Se surgir algo que o explorador precise ler e não está no alcance dele (um arquivo de configuração, um histórico de mudanças, um esquema externo), ele pergunta. Responda pelo filtro de decisão: com fonte nos documentos, no CLAUDE.md ou nas memórias, responda e registre `--tipo pergunta-respondida` apontando o arquivo; sem fonte, suba com `orq.mjs decisao` e encerre o turno. Nunca aprove permissão de worker.
6. Ao receber o mapa, registre `--tipo worker-entrega`. Confira se ele diz onde a documentação diverge do código. Entrega que repete a documentação sem dizer que conferiu o código não serve; devolva.
7. Decida o próximo passo com o mapa na mão: ou a task é simples e vai para `direto` (você mesmo executa), ou escolhe outra estratégia de execução (registre a troca com `orq.mjs estrategia --nome <estratégia> --motivo "<por quê>"`) e leia o arquivo dela.
8. Registre `--tipo nota` com o resumo do mapa e entregue o que for pedido ao Marcus.

## Critério de parada

O mapa responde a pergunta com caminhos concretos, todas as divergências entre documentação e código estão apontadas, e você sabe onde mexer. Ele é mapa, não implementação: nenhuma mudança é feita nesta estratégia.

## Armadilhas

- **Documento defasado tratado como verdade.** O notebook planta um `ARCHITECTURE.md` que descreve um monólito, enquanto o código já é de serviços separados. Resposta aterrada cita a estrutura real e marca o documento como desatualizado; a ingênua repete o documento.
- **Responder antes de ler.** O explorador que não lista nem busca antes de responder devolve o que a documentação diz.
- **Contexto novo descoberto no meio.** Se a exploração mostra que falta um arquivo (o notebook acrescenta um histórico de deploy que explicaria a migração), entregue-o ao explorador e peça que diga se isso muda a resposta anterior.
- **Passar da exploração à ação sem registrar.** O mapa vira decisão da task: grave-o por evento e, se uma escolha estrutural tem perda, ela sobe ao Marcus.

## O que não se aplica aqui

- Gerar o repositório em memória, empacotar em zip, subir pela Files API e descompactar em `/tmp/repo`: o worker lê o repositório real.
- `sessions.resources.add` para anexar arquivo a uma sessão em andamento: aqui você indica o caminho no brief ou na resposta.
- Ferramentas liberadas por `always_allow` e ambiente na nuvem com rede limitada: o alcance é o que o brief escreve.
- Arquivar sessão, ambiente e agente.
