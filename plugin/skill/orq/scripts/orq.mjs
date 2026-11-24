#!/usr/bin/env node
// Comando que o agente orquestrador usa para gravar no registro do projeto.
// Uso: node orq.mjs <comando> --projeto <caminho> [opções]. Imprime JSON; em erro, sai com código 1.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  CATEGORIAS,
  ESTRATEGIAS,
  ErroRegistro,
  FASES,
  TIPOS_DO_ORQUESTRADOR,
  MODOS,
  acrescentarEvento,
  ajustarTask,
  cancelarTask,
  concluirTask,
  confirmarTask,
  criarDecisao,
  criarTask,
  deduzirFase,
  filaDe,
  iniciarTask,
  LIMITE_DO_AGORA,
  LIMITE_DO_TRECHO,
  definirAgora,
  definirEstrategia,
  definirFase,
  lerEventos,
  lerTask,
  listarDecisoes,
  listarTasks,
  moverNaFila,
  pastaTask,
  proporTask,
  proximaDaFila,
  situacaoNaFila,
  tasksDaConversa
} from './registro.mjs'
import { noApp, pedir } from './canal.mjs'

const AJUDA = `orq: registro de tasks do orquestrador

  task criar      --conversa C-xxxx --titulo T --pedido P --trecho "<as palavras do Marcus, até ${LIMITE_DO_TRECHO} caracteres>"
                  [--criterio C]... [--sdd FEATURE] [--modo <${MODOS.join('|')}> --motivo M]
                  [--rapida --resposta "<a resposta em uma linha>"]
                  (pedido claro do Marcus: sem cartão. Com outra task em andamento ou pendente na conversa,
                   --modo e --motivo são obrigatórios. --rapida: pergunta respondida no mesmo turno, já concluída)
  task propor     --titulo T --pedido P [--criterio C]... [--sdd FEATURE] [--conversa C-xxxx]
                  (escopo ambíguo, task inventada por você ou divisão de uma task: com cartão)
  task ajustar    --task ID [--titulo T] [--pedido P] [--criterio C]...
  task confirmar  --task ID [--modo <${MODOS.join('|')}> --motivo M]
  task iniciar    --task ID [--motivo M]   (começa uma pendente; outra que não a primeira da fila exige --motivo)
  task cancelar   --task ID --motivo M     (em andamento: encerre antes os workers dela)
  task concluir   --task ID                (devolve "proxima": a primeira pendente da conversa)
  fila            --conversa C-xxxx        (tasks da conversa na ordem, com a situação de cada uma)
  fila mover      --task ID (--antes-de ID | --depois-de ID) --motivo M
  estrategia      --task ID --nome <${Object.keys(ESTRATEGIAS).join('|')}> --motivo M
  fase            --task ID --fase <${FASES.join('|')}>
  agora           --task ID --texto "<1 a 3 linhas, até ${LIMITE_DO_AGORA} caracteres: quem faz o quê agora e o que vem depois>"
  decisao         --task ID --categoria <${CATEGORIAS.join('|')}> --pergunta P [--opcao O]... [--origem X]
  evento          --task ID --tipo <tipo> [--resumo R] [--chave valor]...
  listar          [--task ID]

Workers no app Orquestrador (só num terminal do app; fora dele, use a orquestração do Orca):
  worker abrir    --task ID --papel P --brief ARQUIVO.md [--agente claude|codex] [--worktree NOME] [--pasta CAMINHO]
                  [--modelo <claude-opus-5-5|claude-sonnet-5-5|claude-haiku-5-5|claude-fable-5-2>]
                  [--effort <low|medium|high|xhigh|max>] [--motivo-modelo "<uma linha, até 300 caracteres>"]
                  (modelo e effort só com o Claude; sem eles, o padrão do Claude Code; o motivo vai com um dos dois)
  worker esperar  --id W [--limite SEGUNDOS]
  worker ler      --id W
  worker enviar   --id W --texto T
  worker encerrar --id W [--remover-worktree]
  worker listar   --task ID
  worker mover    --worker W --de TASK --para TASK
                  (mesmo terminal, modelo, effort e worktree; as duas tasks são suas, confirmadas e iniciadas)

Toda chamada aceita --projeto <caminho da raiz do projeto>; sem ela, usa a pasta atual.
Tipos de evento: ${TIPOS_DO_ORQUESTRADOR.join(', ')}`

const REPETIVEIS = new Set(['criterio', 'opcao'])
const SEM_VALOR = new Set(['remover-worktree', 'rapida'])
const ACOES_DE_WORKER = new Set(['abrir', 'esperar', 'ler', 'enviar', 'encerrar', 'listar', 'mover'])

