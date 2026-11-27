// O estado da atualização (Decisão 109): uma função pura, estado + evento → estado. Sem Electron, sem rede, sem
// relógio: quem chama informa a hora. Um evento que não cabe no estado de agora devolve o mesmo objeto (nada muda e
// ninguém reenvia o retrato).
import type { EstadoDaAtualizacao, EtapaDaAtualizacao } from '@shared/protocolo'

/**
 * O que a máquina guarda além do que a tela lê: o estado de antes de uma consulta (para a falha de rede quieta
 * voltar a ele) e a versão já baixada nesta execução (uma consulta que a acha de novo vai direto a `pronta`).
 */
export type Maquina = {
  estado: EstadoDaAtualizacao
  antes: EstadoDaAtualizacao | null
  baixada: string | null
}

export type EventoDaMaquina =
  | { tipo: 'consulta-comecou' }
  | { tipo: 'sem-versao-maior'; em: number }
  | { tipo: 'versao-achada'; versao: string; em: number }
  | { tipo: 'baixar' }
  | { tipo: 'progresso'; percentual: number }
  | { tipo: 'baixada'; versao: string }
  | { tipo: 'instalando' }
  | { tipo: 'instalador-nao-disparou'; motivo: string }
  /** Qualquer falha: `erro` com o motivo e a etapa. `etapa` nula: erro de configuração, sem "Tentar de novo". */
  | { tipo: 'falha'; etapa: EtapaDaAtualizacao | null; motivo: string; em?: number }
  /** Falha de rede numa consulta automática antes da terceira: volta ao estado de antes da consulta. */
  | { tipo: 'falha-quieta' }
  /** A agenda do serviço: quando é a próxima consulta. */
  | { tipo: 'agenda'; proxima: number | null }

const VAZIO = { nova: null, progresso: null, motivo: null, etapa: null } as const

/** O estado de quem nasce consultável: `sem-novidade`, com a versão e a origem do feed. */
export function inicial(versao: string, origem: 'github' | 'local', atualizadaDe: string | null = null): Maquina {
  return {
    estado: { versao, situacao: 'sem-novidade', ...VAZIO, consultadaEm: null, proximaConsultaEm: null, origem, atualizadaDe },
    antes: null,
    baixada: null
  }
}

/** Em desenvolvimento ou em captura de teste: só a versão e o motivo; nenhuma consulta. */
export function desligada(versao: string, motivo: string): Maquina {
  return {
    estado: { versao, situacao: 'desligada', ...VAZIO, motivo, consultadaEm: null, proximaConsultaEm: null, origem: null, atualizadaDe: null },
    antes: null,
    baixada: null
  }
}

/** Nasce em erro: feed mal configurado ou sem token (etapa nula), ou a instalação anterior não terminou. */
export function nascidaEmErro(
  versao: string,
  motivo: string,
  opcoes: { etapa?: EtapaDaAtualizacao | null; nova?: string | null; origem?: 'github' | 'local' | null; atualizadaDe?: string | null } = {}
): Maquina {
  return {
    estado: {
      versao,
      situacao: 'erro',
      nova: opcoes.nova ?? null,
      progresso: null,
      motivo,
      etapa: opcoes.etapa ?? null,
      consultadaEm: null,
      proximaConsultaEm: null,
      origem: opcoes.origem ?? null,
      atualizadaDe: opcoes.atualizadaDe ?? null
    },
    antes: null,
    baixada: null
  }
}

const CONSULTAVEIS = new Set(['sem-novidade', 'disponivel', 'pronta', 'erro'])

export function reduzir(m: Maquina, evento: EventoDaMaquina): Maquina {
  const e = m.estado
  switch (evento.tipo) {
    case 'consulta-comecou':
      if (!CONSULTAVEIS.has(e.situacao)) return m
      return { ...m, antes: e, estado: { ...e, ...VAZIO, situacao: 'consultando' } }
    case 'sem-versao-maior':
      if (e.situacao !== 'consultando') return m
      return { ...m, antes: null, estado: { ...e, ...VAZIO, situacao: 'sem-novidade', consultadaEm: evento.em } }
    case 'versao-achada': {
      if (e.situacao !== 'consultando') return m
      const situacao = evento.versao === m.baixada ? 'pronta' : 'disponivel'
      return { ...m, antes: null, estado: { ...e, ...VAZIO, situacao, nova: evento.versao, consultadaEm: evento.em } }
    }
    case 'baixar':
      if (e.situacao !== 'disponivel' && !(e.situacao === 'erro' && e.etapa === 'download')) return m
      if (!e.nova) return m
      return { ...m, estado: { ...e, ...VAZIO, situacao: 'baixando', nova: e.nova, progresso: 0 } }
    case 'progresso': {
      if (e.situacao !== 'baixando') return m
      const p = Math.max(0, Math.min(100, Math.floor(evento.percentual)))
      // Só uma mudança de inteiro gera retrato novo; o percentual não volta para trás.
      if (!Number.isFinite(p) || p <= (e.progresso ?? 0)) return m
      return { ...m, estado: { ...e, progresso: p } }
    }
    case 'baixada':
      if (e.situacao !== 'baixando' || evento.versao !== e.nova) return m
      return { ...m, baixada: evento.versao, estado: { ...e, ...VAZIO, situacao: 'pronta', nova: evento.versao } }
    case 'instalando':
      if (e.situacao !== 'pronta') return m
      return { ...m, estado: { ...e, ...VAZIO, situacao: 'instalando', nova: e.nova } }
    case 'instalador-nao-disparou':
      if (e.situacao !== 'instalando') return m
      return { ...m, estado: { ...e, ...VAZIO, situacao: 'erro', nova: e.nova, motivo: evento.motivo, etapa: 'instalacao' } }
    case 'falha': {
      if (e.situacao === 'desligada') return m
      // Em erro, `nova` é a versão que falhou, se havia: numa consulta, nenhuma.
      const nova = e.situacao === 'consultando' ? null : e.nova
      const consultadaEm = evento.em ?? e.consultadaEm
      return { ...m, antes: null, estado: { ...e, ...VAZIO, situacao: 'erro', nova, motivo: evento.motivo, etapa: evento.etapa, consultadaEm } }
    }
    case 'falha-quieta':
      if (e.situacao !== 'consultando') return m
      return { ...m, antes: null, estado: m.antes ? { ...m.antes, proximaConsultaEm: e.proximaConsultaEm } : { ...e, ...VAZIO, situacao: 'sem-novidade' } }
    case 'agenda':
      if (e.situacao === 'desligada' || e.proximaConsultaEm === evento.proxima) return m
      return { ...m, estado: { ...e, proximaConsultaEm: evento.proxima } }
  }
}
