// Arquivo do kanban de um projeto (DESIGN_KANBAN_DE_PROJETOS, Decisões 116, 118 e 124): <projeto>/.claude/orq/kanban/
// kanban.json, fora do git. Lê, aplica a operação pura e grava com troca de nome atômica; arquivo que o app não
// entende nunca é sobrescrito. Não conhece terminal, sessão, envio, canal nem Orca: nada daqui abre agente (M6).
import { readFileSync, rmSync, statSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gravarJson, pastaOrq } from '../../../plugin/skill/orq/scripts/registro.mjs'
import { ErroDeVersaoDoKanban, ErroDoKanban, type Kanban, type LeituraDoKanban, type OperacaoDoKanban, aplicarOperacao, validarKanban } from '@shared/kanban'

/** Acima disto o arquivo não é lido nem gravado: com centenas de cartões ele fica em dezenas de KB. */
export const LIMITE_DO_ARQUIVO = 5 * 1024 * 1024

export function arquivoDoKanban(caminhoDoProjeto: string): string {
  return join(pastaOrq(caminhoDoProjeto), 'kanban', 'kanban.json')
}

const naoExiste = (erro: unknown): boolean => (erro as NodeJS.ErrnoException)?.code === 'ENOENT'

/** Sem arquivo: kanban vazio, e nada é criado no disco até a primeira operação. Problema: a frase com o caminho. */
export function lerKanban(caminhoDoProjeto: string): LeituraDoKanban {
  const arquivo = arquivoDoKanban(caminhoDoProjeto)
  const falha = (motivo: string): LeituraDoKanban => ({ arquivo, kanban: null, erro: `o arquivo do kanban não pôde ser lido (${arquivo}): ${motivo}` })
  let tamanho: number
  try {
    tamanho = statSync(arquivo).size
  } catch (erro) {
    if (naoExiste(erro)) return { arquivo, kanban: { v: 1, cartoes: [] }, erro: null }
    return falha((erro as Error).message)
  }
  if (tamanho > LIMITE_DO_ARQUIVO) return falha(`o arquivo passou de ${LIMITE_DO_ARQUIVO / 1024 / 1024} MB`)
  let conteudo: unknown
  try {
    conteudo = JSON.parse(readFileSync(arquivo, 'utf8'))
  } catch (erro) {
    return falha(erro instanceof SyntaxError ? `o JSON está quebrado (${erro.message})` : (erro as Error).message)
  }
  try {
    return { arquivo, kanban: validarKanban(conteudo), erro: null }
  } catch (erro) {
    if (erro instanceof ErroDeVersaoDoKanban) return { arquivo, kanban: null, erro: `este kanban foi ${erro.message} (${arquivo})` }
    return falha((erro as Error).message)
  }
}

/**
 * Parte sempre do disco, não da tela: uma tela atrasada não apaga nada. Com erro de leitura, recusa e não grava (M9).
 * Nada mudou (mover para o mesmo lugar): devolve sem escrever. Tudo síncrono: duas operações nunca se intercalam.
 */
export function mudarKanban(caminhoDoProjeto: string, op: OperacaoDoKanban, agora = new Date().toISOString()): Kanban {
  const lido = lerKanban(caminhoDoProjeto)
  if (lido.erro !== null) throw new ErroDoKanban(lido.erro)
  const novo = aplicarOperacao(lido.kanban, op, agora)
  if (novo === lido.kanban) return novo
  // O limite da leitura vale também na gravação: um arquivo maior travaria ler, criar e excluir dali em diante.
  // Mede o mesmo texto que o gravarJson escreve. Excluir e editar para menos sempre cabem, porque o lido já coube.
  const bytes = Buffer.byteLength(`${JSON.stringify(novo, null, 2)}\n`, 'utf8')
  if (bytes > LIMITE_DO_ARQUIVO) {
    throw new ErroDoKanban(`o kanban passaria de ${LIMITE_DO_ARQUIVO / 1024 / 1024} MB e a mudança não foi gravada; exclua cartões ou encurte descrições`)
  }
  try {
    mkdirSync(dirname(lido.arquivo), { recursive: true })
    gravarJson(lido.arquivo, novo)
  } catch (erro) {
    // O temporário do gravarJson (registro.mjs) não pode sobrar quando a troca de nome falha.
    try {
      rmSync(`${lido.arquivo}.${process.pid}.tmp`, { force: true })
    } catch {
      // o motivo que importa é o da gravação
    }
    throw new ErroDoKanban(`o kanban não foi gravado (${lido.arquivo}): ${(erro as Error).message}`)
  }
  return novo
}

/**
 * Evento do vigia de `.claude/orq` dentro da pasta `kanban` (Decisão 124): o motor não precisa reler o registro.
 * `nome` é relativo à pasta vigiada; nulo (o Node pode mandar) não é do kanban, e vale o comportamento de antes.
 */
export function ehDoKanban(nome: string | null | undefined): boolean {
  if (!nome) return false
  const relativo = nome.replace(/\\/g, '/')
  return relativo === 'kanban' || relativo.startsWith('kanban/')
}
