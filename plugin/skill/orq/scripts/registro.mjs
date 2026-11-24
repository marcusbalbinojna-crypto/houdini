// Formato e leitura/escrita da pasta de uma task. Fonte única: usado pelo worker do plugin
// e pelo script orq.mjs. Node puro, sem dependências.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'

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
  'agora'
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
 */
/**
 * @typedef {object} Decisao
 * @property {1} v
 * @property {string} id            D-001, D-002...
 * @property {'decisao'|'confirmar-task'} tipo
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

export function lerEventos(pasta, limite = 200) {
  const arquivo = join(pasta, 'eventos.jsonl')
  if (!existsSync(arquivo)) return []
  const eventos = []
  for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
    if (!linha.trim()) continue
    try {
      eventos.push(JSON.parse(linha))
    } catch {
      // linha cortada por uma escrita interrompida: ignora e segue
    }
  }
  return eventos.slice(-limite)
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

/** Todas as tasks do projeto. Uma task com arquivo inválido volta como { id, erro }. */
export function listarTasks(projeto) {
  const raiz = join(pastaOrq(projeto), 'tasks')
  if (!existsSync(raiz)) return []
  const tasks = []
  for (const entrada of readdirSync(raiz, { withFileTypes: true })) {
    if (!entrada.isDirectory()) continue
    try {
      tasks.push(lerTask(projeto, entrada.name))
    } catch (erro) {
      tasks.push({ id: entrada.name, erro: String(erro.message) })
    }
  }
  return tasks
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

/** Pasta, task.json e registro.md de uma task nova. O estado decide se a confirmação vem do Marcus ou já veio no pedido. */
function novaTaskNaPasta(projeto, { titulo, pedido, criterios, sdd, conversa, estado }) {
  const id = reservarPasta(projeto, slug(titulo))
  const pasta = pastaTask(projeto, id)
  mkdirSync(join(pasta, 'decisoes'), { recursive: true })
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
    criadaEm: agora()
  })
  const lista = criterios.length ? criterios.map((c) => `- ${c}`).join('\n') : '- (a definir)'
  const estrategia =
    estado === 'proposta'
      ? '(definida depois que o Marcus confirmar a task)'
      : '(a escolher; a task entrou confirmada: pedido claro do Marcus, sem cartão de confirmação)'
  writeFileSync(
    join(pasta, 'registro.md'),
    `# ${titulo}\n\n## Pedido\n\n${pedido}\n\n## Critérios de aceite\n\n${lista}\n\n` +
      `## Estratégia\n\n${estrategia}\n\n` +
      '## Entregas\n\n(nenhuma ainda)\n\n## Pendências\n\n(nenhuma ainda)\n',
    'utf8'
  )
  return { task, pasta }
}

/**
 * Cria a pasta da task em estado "proposta" e a decisão de confirmação que o Marcus responde.
 * @param {string} projeto
 * @param {{titulo: string, pedido: string, criterios?: string[], sdd?: string | null, conversa?: string | null}} dados
 */
