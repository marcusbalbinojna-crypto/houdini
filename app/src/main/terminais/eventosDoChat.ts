// Linhas "do usuário" na transcrição que o Marcus não escreveu: o pedido que o app manda ao abrir a sessão, os avisos
// que ele digita no orquestrador, as mensagens do orquestrador ao worker (tudo pelo mesmo terminal) e as notificações
// que o Claude Code injeta como mensagem de usuário. No chat elas viram uma linha de evento, não balão "Você".
//
// Classificação em duas camadas:
// 1. Memória do motor: cada texto que o app digita (ou passa no pedido inicial) fica lembrado por sessão, com quem o
//    mandou; a mensagem do Marcus pelo chat também, marcada como dele. A entrada da transcrição que bate com um texto
//    lembrado tem a origem certa, sem adivinhar: um texto do Marcus que parece aviso continua dele.
// 2. Padrões de texto, de reserva: os textos fixos dos avisos e as marcas do Claude Code. Valem para o que foi
//    digitado antes de o app reiniciar (a memória começa vazia) e para o que o Claude Code injeta, que o app não digita.
import { createHash } from 'node:crypto'
import type { EventoDaConversa } from '@shared/protocolo'

/** Quem digitou um texto no terminal de uma sessão do app. */
export type OrigemDigitada = 'marcus' | 'aviso' | 'orquestrador' | 'abertura'

/** A origem de um texto da transcrição de uma sessão, pela memória; nula quando não foi o app que digitou. */
export type OrigemDe = (texto: string) => OrigemDigitada | null

const TEXTOS_POR_SESSAO = 60
const SESSOES_LEMBRADAS = 64

/**
 * A mesma chave para o que o app digitou e para o que a transcrição gravou: sem as marcas de colagem (bracketed
 * paste) e com os espaços e quebras de linha juntados. Guardada como hash, para a memória não crescer com o texto.
 */
export function chaveDoTexto(texto: string): string {
  // eslint-disable-next-line no-control-regex
  const limpo = texto.replace(/\x1b\[20[01]~/g, '').replace(/\s+/g, ' ').trim()
  return createHash('sha1').update(limpo).digest('base64')
}

/**
 * Os textos digitados por sessão, com teto: as últimas `porSessao` de cada uma, nas últimas `sessoes` sessões. Texto
 * repetido vale pela última vez que saiu (o Marcus que reenvia um aviso igual fica como autor dele).
 *
 * De propósito, a sessão não é esquecida quando o processo dela sai: o chat só lê a transcrição com a conversa aberta,
 * e o chat de uma sessão encerrada, aberto depois, mostraria a mensagem do orquestrador como balão do Marcus. O teto
 * já limita a memória.
 */
export function criarMemoriaDeDigitados(opcoes: { porSessao?: number; sessoes?: number } = {}) {
  const porSessao = opcoes.porSessao ?? TEXTOS_POR_SESSAO
  const maxSessoes = opcoes.sessoes ?? SESSOES_LEMBRADAS
  const sessoes = new Map<string, Map<string, OrigemDigitada>>()

  return {
    lembrar(sessao: string, texto: string, origem: OrigemDigitada): void {
      if (!texto.trim()) return
      const textos = sessoes.get(sessao) ?? new Map<string, OrigemDigitada>()
      sessoes.delete(sessao)
      sessoes.set(sessao, textos)
      const chave = chaveDoTexto(texto)
      textos.delete(chave)
      textos.set(chave, origem)
      while (textos.size > porSessao) textos.delete(textos.keys().next().value as string)
      while (sessoes.size > maxSessoes) sessoes.delete(sessoes.keys().next().value as string)
    },
    origem(sessao: string, texto: string): OrigemDigitada | null {
      return sessoes.get(sessao)?.get(chaveDoTexto(texto)) ?? null
    },
    esquecer(sessao: string): void {
      sessoes.delete(sessao)
    }
  }
}

export type MemoriaDeDigitados = ReturnType<typeof criarMemoriaDeDigitados>

/** Uma linha só, cortada com reticências. */
function curto(texto: string, max = 70): string {
  const t = texto.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" }
const semEntidades = (t: string): string => t.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e: string) => ENTIDADES[e])

