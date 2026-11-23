// Cartão de uma task: estratégia, sessão do orquestrador, decisões esperando resposta e últimos eventos.
import type { DecisaoCartao, EstadoQuadro, TaskCartao } from '../src/protocol.ts'
import { ESTADOS, botao, el, haQuanto } from './estilo.ts'

export type Acoes = {
  responder(task: string, id: string, resposta: string): Promise<void>
  reenviarAviso(task: string, id: string): Promise<void>
  trocarEstrategia(task: string, nome: string): Promise<void>
  retomar(task: string): Promise<void>
  irPara(terminalId: string): void
  abrirRegistro(task: string): void
  /** Texto que o Marcus está digitando, guardado entre redesenhos. */
  rascunhos: Map<string, string>
  /** Resultado da última ação em cada task, para mostrar no cartão. */
  mensagens: Map<string, string>
}

const FASES_SDD: Record<string, string> = {
  brainstorm: 'brainstorm',
  define: 'define',
  design: 'design',
  build: 'build',
  ship: 'ship'
}

const CATEGORIAS: Record<string, string> = {
  escopo: 'mudança de escopo',
  irreversivel: 'ação difícil de desfazer',
  tecnica: 'escolha técnica',
  'sem-fonte': 'sem resposta nos documentos'
}

function desenharDecisao(task: TaskCartao, decisao: DecisaoCartao, acoes: Acoes): HTMLElement {
  const caixa = el('div', 'decisao')
  const confirmacao = decisao.tipo === 'confirmar-task'
  const cabecalho = el('div', 'linha')
  cabecalho.append(
    el('strong', '', confirmacao ? 'Confirmar a task' : `Decisão ${decisao.id}`),
    el('span', 'apagado', confirmacao ? '' : CATEGORIAS[decisao.categoria] ?? decisao.categoria)
  )
  caixa.append(cabecalho, el('div', '', decisao.pergunta))

  const chave = `${task.id}/${decisao.id}`
  const campo = el('textarea')
  campo.id = `resposta-${task.id}-${decisao.id}`
  campo.placeholder = confirmacao ? 'Se o entendimento estiver errado, escreva o ajuste' : 'Sua resposta'
  campo.setAttribute('aria-label', `Resposta para ${decisao.id}`)
  campo.value = acoes.rascunhos.get(chave) ?? ''
  campo.addEventListener('input', () => acoes.rascunhos.set(chave, campo.value))

  const enviar = async (resposta: string, origem: HTMLButtonElement) => {
    if (!resposta.trim()) return
    origem.disabled = true
    await acoes.responder(task.id, decisao.id, resposta)
  }

  const opcoes = el('div', 'opcoes')
  for (const opcao of decisao.opcoes) {
    opcoes.append(botao(opcao, confirmacao ? 'principal' : '', (b) => void enviar(opcao, b)))
  }
  opcoes.append(botao(confirmacao ? 'Enviar ajuste' : 'Responder', confirmacao ? '' : 'principal', (b) => void enviar(campo.value, b)))
  caixa.append(campo, opcoes)
  return caixa
}

function desenharSessao(task: TaskCartao, acoes: Acoes): HTMLElement {
  const linha = el('div', 'linha')
  if (task.sessao) {
    const sessao = task.sessao
    linha.append(
      el('span', 'apagado', `orquestrador ${ESTADOS[sessao.estado] ?? sessao.estado}`),
      botao('Ir para a conversa', 'discreto', () => acoes.irPara(sessao.terminalId))
    )
  } else if (task.conversa) {
    linha.append(
      el('span', 'apagado', 'conversa fechada'),
      botao('Retomar', 'discreto', (b) => {
        b.disabled = true
        void acoes.retomar(task.id)
      })
    )
  } else {
    linha.append(el('span', 'apagado', 'sem conversa ligada ao plugin'))
  }
  return linha
}

