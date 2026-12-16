// P4: com a janela sem foco ou escondida, as animações que nunca terminam (a lâmpada que pulsa, a ponta da varinha,
// as setas do Fluxo, o giro) param onde estão: um atributo no <html> que o estilo.css lê. Com o foco, voltam. Antes,
// cada uma redesenhava a cada quadro mesmo com o Marcus em outra janela, e com vários workers trabalhando eram muitas.

export const ATRIBUTO_SEM_FOCO = 'data-sem-foco'

type Ouvinte = () => void
type ComEventos = { addEventListener(tipo: string, ouvinte: Ouvinte): void; removeEventListener(tipo: string, ouvinte: Ouvinte): void }
type Documento = ComEventos & { hidden: boolean; hasFocus(): boolean; documentElement: { toggleAttribute(nome: string, ligado: boolean): boolean } }

/** Liga o atributo enquanto a janela está sem foco ou escondida. Devolve o desligar (tira os ouvintes e o atributo). */
export function vigiarFocoDaJanela(janela: ComEventos, documento: Documento): () => void {
  let comFoco = documento.hasFocus()
  const aplicar: Ouvinte = () => void documento.documentElement.toggleAttribute(ATRIBUTO_SEM_FOCO, documento.hidden || !comFoco)
  const ganhou: Ouvinte = () => {
    comFoco = true
    aplicar()
  }
  const perdeu: Ouvinte = () => {
    comFoco = false
    aplicar()
  }
  janela.addEventListener('focus', ganhou)
  janela.addEventListener('blur', perdeu)
  documento.addEventListener('visibilitychange', aplicar)
  aplicar()
  return () => {
    janela.removeEventListener('focus', ganhou)
    janela.removeEventListener('blur', perdeu)
    documento.removeEventListener('visibilitychange', aplicar)
    documento.documentElement.toggleAttribute(ATRIBUTO_SEM_FOCO, false)
  }
}
