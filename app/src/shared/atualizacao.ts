// O que o item da versão mostra na faixa de status do topo (Decisão 111, D-013): função pura, testada sem navegador.
// A tela só desenha o que sai daqui e chama a ação indicada; quem valida a ação é o processo principal.
import type { EstadoDaAtualizacao } from './protocolo'

export type AcaoDaAtualizacao = 'procurar' | 'baixar' | 'instalar'

export type TextoDaAtualizacao = {
  /** O texto do item; vazio quando o item é só o botão (pronta). */
  texto: string
  /** O texto na janela estreita (até 1.180 px), quando o normal não cabe: só no erro. */
  textoCurto: string | null
  /** A dica (title): o detalhe, o motivo inteiro e o que fazer. */
  dica: string
  /** `alerta` em erro; `destaque` em pronta (o botão de reiniciar para atualizar). */
  tom: 'normal' | 'alerta' | 'destaque'
  /** O botão do item, se há. */
  acao: { rotulo: string; faz: AcaoDaAtualizacao } | null
  /** Clicar no texto procura agora (S1). */
  procurarNoClique: boolean
  /** O feed vem do arquivo local de ensaio: o item diz, para um feed de teste nunca passar por real. */
  feedLocal: boolean
}

const v = (versao: string | null) => (versao ? `v${versao}` : '')

/** Hora curta para a dica (troca nos testes). */
export const horaCurta = (ms: number): string => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * O começo do motivo, para caber na faixa: até o primeiro ponto, ponto e vírgula, dois-pontos ou parêntese, e no
 * máximo 56 caracteres. O motivo inteiro vai na dica.
 */
export function motivoCurto(motivo: string): string {
  const corte = motivo.search(/\. |; |: | \(/)
  const curto = (corte > 0 ? motivo.slice(0, corte) : motivo).trim()
  return curto.length > 56 ? `${curto.slice(0, 55).trimEnd()}…` : curto
}

function dicaDaAgenda(a: EstadoDaAtualizacao, hora: (ms: number) => string): string {
  const partes = [a.consultadaEm ? `Última consulta às ${hora(a.consultadaEm)}` : 'Ainda não consultou as releases nesta abertura', a.proximaConsultaEm ? `próxima às ${hora(a.proximaConsultaEm)}` : null]
  return partes.filter(Boolean).join('; ')
}

export function textoDaAtualizacao(a: EstadoDaAtualizacao, hora: (ms: number) => string = horaCurta): TextoDaAtualizacao {
  const feedLocal = a.origem === 'local'
  const origem = feedLocal ? 'As releases vêm do feed local de ensaio (atualizacao.local.json).' : null
  const atualizada = a.atualizadaDe ? `Atualizado da v${a.atualizadaDe} para a v${a.versao}.` : null
  const junta = (...partes: (string | null)[]) => partes.filter(Boolean).join('\n')
  const base = { feedLocal, procurarNoClique: false, acao: null, tom: 'normal' as const, textoCurto: null }
  switch (a.situacao) {
    case 'desligada':
      return { ...base, feedLocal: false, texto: v(a.versao), dica: junta(`Houdini v${a.versao}`, a.motivo) }
    case 'sem-novidade':
      return { ...base, texto: v(a.versao), procurarNoClique: true, dica: junta(`Houdini v${a.versao}: nenhuma versão nova.`, atualizada, dicaDaAgenda(a, hora), 'Clique para procurar agora.', origem) }
    case 'consultando':
      return { ...base, texto: `${v(a.versao)} · procurando…`, dica: junta('Procurando versão nova nas releases.', origem) }
    case 'disponivel':
      return {
        ...base,
        texto: `${v(a.nova)} disponível`,
        acao: { rotulo: 'Baixar', faz: 'baixar' },
        dica: junta(`Você está na v${a.versao}. "Baixar" traz o instalador da ${v(a.nova)}; nada é instalado sem o seu clique.`, dicaDaAgenda(a, hora), origem)
      }
    case 'baixando':
      return { ...base, texto: `baixando ${v(a.nova)} · ${a.progresso ?? 0}%`, dica: junta(`Baixando o instalador da ${v(a.nova)}; ao fim ele é conferido com a release.`, origem) }
    case 'pronta':
      return {
        ...base,
        texto: '',
        tom: 'destaque',
        acao: { rotulo: 'Reiniciar para atualizar', faz: 'instalar' },
        dica: junta(
          `Instala a ${v(a.nova)} (você está na v${a.versao}) e reabre o Houdini, sem assistente.`,
          'Os terminais do serviço seguem trabalhando; os de dentro do app voltam parados, pelo --resume. Se algo fecha mesmo assim, o Houdini pergunta antes de seguir.',
          origem
        )
      }
    case 'instalando':
      return { ...base, texto: `reiniciando para instalar a ${v(a.nova)}…`, dica: 'O Houdini fecha, o instalador roda em silêncio e reabre o app na versão nova.' }
    case 'erro': {
      const motivo = a.motivo ?? 'falha na atualização'
      const acao = a.etapa === 'download' ? { rotulo: 'Tentar de novo', faz: 'baixar' as const } : a.etapa ? { rotulo: 'Tentar de novo', faz: 'procurar' as const } : null
      const oQueFaz =
        a.etapa === 'download'
          ? '"Tentar de novo" baixa de novo.'
          : a.etapa === 'instalacao'
            ? '"Tentar de novo" procura a versão de novo; depois, "Baixar" e "Reiniciar para atualizar".'
            : a.etapa === 'consulta'
              ? '"Tentar de novo" consulta de novo.'
              : null
      return { ...base, tom: 'alerta', texto: `atualização: ${motivoCurto(motivo)}`, textoCurto: 'atualização com erro', acao, dica: junta(`Houdini v${a.versao}.`, motivo, oQueFaz, origem) }
    }
  }
}
