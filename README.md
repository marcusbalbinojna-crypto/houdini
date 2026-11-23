# Orquestrador

Plugin do Orca que mostra, num quadro por projeto, o andamento de cada task, o que cada agente está fazendo e o que está esperando a sua decisão. O registro de cada task fica dentro do próprio projeto.

Documentos: [brainstorm](.claude/sdd/features/BRAINSTORM_ORQUESTRADOR.md), [requisitos](.claude/sdd/features/DEFINE_ORQUESTRADOR.md), [desenho](.claude/sdd/features/DESIGN_ORQUESTRADOR.md).

## O que tem aqui

| Pasta | Conteúdo |
|---|---|
| `plugin/` | O plugin: manifesto, processo de fundo (`src/`) e a aba do quadro (`editor/`) |
| `plugin/skill/orq/` | A skill do agente orquestrador: fluxo, filtro de decisão, contrato do worker e as sete estratégias (mais a opção de fazer direto, sem workers) |
| `plugin/skill/orq/scripts/` | `orq.mjs`, o comando que o orquestrador usa para gravar no registro, e `registro.mjs`, o formato dos arquivos |
| `.claude/kb/orca-plugin/` | O que os testes ensinaram sobre plugins do Orca |

## Instalar

Requer Orca 1.4.259 ou mais novo e Node.

1. **Carregar o plugin** (modo desenvolvimento):
   ```bash
   orca plugin dev load ./plugin --json
   ```
   O Orca responde com a lista de acessos e um código de aprovação. Leia a lista e rode de novo com `--approve <código>`.
2. **Instalar a skill do orquestrador:** na paleta de comandos do Orca, rode "Orquestrador: instalar ou atualizar a skill orq". Ela é copiada para `~/.claude/skills/orq` e passa a aparecer em todas as sessões do Claude Code. Rode de novo sempre que a skill mudar.
3. **Abrir o quadro:** com um workspace do projeto em foco, rode "Orquestrador: abrir o quadro deste projeto", ou clique em "Orq" na barra de status.

Para remover: `orca plugin dev unload ./plugin` e apague `~/.claude/skills/orq`.

### Acessos que o plugin pede

| Acesso | Para quê |
|---|---|
| Rodar código próprio com o acesso da sua conta | Ler e gravar o registro das tasks nos projetos |
| Ler projetos, workspaces e terminais | Montar a lista de agentes de todos os projetos |
| Abrir arquivos e focar terminais | Abrir o quadro e o registro; "Ir para o terminal" |
| Ser avisado do estado dos agentes | Atualizar a lista ao vivo |
| Iniciar e retomar agentes | Abrir e retomar a conversa do orquestrador |
| Digitar em terminais | Enviar o pedido inicial e o aviso de decisão ao orquestrador |
| Ler a saída de terminais | Mostrar o trecho da tela de uma sessão travada |
| Guardar dados próprios | Lembrar a última ferramenta de cada agente |

O plugin só digita em terminais de conversas que ele mesmo abriu ou retomou, e o que digita é sempre uma linha fixa apontando para um arquivo. A sua resposta nunca é digitada no terminal.

## Usar

1. No quadro, clique em **Nova conversa** e escreva o pedido. O plugin abre uma sessão do Claude Code no projeto e entrega o pedido.
2. O orquestrador devolve o entendimento como um cartão **Confirmar a task**. Confirme ou escreva o ajuste. Antes disso ele não inicia nenhum worker.
3. Confirmada a task, ele escolhe a estratégia e começa. A estratégia aparece no cartão e você pode trocá-la ali. Os workers que ele iniciar (outras sessões de agente, abertas pelo Orca) aparecem no cartão e, na lista de agentes, recuados embaixo dele.
4. Quando algo for decisão sua, aparece um cartão em destaque e o contador "Orq" na barra de status sobe. Responda no cartão.
5. **Abrir registro** mostra o resumo da task: pedido, entregas e pendências.
6. Na lista **Agentes agora**, o botão **Conversar** de um orquestrador leva ao terminal dele, para falar direto. O nome do projeto no topo é um seletor: troque para abrir o quadro de outro projeto.

