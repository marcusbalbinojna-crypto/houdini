// Modo OpenCode da conversa (task modo-opencode-nas-conversas): o switch da janela Nova conversa, a etiqueta que
// aparece ao lado da do modo de gasto e a logo. Os textos vêm de @shared/modoOpencode; aqui só o desenho.
//
// A logo é a marca oficial do OpenCode (`packages/identity/mark.svg` do repositório anomalyco/opencode, licença MIT),
// guardada como veio em app/resources/logo/opencode-mark.svg e opencode-mark-light.svg. Aqui ficam os mesmos dois
// caminhos, sem o fundo quadrado: a moldura na cor do texto e o bloco de dentro apagado, como nas duas versões
// oficiais (branco e cinza no escuro, preto e cinza claro no claro), então serve aos dois temas.
import { ROTULO_DO_MODO_OPENCODE, ROTULO_DO_ORQUESTRADOR_NO_OPENCODE, dicaDoModoOpencode, dicaDoOrquestradorNoOpencode, resumoDoModoOpencode } from '@shared/modoOpencode'

const MOLDURA = 'M384 416H128V96H384V416ZM320 160H192V352H320V160Z'
const BLOCO = 'M320 224V352H192V224H320Z'

const DICA = dicaDoModoOpencode()
const DICA_DO_ORQUESTRADOR = dicaDoOrquestradorNoOpencode()

export function LogoDoOpencode({ tamanho = 12, titulo }: { tamanho?: number; titulo?: string }) {
  return (
    <svg className="logo-opencode" viewBox="96 96 320 320" width={tamanho} height={tamanho} role="img" aria-label={titulo ?? ROTULO_DO_MODO_OPENCODE}>
      {titulo && <title>{titulo}</title>}
      <path d={BLOCO} fill="currentColor" opacity={0.35} />
      <path d={MOLDURA} fill="currentColor" fillRule="evenodd" clipRule="evenodd" />
    </svg>
  )
}

/** Ao lado da etiqueta do modo de gasto (Quadro, lista, cabeçalho). Conversa sem o modo: nada. */
export function EtiquetaDoOpencode({ ligado }: { ligado: boolean | undefined }) {
  if (!ligado) return null
  return (
    <span className="etiqueta-opencode" title={DICA}>
      <LogoDoOpencode tamanho={11} />
      {ROTULO_DO_MODO_OPENCODE}
    </span>
  )
}

/** O switch da janela Nova conversa, no mesmo desenho do seletor de gasto ao lado. Começa desligado a cada abertura. */
export function SwitchDoOpencode({ ligado, mudar, desativado }: { ligado: boolean; mudar: (v: boolean) => void; desativado?: boolean }) {
  return (
    <div className="switch-opencode">
      <label data-marcado={ligado || undefined} title={DICA}>
        <input type="checkbox" role="switch" checked={ligado} onChange={(e) => mudar(e.target.checked)} disabled={desativado} />
        <LogoDoOpencode tamanho={14} />
        {ROTULO_DO_MODO_OPENCODE}
        <span className="trilho" aria-hidden />
      </label>
    </div>
  )
}

/**
 * O interruptor experimental do ensaio fechado: abre o orquestrador da conversa no OpenCode. Mesmo desenho e logo do
 * switch do Modo OpenCode, separado dele. Começa desligado a cada abertura.
 */
export function SwitchDoOrquestradorNoOpencode({ ligado, mudar, desativado }: { ligado: boolean; mudar: (v: boolean) => void; desativado?: boolean }) {
  return (
    <div className="switch-opencode">
      <label data-marcado={ligado || undefined} title={DICA_DO_ORQUESTRADOR}>
        <input type="checkbox" role="switch" checked={ligado} onChange={(e) => mudar(e.target.checked)} disabled={desativado} />
        <LogoDoOpencode tamanho={14} />
        {ROTULO_DO_ORQUESTRADOR_NO_OPENCODE}
        <span className="trilho" aria-hidden />
      </label>
    </div>
  )
}

/** A linha de baixo do interruptor ligado: o modelo e o que fica sem dado. */
export function ResumoDoOrquestradorNoOpencode() {
  return (
    <span className="resumo-perfil" aria-live="polite">
      {DICA_DO_ORQUESTRADOR}
    </span>
  )
}

/** Os modelos de cada trabalho numa linha, tirados da tabela de @shared/modoOpencode. */
export function ResumoDoModoOpencode() {
  return (
    <span className="resumo-perfil" aria-live="polite">
      {resumoDoModoOpencode()}
    </span>
  )
}