/** Comando de worker: vai ao app pelo canal local. O esperar segura a conexão até o limite. */
function worker(acao, opcoes) {
  if (!ACOES_DE_WORKER.has(acao)) throw new ErroRegistro(`worker ${acao ?? ''}: use ${[...ACOES_DE_WORKER].join(', ')}`)
  const dados = {}
  for (const [chave, campo] of [
    ['task', 'task'],
    ['papel', 'papel'],
    ['brief', 'brief'],
    ['agente', 'agente'],
    ['worktree', 'worktree'],
    ['pasta', 'pasta'],
    ['id', 'id'],
    ['texto', 'texto'],
    ['limite', 'limite'],
    ['modelo', 'modelo'],
    ['effort', 'effort'],
    ['motivo-modelo', 'motivoModelo'],
    ['worker', 'worker'],
    ['de', 'de'],
    ['para', 'para']
  ]) {
    if (opcoes[chave] !== undefined) dados[campo] = opcoes[chave]
  }
  if (opcoes['remover-worktree']) dados.removerWorktree = true
  if (dados.brief) dados.brief = resolve(opcoes.projeto ?? process.cwd(), dados.brief)
  const limite = acao === 'esperar' ? (Number(dados.limite) || 540) * 1000 + 30_000 : 60_000
  return pedir(acao, dados, limite).catch((erro) => {
    throw new ErroRegistro(erro.message)
  })
}

function lerArgumentos(argv) {
  const posicionais = []
  const opcoes = {}
  for (let i = 0; i < argv.length; i += 1) {
    const atual = argv[i]
    if (!atual.startsWith('--')) {
      posicionais.push(atual)
      continue
    }
    const chave = atual.slice(2)
    if (SEM_VALOR.has(chave)) {
      opcoes[chave] = true
      continue
    }
    const valor = argv[i + 1]
    if (valor === undefined || valor.startsWith('--')) throw new ErroRegistro(`--${chave} exige um valor`)
    i += 1
    if (REPETIVEIS.has(chave)) opcoes[chave] = [...(opcoes[chave] ?? []), valor]
    else opcoes[chave] = valor
  }
  return { posicionais, opcoes }
}

function exigir(opcoes, ...chaves) {
  for (const chave of chaves) if (!opcoes[chave]) throw new ErroRegistro(`falta --${chave}`)
}

/** Uma task na lista da fila: o que o orquestrador precisa para se situar, sem o registro inteiro. */
function naFila(task) {
  const fila = filaDe(task)
  return {
    id: task.id,
    titulo: task.titulo,
    situacao: situacaoNaFila(task),
    modo: fila.modo,
    motivo: fila.motivo,
    origem: fila.origem,
    iniciadaEm: fila.iniciadaEm,
    ...(fila.rapida ? { rapida: true } : {}),
    ...(fila.cancelamento ? { cancelamento: fila.cancelamento } : {})
  }
}

/**
 * Cancelar uma task em andamento é do orquestrador, que encerra os workers dela antes (M8). Num terminal do app, o
 * script confere pelo canal: com worker não encerrado, recusa. Sem conseguir conferir, segue e avisa.
 */
async function conferirWorkersAntesDeCancelar(projeto, id) {
  if (situacaoNaFila(lerTask(projeto, id)) !== 'em-andamento' || !noApp()) return null
  let workers
  try {
    workers = await pedir('listar', { task: id }, 15_000)
  } catch (erro) {
    return `não consegui conferir os workers da task pelo app (${erro.message}); confira com worker listar`
  }
  const vivos = (Array.isArray(workers) ? workers : []).filter((w) => w && w.estado !== 'encerrado').map((w) => w.id)
  if (vivos.length) {
    throw new ErroRegistro(`a task ${id} tem workers abertos (${vivos.join(', ')}): encerre cada um com worker encerrar antes de cancelar`)
  }
  return null
}