function marca(xml: string, nome: string): string | null {
  const v = new RegExp(`<${nome}>([\\s\\S]*?)</${nome}>`).exec(xml)?.[1]
  return v === undefined ? null : semEntidades(v).trim()
}

const ROTULO_DO_STATUS: Record<string, string> = { completed: 'concluído', failed: 'falhou', killed: 'interrompido', stopped: 'interrompido' }

/**
 * O resumo de um `<task-notification>` do Claude Code, pelo `<summary>`: comando em segundo plano (com o código de
 * saída), subagente, monitor, tarefa de MCP. Formato desconhecido: "Notificação do Claude Code" com o status.
 */
export function eventoDaNotificacao(xml: string): EventoDaConversa {
  const status = marca(xml, 'status')
  const resumo = marca(xml, 'summary') ?? ''
  const nome = (m: RegExpExecArray | null) => (m?.[1] ? ` · ${curto(m[1], 60)}` : '')
  // A descrição do comando vem entre aspas e pode ter aspas dentro: o fim fixo é que separa.
  // O código pode vir com um texto depois de dois-pontos: "completed (exit code 1: No matches found)".
  let m = /^Background command "([\s\S]*)" completed \(exit code (-?\d+)(?::[^)]*)?\)\s*$/.exec(resumo)
  if (m) return { tipo: 'segundo-plano', resumo: `Comando em segundo plano concluído · código ${m[2]}${nome(m)}` }
  m = /^Background command "([\s\S]*)" failed with exit code (-?\d+)\b/.exec(resumo)
  if (m) return { tipo: 'segundo-plano', resumo: `Comando em segundo plano falhou · código ${m[2]}${nome(m)}` }
  m = /^Background command "([\s\S]*)" was stopped/.exec(resumo)
  if (m) return { tipo: 'segundo-plano', resumo: `Comando em segundo plano interrompido${nome(m)}` }
  if (/^Background (shell )?command/.test(resumo)) {
    return { tipo: 'segundo-plano', resumo: `Comando em segundo plano ${status ? (ROTULO_DO_STATUS[status] ?? status) : 'terminou'}` }
  }
  m = /^Agent "([\s\S]*)" finished/.exec(resumo)
  if (m) return { tipo: 'subagente', resumo: `Subagente concluído${nome(m)}` }
  m = /^Agent "([\s\S]*)" failed/.exec(resumo)
  if (m) return { tipo: 'subagente', resumo: `Subagente falhou${nome(m)}` }
  m = /^Agent "([\s\S]*)" is waiting/.exec(resumo)
  if (m) return { tipo: 'subagente', resumo: `Subagente esperando o próprio trabalho em segundo plano${nome(m)}` }
  m = /^Monitor event: "([\s\S]*)"\s*$/.exec(resumo)
  if (m) return { tipo: 'monitor', resumo: `Evento do monitor${nome(m)}` }
  m = /^Monitor "([\s\S]*)" stream ended/.exec(resumo)
  if (m) return { tipo: 'monitor', resumo: `Monitor encerrado${nome(m)}` }
  m = /^MCP task \S+ \(([^)]*)\) failed/.exec(resumo)
  if (m) return { tipo: 'notificacao', resumo: `Tarefa de MCP falhou${nome(m)}` }
  return { tipo: 'notificacao', resumo: `Notificação do Claude Code${status ? ` · ${ROTULO_DO_STATUS[status] ?? status}` : ''}` }
}

