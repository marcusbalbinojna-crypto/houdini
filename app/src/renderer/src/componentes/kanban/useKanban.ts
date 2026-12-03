// Estado da aba Kanban (DESIGN_KANBAN_DE_PROJETOS, Decisão 119): lê o arquivo do projeto pela ponte, aplica cada
// operação na tela antes da resposta (a mesma função pura do processo principal) e, se a gravação falhar, relê o disco
// e avisa. O kanban não entra no retrato `Estado`; só esta aba o lê.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { type Kanban, type OperacaoDoKanban, aplicarOperacao } from '@shared/kanban'
import type { ProjetoNaTela } from '@shared/protocolo'
import { mensagemDeErro, useOrq } from '../../estado'

export type LeituraNaTela = { arquivo: string | null; kanban: Kanban | null; erro: string | null; carregando: boolean }

/** Devolve `true` quando a operação foi gravada (ou não mudava nada); `false` quando foi recusada ou falhou. */
export type MudarKanban = (op: OperacaoDoKanban) => Promise<boolean>

const NADA: LeituraNaTela = { arquivo: null, kanban: null, erro: null, carregando: false }

export function useKanban(projeto: Pick<ProjetoNaTela, 'id'> | null): LeituraNaTela & { mudar: MudarKanban } {
  const { avisar } = useOrq()
  const [leitura, setLeitura] = useState<LeituraNaTela>(NADA)
  // O mais novo, sem esperar a renderização: duas operações seguidas partem uma da outra, como no processo principal.
  const atual = useRef<LeituraNaTela>(NADA)
  const trocar = useCallback((nova: LeituraNaTela) => {
    atual.current = nova
    setLeitura(nova)
  }, [])
  const projetoId = projeto?.id ?? null
  const projetoAtual = useRef<string | null>(projetoId)
  // Contador de geração: só a resposta da última operação disparada troca o estado da tela.
  const ultima = useRef(0)

  const ler = useCallback(
    async (id: string) => {
      try {
        const lida = await window.orq.lerKanban(id)
        if (projetoAtual.current === id) trocar({ ...lida, carregando: false })
      } catch (erro) {
        if (projetoAtual.current === id) trocar({ arquivo: null, kanban: null, erro: mensagemDeErro(erro), carregando: false })
      }
    },
    [trocar]
  )

  useEffect(() => {
    projetoAtual.current = projetoId
    ultima.current++
    if (!projetoId) {
      trocar(NADA)
      return
    }
    trocar({ ...NADA, carregando: true })
    void ler(projetoId)
  }, [projetoId, ler, trocar])

  const mudar = useCallback<MudarKanban>(
    async (op) => {
      const id = projetoAtual.current
      const antes = atual.current
      if (!id || !antes.kanban) {
        avisar(antes.erro ?? 'o kanban ainda não foi lido', 'erro')
        return false
      }
      let otimista: Kanban
      try {
        otimista = aplicarOperacao(antes.kanban, op, new Date().toISOString())
      } catch (erro) {
        // Por exemplo, o cartão já foi excluído: avisa e mostra o que está no disco, sem chamar o processo principal.
        avisar(mensagemDeErro(erro), 'erro')
        await ler(id)
        return false
      }
      if (otimista === antes.kanban) return true
      const geracao = ++ultima.current
      trocar({ ...antes, kanban: otimista })
      try {
        const gravado = await window.orq.mudarKanban(id, op)
        if (geracao === ultima.current && projetoAtual.current === id) trocar({ ...atual.current, kanban: gravado, erro: null })
        return true
      } catch (erro) {
        avisar(mensagemDeErro(erro), 'erro')
        // "Voltar" é mostrar o que ficou no disco: o estado verdadeiro depois de uma gravação que não aconteceu.
        if (projetoAtual.current === id) await ler(id)
        return false
      }
    },
    [avisar, ler, trocar]
  )

  return { ...leitura, mudar }
}

export type ValorDoKanban = { projeto: ProjetoNaTela; kanban: Kanban; mudar: MudarKanban }

/** Provido pela tela Kanban: cartão e diálogo pegam projeto, kanban e `mudar` sem passar pela coluna. */
export const KanbanContexto = createContext<ValorDoKanban | null>(null)

export function useKanbanAtual(): ValorDoKanban {
  const valor = useContext(KanbanContexto)
  if (!valor) throw new Error('useKanbanAtual fora da tela Kanban')
  return valor
}
