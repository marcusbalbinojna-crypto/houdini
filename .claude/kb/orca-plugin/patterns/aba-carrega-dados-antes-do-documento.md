# A aba carrega os dados antes de pedir o documento

> **Propósito**: ordenar a carga da aba para que a captura do Orca e o quadro funcionem, sem a aba nunca alterar o documento.
> **MCP Validated:** 2026-11-23
> **Fontes**: BRAINSTORM §5; DESIGN (Decisão 2, Padrão 4, Tratamento de erros); `orq-probe/editor/main.ts`, `sync.ts`; `references/workflow.md`.

## Quando usar

- Aba de editor próprio cujo conteúdo vem do worker e não do arquivo aberto.
- Qualquer aba que será fotografada com `orca plugin shot --editor`.

## Por que a ordem importa

A captura dispara quando o editor **pede o documento** (testado 23/11/2026; o `workflow.md` confirma: espera `orca.document.get` ou `onDidChange`, e falha se isso não ocorrer em 5 s). Se a aba pede o documento primeiro e só depois carrega os dados, a foto sai com a tela vazia.

## Implementação

```ts
// plugin/editor/sync.ts: único código que fala com o documento (modo leitura)
export function start() {
  const document = orca.document
  if (!document) throw new Error('este arquivo roda como editor próprio')
  // A aba não edita, então `minha === base` e vale o que veio de fora.
  // (O plugin de teste usava um mergeText que junta as duas pontas quando ambas mudam.)
  return document.session<string>({ merge: (base, fora, minha) => (minha === base ? fora : minha) })
}

// plugin/editor/main.ts
import { start } from './sync'

// 1. Dados primeiro, pelo worker. Top-level await funciona no editor.
let estado: unknown = null
let aviso = ''
try {
  estado = await orca.plugin.request('quadro.estado', {})        // agentes de todos os projetos
} catch (error) {
  aviso = `o worker não respondeu: ${(error as { code?: string }).code ?? (error as Error).message}`
}

// 2. Só agora pede o documento (é o que dispara a captura).
const doc = await start()
const projeto = JSON.parse(doc.value) as { projectId: string; nome: string }

// 3. Desenha, e redesenha a cada aviso do worker.
const tarefas = await orca.plugin.request('quadro.tarefas', { projectId: projeto.projectId })
desenhar(projeto, tarefas, estado, aviso)
orca.plugin.on('quadro.mudou', (novo) => desenhar(projeto, undefined, novo, ''))
doc.onReplace(() => { /* arquivo mudou fora: ler de novo a identidade do projeto */ })
```

`desenhar` é a função de interface do projeto. O plugin de teste fazia o mesmo com `render(doc.value)` ao final e mostrava o erro do worker no rodapé.

## Regras

| Regra | Motivo |
|-------|--------|
| Nunca chamar `document.applyEdit` nem `doc.change` | Edição só marca "não salvo" até Ctrl+S (testado) e conflita com quem escreve no arquivo |
| Ação do usuário: `orca.plugin.request('...')` | O worker grava e despacha |
| Worker fora do ar: mostrar aviso e o nome do projeto | Previsto no DESIGN, "Tratamento de erros" |
| Arquivo `.orqboard` inválido: mensagem com o motivo | Previsto no DESIGN |

## Configuração

| Ajuste | Valor | Descrição |
|--------|-------|-----------|
| `timeoutMs` de `plugin.request` | 30 s (máximo 120 s) | Documentado; o worker é iniciado se estiver parado |
| `frame` | `isolated` | Só desktop |

## Exemplo de uso (captura)

```bash
orca plugin shot ./plugin --editor ./exemplo/quadro.orqboard --width 1500 --json
```

O exemplo exige um arquivo `.orqboard` real. A foto nunca altera o arquivo; `--act` exige a janela escondida (veja `reference/armadilhas-confirmadas.md`).

## Veja também

- [aba-de-editor](../concepts/aba-de-editor.md)
- [ciclo-de-desenvolvimento](ciclo-de-desenvolvimento.md)
