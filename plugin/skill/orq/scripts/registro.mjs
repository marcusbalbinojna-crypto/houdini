// Formato e leitura/escrita da pasta de uma task. Fonte única: usado pelo worker do plugin
// e pelo script orq.mjs. Node puro, sem dependências.
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'

export const FASES = ['brainstorm', 'define', 'design', 'build', 'ship']

export const ESTRATEGIAS = {
  direto: 'Direto, sem estratégia',
  'planejar-grande': 'Planejar grande, executar pequeno',
  'time-especialistas': 'Time de especialistas',
  conselheiro: 'Consultar um conselheiro',
  'avaliar-revisar': 'Avaliar e revisar',
  'corrigir-ate-passar': 'Corrigir até passar',
  'explorar-antes': 'Explorar antes de agir',
  'pedido-a-entrega': 'Do pedido à entrega revisada',
  'executar-por-unidade': 'Executar por unidade'
}

export const CATEGORIAS = ['escopo', 'irreversivel', 'tecnica', 'sem-fonte']

/** Situação de uma task na fila da conversa. Derivada por situacaoNaFila, nunca gravada (Decisão 63). */
export const SITUACOES = ['a-confirmar', 'pendente', 'em-andamento', 'concluida', 'cancelada']
export const MODOS = ['fila', 'paralelo']
export const ORIGENS = ['marcus', 'orquestrador']
/** Tamanho máximo do trecho do pedido do Marcus e da resposta de uma task rápida. */
export const LIMITE_DO_TRECHO = 300

export const TIPOS_EVENTO = [
  'task-proposta',
  'task-confirmada',
  'task-concluida',
  'estrategia',
  'fase',
  'worker-iniciado',
  'worker-entrega',
  // Gravado pelo app quando um worker aberto nele para e o orquestrador não estava esperando por ele.
  'worker-terminou',
  // Gravado pelo app no `worker mover`, nas duas tasks: com `para` na de origem e com `de` na de destino.
  'worker-movido',
  'pergunta-respondida',
  'decisao-criada',
  'decisao-respondida',
  'permissao',
  'sessao',
  'nota',
  // Gravado pelo orquestrador depois do merge local pré-autorizado da branch da conversa na branch base (SKILL, passo 6):
  // branch, base, commits e arquivos que entraram. Tipo próprio para o histórico separar integração de nota solta.
  'integracao',
  // Gravado pelo comando `orq agora`: guarda a evolução do resumo do que está acontecendo na task.
  'agora',
  // Fila de tasks da conversa (frente 5). Gravados só pelos comandos próprios do script e pelas ações do app.
  'task-criada',
  'task-iniciada',
  'task-cancelada',
  'fila-movida'
]

/** O que o script orq aceita em `evento`. Decisão respondida e permissão só o plugin grava. */
export const TIPOS_DO_ORQUESTRADOR = ['worker-iniciado', 'worker-entrega', 'pergunta-respondida', 'sessao', 'nota', 'integracao']

/**
 * @typedef {object} Task
 * @property {1} v
 * @property {string} id            slug da pasta
 * @property {string} titulo
 * @property {string} pedido        o que o Marcus pediu, nas palavras dele
 * @property {string[]} criterios
 * @property {'proposta'|'confirmada'|'concluida'|'cancelada'} estado
 * @property {{nome: string, motivo: string} | null} estrategia
 * @property {{feature: string} | null} sdd
 * @property {string | null} fase     quando preenchida, vence a dedução pelos documentos
 * @property {string | null} conversa id da conversa do orquestrador que criou a task
 * @property {string} criadaEm
 * @property {{texto: string, em: string} | null} [agora] resumo curto do que está acontecendo agora, escrito pelo orquestrador
 * @property {Fila} [fila] lugar da task na fila da conversa; ausente numa task anterior à fila (normalizada por filaDe)
 */
/**
 * @typedef {object} Fila
 * @property {number} ordem          menor vem antes; task nova usa Date.now(), task antiga a hora de criação
 * @property {'marcus'|'orquestrador'|null} origem  marcus: pedido dele, sem cartão; orquestrador: com cartão
 * @property {string | null} trecho  as palavras do Marcus que originaram a task (origem marcus)
 * @property {'fila'|'paralelo'|null} modo  nulo enquanto a confirmar
 * @property {string | null} motivo  por que fila ou paralelo, em uma frase
 * @property {string | null} iniciadaEm  quando saiu de pendente; nulo numa task confirmada = pendente
 * @property {boolean} rapida        pergunta ou consulta respondida no mesmo turno: criada já concluída
 * @property {{por: string, em: string, motivo: string} | null} cancelamento
 */
/**
 * @typedef {object} Decisao
 * @property {1} v
 * @property {string} id            D-001, D-002...
 * @property {'decisao'|'confirmar-task'|'confirmar-tarefa'} tipo
 * @property {object} [tarefa]    a Tarefa proposta (só em confirmar-tarefa)
 * @property {string} categoria     uma de CATEGORIAS
 * @property {string} pergunta
 * @property {string[]} opcoes
 * @property {string | null} origem quem perguntou
 * @property {string} criadaEm
 * @property {string} [resposta]    gravada só pelo plugin
 * @property {string} [respondidaEm]
 */

export class ErroRegistro extends Error {}

const agora = () => new Date().toISOString()

export function pastaOrq(projeto) {
  return join(projeto, '.claude', 'orq')
}

export function pastaTask(projeto, id) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) {
    throw new ErroRegistro(`id de task inválido: ${id}`)
  }
  return join(pastaOrq(projeto), 'tasks', id)
}

export function slug(titulo) {
  const base = String(titulo)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
  return base || 'task'
}

export function lerJson(arquivo) {
  return JSON.parse(readFileSync(arquivo, 'utf8'))
}

/** Grava num arquivo temporário e troca de nome: quem lê nunca vê o arquivo pela metade. */
export function gravarJson(arquivo, valor) {
  const temporario = `${arquivo}.${process.pid}.tmp`
  writeFileSync(temporario, `${JSON.stringify(valor, null, 2)}\n`, 'utf8')
  renameSync(temporario, arquivo)
}

