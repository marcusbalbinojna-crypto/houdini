// Lista "Agentes agora": todas as sessões abertas no Orca, de todos os projetos.
// Cada orquestrador aparece com os seus workers logo abaixo; as demais sessões vêm em seguida.
import type { AgenteVivo, EstadoQuadro } from '../src/protocol.ts'
import { ESTADOS, botao, el, haQuanto } from './estilo.ts'

const ORDEM: Record<string, number> = { blocked: 0, waiting: 1, working: 2, done: 3 }
const porUrgencia = (a: AgenteVivo, b: AgenteVivo) => (ORDEM[a.estado] ?? 9) - (ORDEM[b.estado] ?? 9) || b.desde - a.desde

function rotuloDoPapel(agente: AgenteVivo): string {
  if (!agente.vinculo) return ''
  const tasks = agente.vinculo.tasks.map((t) => t.titulo).join(', ')
  if (agente.vinculo.papel === 'worker') return `worker de: ${tasks}`
  return tasks ? `orquestrador de: ${tasks}` : 'orquestrador, ainda sem task'
}

function desenharAgente(agente: AgenteVivo, agora: number, irPara: (terminalId: string) => void, filho = false): HTMLElement {
  const linha = el('div', `agente ${agente.estado}${filho ? ' filho' : ''}`)
  // Num worker, o título útil é o da tarefa que o orquestrador despachou.
  const nome = (filho && agente.tarefaOrca) || agente.titulo || '(sem título)'
  linha.append(el('span', 'ponto'), el('div', 'nome', nome.replace(/\[orq:[^\]]*\]\s*/, '')))
  linha.append(
    el(
      'div',
      'linha2',
      `${agente.agente} · ${agente.projeto} · ${ESTADOS[agente.estado] ?? agente.estado} ${haQuanto(agora - agente.desde)}`
    )
  )
  const papel = filho ? '' : rotuloDoPapel(agente)
  if (papel) linha.append(el('div', 'linha2 papel', papel))
  if (agente.ultima) {
    const alvo = agente.ultima.alvo ? `: ${agente.ultima.alvo}` : ''
    linha.append(el('div', 'fazendo mono', `${agente.ultima.ferramenta}${alvo} (${haQuanto(agora - agente.ultima.em)})`))
  }
  if (agente.estado === 'blocked' && agente.trecho?.length) linha.append(el('div', 'tela mono', agente.trecho.join('\n')))
  const acoes = el('div', 'acoes')
  const precisa = agente.estado === 'blocked' || agente.estado === 'waiting'
  const rotulo = precisa ? 'Ir para o terminal' : agente.vinculo?.papel === 'orquestrador' ? 'Conversar' : 'Abrir sessão'
  const ir = botao(rotulo, precisa ? 'principal' : 'discreto', () => irPara(agente.terminalId))
  ir.title = 'Leva ao terminal desta sessão no Orca, onde você fala direto com o agente'
  acoes.append(ir)
  linha.append(acoes)
  return linha
}

export function desenharAgentes(estado: EstadoQuadro, irPara: (terminalId: string) => void): HTMLElement {
  const caixa = el('aside', 'agentes')
  const titulo = el('h2', 'titulo-secao')
  titulo.append(el('span', '', 'Agentes agora'), el('span', 'apagado', String(estado.agentes.length)))
  caixa.append(titulo)
  if (!estado.agentes.length) caixa.append(el('p', 'vazio', 'Nenhuma sessão de agente aberta no Orca.'))

  const workers = estado.agentes.filter((a) => a.vinculo?.papel === 'worker')
  const mostrados = new Set<string>()
  const principais = estado.agentes.filter((a) => a.vinculo?.papel !== 'worker').sort(porUrgencia)
  for (const agente of principais) {
    caixa.append(desenharAgente(agente, estado.agora, irPara))
    if (agente.vinculo?.papel !== 'orquestrador') continue
    const tasks = new Set(agente.vinculo.tasks.map((t) => t.id))
    const projectId = agente.vinculo.projectId
    const seus = workers.filter((w) => w.vinculo?.projectId === projectId && w.vinculo.tasks.some((t) => tasks.has(t.id)))
    for (const worker of seus.sort(porUrgencia)) {
      mostrados.add(worker.terminalId)
      caixa.append(desenharAgente(worker, estado.agora, irPara, true))
    }
  }
  // Worker cujo orquestrador não está aberto agora: aparece solto, com o papel escrito.
  for (const worker of workers.filter((w) => !mostrados.has(w.terminalId)).sort(porUrgencia)) {
    caixa.append(desenharAgente(worker, estado.agora, irPara))
  }
  return caixa
}