Uma conversa pode cuidar de mais de uma task, e a confirmação de uma task também conta como decisão esperando por você. As colunas mostram o andamento: **A confirmar**, **Esperando você**, **Em andamento**, **Parada** (confirmada, mas ninguém trabalhando nela) e **Concluída**. A conversa aparece em "A confirmar" assim que é aberta, antes mesmo de o orquestrador propor a task. Quando a task usa SDD, a fase aparece como etiqueta no cartão.

### O que sobe para você

Sempre: mudança de escopo, ação difícil de desfazer (banco, push, merge, deploy, apagar arquivos, enviar algo para fora) e escolha técnica com perda. Também sobe qualquer pergunta cuja resposta não esteja nos documentos da task, no `CLAUDE.md` ou nas memórias do projeto. O resto o orquestrador responde e registra, com a fonte.

## Leia antes de confiar

- **O filtro de decisão é uma instrução ao agente, não uma trava técnica.** A sessão do orquestrador abre no seu modo de permissão padrão do Claude Code. Se esse modo for "bypass permissions", nada impede tecnicamente o agente de executar uma ação que deveria ter subido como decisão.
- **Permitir e negar permissões pelo quadro não está implementado.** Uma sessão travada aparece em destaque na lista de agentes, com o trecho da tela e o botão "Ir para o terminal".
- **A última ferramenta de cada agente só foi confirmada para o Claude Code.** Codex e Antigravity aparecem com estado e tempo; o detalhe da ferramenta depende do que o Orca informa.
- **O plugin só consegue digitar no workspace que está em foco no Orca.** É uma regra do Orca. Respondendo pelo quadro isso não aparece, porque o quadro fica no mesmo workspace do orquestrador. Se a resposta for dada com outro workspace em foco, ela fica gravada e o aviso sai quando você voltar ao workspace do projeto.
- **O aviso ao orquestrador só é digitado com a sessão dele parada.** Se ele estiver no meio de um turno ou com um menu aberto no terminal, a sua resposta fica gravada, o cartão mostra "o orquestrador ainda não foi avisado", e o plugin avisa sozinho assim que a sessão parar. Isso evita que o Enter do aviso confirme um pedido de permissão por acidente.
- **Sem a skill instalada, ou com ela desatualizada, o quadro não abre conversa nova** e mostra o que fazer.
- **Task aberta fora do quadro** (você usando a skill `orq` numa sessão que o plugin não abriu) aparece no quadro, mas o aviso de decisão não é entregue sozinho: o cartão avisa, e você volta à sessão.

## Arquivos em cada projeto

```text
<projeto>/.claude/orq/
  quadro.orqboard               identifica o projeto; é o arquivo que a aba abre
  conversas/C-xxxxxx.json|.md   a sessão do orquestrador e o pedido que a abriu
  tasks/<task>/
    task.json                   título, pedido, critérios, estado, estratégia, fase
    eventos.jsonl               linha do tempo, uma linha por evento
    registro.md                 resumo escrito pelo orquestrador
    decisoes/D-001.json         uma decisão por arquivo, com a sua resposta
```

## Desenvolver

```bash
npm install          # TypeScript e tipos do Node, só para a verificação de tipos
npm run check        # tipos, manifesto, testes do registro e testes do worker
orca plugin dev reload ./plugin --json                       # depois de editar
orca plugin shot ./plugin --editor <arquivo .orqboard> --json # captura do quadro
orca plugin logs local.orquestrador
```

Os tipos da API do Orca ficam em `plugin/.orca/types/` e são gerados por `orca plugin types plugin`. A documentação da API sai de `orca skills get orca-plugin-authoring`.

## Créditos

O contrato do worker e a nota do brief foram adaptados da skill [alethe-orchestrate](https://github.com/Kc1t/alethe-orchestrate-skill) (MIT). As sete estratégias com workers vêm dos notebooks de `managed_agents` do [claude-cookbooks](https://github.com/anthropics/claude-cookbooks) da Anthropic, traduzidas para workers locais.