/** Os textos fixos: os do app (canal/workers.ts, registro/decisoes.ts, registro/gasto.ts, orca/envio.ts) e os do Claude Code. */
const PADROES: { re: RegExp; evento: (m: RegExpExecArray) => EventoDaConversa }[] = [
  { re: /^<task-notification>/, evento: (m) => eventoDaNotificacao(m.input) },
  { re: /^\[Request interrupted by user for tool use\]/, evento: () => ({ tipo: 'interrupcao', resumo: 'Turno interrompido durante uma ferramenta' }) },
  { re: /^\[Request interrupted by user\]/, evento: () => ({ tipo: 'interrupcao', resumo: 'Turno interrompido' }) },
  { re: /^Use a skill orq\. Conversa (\S+?)\. Projeto em /, evento: (m) => ({ tipo: 'abertura', resumo: `Conversa aberta pelo app · ${m[1]}` }) },
  {
    // Guloso até o último ")." antes do brief: o papel pode ter parênteses dentro ("Avaliador (somente leitura)").
    re: /^Você é um worker da task (\S+) \((.*)\)\. Leia o brief em /,
    evento: (m) => ({ tipo: 'abertura', resumo: `Worker aberto pelo orquestrador · ${m[1]} (${curto(m[2], 40)})` })
  },
  { re: /^Worker (\S+) da task (\S+) parou\. Rode "orq\.mjs worker ler/, evento: (m) => ({ tipo: 'aviso', resumo: `Worker ${m[1]} parou (${m[2]})` }) },
  {
    re: /^Worker (\S+) da task (\S+) foi interrompido pelo reinício do app/,
    evento: (m) => ({ tipo: 'aviso', resumo: `Worker ${m[1]} interrompido pelo reinício do app (${m[2]})` })
  },
  {
    re: /^Worker (\S+) da task (\S+) estava aberto quando o app reiniciou e não foi retomado/,
    evento: (m) => ({ tipo: 'aviso', resumo: `Worker ${m[1]} não foi retomado (${m[2]})` })
  },
  { re: /^Decisão (\S+) da task (\S+) respondida pelo Marcus\. Leia /, evento: (m) => ({ tipo: 'aviso', resumo: `Decisão ${m[1]} respondida (${m[2]})` }) },
  { re: /^Avisos da task (\S+): (.+?)\. (?:Rode|A resposta|As respostas) /, evento: (m) => ({ tipo: 'aviso', resumo: `Avisos (${m[1]}): ${curto(m[2], 90)}` }) },
  { re: /^O Marcus trocou a estratégia da task (\S+) para (\S+?)\. /, evento: (m) => ({ tipo: 'aviso', resumo: `Estratégia trocada para ${m[2]} (${m[1]})` }) },
  {
    re: /^O Marcus trocou o modo de gasto da conversa (\S+) para (.+?) \(gasto=/,
    evento: (m) => ({ tipo: 'aviso', resumo: `Modo de gasto trocado para ${m[2]} (${m[1]})` })
  },
  {
    re: /^A fila da conversa (\S+) tem tasks pendentes e nenhuma em andamento\. /,
    evento: (m) => ({ tipo: 'aviso', resumo: `Seguir a fila da conversa ${m[1]}` })
  },
  { re: /^You have (\d+) orchestration messages?\. Run `orca orchestration check/, evento: () => ({ tipo: 'notificacao', resumo: 'Mensagem de orquestração do Orca' }) }
]

const PADRAO_DA_ORIGEM: Record<Exclude<OrigemDigitada, 'marcus'>, EventoDaConversa> = {
  aviso: { tipo: 'aviso', resumo: 'Aviso do app ao orquestrador' },
  orquestrador: { tipo: 'orquestrador', resumo: 'Mensagem do orquestrador' },
  abertura: { tipo: 'abertura', resumo: 'Pedido de abertura enviado pelo app' }
}

/**
 * O evento de uma entrada do usuário, ou nulo quando é mensagem do Marcus. A memória manda: o que ela diz que é do
 * Marcus é dele, mesmo com cara de aviso; o que ela diz que o app digitou é evento, com o resumo do padrão quando há
 * um, senão o da origem. Sem memória do texto, só os padrões.
 */
export function eventoDoTexto(texto: string, origem: OrigemDigitada | null = null): EventoDaConversa | null {
  if (origem === 'marcus') return null
  const t = texto.trim()
  for (const { re, evento } of PADROES) {
    const m = re.exec(t)
    if (m) return evento(m)
  }
  return origem ? PADRAO_DA_ORIGEM[origem] : null
}