/** Cria o arquivo só se ele ainda não existe. Devolve false quando outro processo chegou antes. */
function criarJsonNovo(arquivo, valor) {
  try {
    writeFileSync(arquivo, `${JSON.stringify(valor, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
    return true
  } catch (erro) {
    if (erro.code === 'EEXIST') return false
    throw erro
  }
}

export function validarTask(task) {
  const erros = []
  if (!task || typeof task !== 'object') return ['task.json não é um objeto']
  if (task.v !== 1) erros.push('v deve ser 1')
  for (const campo of ['id', 'titulo', 'pedido', 'estado', 'criadaEm']) {
    if (typeof task[campo] !== 'string' || !task[campo]) erros.push(`${campo} ausente`)
  }
  if (!['proposta', 'confirmada', 'concluida', 'cancelada'].includes(task.estado)) {
    erros.push(`estado desconhecido: ${task.estado}`)
  }
  if (task.fase != null && !FASES.includes(task.fase)) erros.push(`fase desconhecida: ${task.fase}`)
  if (task.estrategia != null && !Object.hasOwn(ESTRATEGIAS, task.estrategia.nome)) {
    erros.push(`estratégia desconhecida: ${task.estrategia.nome}`)
  }
  if (task.fila != null) erros.push(...errosDaFila(task.fila))
  return erros
}

const textoOuNulo = (valor) => valor == null || typeof valor === 'string'

/** O campo `fila` é opcional (task antiga não tem); quando existe, os tipos são conferidos (Decisão 63). */
function errosDaFila(fila) {
  if (typeof fila !== 'object' || Array.isArray(fila)) return ['fila deve ser um objeto']
  const erros = []
  if (typeof fila.ordem !== 'number' || !Number.isFinite(fila.ordem)) erros.push('fila.ordem deve ser um número')
  if (fila.origem != null && !ORIGENS.includes(fila.origem)) erros.push(`fila.origem desconhecida: ${fila.origem}`)
  if (fila.modo != null && !MODOS.includes(fila.modo)) erros.push(`fila.modo desconhecido: ${fila.modo}`)
  if (!textoOuNulo(fila.iniciadaEm)) erros.push('fila.iniciadaEm deve ser texto ou nulo')
  if (!textoOuNulo(fila.trecho)) erros.push('fila.trecho deve ser texto ou nulo')
  if (!textoOuNulo(fila.motivo)) erros.push('fila.motivo deve ser texto ou nulo')
  if (fila.rapida !== undefined && typeof fila.rapida !== 'boolean') erros.push('fila.rapida deve ser verdadeiro ou falso')
  if (fila.cancelamento != null && (typeof fila.cancelamento !== 'object' || Array.isArray(fila.cancelamento))) {
    erros.push('fila.cancelamento deve ser um objeto ou nulo')
  }
  return erros
}

export function acrescentarEvento(pasta, evento) {
  if (!TIPOS_EVENTO.includes(evento.tipo)) {
    throw new ErroRegistro(`tipo de evento desconhecido: ${evento.tipo}`)
  }
  // Uma linha por evento, sempre no fim: o plugin e o orquestrador gravam sem se sobrescrever.
  const linha = `${JSON.stringify({ v: 1, em: agora(), ...evento })}\n`
  appendFileSync(join(pasta, 'eventos.jsonl'), linha, { encoding: 'utf8', flag: 'a' })
}

/** Bytes lidos de cada vez, do fim do `eventos.jsonl` para o começo, até juntar os eventos pedidos. */
export const PEDACO_DOS_EVENTOS = 64 * 1024

/** Uma linha do `eventos.jsonl`: em branco ou cortada por uma escrita interrompida não conta (fica nula). */
function eventoDaLinha(linha) {
  if (!linha.trim()) return null
  try {
    return { evento: JSON.parse(linha) }
  } catch {
    return null
  }
}

/**
 * Os últimos `limite` eventos da task, na ordem em que foram gravados. Com um limite inteiro positivo, só as linhas
 * necessárias passam pelo parse, de trás para frente, e o arquivo maior que um pedaço é lido só pela cauda: o app relê
 * as tasks muitas vezes e o arquivo só cresce. Linha em branco ou cortada é pulada, como antes, e não conta no limite.
 * Sem limite (`Infinity`, zero ou outro valor), lê o arquivo inteiro e devolve como o `slice(-limite)` de sempre.
 * @param {string} pasta
 * @param {number} [limite]
 * @param {number} [pedaco] bytes por leitura (os testes usam pedaços pequenos para cruzar as bordas)
 */
export function lerEventos(pasta, limite = 200, pedaco = PEDACO_DOS_EVENTOS) {
  const arquivo = join(pasta, 'eventos.jsonl')
  const info = statSync(arquivo, { throwIfNoEntry: false })
  if (!info) return []
  const bytesPorLeitura = Math.max(1, Math.floor(pedaco))
  const comLimite = Number.isInteger(limite) && limite > 0
  // Arquivo que cabe num pedaço: uma leitura só (o caminho rápido do Node), com o parse do fim até o limite.
  if (comLimite && info.size > bytesPorLeitura) return cauda(arquivo, limite, bytesPorLeitura)
  const linhas = readFileSync(arquivo, 'utf8').split('\n')
  if (!comLimite) {
    const eventos = []
    for (const linha of linhas) {
      const lido = eventoDaLinha(linha)
      if (lido) eventos.push(lido.evento)
    }
    return eventos.slice(-limite)
  }
  const achados = []
  for (let i = linhas.length - 1; i >= 0 && achados.length < limite; i -= 1) {
    const lido = eventoDaLinha(linhas[i])
    if (lido) achados.push(lido.evento)
  }
  return achados.reverse()
}

/**
 * Lê de trás para frente. O `\n` nunca faz parte de um caractere UTF-8 de vários bytes, então cada linha é decodificada
 * inteira, como no arquivo lido de uma vez. A linha que começa antes do pedaço lido fica guardada até o pedaço de antes.
 */
function cauda(arquivo, limite, pedaco) {
  const achados = []
  const fd = openSync(arquivo, 'r')
  try {
    let fim = fstatSync(fd).size
    let sobra = Buffer.alloc(0)
    while (fim > 0 && achados.length < limite) {
      const inicio = Math.max(0, fim - pedaco)
      const lido = Buffer.alloc(fim - inicio)
      let n = 0
      while (n < lido.length) {
        const r = readSync(fd, lido, n, lido.length - n, inicio + n)
        if (r <= 0) break
        n += r
      }
      const bloco = sobra.length ? Buffer.concat([lido.subarray(0, n), sobra]) : lido.subarray(0, n)
      let ate = bloco.length
      let quebra = ate > 0 ? bloco.lastIndexOf(0x0a, ate - 1) : -1
      while (quebra !== -1 && achados.length < limite) {
        const lidoDaLinha = eventoDaLinha(bloco.subarray(quebra + 1, ate).toString('utf8'))
        if (lidoDaLinha) achados.push(lidoDaLinha.evento)
        ate = quebra
        quebra = ate > 0 ? bloco.lastIndexOf(0x0a, ate - 1) : -1
      }
      sobra = bloco.subarray(0, ate)
      fim = inicio
    }
    // A primeira linha do arquivo não tem `\n` antes dela.
    if (fim === 0 && achados.length < limite) {
      const lidoDaLinha = eventoDaLinha(sobra.toString('utf8'))
      if (lidoDaLinha) achados.push(lidoDaLinha.evento)
    }
  } finally {
    closeSync(fd)
  }
  return achados.reverse()
}

export function lerTask(projeto, id) {
  const pasta = pastaTask(projeto, id)
  const arquivo = join(pasta, 'task.json')
  if (!existsSync(arquivo)) throw new ErroRegistro(`task não encontrada: ${id}`)
  const task = lerJson(arquivo)
  const erros = validarTask(task)
  if (erros.length) throw new ErroRegistro(`task.json inválido (${id}): ${erros.join('; ')}`)
  return task
}

/** Os nomes das pastas de tasks do projeto, na ordem do disco. */
export function pastasDasTasks(projeto) {
  const raiz = join(pastaOrq(projeto), 'tasks')
  if (!existsSync(raiz)) return []
  return readdirSync(raiz, { withFileTypes: true })
    .filter((entrada) => entrada.isDirectory())
    .map((entrada) => entrada.name)
}

/** A task de uma pasta de `pastasDasTasks`. Arquivo inválido (ou pasta sem `task.json`) volta como { id, erro }. */
export function lerTaskDaPasta(projeto, nome) {
  try {
    return lerTask(projeto, nome)
  } catch (erro) {
    return { id: nome, erro: String(erro.message) }
  }
}

/** Todas as tasks do projeto. Uma task com arquivo inválido volta como { id, erro }. */
export function listarTasks(projeto) {
  return pastasDasTasks(projeto).map((nome) => lerTaskDaPasta(projeto, nome))
}

function gravarTask(projeto, task) {
  gravarJson(join(pastaTask(projeto, task.id), 'task.json'), task)
  return task
}

/** Reserva a pasta da task: criar a pasta é a trava, então dois pedidos iguais recebem ids diferentes. */
function reservarPasta(projeto, base) {
  mkdirSync(join(pastaOrq(projeto), 'tasks'), { recursive: true })
  for (let n = 1; ; n += 1) {
    const id = n === 1 ? base : `${base}-${n}`
    try {
      mkdirSync(pastaTask(projeto, id))
      return id
    } catch (erro) {
      if (erro.code !== 'EEXIST') throw erro
    }
  }
}

// ---- fila da conversa (frente 5) ----

const ROTULO_DA_SITUACAO = {
  'a-confirmar': 'a confirmar',
  pendente: 'pendente',
  'em-andamento': 'em andamento',
  concluida: 'concluída',
  cancelada: 'cancelada'
}

/** Texto numa linha só: o trecho do pedido, a resposta da task rápida e os motivos. */
const limparLinha = (valor) => String(valor ?? '').replace(/\s+/g, ' ').trim()

/** A fila da task, completa. Task antiga (sem `fila`) é normalizada aqui e nunca regravada (M13). */
export function filaDe(task) {
  const f = task.fila && typeof task.fila === 'object' ? task.fila : null
  const ordem = typeof f?.ordem === 'number' && Number.isFinite(f.ordem) ? f.ordem : Date.parse(task.criadaEm) || 0
  return {
    ordem,
    origem: f?.origem ?? null,
    trecho: f?.trecho ?? null,
    modo: f?.modo ?? null,
    motivo: f?.motivo ?? null,
    // Sem `iniciadaEm` gravado (task antiga, sem `fila`, ou proposta confirmada pelo script de antes, que só muda o
    // estado), uma task confirmada começou quando foi criada: é o comportamento de antes. Só o código novo grava
    // `iniciadaEm: null`, e só ele faz uma pendente.
    iniciadaEm: f && Object.hasOwn(f, 'iniciadaEm') ? (f.iniciadaEm ?? null) : task.estado === 'confirmada' ? task.criadaEm : null,
    rapida: f?.rapida === true,
    cancelamento: f?.cancelamento ?? null
  }
}

/** Situação da task na fila: uma de SITUACOES. Só `iniciadaEm: null` gravado pelo código novo faz uma pendente. */
export function situacaoNaFila(task) {
  if (task.estado === 'proposta') return 'a-confirmar'
  if (task.estado === 'concluida' || task.estado === 'cancelada') return task.estado
  return filaDe(task).iniciadaEm ? 'em-andamento' : 'pendente'
}

/** Ordem da fila: `fila.ordem`, depois a hora de criação, depois o id. */
export function compararNaFila(a, b) {
  return filaDe(a).ordem - filaDe(b).ordem || String(a.criadaEm).localeCompare(String(b.criadaEm)) || String(a.id).localeCompare(String(b.id))
}

/** Tasks válidas da conversa, na ordem da fila. Task sem conversa não tem fila: lista vazia. */
export function tasksDaConversa(projeto, conversa) {
  if (!conversa) return []
  return listarTasks(projeto)
    .filter((t) => !t.erro && t.conversa === conversa)
    .sort(compararNaFila)
}

/** A primeira pendente da conversa e se ela pode começar já (nenhuma em andamento). Nula sem pendente. */
export function proximaDaFila(projeto, conversa) {
  const lista = tasksDaConversa(projeto, conversa)
  const primeira = lista.find((t) => situacaoNaFila(t) === 'pendente')
  if (!primeira) return null
  return { id: primeira.id, titulo: primeira.titulo, podeComecar: !lista.some((t) => situacaoNaFila(t) === 'em-andamento') }
}

/**
 * Branches de worker da task, como o registro já guarda: a `branch` do `worker-iniciado` (gravada pelo app ao abrir
 * um worker com worktree) e a do `worker-movido` de chegada (o worker veio de outra task com a worktree dele). Sem
 * repetição, na ordem dos eventos. Lê todos os eventos, não só os últimos.
 */
export function branchesDaTask(projeto, id) {
  const branches = []
  for (const e of lerEventos(pastaTask(projeto, id), Infinity)) {
    const chegou = e.tipo === 'worker-iniciado' || (e.tipo === 'worker-movido' && typeof e.de === 'string')
    if (chegou && typeof e.branch === 'string' && e.branch.trim() && !branches.includes(e.branch.trim())) branches.push(e.branch.trim())
  }
  return branches
}

/** Ordem de uma task nova: agora, e sempre depois da última da conversa (M6: task nova entra no fim). */
function ordemNova(projeto, conversa) {
  const ultima = tasksDaConversa(projeto, conversa).reduce((maior, t) => Math.max(maior, filaDe(t).ordem), -Infinity)
  return Math.max(Date.now(), ultima + 1)
}

/** O que está na frente numa conversa: as tasks em andamento e as pendentes, menos `exceto`. */
function naFrente(projeto, conversa, exceto = null) {
  const lista = tasksDaConversa(projeto, conversa).filter((t) => t.id !== exceto)
  return {
    emAndamento: lista.filter((t) => situacaoNaFila(t) === 'em-andamento').map((t) => t.id),
    pendentes: lista.filter((t) => situacaoNaFila(t) === 'pendente').map((t) => t.id)
  }
}

function descreverFrente(conversa, frente) {
  const partes = []
  if (frente.emAndamento.length) partes.push(`${frente.emAndamento.join(', ')} em andamento`)
  if (frente.pendentes.length) partes.push(`${frente.pendentes.join(', ')} ${frente.pendentes.length === 1 ? 'pendente' : 'pendentes'}`)
  return `a conversa ${conversa} tem ${partes.join(' e ')}`
}

/** `--modo` e `--motivo` vão juntos. Devolve nulo quando nenhum dos dois veio. */
function conferirModo(modo, motivo) {
  const limpo = limparLinha(motivo)
  if (modo == null || modo === '') {
    if (limpo) throw new ErroRegistro('--motivo vai junto de --modo fila ou paralelo')
    return null
  }
  if (!MODOS.includes(modo)) throw new ErroRegistro(`--modo aceita ${MODOS.join(' ou ')}`)
  if (!limpo) throw new ErroRegistro('--modo vai junto de --motivo: diga em uma frase por que fila ou paralelo')
  return { modo, motivo: limpo }
}

/** Paralelo começa já; fila começa já só sem nada em andamento nem pendente na frente (Decisão 65). */
const comecaJa = (modo, frente) => modo === 'paralelo' || (!frente.emAndamento.length && !frente.pendentes.length)

function escreverRegistro(pasta, { titulo, pedido, criterios, estrategia }) {
  const lista = criterios.length ? criterios.map((c) => `- ${c}`).join('\n') : '- (a definir)'
  writeFileSync(
    join(pasta, 'registro.md'),
    `# ${titulo}\n\n## Pedido\n\n${pedido}\n\n## Critérios de aceite\n\n${lista}\n\n` +
      `## Estratégia\n\n${estrategia}\n\n` +
      '## Entregas\n\n(nenhuma ainda)\n\n## Pendências\n\n(nenhuma ainda)\n',
    'utf8'
  )
}

/**
 * Pasta e task.json de uma task nova, no fim da fila da conversa. O estado diz se a confirmação vem do Marcus
 * (proposta, com a pasta `decisoes` para o cartão) ou já veio no pedido (criada). `estrategia` é o texto da seção no
 * registro.md; sem ele (task rápida) não há registro.md.
 */
function novaTaskNaPasta(projeto, { titulo, pedido, criterios, sdd, conversa, estado, fila, estrategia = null, criadaEm = agora() }) {
  const ordem = ordemNova(projeto, conversa)
  const id = reservarPasta(projeto, slug(titulo))
  const pasta = pastaTask(projeto, id)
  if (estado === 'proposta') mkdirSync(join(pasta, 'decisoes'), { recursive: true })
  const task = gravarTask(projeto, {
    v: 1,
    id,
    titulo,
    pedido,
    criterios,
    estado,
    estrategia: null,
    sdd: sdd ? { feature: sdd } : null,
    fase: null,
    conversa,
    criadaEm,
    fila: { ordem, ...fila }
  })
  if (estrategia) escreverRegistro(pasta, { titulo, pedido, criterios, estrategia })
  return { task, pasta }
}

/**
 * Cria a pasta da task em estado "proposta" e a decisão de confirmação que o Marcus responde. Vai para o fim da
 * fila da conversa, com `origem: 'orquestrador'`; fila ou paralelo só na confirmação.
 * @param {string} projeto
 * @param {{titulo: string, pedido: string, criterios?: string[], sdd?: string | null, conversa?: string | null}} dados
 */
export function proporTask(projeto, { titulo, pedido, criterios = [], sdd = null, conversa = null }) {
  if (!titulo || !pedido) throw new ErroRegistro('task propor exige --titulo e --pedido')
  const { task, pasta } = novaTaskNaPasta(projeto, {
    titulo,
    pedido,
    criterios,
    sdd,
    conversa,
    estado: 'proposta',
    // Sem a chave `iniciadaEm`: se um script de antes da fila confirmar esta proposta (ele só troca o estado e mantém
    // o resto), ela fica em andamento, como sempre ficou. A confirmação pelo script novo grava o início ou o null.
    fila: { origem: 'orquestrador', trecho: null, modo: null, motivo: null, rapida: false, cancelamento: null },
    estrategia: '(definida depois que o Marcus confirmar a task)'
  })
  acrescentarEvento(pasta, { tipo: 'task-proposta', ator: 'orquestrador', titulo })
  const decisao = criarDecisao(projeto, task.id, {
    tipo: 'confirmar-task',
    categoria: 'escopo',
    pergunta: `Confirma a task "${titulo}"? Pedido entendido: ${pedido}`,
    opcoes: ['Confirmar']
  })
  return { task, decisao }
}

/** Texto do evento de uma task que entrou confirmada: o painel mostra como "task confirmada · <isto>". */
export const RESUMO_DA_TASK_CRIADA = 'Entrou confirmada pelo orquestrador: pedido claro do Marcus, sem cartão de confirmação'

/** Motivo da task criada no formato de antes da fila, sem `--modo`, numa conversa com outra task na frente. */
export const MOTIVO_SEM_MODO = 'criada sem modo'

/** O pedido numa linha, cortado no tamanho do trecho: o trecho de uma task criada sem `--trecho`. */
function trechoDoPedido(pedido) {
  const linha = limparLinha(pedido)
  return linha.length > LIMITE_DO_TRECHO ? `${linha.slice(0, LIMITE_DO_TRECHO - 1)}…` : linha
}

/**
 * Pedido claro do Marcus: a task nasce confirmada, sem cartão nem decisão (M1, M2, Decisão 67), e entra no fim da
 * fila da conversa. Exige ao menos um critério, porque "claro" é justamente conseguir escrever os critérios sem
 * escolher entre leituras do pedido; só a task rápida (Decisão 70) dispensa: pergunta ou consulta respondida no
 * mesmo turno, gravada já concluída, sem `registro.md`.
 *
 * Aceita duas formas de chamada, com o mesmo task.json (estado `confirmada` e o campo `fila`, origem `marcus`):
 * - **A da fila** (traz `trecho`, `modo`, `motivo`, `rapida` ou `resposta`): exige a conversa. Com outra task em
 *   andamento ou pendente na conversa, exige `modo` e `motivo` (Decisão 65); fila com algo na frente fica pendente.
 *   Grava `task-criada` e, quando começa já, `task-iniciada`.
 * - **A de antes da fila** (só título, pedido, critérios, sdd e conversa, como a skill instalada antes da fila
 *   chama): nunca é recusada por falta de `modo`. Sem nada na frente, começa como a da fila; com outra task na
 *   frente, começa já em paralelo com o motivo "criada sem modo", como o `task confirmar` sem modo. Grava o evento
 *   de antes, `task-confirmada` com `origem: 'pedido-claro'`, e só ele. Conversa opcional, como era.
 *
 * Sem `trecho`, o trecho sai do pedido.
 * @param {string} projeto
 * @param {{titulo: string, pedido: string, criterios?: string[], sdd?: string | null, conversa?: string | null,
 *   trecho?: string | null, modo?: string | null, motivo?: string | null, rapida?: boolean, resposta?: string | null}} dados
 */
export function criarTask(
  projeto,
  { titulo, pedido, criterios = [], sdd = null, conversa = null, trecho = null, modo = null, motivo = null, rapida = false, resposta = null }
) {
  if (!String(titulo ?? '').trim() || !String(pedido ?? '').trim()) {
    throw new ErroRegistro('task criar exige --titulo e --pedido')
  }
  const daFila = trecho != null || modo != null || motivo != null || Boolean(rapida) || resposta != null
  if (daFila && (typeof conversa !== 'string' || !/^C-[a-z0-9]{4,12}$/.test(conversa))) {
    throw new ErroRegistro('task criar exige --conversa C-xxxxxx: a task nasce de um pedido do Marcus numa conversa')
  }
  const citado = trecho == null ? trechoDoPedido(pedido) : limparLinha(trecho)
  if (!citado || citado.length > LIMITE_DO_TRECHO) {
    throw new ErroRegistro(
      `task criar exige --trecho com as palavras do Marcus que pediram a task, de 1 a ${LIMITE_DO_TRECHO} caracteres (sem --trecho, vale o --pedido)`
    )
  }
  const limpos = criterios.map((c) => String(c).trim()).filter(Boolean)
  if (limpos.length !== criterios.length) throw new ErroRegistro('task criar recusa --criterio vazio')
  if (!limpos.length && !rapida) {
    throw new ErroRegistro('task criar exige ao menos um --criterio: sem critérios o pedido não está claro; use task propor')
  }
  let escolha = conferirModo(modo, motivo)
  let respostaLimpa = null
  if (rapida) {
    if (escolha) throw new ErroRegistro('task rápida não entra na fila: tire --modo e --motivo')
    respostaLimpa = limparLinha(resposta)
    if (!respostaLimpa || respostaLimpa.length > LIMITE_DO_TRECHO) {
      throw new ErroRegistro(`task rápida exige --resposta: a resposta em uma linha, até ${LIMITE_DO_TRECHO} caracteres`)
    }
  } else if (limparLinha(resposta)) {
    throw new ErroRegistro('--resposta vai só com --rapida')
  }
  const frente = naFrente(projeto, conversa)
  if (!rapida && !escolha) {
    const ocupada = frente.emAndamento.length > 0 || frente.pendentes.length > 0
    if (!ocupada) escolha = { modo: 'fila', motivo: 'nada na frente na conversa' }
    else if (daFila) throw new ErroRegistro(`${descreverFrente(conversa, frente)}; diga --modo fila ou paralelo e --motivo`)
    else escolha = { modo: 'paralelo', motivo: MOTIVO_SEM_MODO }
  }
  const comeca = rapida || comecaJa(escolha.modo, frente)
  const criadaEm = agora()
  const { task, pasta } = novaTaskNaPasta(projeto, {
    titulo,
    pedido,
    criterios: limpos,
    sdd,
    conversa,
    estado: rapida ? 'concluida' : 'confirmada',
    criadaEm,
    fila: {
      origem: 'marcus',
      trecho: citado,
      modo: escolha?.modo ?? null,
      motivo: escolha?.motivo ?? null,
      iniciadaEm: comeca ? criadaEm : null,
      rapida: Boolean(rapida),
      cancelamento: null
    },
    estrategia: rapida
      ? null
      : comeca
        ? '(a escolher; a task entrou confirmada: pedido claro do Marcus, sem cartão de confirmação)'
        : '(escolhida quando a task começar; ela entrou confirmada: pedido claro do Marcus, sem cartão de confirmação)'
  })
  if (!daFila) {
    acrescentarEvento(pasta, {
      tipo: 'task-confirmada',
      ator: 'orquestrador',
      origem: 'pedido-claro',
      titulo,
      resumo: RESUMO_DA_TASK_CRIADA,
      modo: escolha.modo,
      motivo: escolha.motivo
    })
    return { task, situacao: situacaoNaFila(task) }
  }
  acrescentarEvento(pasta, {
    tipo: 'task-criada',
    ator: 'orquestrador',
    titulo,
    trecho: citado,
    ...(escolha ? { modo: escolha.modo, motivo: escolha.motivo } : {}),
    ...(rapida ? { rapida: 'sim' } : {})
  })
  if (rapida) acrescentarEvento(pasta, { tipo: 'task-concluida', ator: 'orquestrador', resumo: respostaLimpa })
  else if (comeca) acrescentarEvento(pasta, { tipo: 'task-iniciada', ator: 'orquestrador' })
  return { task, situacao: situacaoNaFila(task) }
}

function mudarTask(projeto, id, mudanca) {
  return gravarTask(projeto, { ...lerTask(projeto, id), ...mudanca })
}

/**
 * O Marcus pediu ajuste no entendimento.
 * - Task ainda proposta: corrige e pede a confirmação de novo.
 * - Task que entrou confirmada pelo `task criar` (nunca teve cartão de confirmação): corrige sem novo cartão, porque
 *   a correção veio do próprio Marcus, e registra uma nota com o entendimento novo.
 * Task confirmada pelo cartão, ou já concluída, não é ajustada: mudança de escopo sobe como decisão.
 * @param {string} projeto
 * @param {string} id
 * @param {{titulo?: string, pedido?: string, criterios?: string[]}} ajuste
 */
export function ajustarTask(projeto, id, { titulo, pedido, criterios }) {
  const atual = lerTask(projeto, id)
  const pasta = pastaTask(projeto, id)
  const confirmacoes = listarDecisoes(pasta).filter((d) => d.tipo === 'confirmar-task')
  const criadaConfirmada = atual.estado === 'confirmada' && confirmacoes.length === 0
  if (atual.estado !== 'proposta' && !criadaConfirmada) {
    throw new ErroRegistro('só uma task ainda não confirmada, ou criada já confirmada pelo task criar, pode ser ajustada')
  }
  if (confirmacoes.some((d) => !d.resposta)) {
    throw new ErroRegistro('já existe uma confirmação esperando a resposta do Marcus')
  }
  const task = gravarTask(projeto, {
    ...atual,
    titulo: titulo || atual.titulo,
    pedido: pedido || atual.pedido,
    criterios: criterios?.length ? criterios : atual.criterios
  })
  if (criadaConfirmada) {
    acrescentarEvento(pasta, {
      tipo: 'nota',
      ator: 'orquestrador',
      resumo: `Entendimento corrigido pelo Marcus: ${task.pedido}`
    })
    return { task, decisao: null }
  }
  const decisao = criarDecisao(projeto, id, {
    tipo: 'confirmar-task',
    categoria: 'escopo',
    pergunta: `Entendimento ajustado da task "${task.titulo}". Confirma? ${task.pedido}`,
    opcoes: ['Confirmar']
  })
  return { task, decisao }
}

/**
 * Confirma a task proposta. Com `modo` e `motivo`, segue a regra da Decisão 65 (fila pode ficar pendente). Sem
 * modo (o texto antigo da skill), começa já, com `modo: 'paralelo'` e o motivo "confirmada sem modo" (AT-F19), e
 * grava os mesmos eventos de antes da fila: a confirmação é o início, sem `task-iniciada` à parte.
 * Uma task já confirmada volta como está; cancelada ou concluída é recusada.
 * @param {string} projeto
 * @param {string} id
 * @param {{modo?: string | null, motivo?: string | null}} [escolha]
 */
export function confirmarTask(projeto, id, { modo = null, motivo = null } = {}) {
  const atual = lerTask(projeto, id)
  if (atual.estado === 'cancelada') throw new ErroRegistro(`a task ${id} foi cancelada; não há o que confirmar`)
  if (atual.estado === 'concluida') throw new ErroRegistro(`a task ${id} já está concluída`)
  if (atual.estado === 'confirmada') return atual
  const pedida = conferirModo(modo, motivo)
  const escolha = pedida ?? { modo: 'paralelo', motivo: 'confirmada sem modo' }
  const comeca = !pedida || comecaJa(escolha.modo, naFrente(projeto, atual.conversa, id))
  const em = agora()
  const task = gravarTask(projeto, {
    ...atual,
    estado: 'confirmada',
    fila: { ...filaDe(atual), modo: escolha.modo, motivo: escolha.motivo, iniciadaEm: comeca ? em : null }
  })
  const pasta = pastaTask(projeto, id)
  acrescentarEvento(pasta, { tipo: 'task-confirmada', ator: 'orquestrador', modo: escolha.modo, motivo: escolha.motivo })
  if (pedida && comeca) acrescentarEvento(pasta, { tipo: 'task-iniciada', ator: 'orquestrador' })
  return task
}

/**
 * Começa uma pendente. Recusa a que não é pendente e a que não é a primeira da fila sem `motivo` (M6, Decisão 65):
 * o orquestrador nunca segue uma ordem velha, mesmo sem saber de um clique do Marcus no painel (Q2).
 * @param {string} projeto
 * @param {string} id
 * @param {{motivo?: string, ator?: string}} [opcoes]
 */
export function iniciarTask(projeto, id, { motivo = '', ator = 'orquestrador' } = {}) {
  const task = lerTask(projeto, id)
  const situacao = situacaoNaFila(task)
  if (situacao !== 'pendente') throw new ErroRegistro(`a task ${id} está ${ROTULO_DA_SITUACAO[situacao]}; só uma pendente começa`)
  const limpo = limparLinha(motivo)
  const primeira = tasksDaConversa(projeto, task.conversa).find((t) => situacaoNaFila(t) === 'pendente')
  if (primeira && primeira.id !== id && !limpo) {
    throw new ErroRegistro(`a primeira da fila da conversa ${task.conversa} é ${primeira.id}; para começar ${id} antes, diga --motivo`)
  }
  const nova = mudarTask(projeto, id, { fila: { ...filaDe(task), iniciadaEm: agora() } })
  acrescentarEvento(pastaTask(projeto, id), { tipo: 'task-iniciada', ator, ...(limpo ? { motivo: limpo, resumo: limpo } : {}) })
  return nova
}

/**
 * Cancela uma task que ainda não terminou. Quem cancela uma em andamento encerra os workers dela antes (o script
 * confere pelo app); o painel só cancela pendente e a confirmar (Decisão 68).
 * @param {string} projeto
 * @param {string} id
 * @param {{ator?: string, motivo?: string}} [opcoes]
 */
export function cancelarTask(projeto, id, { ator = 'orquestrador', motivo = '' } = {}) {
  const task = lerTask(projeto, id)
  const situacao = situacaoNaFila(task)
  if (situacao === 'concluida' || situacao === 'cancelada') {
    throw new ErroRegistro(`a task ${id} já está ${ROTULO_DA_SITUACAO[situacao]}; não há o que cancelar`)
  }
  const limpo = limparLinha(motivo)
  if (!limpo) throw new ErroRegistro('cancelar exige --motivo')
  const nova = mudarTask(projeto, id, {
    estado: 'cancelada',
    fila: { ...filaDe(task), cancelamento: { por: ator, em: agora(), motivo: limpo } }
  })
  acrescentarEvento(pastaTask(projeto, id), { tipo: 'task-cancelada', ator, motivo: limpo, resumo: limpo, situacao })
  return nova
}

/** Resposta gravada no cartão de confirmação de uma task a confirmar que o orquestrador cancelou pelo script. */
export const RESPOSTA_DO_CANCELAMENTO_DO_ORQUESTRADOR = 'Cancelada pelo orquestrador'

/**
 * Fecha o cartão `confirmar-task` ainda aberto de uma task cancelada pelo orquestrador, como o painel faz quando o
 * Marcus cancela (Decisão 68), para o cartão não ficar esperando uma resposta que já não pede nada. A resposta sai
 * com `ator: 'orquestrador'` e já marcada como avisada: quem seria avisado é o próprio orquestrador, que cancelou.
 * Só vale para task cancelada; devolve as decisões fechadas.
 * @param {string} projeto
 * @param {string} id
 */
export function fecharConfirmacaoDaCancelada(projeto, id) {
  if (lerTask(projeto, id).estado !== 'cancelada') throw new ErroRegistro(`a task ${id} não está cancelada`)
  const abertas = listarDecisoes(pastaTask(projeto, id)).filter((d) => !d.erro && d.tipo === 'confirmar-task' && !d.resposta)
  return abertas.map(
    (d) => responderDecisao(projeto, id, d.id, RESPOSTA_DO_CANCELAMENTO_DO_ORQUESTRADOR, { ator: 'orquestrador', avisada: true }).decisao
  )
}

/**
 * A pendente imediatamente antes (subir) ou depois (descer) desta na fila, ou nula. Lida do registro na hora.
 * @param {string} projeto
 * @param {string} id
 * @param {'subir'|'descer'} direcao
 * @returns {string | null}
 */
export function vizinhaNaFila(projeto, id, direcao) {
  if (direcao !== 'subir' && direcao !== 'descer') throw new ErroRegistro('direção: subir ou descer')
  const task = lerTask(projeto, id)
  const situacao = situacaoNaFila(task)
  if (situacao !== 'pendente') throw new ErroRegistro(`a task ${id} está ${ROTULO_DA_SITUACAO[situacao]}; só uma pendente muda de lugar na fila`)
  const pendentes = tasksDaConversa(projeto, task.conversa).filter((t) => situacaoNaFila(t) === 'pendente')
  const posicao = pendentes.findIndex((t) => t.id === id)
  return pendentes[direcao === 'subir' ? posicao - 1 : posicao + 1]?.id ?? null
}

/** Espaço entre duas ordens vizinhas na ponta da fila. */
const PASSO_DA_ORDEM = 1000

/** Ordem entre a referência e a vizinha do lado pedido; nula quando o vão entre as duas se esgotou. */
function ordemAoLado(lista, posicao, lado) {
  const referencia = filaDe(lista[posicao]).ordem
  const vizinha = lista[lado === 'antes' ? posicao - 1 : posicao + 1]
  if (!vizinha) return lado === 'antes' ? referencia - PASSO_DA_ORDEM : referencia + PASSO_DA_ORDEM
  const outra = filaDe(vizinha).ordem
  const meio = (referencia + outra) / 2
  return meio === referencia || meio === outra ? null : meio
}

/** Vão esgotado (Decisão 64): espaça as pendentes da conversa de 1000 em 1000, a partir da ordem da primeira. */
function renumerarPendentes(projeto, conversa) {
  const pendentes = tasksDaConversa(projeto, conversa).filter((t) => situacaoNaFila(t) === 'pendente')
  const base = pendentes.length ? filaDe(pendentes[0]).ordem : 0
  pendentes.forEach((t, i) => {
    const ordem = base + i * PASSO_DA_ORDEM
    if (filaDe(t).ordem !== ordem) mudarTask(projeto, t.id, { fila: { ...filaDe(t), ordem } })
  })
}

/**
 * Leva a pendente `id` para logo antes (`{ antesDe }`) ou logo depois (`{ depoisDe }`) de outra pendente da mesma
 * conversa. Grava um arquivo só, a task movida, com a ordem entre as vizinhas (Decisão 64), e o evento `fila-movida`.
 * @param {string} projeto
 * @param {string} id
 * @param {{antesDe?: string | null, depoisDe?: string | null}} alvo
 * @param {{ator?: string, motivo?: string}} [opcoes]
 */
export function moverNaFila(projeto, id, alvo, { ator = 'orquestrador', motivo = '' } = {}) {
  const task = lerTask(projeto, id)
  const situacao = situacaoNaFila(task)
  if (situacao !== 'pendente') throw new ErroRegistro(`a task ${id} está ${ROTULO_DA_SITUACAO[situacao]}; só uma pendente muda de lugar na fila`)
  const antesDe = alvo?.antesDe || null
  const depoisDe = alvo?.depoisDe || null
  if (Boolean(antesDe) === Boolean(depoisDe)) throw new ErroRegistro('diga --antes-de ou --depois-de (um dos dois)')
  const referencia = antesDe || depoisDe
  if (referencia === id) throw new ErroRegistro('a task não muda de lugar em relação a ela mesma')
  const limpo = limparLinha(motivo)
  if (!limpo) throw new ErroRegistro('mover na fila exige --motivo')
  const lado = antesDe ? 'antes' : 'depois'
  const lugar = () => {
    const outras = tasksDaConversa(projeto, task.conversa).filter((t) => t.id !== id)
    const posicao = outras.findIndex((t) => t.id === referencia)
    if (posicao < 0 || situacaoNaFila(outras[posicao]) !== 'pendente') {
      throw new ErroRegistro(`a task ${referencia} não é uma pendente da conversa ${task.conversa}`)
    }
    return ordemAoLado(outras, posicao, lado)
  }
  let ordem = lugar()
  if (ordem === null) {
    renumerarPendentes(projeto, task.conversa)
    ordem = lugar()
    if (ordem === null) throw new ErroRegistro('não achei lugar na fila para a task; tente de novo')
  }
  const nova = mudarTask(projeto, id, { fila: { ...filaDe(lerTask(projeto, id)), ordem } })
  acrescentarEvento(pastaTask(projeto, id), {
    tipo: 'fila-movida',
    ator,
    motivo: limpo,
    resumo: `${lado === 'antes' ? 'antes de' : 'depois de'} ${referencia}: ${limpo}`,
    ...(antesDe ? { antesDe } : { depoisDe }),
    ordem: String(ordem)
  })
  return nova
}

/**
 * Recusa de concluir, ou null: pendente (inicie ou cancele), a confirmar (confirme ou cancele) e cancelada (Decisão 66).
 * Já concluída também recusa, como o cancelar faz: concluir de novo gravaria outro `task-concluida` (que alarga a
 * janela de consumo da task) e outra linha em `## Consumo` (A4 da revisão final).
 */
export function recusaDeConcluir(projeto, id) {
  const situacao = situacaoNaFila(lerTask(projeto, id))
  if (situacao === 'pendente') return `a task ${id} está pendente na fila; inicie-a ou cancele-a`
  if (situacao === 'a-confirmar') return `a task ${id} ainda está a confirmar; confirme ou cancele antes`
  if (situacao === 'cancelada') return `a task ${id} foi cancelada; não há o que concluir`
  if (situacao === 'concluida') return `a task ${id} já está concluída; não há o que concluir de novo`
  return null
}

const doisDigitos = (n) => String(n).padStart(2, '0')

/** "26/11/2026 12:04", na hora local. */
function dataEHora(iso) {
  const d = new Date(iso)
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`
}

/** Linha do painel com a marca "parcial (<motivo>)" quando o tracker não leu tudo (U2). */
export function textoDoConsumo(consumo) {
  return consumo.parcial ? `${consumo.linha} · parcial (${consumo.motivoParcial || 'o tracker não leu tudo'})` : consumo.linha
}

/** Teto da estimativa de tempo humano: acima disso é quase certo engano de unidade (minutos no lugar de horas). */
export const TETO_DO_TEMPO_HUMANO = 1000
export const LIMITE_DO_MOTIVO_HUMANO = 300

/**
 * Estimativa de tempo humano dos flags `--tempo-humano <horas>` e `--tempo-humano-motivo "<uma linha>"` do `task
 * concluir`: quanto uma pessoa desenvolvedora experiente no projeto levaria sem IA. Sem nenhum dos dois, nulo (a task
 * conclui como antes). Horas: número maior que zero, com ponto ou vírgula decimal, até TETO_DO_TEMPO_HUMANO. O motivo
 * vem junto, em uma linha de até LIMITE_DO_MOTIVO_HUMANO caracteres.
 */
export function lerTempoHumano(horas, motivo) {
  if (horas === undefined && motivo === undefined) return null
  if (horas === undefined) throw new ErroRegistro('--tempo-humano-motivo exige --tempo-humano <horas>')
  const bruto = String(horas).trim()
  const valor = /^\d+(?:[.,]\d+)?$/.test(bruto) ? Number(bruto.replace(',', '.')) : Number.NaN
  if (!(valor > 0)) throw new ErroRegistro(`--tempo-humano "${horas}" não vale: passe as horas como número maior que zero (ex.: 1.5)`)
  if (valor > TETO_DO_TEMPO_HUMANO) {
    throw new ErroRegistro(`--tempo-humano ${bruto} passa de ${TETO_DO_TEMPO_HUMANO} h; a estimativa é em horas, não em minutos`)
  }
  if (motivo === undefined) throw new ErroRegistro('--tempo-humano exige --tempo-humano-motivo "<uma linha com o porquê da estimativa>"')
  const limpo = String(motivo).trim()
  if (!limpo) throw new ErroRegistro('--tempo-humano-motivo está vazio; diga em uma linha o porquê da estimativa')
  if (/[\r\n]/.test(limpo)) throw new ErroRegistro('--tempo-humano-motivo tem mais de uma linha; resuma em uma')
  if (limpo.length > LIMITE_DO_MOTIVO_HUMANO) {
    throw new ErroRegistro(`--tempo-humano-motivo tem ${limpo.length} caracteres; o limite é ${LIMITE_DO_MOTIVO_HUMANO}`)
  }
  return { horas: valor, motivo: limpo }
}

/** "1,5 h", "12 h", "0,25 h": até duas casas, vírgula decimal. */
export function textoDasHoras(horas) {
  return `${String(Math.round(horas * 100) / 100).replace('.', ',')} h`
}

/** Linha da estimativa no registro.md: "Tempo humano estimado: ~1,5 h (motivo)". */
export const linhaDoTempoHumano = (t) => `Tempo humano estimado: ~${textoDasHoras(t.horas)} (${t.motivo})`

/**
 * Acrescenta as linhas na seção `## Consumo` do registro.md: no fim da seção, se ela existe; senão, a seção nova no
 * fim do arquivo. Sem registro.md (task rápida), nada.
 */
function anotarNoConsumo(pasta, linhas) {
  const arquivo = join(pasta, 'registro.md')
  if (!existsSync(arquivo) || !linhas.length) return
  const bloco = linhas.map((l) => `- ${l}`).join('\n')
  const texto = readFileSync(arquivo, 'utf8').replace(/\r\n/g, '\n')
  const secao = /^## Consumo[ \t]*$/m.exec(texto)
  let novo
  if (!secao) {
    novo = `${texto.replace(/\n*$/, '')}\n\n## Consumo\n\n${bloco}\n`
  } else {
    const depois = secao.index + secao[0].length
    const proxima = /^## /m.exec(texto.slice(depois))
    const fim = proxima ? depois + proxima.index : texto.length
    const corpo = texto.slice(depois, fim).replace(/\s+$/, '')
    novo = `${texto.slice(0, depois)}${corpo ? `${corpo}\n` : '\n\n'}${bloco}\n${proxima ? `\n${texto.slice(fim)}` : ''}`
  }
  writeFileSync(arquivo, novo, 'utf8')
}

/**
 * Conclui a task. Recusa pendente, a confirmar, cancelada (Decisão 66) e já concluída (A4). Com `consumo` (o `ConsumoNaConclusao` lido
 * do app, U2), o evento `task-concluida` leva `resumo` e `consumo` (sem `linha`) e o registro.md ganha a linha em
 * `## Consumo`. Com `tempoHumano` (de `lerTempoHumano`), o evento leva `tempoHumano: { horas, motivo }` e o registro.md
 * a linha "Tempo humano estimado" na mesma seção. Sem os dois, o evento é o de sempre. Se só o registro.md falhar, a
 * task fica concluída e volta `aviso`.
 * @param {{ horas: number, motivo: string } | null} [tempoHumano]
 */
export function concluirTask(projeto, id, consumo = null, tempoHumano = null) {
  const recusa = recusaDeConcluir(projeto, id)
  if (recusa) throw new ErroRegistro(recusa)
  const task = mudarTask(projeto, id, { estado: 'concluida' })
  const pasta = pastaTask(projeto, id)
  if (!consumo && !tempoHumano) {
    acrescentarEvento(pasta, { tipo: 'task-concluida', ator: 'orquestrador' })
    return task
  }
  const resumo = [
    ...(consumo ? [`consumo na conclusão: ${textoDoConsumo(consumo)}`] : []),
    ...(tempoHumano ? [`tempo humano estimado: ~${textoDasHoras(tempoHumano.horas)}`] : [])
  ].join('; ')
  const evento = { tipo: 'task-concluida', ator: 'orquestrador', resumo }
  if (consumo) {
    const { custo, semPreco, tokens, parcial, motivoParcial } = consumo
    evento.consumo = { custo, semPreco, tokens, parcial, motivoParcial: motivoParcial ?? null, lidoEm: consumo.lidoEm }
  }
  if (tempoHumano) evento.tempoHumano = { horas: tempoHumano.horas, motivo: tempoHumano.motivo }
  acrescentarEvento(pasta, evento)
  const linhas = [
    ...(consumo ? [`${dataEHora(consumo.lidoEm)}, na conclusão: ${textoDoConsumo(consumo)}`] : []),
    ...(tempoHumano ? [linhaDoTempoHumano(tempoHumano)] : [])
  ]
  try {
    anotarNoConsumo(pasta, linhas)
  } catch (erro) {
    const oque = consumo && tempoHumano ? 'consumo e tempo humano gravados' : consumo ? 'consumo gravado' : 'tempo humano gravado'
    return { ...task, aviso: `${oque} no evento, mas não no registro.md: ${erro.message}` }
  }
  return task
}

export function definirEstrategia(projeto, id, nome, motivo, ator = 'orquestrador') {
  if (!Object.hasOwn(ESTRATEGIAS, nome)) {
    throw new ErroRegistro(`estratégia desconhecida: ${nome}. Use: ${Object.keys(ESTRATEGIAS).join(', ')}`)
  }
  const atual = lerTask(projeto, id)
  if (atual.estado === 'proposta') {
    throw new ErroRegistro('a task ainda não foi confirmada pelo Marcus; a estratégia vem depois')
  }
  const task = gravarTask(projeto, { ...atual, estrategia: { nome, motivo: motivo || '' } })
  acrescentarEvento(pastaTask(projeto, id), { tipo: 'estrategia', ator, nome, motivo: motivo || '' })
  return task
}

export function definirFase(projeto, id, fase) {
  if (!FASES.includes(fase)) throw new ErroRegistro(`fase desconhecida: ${fase}. Use: ${FASES.join(', ')}`)
  const task = mudarTask(projeto, id, { fase })
  acrescentarEvento(pastaTask(projeto, id), { tipo: 'fase', ator: 'orquestrador', fase })
  return task
}

/** Tamanho máximo do resumo do agora: cabe no cartão do Quadro sem virar relatório. */
export const LIMITE_DO_AGORA = 300
const LINHAS_DO_AGORA = 3

/**
 * O resumo do agora limpo (linhas sem espaço nas pontas, sem linha vazia).
 * Recusa texto vazio, com mais de 3 linhas ou mais longo que LIMITE_DO_AGORA: o orquestrador reescreve mais curto.
 */
export function textoDoAgora(texto) {
  const linhas = String(texto ?? '')
    .split(/\r\n?|\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const limpo = linhas.join('\n')
  if (!limpo) throw new ErroRegistro('o resumo do agora está vazio')
  if (linhas.length > LINHAS_DO_AGORA) {
    throw new ErroRegistro(`o resumo do agora tem ${linhas.length} linhas; use de 1 a ${LINHAS_DO_AGORA}`)
  }
  if (limpo.length > LIMITE_DO_AGORA) {
    throw new ErroRegistro(`o resumo do agora tem ${limpo.length} caracteres; o limite é ${LIMITE_DO_AGORA}`)
  }
  return limpo
}

/** Grava o resumo do que está acontecendo agora na task, com a hora, e um evento `agora` no histórico. */
export function definirAgora(projeto, id, texto) {
  const limpo = textoDoAgora(texto)
  const em = agora()
  const task = mudarTask(projeto, id, { agora: { texto: limpo, em } })
  acrescentarEvento(pastaTask(projeto, id), { tipo: 'agora', ator: 'orquestrador', em, resumo: limpo })
  return task
}

/** A fase fixada vence; senão, a fase mais avançada que tem documento SDD. */
export function deduzirFase(projeto, task) {
  if (task.fase) return task.fase
  const feature = task.sdd?.feature
  if (!feature) return null
  const sdd = join(projeto, '.claude', 'sdd')
  if (existsSync(join(sdd, 'archive', feature))) return 'ship'
  if (existsSync(join(sdd, 'reports', `BUILD_REPORT_${feature}.md`))) return 'build'
  if (existsSync(join(sdd, 'features', `DESIGN_${feature}.md`))) return 'design'
  if (existsSync(join(sdd, 'features', `DEFINE_${feature}.md`))) return 'define'
  if (existsSync(join(sdd, 'features', `BRAINSTORM_${feature}.md`))) return 'brainstorm'
  return null
}

export function listarDecisoes(pasta) {
  const raiz = join(pasta, 'decisoes')
  if (!existsSync(raiz)) return []
  const decisoes = []
  for (const nome of readdirSync(raiz).sort()) {
    if (!/^D-\d{3,}\.json$/.test(nome)) continue
    const id = nome.replace(/\.json$/, '')
    try {
      const decisao = lerJson(join(raiz, nome))
      if (!decisao || typeof decisao !== 'object' || typeof decisao.pergunta !== 'string') {
        decisoes.push({ id, erro: 'arquivo de decisão inválido' })
      } else {
        decisoes.push({ ...decisao, id })
      }
    } catch (erro) {
      decisoes.push({ id, erro: String(erro.message) })
    }
  }
  return decisoes
}

/**
 * @param {string} projeto
 * @param {string} id
 * @param {{tipo?: 'decisao'|'confirmar-task'|'confirmar-tarefa', categoria: string, pergunta: string, opcoes?: string[], origem?: string | null, tarefa?: object}} dados
 *   `tarefa`: a Tarefa proposta, só no tipo `confirmar-tarefa`, que só o app grava (T14, `orq.mjs tarefa propor`)
 */
export function criarDecisao(projeto, id, { tipo = 'decisao', categoria, pergunta, opcoes = [], origem = null, tarefa = undefined }) {
  if (!CATEGORIAS.includes(categoria)) {
    throw new ErroRegistro(`categoria desconhecida: ${categoria}. Use: ${CATEGORIAS.join(', ')}`)
  }
  if (!pergunta) throw new ErroRegistro('decisão exige --pergunta')
  const pasta = pastaTask(projeto, id)
  lerTask(projeto, id)
  mkdirSync(join(pasta, 'decisoes'), { recursive: true })
  if (tipo === 'confirmar-tarefa' && (!tarefa || typeof tarefa !== 'object')) throw new ErroRegistro('a confirmação de Tarefa exige a Tarefa proposta')
  const dados = { v: 1, id: '', tipo, categoria, pergunta, opcoes, origem, criadaEm: agora(), ...(tipo === 'confirmar-tarefa' ? { tarefa } : {}) }
  let decisao = dados
  // Criação exclusiva: se outro processo ficou com o número, tenta o seguinte.
  for (let numero = listarDecisoes(pasta).length + 1; ; numero += 1) {
    decisao = { ...dados, id: `D-${String(numero).padStart(3, '0')}` }
    if (criarJsonNovo(join(pasta, 'decisoes', `${decisao.id}.json`), decisao)) break
  }
  acrescentarEvento(pasta, { tipo: 'decisao-criada', ator: 'orquestrador', id: decisao.id, categoria, pergunta })
  return decisao
}

/**
 * Grava a resposta do Marcus. Uma decisão já respondida não é sobrescrita. `ator` e `avisada` servem só ao
 * cancelamento pelo orquestrador (fecharConfirmacaoDaCancelada): a resposta não é do Marcus e não há quem avisar.
 */
export function responderDecisao(projeto, id, decisaoId, resposta, { ator = 'marcus', avisada = false } = {}) {
  if (!/^D-\d{3,}$/.test(decisaoId)) throw new ErroRegistro(`id de decisão inválido: ${decisaoId}`)
  if (!String(resposta || '').trim()) throw new ErroRegistro('resposta vazia')
  const pasta = pastaTask(projeto, id)
  const arquivo = join(pasta, 'decisoes', `${decisaoId}.json`)
  if (!existsSync(arquivo)) throw new ErroRegistro(`decisão não encontrada: ${decisaoId}`)
  const decisao = lerJson(arquivo)
  if (!decisao || typeof decisao.pergunta !== 'string') throw new ErroRegistro(`decisão ilegível: ${decisaoId}`)
  if (decisao.resposta) return { jaRespondida: true, decisao }
  const em = agora()
  const respondida = { ...decisao, resposta: String(resposta).trim(), respondidaEm: em, ...(avisada ? { avisadaEm: em } : {}) }
  gravarJson(arquivo, respondida)
  // A linha do evento fica curta; a resposta inteira mora no arquivo da decisão.
  acrescentarEvento(pasta, {
    tipo: 'decisao-respondida',
    ator,
    id: decisaoId,
    resposta: respondida.resposta.slice(0, 200)
  })
  return { jaRespondida: false, decisao: respondida }
}

/** Marca que o orquestrador foi avisado da resposta. Sem essa marca, o plugin tenta avisar de novo. */
export function marcarAviso(projeto, id, decisaoId) {
  if (!/^D-\d{3,}$/.test(decisaoId)) throw new ErroRegistro(`id de decisão inválido: ${decisaoId}`)
  const arquivo = join(pastaTask(projeto, id), 'decisoes', `${decisaoId}.json`)
  const decisao = lerJson(arquivo)
  if (!decisao?.resposta || decisao.avisadaEm) return decisao
  const marcada = { ...decisao, avisadaEm: agora() }
  gravarJson(arquivo, marcada)
  return marcada
}

/**
 * Avisos fixos ao orquestrador guardados na pasta da task (`avisos/A-001.json`) até serem entregues: o app grava,
 * digita a linha no terminal do orquestrador parado e só então marca `avisadoEm`, como faz com as decisões. Sobrevivem
 * a reiniciar o app e ao orquestrador fora do terminal.
 * - worker-parou: um worker aberto pelo app parou sem o orquestrador esperar por ele;
 * - worker-interrompido: o worker estava aberto quando o app saiu (retomado parado, ou não retomado);
 * - estrategia: o Marcus trocou a estratégia da task no app.
 */
export const TIPOS_DE_AVISO = ['worker-parou', 'worker-interrompido', 'estrategia']

/**
 * @typedef {object} AvisoGuardado
 * @property {1} v
 * @property {string} id            A-001, A-002...
 * @property {string} tipo          um de TIPOS_DE_AVISO
 * @property {string} chave         o assunto: um aviso ainda não entregue com a mesma chave não ganha outro arquivo
 * @property {string} texto         a linha que o app digita no terminal do orquestrador
 * @property {string} criadoEm
 * @property {string | null} avisadoEm
 */

const LIMITE_DO_AVISO = 2_000

export function listarAvisos(pasta) {
  const raiz = join(pasta, 'avisos')
  if (!existsSync(raiz)) return []
  const avisos = []
  for (const nome of readdirSync(raiz).sort()) {
    if (!/^A-\d{3,}\.json$/.test(nome)) continue
    const id = nome.replace(/\.json$/, '')
    try {
      const aviso = lerJson(join(raiz, nome))
      if (!aviso || typeof aviso !== 'object' || typeof aviso.texto !== 'string') avisos.push({ id, erro: 'arquivo de aviso inválido' })
      else avisos.push({ ...aviso, id })
    } catch (erro) {
      avisos.push({ id, erro: String(erro.message) })
    }
  }
  return avisos
}

/**
 * Guarda um aviso ao orquestrador. Já havendo um não entregue com a mesma chave, não cria outro: troca o texto dele
 * (a troca de estratégia repetida vale a última) e devolve o mesmo id. A task precisa existir.
 * @param {string} projeto
 * @param {string} id
 * @param {{tipo: string, chave: string, texto: string}} dados
 */
export function criarAviso(projeto, id, { tipo, chave, texto }) {
  if (!TIPOS_DE_AVISO.includes(tipo)) throw new ErroRegistro(`tipo de aviso desconhecido: ${tipo}`)
  const linha = String(texto ?? '').trim()
  // A linha vai digitada no terminal: uma linha só, sem teclas de controle, e sem virar comando do Claude Code.
  // eslint-disable-next-line no-control-regex
  if (!linha || linha.length > LIMITE_DO_AVISO || /[\x00-\x1f\x7f]/.test(linha) || /^[!/#]/.test(linha)) {
    throw new ErroRegistro('aviso precisa de um texto de uma linha só')
  }
  if (!String(chave ?? '').trim()) throw new ErroRegistro('aviso precisa de uma chave')
  const pasta = pastaTask(projeto, id)
  if (!existsSync(join(pasta, 'task.json'))) throw new ErroRegistro(`task não encontrada: ${id}`)
  mkdirSync(join(pasta, 'avisos'), { recursive: true })
  const existentes = listarAvisos(pasta)
  const pendente = existentes.find((a) => !a.erro && !a.avisadoEm && a.chave === chave)
  if (pendente) {
    const atualizado = { ...pendente, texto: linha }
    if (pendente.texto !== linha) gravarJson(join(pasta, 'avisos', `${pendente.id}.json`), atualizado)
    return atualizado
  }
  const dados = { v: 1, id: '', tipo, chave, texto: linha, criadoEm: agora(), avisadoEm: null }
  let aviso = dados
  // Criação exclusiva, como as decisões: outro processo que pegou o número faz este tentar o seguinte.
  for (let numero = existentes.length + 1; ; numero += 1) {
    aviso = { ...dados, id: `A-${String(numero).padStart(3, '0')}` }
    if (criarJsonNovo(join(pasta, 'avisos', `${aviso.id}.json`), aviso)) break
  }
  return aviso
}

/** O aviso como está no disco, ou nulo quando o arquivo não existe. */
export function lerAviso(projeto, id, avisoId) {
  if (!/^A-\d{3,}$/.test(avisoId)) throw new ErroRegistro(`id de aviso inválido: ${avisoId}`)
  const arquivo = join(pastaTask(projeto, id), 'avisos', `${avisoId}.json`)
  return existsSync(arquivo) ? lerJson(arquivo) : null
}

/** Marca o aviso como entregue. Já marcado, fica como está. */
export function marcarAvisoEntregue(projeto, id, avisoId) {
  const aviso = lerAviso(projeto, id, avisoId)
  if (!aviso) throw new ErroRegistro(`aviso não encontrado: ${avisoId}`)
  if (aviso.avisadoEm) return aviso
  const marcado = { ...aviso, avisadoEm: agora() }
  gravarJson(join(pastaTask(projeto, id), 'avisos', `${avisoId}.json`), marcado)
  return marcado
}

/** O arquivo que a aba Quadro abre. Guarda só a identidade do projeto. */
export function garantirQuadro(projeto, { projectId, nome }) {
  const pasta = pastaOrq(projeto)
  mkdirSync(pasta, { recursive: true })
  const arquivo = join(pasta, 'quadro.orqboard')
  if (!existsSync(arquivo)) gravarJson(arquivo, { v: 1, projectId, nome })
  return arquivo
}

export function registrarConversa(projeto, conversa, dados) {
  if (!/^C-[a-z0-9]{4,12}$/.test(conversa)) throw new ErroRegistro(`id de conversa inválido: ${conversa}`)
  const pasta = join(pastaOrq(projeto), 'conversas')
  mkdirSync(pasta, { recursive: true })
  const arquivo = join(pasta, `${conversa}.json`)
  const anterior = existsSync(arquivo) ? lerJson(arquivo) : { v: 1, id: conversa, iniciadaEm: agora() }
  gravarJson(arquivo, { ...anterior, ...dados })
  return arquivo
}

/** Todas as conversas abertas pelo plugin neste projeto, com o pedido que abriu cada uma. */
export function listarConversas(projeto) {
  const pasta = join(pastaOrq(projeto), 'conversas')
  if (!existsSync(pasta)) return []
  const conversas = []
  for (const nome of readdirSync(pasta).sort()) {
    if (!/^C-[a-z0-9]{4,12}\.json$/.test(nome)) continue
    try {
      const dados = lerJson(join(pasta, nome))
      if (!dados || typeof dados !== 'object') continue
      const texto = join(pasta, nome.replace(/\.json$/, '.md'))
      const pedido = existsSync(texto) ? readFileSync(texto, 'utf8').replace(/^#[^\n]*\n+/, '').trim() : ''
      conversas.push({ ...dados, id: nome.replace(/\.json$/, ''), pedido })
    } catch {
      // arquivo de conversa ilegível: fica fora da lista
    }
  }
  return conversas
}

export function lerConversa(projeto, conversa) {
  if (!conversa || !/^C-[a-z0-9]{4,12}$/.test(conversa)) return null
  const arquivo = join(pastaOrq(projeto), 'conversas', `${conversa}.json`)
  return existsSync(arquivo) ? lerJson(arquivo) : null
}

/** Soma de todos os tokens de um consumo gravado (entrada, saída, cache e raciocínio). */
function totalDeTokens(tokens) {
  return Object.values(tokens ?? {}).reduce((soma, n) => soma + (Number.isFinite(n) ? n : 0), 0)
}

function agruparConsumo(itens, chave) {
  const grupos = {}
  for (const item of itens) {
    const g = (grupos[item[chave]] ??= { tasks: 0, custoTotal: 0, tokensTotal: 0 })
    g.tasks += 1
    g.custoTotal += item.custo
    g.tokensTotal += item.tokens
  }
  for (const g of Object.values(grupos)) {
    g.custoMedio = Math.round((g.custoTotal / g.tasks) * 10000) / 10000
    g.tokensMedios = Math.round(g.tokensTotal / g.tasks)
    g.custoTotal = Math.round(g.custoTotal * 10000) / 10000
  }
  return grupos
}

/**
 * Consumo das tasks concluídas por estratégia e por modo de gasto da conversa. Só entram na média os consumos completos e
 * com preço; os parciais, os sem preço e as tasks concluídas sem consumo gravado ficam listados à parte. O modo é o atual
 * da conversa (campo `gasto`), não o da época da task: se o Marcus trocou o modo no meio, a task conta no modo novo.
 */
export function consumoPorEstrategia(projeto) {
  const completos = []
  const parciais = []
  const semConsumo = []
  for (const task of listarTasks(projeto)) {
    if (task.erro || task.estado !== 'concluida' || task.fila?.rapida) continue
    const evento = lerEventos(pastaTask(projeto, task.id), Infinity).findLast((e) => e.tipo === 'task-concluida')
    const consumo = evento?.consumo
    const estrategia = task.estrategia?.nome ?? 'sem estratégia'
    const modo = lerConversa(projeto, task.conversa)?.gasto ?? 'sem modo'
    if (!consumo) {
      semConsumo.push({ task: task.id, estrategia, modo })
      continue
    }
    const item = { task: task.id, estrategia, modo, custo: consumo.custo ?? 0, tokens: totalDeTokens(consumo.tokens) }
    if (consumo.parcial || consumo.semPreco) parciais.push({ ...item, motivo: consumo.parcial ? consumo.motivoParcial || 'parcial' : 'sem preço' })
    else completos.push(item)
  }
  return {
    tasksNaMedia: completos.length,
    porEstrategia: agruparConsumo(completos, 'estrategia'),
    porModo: agruparConsumo(completos, 'modo'),
    foraDaMedia: { parciais, semConsumo }
  }
}

// ---- worktrees: varredura das worktrees de conversa e de worker já integradas (SKILL, passo 6) ----

/** git numa pasta. Devolve a saída ou, em erro, nulo e a primeira linha do erro. Nunca lança. */
function gitNa(pasta, args) {
  try {
    const saida = execFileSync('git', ['-C', pasta, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
    return { ok: true, saida, erro: null }
  } catch (erro) {
    return { ok: false, saida: null, erro: String(erro.stderr || erro.message).trim().split('\n')[0].replace(/\r$/, '') }
  }
}

/** Caminho comparável: absoluto, real quando existe, sem barra no fim e, no Windows, sem diferença de caixa. */
function chaveDoCaminho(caminho) {
  let absoluto = resolve(caminho)
  try {
    absoluto = realpathSync.native(absoluto)
  } catch {
    // Pasta que não existe mais: fica o caminho como veio.
  }
  absoluto = absoluto.replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? absoluto.toLowerCase() : absoluto
}

const dentroDe = (caminho, pasta) => {
  const c = chaveDoCaminho(caminho)
  const p = chaveDoCaminho(pasta)
  return c === p || c.startsWith(p + sep)
}

/** Entradas de `git worktree list --porcelain`: caminho, branch (nula se destacada), travada e sem pasta. */
function worktreesRegistradas(projeto) {
  const r = gitNa(projeto, ['worktree', 'list', '--porcelain'])
  if (!r.ok) throw new ErroRegistro(`a pasta ${projeto} não é um repositório git (${r.erro})`)
  const entradas = []
  for (const linha of r.saida.split('\n').map((l) => l.replace(/\r$/, ''))) {
    if (linha.startsWith('worktree ')) entradas.push({ caminho: resolve(linha.slice('worktree '.length)), branch: null, travada: false })
    const atual = entradas.at(-1)
    if (!atual) continue
    if (linha.startsWith('branch refs/heads/')) atual.branch = linha.slice('branch refs/heads/'.length)
    else if (linha === 'locked' || linha.startsWith('locked ')) atual.travada = true
  }
  return entradas
}

/**
 * Links (junções, no Windows) na raiz da pasta e nas subpastas de primeiro nível, mais os `node_modules` delas. O
 * `git worktree remove` seguiria qualquer um e apagaria o conteúdo do alvo.
 */
function linksNaRaizENoPrimeiroNivel(pasta) {
  const candidatos = [join(pasta, 'node_modules')]
  let itens = []
  try {
    itens = readdirSync(pasta, { withFileTypes: true })
  } catch {
    return []
  }
  for (const item of itens) {
    const caminho = join(pasta, item.name)
    if (item.name === 'node_modules' || item.name === '.git') continue
    if (item.isSymbolicLink()) candidatos.push(caminho)
    else if (item.isDirectory()) {
      candidatos.push(join(caminho, 'node_modules'))
      try {
        for (const sub of readdirSync(caminho, { withFileTypes: true })) if (sub.isSymbolicLink()) candidatos.push(join(caminho, sub.name))
      } catch {
        // Pasta sem leitura: o git worktree remove recusa depois, se for o caso.
      }
    }
  }
  return [...new Set(candidatos)].filter((c) => {
    try {
      return lstatSync(c).isSymbolicLink()
    } catch {
      return false
    }
  })
}

/**
 * Desfaz as junções `node_modules` na raiz da worktree e nas subpastas de primeiro nível (`app/node_modules`), a mesma
 * regra do app (`desfazerJuncoesNodeModules`): o `git worktree remove` as seguiria e apagaria o `node_modules` do
 * repositório principal. Só tira o link: no Windows, `cmd /c rmdir` sem `/s`; fora dele, `unlink`. Nunca recursivo.
 * Devolve os links desfeitos.
 */
export function desfazerJuncoesNodeModules(pasta) {
  const desfeitas = []
  for (const link of linksNaRaizENoPrimeiroNivel(pasta).filter((c) => basename(c) === 'node_modules')) {
    if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/c', 'rmdir', link], { stdio: 'ignore', windowsHide: true })
    else unlinkSync(link)
    let sobrou = true
    try {
      lstatSync(link)
    } catch {
      sobrou = false
    }
    if (sobrou) throw new ErroRegistro(`a junção ${link} não saiu`)
    desfeitas.push(link)
  }
  return desfeitas
}

/** Situações em que a task ainda pode mexer na worktree. A confirmar entra por cautela. */
const ATIVAS = ['em-andamento', 'pendente', 'a-confirmar']

/** Tasks ativas numa frase: "task x em andamento; task y pendente". */
const frasesDasAtivas = (tasks) => tasks.map((t) => `task ${t.id} ${situacaoNaFila(t).replace('-', ' ')}`).join('; ')

/** Primeira branch da lista que existe no repositório. */
function primeiraQueExiste(projeto, nomes) {
  return nomes.find((n) => typeof n === 'string' && n && !n.startsWith('-') && gitNa(projeto, ['rev-parse', '--verify', '--quiet', `refs/heads/${n}`]).ok) ?? null
}

/**
 * Dono e base de uma worktree do app, pelo registro do repositório. Conversa (`orq/conversa/C-xxx`): a base é a
 * `branchBase` da conversa. Worker (`orq/<task>/<nome>`): a base é a branch da conversa da task, onde o worker é
 * integrado (o app cria a worktree dele a partir dela); sem ela no repositório, a `branchBase`. Sem registro, `main`.
 */
function donoEBase(projeto, branch) {
  const daConversa = /^orq\/conversa\/(C-[a-z0-9]{4,12})$/.exec(branch)
  if (daConversa) {
    const id = daConversa[1]
    const conversa = lerConversa(projeto, id)
    const ativas = tasksDaConversa(projeto, id).filter((t) => ATIVAS.includes(situacaoNaFila(t)))
    return { tipo: 'conversa', dono: id, base: conversa?.branchBase || 'main', ativas }
  }
  const doWorker = /^orq\/([^/]+)\/([^/]+)$/.exec(branch)
  if (!doWorker || doWorker[1] === 'conversa') return null
  const id = doWorker[1]
  let task = null
  try {
    task = lerTask(projeto, id)
  } catch {
    // Task fora do registro deste repositório: base main, sem dona ativa.
  }
  const conversa = task?.conversa ? lerConversa(projeto, task.conversa) : null
  const base = primeiraQueExiste(projeto, [conversa?.branch, conversa?.branchBase]) ?? (conversa?.branchBase || 'main')
  return { tipo: 'worker', dono: id, base, ativas: task && ATIVAS.includes(situacaoNaFila(task)) ? [task] : [] }
}

/** Arquivos sem commit numa worktree (rastreados ou novos), ou o erro do git. */
function semCommit(pasta) {
  const status = gitNa(pasta, ['status', '--porcelain', '--untracked-files=all'])
  return status.ok ? { n: status.saida.split('\n').filter((l) => l.trim()).length, erro: null } : { n: 0, erro: status.erro }
}

/** Motivos para uma worktree registrada do app ficar. Lista vazia: pode sair. */
function motivosParaFicar(projeto, entrada, info, aqui) {
  const motivos = []
  if (entrada.travada) motivos.push('worktree travada (git worktree lock)')
  if (aqui && dentroDe(aqui, entrada.caminho)) motivos.push('é a worktree de onde o comando está rodando')
  if (!gitNa(projeto, ['rev-parse', '--verify', '--quiet', `${info.base}^{commit}`]).ok) motivos.push(`a base ${info.base} não existe no repositório`)
  else if (!gitNa(projeto, ['merge-base', '--is-ancestor', `refs/heads/${entrada.branch}`, info.base]).ok) {
    const fora = Number(gitNa(projeto, ['rev-list', '--count', `refs/heads/${entrada.branch}`, '--not', info.base, '--']).saida?.trim() || 0)
    motivos.push(fora === 1 ? `1 commit fora da base ${info.base}` : `${fora} commits fora da base ${info.base}`)
  }
  const pendente = semCommit(entrada.caminho)
  if (pendente.erro) motivos.push(`git status falhou: ${pendente.erro}`)
  else if (pendente.n) motivos.push(pendente.n === 1 ? '1 arquivo sem commit' : `${pendente.n} arquivos sem commit`)
  if (info.ativas.length) motivos.push(`${info.tipo === 'conversa' ? 'conversa com ' : ''}${frasesDasAtivas(info.ativas)}`)
  const outrosLinks = linksNaRaizENoPrimeiroNivel(entrada.caminho).filter((c) => basename(c) !== 'node_modules')
  if (outrosLinks.length) motivos.push(`link que o git seguiria ao remover: ${outrosLinks.join(', ')} (conferir à mão)`)
  return motivos
}

function analisarRegistrada(repositorio, entrada, nome, aqui) {
  const item = { nome, caminho: entrada.caminho, branch: entrada.branch }
  if (!entrada.branch || !entrada.branch.startsWith('orq/')) return { ...item, tipo: 'outra', acao: 'fica', motivo: 'não é do app' }
  const info = donoEBase(repositorio, entrada.branch)
  if (!info) return { ...item, tipo: 'outra', acao: 'fica', motivo: 'não é do app (branch orq/ fora do padrão)' }
  const motivos = motivosParaFicar(repositorio, entrada, info, aqui)
  return {
    ...item,
    tipo: info.tipo,
    dono: info.dono,
    base: info.base,
    acao: motivos.length ? 'fica' : 'remover',
    motivo: motivos.length ? motivos.join('; ') : `integrada em ${info.base}, nada sem commit, sem task ativa`
  }
}

/**
 * Cada item de `.claude/worktrees` do repositório, com `acao` (`remover` ou `fica`) e o motivo. Worktree registrada do
 * app sai quando a branch está contida na base, não há nada sem commit, a conversa ou a task dona não tem task ativa
 * e não é a pasta de onde o comando roda (`aqui`). Worktree de outra origem (branch que não é `orq/...`) sempre fica.
 * Pasta solta (não registrada) vazia sai; com conteúdo, fica para conferir à mão. Worktrees registradas fora de
 * `.claude/worktrees` não entram. Só lê: não muda nada.
 */
export function analisarWorktrees(projeto, { aqui = process.cwd() } = {}) {
  const registradas = worktreesRegistradas(resolve(projeto))
  // A primeira entrada é o repositório principal, também quando --projeto aponta uma worktree dele.
  const repositorio = registradas[0]?.caminho ?? resolve(projeto)
  const pasta = join(repositorio, '.claude', 'worktrees')
  const chaveDaPasta = chaveDoCaminho(pasta)
  const daPasta = new Map()
  for (const entrada of registradas.slice(1)) {
    if (chaveDoCaminho(dirname(entrada.caminho)) === chaveDaPasta) daPasta.set(chaveDoCaminho(entrada.caminho), entrada)
  }

  const itens = []
  const vistas = new Set()
  for (const item of existsSync(pasta) ? readdirSync(pasta, { withFileTypes: true }) : []) {
    const caminho = join(pasta, item.name)
    const chave = chaveDoCaminho(caminho)
    const entrada = daPasta.get(chave)
    if (entrada) {
      vistas.add(chave)
      itens.push(analisarRegistrada(repositorio, { ...entrada, caminho }, item.name, aqui))
    } else if (item.isSymbolicLink()) itens.push({ nome: item.name, caminho, tipo: 'link-solto', acao: 'fica', motivo: 'link solto (conferir à mão)' })
    else if (!item.isDirectory()) itens.push({ nome: item.name, caminho, tipo: 'arquivo-solto', acao: 'fica', motivo: 'arquivo solto (conferir à mão)' })
    else {
      const n = readdirSync(caminho).length
      // Quem for apagar à mão precisa desfazer antes os links, ou apaga o conteúdo do alvo.
      const links = n ? linksNaRaizENoPrimeiroNivel(caminho) : []
      const comLinks = links.length ? `; tem link, desfazer antes de apagar: ${links.join(', ')}` : ''
      itens.push(
        n
          ? { nome: item.name, caminho, tipo: 'pasta-solta', acao: 'fica', motivo: `pasta solta com ${n} ${n === 1 ? 'item' : 'itens'} (conferir à mão)${comLinks}` }
          : { nome: item.name, caminho, tipo: 'pasta-solta', acao: 'remover', motivo: 'pasta solta vazia' }
      )
    }
  }
  // Registro cuja pasta já não existe: o git worktree prune do fim o limpa, e a branch fica.
  for (const [chave, entrada] of daPasta) {
    if (vistas.has(chave)) continue
    itens.push({ nome: basename(entrada.caminho), caminho: entrada.caminho, branch: entrada.branch, tipo: 'registro-sem-pasta', acao: 'remover', motivo: 'registro sem pasta: sai no git worktree prune' })
  }
  itens.sort((a, b) => a.nome.localeCompare(b.nome))
  return {
    repositorio,
    pasta,
    remover: itens.filter((i) => i.acao === 'remover').length,
    fica: itens.filter((i) => i.acao === 'fica').length,
    itens
  }
}

/**
 * A mesma análise de `analisarWorktrees` e a remoção só dos itens `remover`: desfaz as junções `node_modules`, roda
 * `git worktree remove` sem `--force` (recusa do git vira `fica` com o erro) e apaga a pasta solta vazia com `rmdir`
 * não recursivo. Nunca apaga branch. No fim, `git worktree prune`.
 */
export function removerWorktrees(projeto, { aqui = process.cwd() } = {}) {
  const analise = analisarWorktrees(projeto, { aqui })
  const saiu = []
  const ficou = []
  for (const item of analise.itens) {
    if (item.acao !== 'remover') {
      ficou.push(item)
      continue
    }
    try {
      if (item.tipo === 'pasta-solta') {
        rmdirSync(item.caminho)
        saiu.push({ ...item, feito: 'pasta vazia apagada' })
        continue
      }
      if (item.tipo === 'registro-sem-pasta') {
        saiu.push({ ...item, feito: 'registro limpo pelo git worktree prune, branch mantida' })
        continue
      }
      // Confere de novo logo antes: nada sem commit pode ter aparecido desde a análise.
      const pendente = semCommit(item.caminho)
      if (pendente.erro || pendente.n) {
        ficou.push({ ...item, acao: 'fica', motivo: pendente.erro ? `git status falhou: ${pendente.erro}` : 'apareceu arquivo sem commit antes da remoção' })
        continue
      }
      const juncoes = desfazerJuncoesNodeModules(item.caminho)
      const desfeitas = juncoes.length ? { juncoesDesfeitas: juncoes } : {}
      const r = gitNa(analise.repositorio, ['worktree', 'remove', item.caminho])
      if (!r.ok) {
        ficou.push({ ...item, acao: 'fica', motivo: `o git recusou a remoção: ${r.erro}`, ...desfeitas })
        continue
      }
      // No Windows, pasta em uso por um processo fica vazia: o git já tirou os arquivos e o registro.
      const feito = existsSync(item.caminho) ? 'worktree removida, branch mantida; a pasta vazia ficou (em uso)' : 'worktree removida, branch mantida'
      saiu.push({ ...item, feito, ...desfeitas })
    } catch (erro) {
      ficou.push({ ...item, acao: 'fica', motivo: `falhou ao remover: ${String(erro.message).split('\n')[0]}` })
    }
  }
  const prune = gitNa(analise.repositorio, ['worktree', 'prune'])
  return {
    repositorio: analise.repositorio,
    pasta: analise.pasta,
    saiu,
    ficou,
    ...(prune.ok ? {} : { aviso: `git worktree prune falhou: ${prune.erro}` })
  }
}
