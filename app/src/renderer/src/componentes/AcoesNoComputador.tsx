// Computer use (DESIGN_COMPUTER_USE_NO_APP, U1): a lista "Ações no computador" do painel da task (C9), lida do JSONL
// de cada sessão pelo processo principal e acrescida a cada linha nova do canal; e a chave "Computer use" (C1), a mesma
// na janela Nova conversa e no menu da conversa. A tela Tarefas (U3) reusa a lista no histórico.
import { MousePointerClick } from 'lucide-react'
import { useEffect, useState } from 'react'
import { FRASE_DA_CHAVE, type LinhaDeAcao } from '@shared/computer'
import type { Sessao } from '@shared/protocolo'
import { SecaoDoPainel } from './SecaoDoPainel'

/** Quantas linhas a lista mostra: as mais novas (o processo principal guarda 200 por sessão). */
const LIMITE = 200

/** A chave "Computer use": o desenho do switch do Modo OpenCode, com o ícone do mouse. */
export function SwitchDoComputer({
  ligado,
  mudar,
  desativado,
  rotulo = 'Computer use',
  dica = FRASE_DA_CHAVE
}: {
  ligado: boolean
  mudar: (v: boolean) => void
  desativado?: boolean
  rotulo?: string
  dica?: string
}) {
  return (
    <div className="switch-opencode switch-computer">
      <label data-marcado={ligado || undefined} title={dica}>
        <input type="checkbox" role="switch" checked={ligado} onChange={(e) => mudar(e.target.checked)} disabled={desativado} />
        <MousePointerClick size={14} aria-hidden />
        {rotulo}
        <span className="trilho" aria-hidden />
      </label>
    </div>
  )
}

const chaveDaLinha = (l: LinhaDeAcao): string => `${l.sessao}/${l.n}`

/** Junta sem repetir (a mesma linha chega pelo JSONL e pelo canal) e põe as mais novas em cima. */
function juntar(antes: LinhaDeAcao[], novas: LinhaDeAcao[]): LinhaDeAcao[] {
  const porChave = new Map(antes.map((l) => [chaveDaLinha(l), l]))
  for (const l of novas) porChave.set(chaveDaLinha(l), l)
  return [...porChave.values()].sort((a, b) => (a.ts === b.ts ? b.n - a.n : a.ts < b.ts ? 1 : -1)).slice(0, LIMITE)
}

function hora(ts: string): string {
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleTimeString('pt-BR', { hour12: false })
}

/** "ok", "erro" ou a trava que recusou (R1..R9, C4, C10, C11), com o motivo no passar o mouse. */
function Resultado({ linha }: { linha: LinhaDeAcao }) {
  if (linha.resultado === 'ok') return <span className="acao-resultado" data-resultado="ok">ok</span>
  const texto = linha.resultado === 'recusado' ? `recusado${linha.trava ? ` · ${linha.trava}` : ''}` : 'erro'
  return (
    <span className="acao-resultado" data-resultado={linha.resultado} title={linha.motivo ?? undefined}>
      {texto}
    </span>
  )
}

/**
 * A seção do painel com as ações das sessões dadas: na task, o orquestrador e os workers dela (com a coluna "sessão");
 * sem task, só a sessão aberta. Não aparece quando nenhuma delas tem computer use nem ação gravada.
 */
export function AcoesNoComputador({ sessoes }: { sessoes: Sessao[] }) {
  const comComputer = sessoes.filter((s) => s.computer)
  const ids = comComputer.map((s) => s.id)
  const chave = ids.join(',')
  const [linhas, setLinhas] = useState<LinhaDeAcao[]>([])

  useEffect(() => {
    const alvo = new Set(chave ? chave.split(',') : [])
    setLinhas((antes) => antes.filter((l) => alvo.has(l.sessao)))
    if (!alvo.size) return
    let vivo = true
    void Promise.all([...alvo].map((id) => window.orq.acoesDoComputer(id).catch(() => [] as LinhaDeAcao[]))).then((listas) => {
      if (vivo) setLinhas((antes) => juntar(antes, listas.flat()))
    })
    const parar = window.orq.aoAcaoDoComputer((sessao, linha) => {
      if (alvo.has(sessao)) setLinhas((antes) => juntar(antes, [linha]))
    })
    return () => {
      vivo = false
      parar()
    }
  }, [chave])

  const contagem = comComputer.reduce((n, s) => n + (s.computer?.contagem ?? 0), 0)
  const algumaLigada = comComputer.some((s) => s.computer?.ligado || s.computer?.emVigor)
  if (!algumaLigada && !contagem && !linhas.length) return null
  const variasSessoes = comComputer.length > 1
  const nomeDaSessao = new Map(comComputer.map((s) => [s.id, s.papelNoApp ?? s.id]))
  const tituloDaSessao = new Map(comComputer.map((s) => [s.id, `${s.titulo} · ${s.id}`]))

  return (
    <SecaoDoPainel secao="computer" titulo="Ações no computador" resumo={contagem || linhas.length || undefined}>
      {!linhas.length ? (
        <p className="dica">Nenhuma ação ainda. Cada clique, tecla ou leitura de tela do agente aparece aqui.</p>
      ) : (
        <div className="acoes-computer-rolagem">
          <table className="acoes-computer">
            <thead>
              <tr>
                <th scope="col">Hora</th>
                {variasSessoes && <th scope="col">Sessão</th>}
                <th scope="col">Ferramenta</th>
                <th scope="col">App</th>
                <th scope="col">Resultado</th>
                <th scope="col">Entrega</th>
                <th scope="col" className="numero">
                  ms
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={chaveDaLinha(l)} data-resultado={l.resultado}>
                  <td className="mono">{hora(l.ts)}</td>
                  {variasSessoes && <td title={tituloDaSessao.get(l.sessao)}>{nomeDaSessao.get(l.sessao) ?? l.sessao}</td>}
                  <td className="mono">{l.ferramenta}</td>
                  <td title={l.janela ?? undefined}>{l.app ?? '—'}</td>
                  <td>
                    <Resultado linha={l} />
                  </td>
                  <td className="mono">{l.delivery ?? '—'}</td>
                  <td className="mono numero">{l.ms}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SecaoDoPainel>
  )
}
