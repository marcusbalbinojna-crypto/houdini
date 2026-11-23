// Lista "Agentes agora": todas as sessões abertas no Orca, de todos os projetos.
import type { AgenteVivo, EstadoQuadro } from '../src/protocol.ts'
import { ESTADOS, botao, el, haQuanto } from './estilo.ts'

const ORDEM: Record<string, number> = { blocked: 0, waiting: 1, working: 2, done: 3 }

function desenharAgente(agente: AgenteVivo, agora: number, irPara: (terminalId: string) => void): HTMLElement {
  const linha = el('div', `agente ${agente.estado}`)
  linha.append(el('span', 'ponto'), el('div', 'nome', agente.titulo || '(sem título)'))
  linha.append(
    el(
      'div',
      'linha2',
      `${agente.agente} · ${agente.projeto} · ${ESTADOS[agente.estado] ?? agente.estado} ${haQuanto(agora - agente.desde)}`
    )
  )
  if (agente.ultima) {
    const alvo = agente.ultima.alvo ? `: ${agente.ultima.alvo}` : ''
    linha.append(el('div', 'fazendo mono', `${agente.ultima.ferramenta}${alvo} (${haQuanto(agora - agente.ultima.em)})`))
  }
  if (agente.estado === 'blocked') {
    if (agente.trecho?.length) linha.append(el('div', 'tela mono', agente.trecho.join('\n')))
    const acoes = el('div', 'acoes')
    acoes.append(botao('Ir para o terminal', 'principal', () => irPara(agente.terminalId)))
    linha.append(acoes)
  }
  return linha
}

export function desenharAgentes(estado: EstadoQuadro, irPara: (terminalId: string) => void): HTMLElement {
  const caixa = el('aside', 'agentes')
  const titulo = el('h2', 'titulo-secao')
  titulo.append(el('span', '', 'Agentes agora'), el('span', 'apagado', String(estado.agentes.length)))
  caixa.append(titulo)
  const ordenados = [...estado.agentes].sort(
    (a, b) => (ORDEM[a.estado] ?? 9) - (ORDEM[b.estado] ?? 9) || b.desde - a.desde
  )
  if (!ordenados.length) caixa.append(el('p', 'vazio', 'Nenhuma sessão de agente aberta no Orca.'))
  for (const agente of ordenados) caixa.append(desenharAgente(agente, estado.agora, irPara))
  return caixa
}
