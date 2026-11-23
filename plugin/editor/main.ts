// Aba Quadro. Busca o estado no worker, desenha e redesenha a cada aviso. Nunca altera o documento.
import type { Entrega, EstadoQuadro, TarefasProjeto } from '../src/protocol.ts'
import { desenharAgentes } from './agentes.ts'
import type { Acoes } from './cartao.ts'
import { botao, el, instalarEstilo } from './estilo.ts'
import { desenharQuadro } from './quadro.ts'
import { type IdentidadeDoQuadro, abrirDocumento, lerIdentidade } from './sync.ts'

// Retomar uma sessão fechada leva mais que o prazo padrão de 30 s de um pedido ao worker.
const ACAO_LONGA = { timeoutMs: 120_000 }
const INTERVALO_DE_FERRAMENTA_MS = 1500

instalarEstilo()

const topo = el('header', 'topo')
const formulario = el('div', 'nova')
const avisos = el('div', 'avisos')
const corpo = el('main', 'corpo')
let ladoAgentes: HTMLElement = el('aside', 'agentes')
let ladoQuadro: HTMLElement = el('section', 'quadro')
formulario.hidden = true
corpo.append(ladoAgentes, ladoQuadro)
document.body.append(topo, formulario, avisos, corpo)

const rascunhos = new Map<string, string>()
const mensagens = new Map<string, string>()
let identidade: IdentidadeDoQuadro | null = null
let estado: EstadoQuadro | null = null
let tarefas: TarefasProjeto | null = null
let erroDeBusca: string | null = null
let avisoDeAcao: string | null = null
let buscando = false
let proximaBusca: { forcar: boolean; soAgentes: boolean } | null = null
let cartoesAtrasados = false
let ponteiroPreso = false
let ultimaBuscaDeFerramenta = 0
let buscaDeFerramentaAgendada = false

function descreverErro(erro: unknown): string {
  const e = erro as { code?: string; message?: string }
  if (e.code === 'timeout') return 'ainda em andamento; o quadro se atualiza quando terminar'
  return e.message ?? e.code ?? String(erro)
}

function descreverEntrega(entrega: Entrega, feito: string): string {
  if (!entrega.gravada) return entrega.motivo ?? 'Nada foi gravado.'
  if (entrega.aviso === 'entregue') return `${feito} O orquestrador foi avisado.`
  return `${feito} O aviso ao orquestrador ficou pendente: ${entrega.motivo ?? 'motivo desconhecido'}.`
}

/** Roda uma ação do Marcus, guarda o resultado para mostrar no cartão ou no topo, e atualiza a tela. */
async function executar(task: string | null, acao: () => Promise<string | null>): Promise<void> {
  let mensagem: string | null
  try {
    mensagem = await acao()
  } catch (erro) {
    mensagem = `Não deu certo: ${descreverErro(erro)}`
  }
  if (task) {
    if (mensagem) mensagens.set(task, mensagem)
    else mensagens.delete(task)
  } else {
    avisoDeAcao = mensagem
  }
  await buscar({ forcar: true })
}

function acoes(projectId: string): Acoes {
  return {
    rascunhos,
    mensagens,
    responder: (task, id, resposta) =>
      executar(task, async () => {
        const entrega = await orca.plugin.request('decisao.responder', { projectId, task, id, resposta }, ACAO_LONGA)
        // O texto digitado só é descartado depois de gravado.
        if (entrega.gravada) rascunhos.delete(`${task}/${id}`)
        return descreverEntrega(entrega, `Resposta de ${id} gravada.`)
      }),
    reenviarAviso: (task, id) =>
      executar(task, async () =>
        descreverEntrega(
          await orca.plugin.request('decisao.reenviarAviso', { projectId, task, id }, ACAO_LONGA),
          `Aviso de ${id}:`
        )
      ),
    trocarEstrategia: (task, nome) =>
      executar(task, async () =>
        descreverEntrega(
          await orca.plugin.request('estrategia.trocar', { projectId, task, nome }, ACAO_LONGA),
          'Estratégia trocada.'
        )
      ),
    retomar: (task) =>
      executar(task, async () => {
        await orca.plugin.request('conversa.retomar', { projectId, task }, ACAO_LONGA)
        return 'Conversa retomada.'
      }),
    irPara: (terminalId) =>
      void executar(null, async () => {
        await orca.plugin.request('terminal.ir', { terminalId })
        return null
      }),
    abrirRegistro: (task) =>
      void executar(task, async () => {
        await orca.plugin.request('registro.abrir', { projectId, task })
        return null
      })
  }
}

