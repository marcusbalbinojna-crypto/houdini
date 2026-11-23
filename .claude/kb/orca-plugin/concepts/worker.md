# O worker do plugin

> **Propósito**: o que é o processo Node do plugin, com que ambiente roda, quando nasce e morre.
> **Confiança**: 0.90
> **MCP Validated:** 2026-11-23
> **Fontes**: BRAINSTORM §5; DESIGN (Decisão 9); código `orq-probe/src/worker.ts`; `references/recipes.md`, `host-api.md`.

## Visão geral

O worker é um processo Node separado do Orca, declarado em `main`. É o único lugar onde o plugin chama a API do host que age (iniciar agente, digitar, ler terminal) e onde pode gravar arquivo ou rodar o CLI. A aba só desenha e pede (DESIGN, "Visão geral").

## Esqueleto

```ts
import type { OrcaWorkerApi } from 'orca/worker'

// Precisa ser export default. Um `export function activate` nomeado nunca é chamado.
export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('quadro.estado', async () => ({ /* ... */ }))
  orca.hooks.on('agent.tool.after', (event) => { /* observa */ })
}
export function deactivate() { /* opcional; o Orca aguarda antes de parar */ }
```

`main` aceita `.js`, `.mjs`, `.ts`, `.mts` (transpilados ao carregar, sem checar tipos: rode `npx tsc -p plugin`). Pacotes npm precisam estar empacotados; não versione `node_modules/`.

## Ambiente

| Fato | Situação |
|------|----------|
| Processo Node com o acesso da conta do usuário: criou, leu e apagou arquivo na pasta do repositório | Testado 23/11/2026 |
| Ambiente quase vazio: `APPDATA` não vem; `orca` pelo nome abre o executável errado | Testado 23/11/2026 |
| `process.execPath` fica dentro da instalação do Orca (o plugin de teste monta o caminho do CLI a partir dele) | Testado, pelo código |
| Sem rede | Só documentado (vale para painéis; restrição do projeto) |
| `process.permission` (modelo de permissão do Node) | O plugin de teste inspeciona; o resultado não foi registrado |

Para o CLI, veja [chamar-cli-no-worker](../patterns/chamar-cli-no-worker.md).

## Ciclo de vida

| Fato | Situação |
|------|----------|
| Worker ocioso para; reinicia no próximo comando, evento ou pedido da aba | Só documentado |
| Salvar o código do plugin reinicia o worker e perde a memória: guarde em `orca.storage` o que precisa durar | Só documentado |
| Plugin com `main` **e** item de barra de status: o worker sobe ao habilitar e fica vivo enquanto o plugin estiver habilitado | Só documentado (o plugin de teste não tinha item de barra) |
| `orca plugin restart <chave>` reexecuta o `activate` | Só documentado |

O DESIGN (Decisão 9) depende do terceiro ponto para não perder eventos. Teste isso cedo no Build.

## Conversa com a aba

| Lado | API | Limites (documentado) |
|------|-----|-----------------------|
| Worker | `orca.panels.handle(nome, async (input, { panel, signal }) => saída)` | Resposta até 1 MiB |
| Worker | `orca.panels.post(evento, payload)` | 256 KiB; 200 por 10 s |
| Aba | `orca.plugin.request(nome, input, { timeoutMs })` | Padrão 30 s, máximo 120 s |

`plugin.request` inicia o worker se preciso. Erros: `unknown_method`, `timeout`, `unavailable` ou o `code` lançado pelo handler. A aba pedir e receber dados do worker: testado 23/11/2026.

## Digitar só onde se abriu

O plugin de teste só escreve e fecha terminais que ele mesmo abriu, guardando os ids em `orca.storage` porque o worker pode reiniciar. É a regra de segurança do DESIGN ("Digitação restrita"). `terminal.close` só aceita terminal aberto pelo plugin ou do workspace em foco (documentado).

## Erros comuns

### Errado

```ts
let abertos = new Set<string>()   // some quando o worker reinicia
```

### Certo

```ts
const abertos = new Set<string>((await orca.storage.get('opened')) as string[] ?? [])
```

## Relacionados

- [aba-de-editor](aba-de-editor.md)
- [eventos-e-hooks](eventos-e-hooks.md)
- [iniciar-agente-e-digitar-pedido](../patterns/iniciar-agente-e-digitar-pedido.md)