export function proporTask(projeto, { titulo, pedido, criterios = [], sdd = null, conversa = null }) {
  if (!titulo || !pedido) throw new ErroRegistro('task propor exige --titulo e --pedido')
  const { task, pasta } = novaTaskNaPasta(projeto, { titulo, pedido, criterios, sdd, conversa, estado: 'proposta' })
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

/**
 * Pedido claro do Marcus: cria a task já confirmada, sem a decisão `confirmar-task`. Exige ao menos um critério,
 * porque "claro" é justamente conseguir escrever os critérios sem escolher entre leituras do pedido.
 * @param {string} projeto
 * @param {{titulo: string, pedido: string, criterios?: string[], sdd?: string | null, conversa?: string | null}} dados
 */
export function criarTask(projeto, { titulo, pedido, criterios = [], sdd = null, conversa = null }) {
  if (!String(titulo ?? '').trim() || !String(pedido ?? '').trim()) {
    throw new ErroRegistro('task criar exige --titulo e --pedido')
  }
  const limpos = criterios.map((c) => String(c).trim()).filter(Boolean)
  if (limpos.length !== criterios.length) throw new ErroRegistro('task criar recusa --criterio vazio')
  if (!limpos.length) {
    throw new ErroRegistro(
      'task criar exige ao menos um --criterio: sem critérios o pedido não está claro; use task propor'
    )
  }
  const { task, pasta } = novaTaskNaPasta(projeto, { titulo, pedido, criterios: limpos, sdd, conversa, estado: 'confirmada' })
  acrescentarEvento(pasta, {
    tipo: 'task-confirmada',
    ator: 'orquestrador',
    origem: 'pedido-claro',
    titulo,
    resumo: RESUMO_DA_TASK_CRIADA
  })
  return { task }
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

export function confirmarTask(projeto, id) {
  const task = mudarTask(projeto, id, { estado: 'confirmada' })
  acrescentarEvento(pastaTask(projeto, id), { tipo: 'task-confirmada', ator: 'orquestrador' })
  return task
}

export function concluirTask(projeto, id) {
  const task = mudarTask(projeto, id, { estado: 'concluida' })
  acrescentarEvento(pastaTask(projeto, id), { tipo: 'task-concluida', ator: 'orquestrador' })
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
 * Grava o resumo do que está acontecendo agora na task, com a hora, e um evento `agora` no histórico.
 * Recusa texto vazio, com mais de 3 linhas ou mais longo que LIMITE_DO_AGORA: o orquestrador reescreve mais curto.
 */
export function definirAgora(projeto, id, texto) {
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
 * @param {{tipo?: 'decisao'|'confirmar-task', categoria: string, pergunta: string, opcoes?: string[], origem?: string | null}} dados
 */
export function criarDecisao(projeto, id, { tipo = 'decisao', categoria, pergunta, opcoes = [], origem = null }) {
  if (!CATEGORIAS.includes(categoria)) {
    throw new ErroRegistro(`categoria desconhecida: ${categoria}. Use: ${CATEGORIAS.join(', ')}`)
  }
  if (!pergunta) throw new ErroRegistro('decisão exige --pergunta')
  const pasta = pastaTask(projeto, id)
  lerTask(projeto, id)
  mkdirSync(join(pasta, 'decisoes'), { recursive: true })
  const dados = { v: 1, id: '', tipo, categoria, pergunta, opcoes, origem, criadaEm: agora() }
  let decisao = dados
  // Criação exclusiva: se outro processo ficou com o número, tenta o seguinte.
  for (let numero = listarDecisoes(pasta).length + 1; ; numero += 1) {
    decisao = { ...dados, id: `D-${String(numero).padStart(3, '0')}` }
    if (criarJsonNovo(join(pasta, 'decisoes', `${decisao.id}.json`), decisao)) break
  }
  acrescentarEvento(pasta, { tipo: 'decisao-criada', ator: 'orquestrador', id: decisao.id, categoria, pergunta })
  return decisao
}

/** Grava a resposta do Marcus. Uma decisão já respondida não é sobrescrita. */
export function responderDecisao(projeto, id, decisaoId, resposta) {
  if (!/^D-\d{3,}$/.test(decisaoId)) throw new ErroRegistro(`id de decisão inválido: ${decisaoId}`)
  if (!String(resposta || '').trim()) throw new ErroRegistro('resposta vazia')
  const pasta = pastaTask(projeto, id)
  const arquivo = join(pasta, 'decisoes', `${decisaoId}.json`)
  if (!existsSync(arquivo)) throw new ErroRegistro(`decisão não encontrada: ${decisaoId}`)
  const decisao = lerJson(arquivo)
  if (!decisao || typeof decisao.pergunta !== 'string') throw new ErroRegistro(`decisão ilegível: ${decisaoId}`)
  if (decisao.resposta) return { jaRespondida: true, decisao }
  const respondida = { ...decisao, resposta: String(resposta).trim(), respondidaEm: agora() }
  gravarJson(arquivo, respondida)
  // A linha do evento fica curta; a resposta inteira mora no arquivo da decisão.
  acrescentarEvento(pasta, {
    tipo: 'decisao-respondida',
    ator: 'marcus',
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