/** O formulário é refeito a cada abertura: campo limpo, botão ativo e o projeto atual. */
function abrirFormulario(projectId: string): void {
  const campo = el('textarea')
  campo.id = 'novo-pedido'
  campo.placeholder = 'O que você quer pedir ao orquestrador?'
  campo.setAttribute('aria-label', 'Pedido para a nova conversa')
  campo.value = rascunhos.get('novo-pedido') ?? ''
  campo.addEventListener('input', () => rascunhos.set('novo-pedido', campo.value))
  const linha = el('div', 'linha')
  linha.append(
    botao('Iniciar conversa', 'principal', (b) => {
      const pedido = campo.value
      if (!pedido.trim()) return
      b.disabled = true
      b.textContent = 'Abrindo a sessão...'
      void executar(null, async () => {
        const { conversa } = await orca.plugin.request('conversa.nova', { projectId, pedido }, ACAO_LONGA)
        rascunhos.delete('novo-pedido')
        formulario.hidden = true
        return `Conversa ${conversa} iniciada. O orquestrador vai devolver o entendimento da task para você confirmar.`
      }).finally(() => {
        b.disabled = false
        b.textContent = 'Iniciar conversa'
      })
    }),
    botao('Cancelar', '', () => {
      formulario.hidden = true
    })
  )
  formulario.replaceChildren(campo, linha)
  formulario.hidden = false
  campo.focus()
}

function desenharAvisos(): void {
  const linhas: HTMLElement[] = []
  if (erroDeBusca) {
    const linha = el('div', 'aviso')
    linha.append(
      el('span', 'erro', `${erroDeBusca} O quadro pode estar desatualizado. `),
      botao('Tentar de novo', '', () => void buscar({ forcar: true }))
    )
    linhas.push(linha)
  }
  if (estado?.avisoDaSkill) linhas.push(el('div', 'aviso', estado.avisoDaSkill))
  if (estado?.incompleto) {
    linhas.push(el('div', 'aviso', 'O Orca cortou a lista de workspaces: pode haver sessões que não aparecem aqui.'))
  }
  if (avisoDeAcao) {
    const linha = el('div', 'aviso')
    linha.append(
      el('span', '', `${avisoDeAcao} `),
      botao('Fechar', 'discreto', () => {
        avisoDeAcao = null
        desenharAvisos()
      })
    )
    linhas.push(linha)
  }
  avisos.replaceChildren(...linhas)
  avisos.hidden = !linhas.length
}

function desenharTopo(projectId: string): void {
  if (!identidade || !estado) return
  const pendentesAqui = (tarefas?.tasks ?? []).reduce((soma, t) => soma + t.pendentes.length, 0)
  const travados = estado.agentes.filter((a) => a.estado === 'blocked').length
  const total = pendentesAqui + travados
  // O nome do projeto é um seletor: trocar leva ao quadro do outro projeto.
  const seletor = el('select', 'projeto')
  seletor.id = 'seletor-de-projeto'
  seletor.setAttribute('aria-label', 'Projeto do quadro')
  const atual = tarefas?.projeto?.nome ?? identidade.nome
  const outros = estado.projetos.filter((p) => p.id !== projectId).sort((a, b) => a.nome.localeCompare(b.nome))
  seletor.append(new Option(atual, projectId, true, true), ...outros.map((p) => new Option(p.nome, p.id)))
  seletor.addEventListener('change', () => {
    const destino = seletor.value
    seletor.value = projectId
    void executar(null, async () => {
      await orca.plugin.request('quadro.abrirProjeto', { projectId: destino })
      return null
    })
  })
  topo.replaceChildren(
    seletor,
    el('span', total ? 'selo alerta' : 'selo', total ? `${total} esperando por você` : 'nada esperando por você')
  )
  for (const outro of estado.pendencias.filter((p) => p.projectId !== projectId)) {
    const selo = botao(`${outro.projeto}: ${outro.decisoes}`, 'selo alerta', () => {
      void executar(null, async () => {
        await orca.plugin.request('quadro.abrirProjeto', { projectId: outro.projectId })
        return null
      })
    })
    selo.title = `Abrir o quadro de ${outro.projeto}`
    topo.append(selo)
  }
  topo.append(
    el('span', 'espaco'),
    botao('Nova conversa', 'principal', () => {
      if (formulario.hidden) abrirFormulario(projectId)
      else formulario.hidden = true
    })
  )
}

/** Quem está digitando ou escolhendo num cartão não pode ter o cartão trocado por baixo. */
function cartaoEmUso(): boolean {
  const ativo = document.activeElement
  return ativo instanceof HTMLElement && ladoQuadro.contains(ativo) && (ativo.tagName === 'TEXTAREA' || ativo.tagName === 'SELECT')
}

function desenharCartoes(projectId: string): void {
  if (!estado) return
  cartoesAtrasados = false
  const foco = document.activeElement instanceof HTMLElement ? document.activeElement.id : ''
  const novo = tarefas?.erro
    ? el('section', 'quadro vazio erro', `Não foi possível ler as tasks: ${tarefas.erro}`)
    : desenharQuadro(tarefas?.tasks ?? [], tarefas?.conversas ?? [], estado, acoes(projectId))
  ladoQuadro.replaceWith(novo)
  ladoQuadro = novo
  if (foco) document.getElementById(foco)?.focus()
}

