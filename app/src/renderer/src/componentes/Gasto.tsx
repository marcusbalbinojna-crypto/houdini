// Modo de gasto da conversa (MODOS_DE_GASTO): a etiqueta que aparece no Quadro, na lista e no cabeçalho, o seletor
// com o resumo do perfil da janela Nova conversa e a troca no cabeçalho da conversa (U4). Os textos vêm de
// @shared/gasto; aqui só o desenho.
import { Repeat } from 'lucide-react'
import { useEffect, useState } from 'react'
import { GASTOS, type Gasto, ROTULO_DO_GASTO, ehGasto, resumoDoOrquestrador, resumoDoPerfil } from '@shared/gasto'
import type { Entrega } from '@shared/protocolo'
import { mensagemDeErro, useOrq } from '../estado'

/** Uma cor por modo, a mesma nos três lugares (S2). Conversa sem modo: nada (D-008). */
export function EtiquetaDoGasto({ gasto }: { gasto: Gasto | null | undefined }) {
  if (!gasto) return null
  return (
    <span className="etiqueta-gasto" data-gasto={gasto} title={`Modo de gasto: ${ROTULO_DO_GASTO[gasto]}`}>
      {ROTULO_DO_GASTO[gasto]}
    </span>
  )
}

/** Grupo de rádios Ultra Econômico / Econômico / Padrão / Máximo / All In, do mais barato ao mais caro (M1). */
export function SeletorDeGasto({ valor, mudar, desativado }: { valor: Gasto; mudar: (g: Gasto) => void; desativado?: boolean }) {
  return (
    <div className="seletor-gasto" role="radiogroup" aria-labelledby="rotulo-gasto">
      {GASTOS.map((g) => (
        <label key={g} data-gasto={g} data-marcado={g === valor || undefined}>
          <input type="radio" name="gasto" value={g} checked={g === valor} onChange={() => mudar(g)} disabled={desativado} />
          {ROTULO_DO_GASTO[g]}
        </label>
      ))}
    </div>
  )
}

/** O perfil do modo numa linha (S1), tirado da tabela de @shared/gasto. `soOrquestrador`: com o Modo OpenCode. */
export function ResumoDoPerfil({ gasto, soOrquestrador = false }: { gasto: Gasto; soOrquestrador?: boolean }) {
  return (
    <span className="resumo-perfil" aria-live="polite">
      {soOrquestrador ? resumoDoOrquestrador(gasto) : resumoDoPerfil(gasto)}
    </span>
  )
}

/** O que o Marcus lê depois de trocar (M20): avisado agora ou na fila, com o motivo quando não é o de sempre. */
export function textoDaTroca(gasto: Gasto, entrega: Entrega): string {
  const trocado = `Modo de gasto trocado para ${ROTULO_DO_GASTO[gasto]}`
  if (entrega.aviso === 'entregue') return `${trocado}; o orquestrador foi avisado.`
  // Motivo que já diz quando o aviso sai (orquestrador fechado): ele sozinho, sem repetir (M20).
  if (entrega.motivo?.includes('o aviso sai quando') && !entrega.motivo.endsWith('o aviso sai quando ele parar')) return `${trocado}; ${entrega.motivo}.`
  const motivo = entrega.motivo && !entrega.motivo.endsWith('o aviso sai quando ele parar') ? ` (${entrega.motivo})` : ''
  return `${trocado}; o aviso sai quando ele parar${motivo}.`
}

/**
 * Troca do modo no cabeçalho da conversa do orquestrador (M15, Decisão 80). Vale para os próximos workers; o processo
 * vivo continua no modelo e effort em que abriu até ser retomado. Conversa sem modo mostra "sem modo" até a escolha
 * (Decisão 83). "aviso na fila" enquanto o orquestrador não souber da troca (M20).
 */
export function TrocarGasto({ projetoId, conversa, gasto, avisoPendente }: { projetoId: string; conversa: string; gasto: Gasto | null; avisoPendente: boolean }) {
  const { avisar } = useOrq()
  const [valor, setValor] = useState<string>(gasto ?? '')
  const [enviando, setEnviando] = useState(false)
  useEffect(() => setValor(gasto ?? ''), [gasto])

  async function trocar() {
    if (!ehGasto(valor)) return
    setEnviando(true)
    try {
      const entrega = await window.orq.trocarGasto(projetoId, conversa, valor)
      avisar(textoDaTroca(valor, entrega), entrega.aviso === 'entregue' ? 'ok' : 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <span className="trocar-gasto" data-gasto={ehGasto(valor) ? valor : undefined}>
      <label className="sr" htmlFor={`gasto-${conversa}`}>
        Modo de gasto da conversa
      </label>
      <select
        id={`gasto-${conversa}`}
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        disabled={enviando}
        title="Modo de gasto da conversa: vale para os próximos workers; o orquestrador passa a ele quando for retomado"
      >
        {!gasto && (
          <option value="" disabled>
            sem modo
          </option>
        )}
        {GASTOS.map((g) => (
          <option key={g} value={g}>
            {ROTULO_DO_GASTO[g]}
          </option>
        ))}
      </select>
      <button type="button" className="botao pequeno" disabled={!ehGasto(valor) || valor === gasto || enviando} onClick={() => void trocar()}>
        <Repeat size={12} aria-hidden />
        Trocar
      </button>
      {avisoPendente && (
        <span className="aviso-na-fila" role="status" title="O orquestrador ainda não sabe da troca; o aviso sai quando ele parar">
          aviso na fila
        </span>
      )}
    </span>
  )
}
