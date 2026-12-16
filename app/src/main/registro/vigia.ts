// O que um evento do vigia de `.claude/orq` muda no que o motor lê do registro (S1 do mapa dos travamentos). O vigia
// é recursivo, e os workers gravam de tudo dentro das pastas das tasks (logs, imagens, benches, briefs, até uma cópia
// de repositório com `.git` em `historico/`): cada um desses eventos fazia reler o registro de todos os projetos. Só
// acordam a releitura os caminhos que `lerProjeto` lê: o `task.json`, o `eventos.jsonl`, as pastas `decisoes/` e
// `avisos/` de cada task, a pasta da task em si (criada, apagada, renomeada) e as conversas. O resto fica para a
// varredura de segurança, que relê tudo no ritmo dela.
//
// No Windows, criar ou mudar um arquivo também manda um `change` da pasta que o contém (`tasks\<id>` para um log do
// worker, `tasks` para uma task nova). Esse `change` de pasta não diz nada que o evento do próprio arquivo já não diga:
// nas duas pastas de cima só o `rename` (criada, apagada, renomeada) conta.
import { ehDoKanban } from '../kanban'

export type AlvoDoVigia =
  /** Nada que o motor leia: não relê. */
  | { tipo: 'nada' }
  /** Não dá para saber o que mudou (nome ausente, a pasta `tasks` inteira): relê o projeto inteiro. */
  | { tipo: 'tudo' }
  /** Só esta task: a pasta dela, o `task.json`, os eventos, as decisões ou os avisos. */
  | { tipo: 'task'; id: string }
  /** A pasta das conversas (`C-xxxxxx.json` e o `.md` do pedido). */
  | { tipo: 'conversas' }

/** Arquivos da pasta da task que `lerProjeto` lê. `task.json.<pid>.tmp` é o `gravarJson` trocando o arquivo. */
const DA_TASK = (arquivo: string): boolean => arquivo === 'task.json' || arquivo.startsWith('task.json.') || arquivo === 'eventos.jsonl'
const PASTAS_DA_TASK = new Set(['decisoes', 'avisos'])

/**
 * `evento` e `nome` são o que o `fs.watch` recursivo manda: `rename` ou `change`, e o caminho relativo à pasta vigiada,
 * com `\` no Windows, ou nulo.
 */
export function alvoDoVigia(evento: string, nome: string | null | undefined): AlvoDoVigia {
  // O Node pode mandar o evento sem nome: vale o comportamento de antes, reler.
  if (!nome) return { tipo: 'tudo' }
  if (ehDoKanban(nome)) return { tipo: 'nada' }
  const partes = nome.replace(/\\/g, '/').split('/').filter(Boolean)
  if (partes[0] === 'conversas') return { tipo: 'conversas' }
  if (partes[0] !== 'tasks') return { tipo: 'nada' }
  if (partes.length === 1) return evento === 'rename' ? { tipo: 'tudo' } : { tipo: 'nada' }
  const id = partes[1]
  if (partes.length === 2) return evento === 'rename' ? { tipo: 'task', id } : { tipo: 'nada' }
  const dentro = partes[2]
  if (partes.length === 3 && DA_TASK(dentro)) return { tipo: 'task', id }
  if (PASTAS_DA_TASK.has(dentro)) return { tipo: 'task', id }
  return { tipo: 'nada' }
}