function desenhar(opcoes: { forcar: boolean; soAgentes: boolean }): void {
  if (!identidade || !estado) return
  const projectId = identidade.projectId
  desenharAvisos()
  desenharTopo(projectId)
  if (!ponteiroPreso || opcoes.forcar) {
    const novo = desenharAgentes(estado, acoes(projectId).irPara)
    ladoAgentes.replaceWith(novo)
    ladoAgentes = novo
  }
  if (opcoes.soAgentes) return
  if (opcoes.forcar || (!cartaoEmUso() && !ponteiroPreso)) desenharCartoes(projectId)
  else cartoesAtrasados = true
}

/**
 * Busca o estado no worker. `soAgentes` pula as tasks (o fim de uma ferramenta não as muda).
 * `forcar` redesenha os cartões mesmo com um campo em uso: é o resultado de uma ação do próprio Marcus.
 * Pedidos que chegam durante uma busca viram uma única nova busca.
 */
async function buscar(opcoes: { forcar?: boolean; soAgentes?: boolean } = {}): Promise<void> {
  if (!identidade) return
  const pedido = { forcar: opcoes.forcar ?? false, soAgentes: opcoes.soAgentes ?? false }
  if (buscando) {
    proximaBusca = {
      forcar: pedido.forcar || (proximaBusca?.forcar ?? false),
      soAgentes: pedido.soAgentes && (proximaBusca?.soAgentes ?? true)
    }
    return
  }
  buscando = true
  try {
    const [novoEstado, novasTarefas] = await Promise.allSettled([
      orca.plugin.request('quadro.estado'),
      pedido.soAgentes ? Promise.resolve(tarefas) : orca.plugin.request('quadro.tarefas', { projectId: identidade.projectId })
    ])
    erroDeBusca = null
    if (novoEstado.status === 'fulfilled') estado = novoEstado.value
    else erroDeBusca = `O plugin não respondeu (${descreverErro(novoEstado.reason)}).`
    if (novasTarefas.status === 'fulfilled') tarefas = novasTarefas.value
    else erroDeBusca = `Não foi possível ler as tasks (${descreverErro(novasTarefas.reason)}).`
    if (estado) desenhar(pedido)
    else desenharAvisos()
  } finally {
    buscando = false
    if (proximaBusca) {
      const seguinte = proximaBusca
      proximaBusca = null
      void buscar(seguinte)
    }
  }
}

/** O fim de uma ferramenta acontece o tempo todo: atualiza a lista de agentes no máximo a cada 1,5 s. */
function aoMudarNoWorker(motivo: string): void {
  if (motivo !== 'ferramenta') {
    void buscar()
    return
  }
  if (buscaDeFerramentaAgendada) return
  const espera = Math.max(0, INTERVALO_DE_FERRAMENTA_MS - (Date.now() - ultimaBuscaDeFerramenta))
  buscaDeFerramentaAgendada = true
  setTimeout(() => {
    buscaDeFerramentaAgendada = false
    ultimaBuscaDeFerramenta = Date.now()
    void buscar({ soAgentes: true })
  }, espera)
}

function aoReceberDocumento(texto: string): void {
  try {
    const nova = lerIdentidade(texto)
    if (nova.projectId !== identidade?.projectId) {
      formulario.hidden = true
      tarefas = null
    }
    identidade = nova
  } catch (erro) {
    identidade = null
    topo.replaceChildren(el('h1', '', 'Quadro'))
    const invalido = el('section', 'quadro vazio erro', `Arquivo de quadro inválido: ${descreverErro(erro)}`)
    ladoQuadro.replaceWith(invalido)
    ladoQuadro = invalido
  }
}

// Um clique em andamento não pode ter o botão trocado entre o apertar e o soltar.
document.addEventListener('pointerdown', () => {
  ponteiroPreso = true
})
document.addEventListener('pointerup', () => {
  ponteiroPreso = false
})
document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (cartoesAtrasados && identidade && !cartaoEmUso()) desenharCartoes(identidade.projectId)
  }, 0)
})

// A captura de tela do Orca dispara quando o editor pede o documento, então os dados vêm antes.
try {
  estado = await orca.plugin.request('quadro.estado')
} catch (erro) {
  erroDeBusca = `O plugin não respondeu (${descreverErro(erro)}).`
  desenharAvisos()
}
const documento = await abrirDocumento()
aoReceberDocumento(documento.value)
documento.onReplace((valor) => {
  aoReceberDocumento(valor)
  void buscar({ forcar: true })
})
orca.plugin.on('quadro.mudou', ({ motivo }) => aoMudarNoWorker(motivo))
await buscar({ forcar: true })
// Os tempos "há X" envelhecem sozinhos: busca de tempos em tempos para mantê-los certos.
setInterval(() => void buscar(), 30_000)