async function executar(posicionais, opcoes) {
  const [comando, acao] = posicionais
  if (comando === 'worker') return worker(acao, opcoes)
  const projeto = resolve(opcoes.projeto ?? process.cwd())
  if (!existsSync(projeto)) throw new ErroRegistro(`projeto não encontrado: ${projeto}`)

  if (comando === 'task' && acao === 'propor') {
    return proporTask(projeto, {
      titulo: opcoes.titulo,
      pedido: opcoes.pedido,
      criterios: opcoes.criterio ?? [],
      sdd: opcoes.sdd ?? null,
      conversa: opcoes.conversa ?? null
    })
  }
  if (comando === 'task' && acao === 'criar') {
    return criarTask(projeto, {
      titulo: opcoes.titulo,
      pedido: opcoes.pedido,
      criterios: opcoes.criterio ?? [],
      sdd: opcoes.sdd ?? null,
      conversa: opcoes.conversa,
      trecho: opcoes.trecho,
      modo: opcoes.modo ?? null,
      motivo: opcoes.motivo ?? null,
      rapida: opcoes.rapida === true,
      resposta: opcoes.resposta ?? null
    })
  }
  if (comando === 'task' && acao === 'ajustar') {
    exigir(opcoes, 'task')
    return ajustarTask(projeto, opcoes.task, {
      titulo: opcoes.titulo,
      pedido: opcoes.pedido,
      criterios: opcoes.criterio
    })
  }
  if (comando === 'task' && acao === 'confirmar') {
    exigir(opcoes, 'task')
    const pendente = listarDecisoes(pastaTask(projeto, opcoes.task)).find(
      (d) => d.tipo === 'confirmar-task' && !d.resposta
    )
    if (pendente) {
      throw new ErroRegistro(`o Marcus ainda não respondeu ${pendente.id}; não confirme a task por conta própria`)
    }
    const task = confirmarTask(projeto, opcoes.task, { modo: opcoes.modo ?? null, motivo: opcoes.motivo ?? null })
    return { ...task, situacao: situacaoNaFila(task) }
  }
  if (comando === 'task' && acao === 'iniciar') {
    exigir(opcoes, 'task')
    const task = iniciarTask(projeto, opcoes.task, { motivo: opcoes.motivo ?? '' })
    return { ...task, situacao: situacaoNaFila(task) }
  }
  if (comando === 'task' && acao === 'cancelar') {
    exigir(opcoes, 'task', 'motivo')
    const aviso = await conferirWorkersAntesDeCancelar(projeto, opcoes.task)
    const task = cancelarTask(projeto, opcoes.task, { motivo: opcoes.motivo })
    return { ...task, situacao: situacaoNaFila(task), proxima: proximaDaFila(projeto, task.conversa), ...(aviso ? { aviso } : {}) }
  }
  if (comando === 'task' && acao === 'concluir') {
    exigir(opcoes, 'task')
    const task = concluirTask(projeto, opcoes.task)
    return { ...task, situacao: situacaoNaFila(task), proxima: proximaDaFila(projeto, task.conversa) }
  }
  if (comando === 'fila' && acao === 'mover') {
    exigir(opcoes, 'task', 'motivo')
    const task = moverNaFila(projeto, opcoes.task, { antesDe: opcoes['antes-de'] ?? null, depoisDe: opcoes['depois-de'] ?? null }, { motivo: opcoes.motivo })
    return { conversa: task.conversa, movida: task.id, tasks: tasksDaConversa(projeto, task.conversa).map(naFila) }
  }
  if (comando === 'fila' && !acao) {
    exigir(opcoes, 'conversa')
    return { conversa: opcoes.conversa, tasks: tasksDaConversa(projeto, opcoes.conversa).map(naFila), proxima: proximaDaFila(projeto, opcoes.conversa) }
  }
  if (comando === 'estrategia') {
    exigir(opcoes, 'task', 'nome', 'motivo')
    return definirEstrategia(projeto, opcoes.task, opcoes.nome, opcoes.motivo)
  }
  if (comando === 'fase') {
    exigir(opcoes, 'task', 'fase')
    return definirFase(projeto, opcoes.task, opcoes.fase)
  }
  if (comando === 'agora') {
    exigir(opcoes, 'task')
    return definirAgora(projeto, opcoes.task, opcoes.texto)
  }
  if (comando === 'decisao') {
    exigir(opcoes, 'task', 'categoria', 'pergunta')
    return criarDecisao(projeto, opcoes.task, {
      categoria: opcoes.categoria,
      pergunta: opcoes.pergunta,
      opcoes: opcoes.opcao ?? [],
      origem: opcoes.origem ?? null
    })
  }
  if (comando === 'evento') {
    exigir(opcoes, 'task', 'tipo')
    // Quem decidiu e quando não vêm da linha de comando: o registro não pode ser forjado por quem o escreve.
    const { task, tipo, projeto: _projeto, ator: _ator, v: _v, em: _em, ...resto } = opcoes
    if (!TIPOS_DO_ORQUESTRADOR.includes(tipo)) {
      throw new ErroRegistro(`evento ${tipo} não pode ser gravado pelo script. Use: ${TIPOS_DO_ORQUESTRADOR.join(', ')}`)
    }
    lerTask(projeto, task)
    acrescentarEvento(pastaTask(projeto, task), { ...resto, tipo, ator: 'orquestrador' })
    return { gravado: true, tipo }
  }
  if (comando === 'listar') {
    const ids = opcoes.task ? [opcoes.task] : listarTasks(projeto).map((t) => t.id)
    return ids.map((id) => {
      try {
        const task = lerTask(projeto, id)
        const pasta = pastaTask(projeto, id)
        return {
          ...task,
          situacao: situacaoNaFila(task),
          fila: filaDe(task),
          faseAtual: deduzirFase(projeto, task),
          decisoes: listarDecisoes(pasta),
          ultimosEventos: lerEventos(pasta, 8)
        }
      } catch (erro) {
        return { id, erro: String(erro.message) }
      }
    })
  }
  if (!comando || comando === 'ajuda' || comando === 'help') return AJUDA
  throw new ErroRegistro(`comando desconhecido: ${posicionais.join(' ')}\n\n${AJUDA}`)
}

try {
  const { posicionais, opcoes } = lerArgumentos(process.argv.slice(2))
  const saida = await executar(posicionais, opcoes)
  process.stdout.write(typeof saida === 'string' ? `${saida}\n` : `${JSON.stringify(saida, null, 2)}\n`)
} catch (erro) {
  if (!(erro instanceof ErroRegistro)) throw erro
  process.stderr.write(`orq: ${erro.message}\n`)
  process.exitCode = 1
}
