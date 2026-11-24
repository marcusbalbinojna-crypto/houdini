// Modo de gasto da conversa (MODOS_DE_GASTO): a etiqueta que aparece no Quadro, na lista e no cabeçalho, e o seletor
// com o resumo do perfil da janela Nova conversa. Os textos vêm de @shared/gasto; aqui só o desenho.
import { GASTOS, type Gasto, ROTULO_DO_GASTO, resumoDoPerfil } from '@shared/gasto'

/** Uma cor por modo, a mesma nos três lugares (S2). Conversa sem modo: nada (D-008). */
export function EtiquetaDoGasto({ gasto }: { gasto: Gasto | null | undefined }) {
  if (!gasto) return null
  return (
    <span className="etiqueta-gasto" data-gasto={gasto} title={`Modo de gasto: ${ROTULO_DO_GASTO[gasto]}`}>
      {ROTULO_DO_GASTO[gasto]}
    </span>
  )
}

/** Grupo de rádios Econômico / Padrão / All In (M1). */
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

/** O perfil do modo numa linha (S1), tirado da tabela de @shared/gasto. */
export function ResumoDoPerfil({ gasto }: { gasto: Gasto }) {
  return (
    <span className="resumo-perfil" aria-live="polite">
      {resumoDoPerfil(gasto)}
    </span>
  )
}