/** Os workers abertos agora nesta task: quem é, o que recebeu e o que está fazendo. */
function desenharWorkers(task: TaskCartao, agora: number, acoes: Acoes): HTMLElement {
  const caixa = el('div', 'workers')
  caixa.append(el('strong', '', `Workers (${task.workers.length})`))
  for (const worker of task.workers) {
    const linha = el('div', `worker ${worker.estado}`)
    const nome = (worker.tarefaOrca || worker.titulo || 'worker').replace(/\[orq:[^\]]*\]\s*/, '')
    const quem = el('div', 'quem', `${worker.agente} · ${nome}`)
    quem.title = nome
    const fazendo = worker.ultima
      ? `${worker.ultima.ferramenta}${worker.ultima.alvo ? `: ${worker.ultima.alvo}` : ''}`
      : (ESTADOS[worker.estado] ?? worker.estado)
    linha.append(el('span', 'ponto'), quem, el('div', 'oque', `${fazendo} · ${haQuanto(agora - worker.desde)}`))
    if (worker.estado === 'blocked' || worker.estado === 'waiting') {
      const ir = botao('Ir para o terminal', 'discreto', () => acoes.irPara(worker.terminalId))
      ir.style.gridColumn = '2'
      ir.style.justifySelf = 'start'
      linha.append(ir)
    }
    caixa.append(linha)
  }
  return caixa
}

function desenharEstrategia(task: TaskCartao, estado: EstadoQuadro, acoes: Acoes): HTMLElement {
  const linha = el('div', 'linha')
  if (task.estado === 'proposta') {
    linha.append(el('span', 'apagado', 'estratégia: depois da confirmação'))
    return linha
  }
  const seletor = el('select')
  seletor.id = `estrategia-${task.id}`
  seletor.setAttribute('aria-label', 'Estratégia da task')
  if (!task.estrategia) seletor.append(new Option('estratégia ainda não escolhida', '', true, true))
  for (const { nome, rotulo } of estado.estrategias) {
    seletor.append(new Option(rotulo, nome, false, task.estrategia?.nome === nome))
  }
  seletor.title = task.estrategia?.motivo ?? ''
  seletor.addEventListener('change', () => {
    if (!seletor.value) return
    seletor.disabled = true
    void acoes.trocarEstrategia(task.id, seletor.value)
  })
  linha.append(seletor)
  return linha
}

export function desenharCartao(task: TaskCartao, estado: EstadoQuadro, acoes: Acoes): HTMLElement {
  const avisoPendente = task.respondidas.some((d) => !d.avisadaEm)
  const cartao = el('article', task.pendentes.length || avisoPendente ? 'cartao precisa' : 'cartao')
  cartao.append(el('div', 'titulo', task.titulo))
  if (task.fase) {
    const etiqueta = el('span', 'etiqueta', `SDD: ${FASES_SDD[task.fase] ?? task.fase}`)
    etiqueta.title = 'Fase do SDD desta task, pelos documentos que existem ou pelo que o orquestrador informou'
    cartao.append(etiqueta)
  }
  if (task.erro) {
    cartao.append(el('div', 'erro', task.erro))
    return cartao
  }
  cartao.append(desenharEstrategia(task, estado, acoes))
  if (task.estrategia?.motivo) cartao.append(el('div', 'apagado', task.estrategia.motivo))
  cartao.append(desenharSessao(task, acoes))
  if (task.workers.length) cartao.append(desenharWorkers(task, estado.agora, acoes))

  for (const decisao of task.pendentes) cartao.append(desenharDecisao(task, decisao, acoes))

  for (const decisao of task.respondidas) {
    const pendente = !decisao.avisadaEm
    const linha = el('div', 'linha')
    linha.append(
      el(
        'span',
        pendente ? 'erro' : 'apagado',
        `${decisao.id}: você respondeu "${(decisao.resposta ?? '').slice(0, 60)}"${pendente ? '. O orquestrador ainda não foi avisado.' : ''}`
      ),
      botao(pendente ? 'Avisar agora' : 'Reenviar aviso', pendente ? '' : 'discreto', (b) => {
        b.disabled = true
        void acoes.reenviarAviso(task.id, decisao.id)
      })
    )
    cartao.append(linha)
  }

  const mensagem = acoes.mensagens.get(task.id)
  if (mensagem) cartao.append(el('div', 'apagado', mensagem))

  if (task.eventos.length) {
    const lista = el('ul', 'eventos')
    for (const evento of task.eventos.slice(0, 3)) {
      lista.append(el('li', '', `${evento.tipo}${evento.texto ? `: ${evento.texto}` : ''}`))
    }
    cartao.append(lista)
  }
  const rodape = el('div', 'linha')
  rodape.append(botao('Abrir registro', 'discreto', () => acoes.abrirRegistro(task.id)))
  cartao.append(rodape)
  return cartao
}
