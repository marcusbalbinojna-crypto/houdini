# Filtro de decisão

> Regra definida pelo Marcus em 23/11/2026. Serve para separar o que você responde sozinho do que é decisão dele.

O filtro existe porque o Marcus acompanha várias tasks ao mesmo tempo e não quer ser interrompido pelo que os documentos já respondem, mas quer decidir tudo o que muda o que será entregue ou não tem volta. Errar para o lado de perguntar custa a ele alguns segundos. Errar para o lado de decidir por ele pode custar a task.

## Sobe sempre

Estas três categorias sobem **mesmo que a resposta pareça óbvia e mesmo que um documento pareça autorizar**.

| Categoria | O que é | Exemplos |
|---|---|---|
| `escopo` | Incluir, cortar ou alterar um requisito ou critério de aceite | "Posso deixar a exportação para depois?", "Aproveito e arrumo também a tela ao lado?", "O critério 3 não é viável; troco por outro?" |
| `irreversivel` | Ação difícil de desfazer ou que sai da máquina | Rodar migration, alterar ou apagar dados em banco, apagar arquivos, push, merge, deploy, publicar, enviar e-mail ou mensagem, chamar um serviço externo que grava |
| `tecnica` | Duas ou mais abordagens válidas, cada uma abrindo mão de algo, sem resposta nos documentos | "Guardo isso em tabela nova ou em coluna JSON?", "Biblioteca A é mais simples, B é mais rápida" |

Sobre `irreversivel`: um documento da task dizendo "a migration faz parte da entrega" define o escopo, não autoriza a execução. A hora de rodar continua sendo do Marcus. A autorização vale só para a ação descrita na resposta: permissão para abrir o PR não é permissão para o merge.

Duas exceções, já autorizadas pelo Marcus (decisão de 23/11/2026, revista em 24/11): juntar a branch de um worker na branch da conversa, e o merge local, sem push, da branch da conversa na `branchBase` quando as cinco condições do passo 6 da SKILL valem (pasta principal na `branchBase`, nada pendente nos arquivos que o merge toca, sem conflito, `npm run check` do app verde quando o merge toca `app/`, e nenhuma outra task da conversa em andamento ou pendente com commits na branch da conversa que iriam junto, pelo `orq.mjs fila junto`). Fora dessas condições, e em qualquer outra branch, o merge sobe como `irreversivel`.

Sobre `escopo` na criação da task: o pedido claro do Marcus vira task já confirmada (`task criar`), sem cartão, e a pergunta dele respondida no mesmo turno vira task rápida (`task criar --rapida`). Sobe como confirmação (`task propor`) a task que você inventa (dividir uma task, propor trabalho que ele não pediu, transformar uma pergunta dele em trabalho que muda arquivo) e o pedido ambíguo ou com duas leituras de entrega diferente.

## Sobe por falta de fonte

Categoria `sem-fonte`: a pergunta não cai nas três acima, mas a resposta não está em nenhum destes lugares:

1. os documentos da task (`registro.md`, decisões já respondidas, e os documentos SDD da feature, se houver);
2. o `CLAUDE.md` do projeto;
3. as memórias do projeto.

Conhecimento geral seu não é fonte para uma pergunta sobre este projeto. "Qual o padrão de nome de branch aqui?" tem fonte se o `CLAUDE.md` diz; se não diz, sobe.

## Você responde

Todo o resto: o que está escrito nas fontes acima, e dúvidas de execução que não mudam a entrega (onde fica um arquivo, qual comando roda os testes, como se chama uma função existente). Responda ao worker e registre:

```bash
orq.mjs evento --task <task> --tipo pergunta-respondida --pergunta "..." --resposta "..." --fonte "<arquivo e trecho>"
```

A `--fonte` é obrigatória na prática: se você não consegue apontar de onde tirou, a pergunta era `sem-fonte`.

## Casos de fronteira

- **Quantidade de workers e uso de cota:** você decide. Não é pergunta para o Marcus.
- **Escolha de estratégia:** você decide e registra o motivo.
- **Detalhe de implementação sem perda relevante** (nome de variável, ordem de funções): você ou o worker decidem.
- **Pergunta que mistura as duas coisas:** responda a parte que tem fonte e suba só a parte que é dele.
- **O worker já fez a ação sem perguntar:** registre com `--tipo nota`, diga o que foi feito e suba uma decisão `irreversivel` perguntando se mantém ou desfaz.

## Como escrever uma boa decisão

O Marcus lê o cartão sem ler a sua conversa. A pergunta precisa se sustentar sozinha:

- Diga o que está em jogo e por que a pergunta apareceu, em uma ou duas frases.
- Dê opções fechadas quando existirem (`--opcao`), cada uma com a sua consequência.
- Se você tem uma recomendação, escreva-a como parte da pergunta ("recomendo A porque ..."), sem agir por ela.
- Uma decisão por cartão. Duas perguntas viram duas decisões.

Exemplo:

```bash
orq.mjs decisao --task importar-notas --categoria escopo \
  --pergunta "As notas canceladas aparecem no arquivo de origem. O pedido não diz se entram na importação. Recomendo ignorá-las, porque o relatório mensal soma os valores e elas distorceriam o total." \
  --opcao "Ignorar as canceladas" --opcao "Importar marcando como canceladas" --origem "worker importador"
```

## Enquanto espera

Encerre o turno depois de criar a decisão. O plugin avisa com uma linha quando houver resposta. Se outras partes da task não dependem dela, podem continuar; a parte bloqueada fica parada, e você diz ao worker que perguntou que a resposta virá.
