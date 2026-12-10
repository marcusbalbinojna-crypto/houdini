// A faixa do mouse (DESIGN_COMPUTER_USE_NO_APP, C12): fixa no topo enquanto uma sessão tem a vez do mouse e do
// teclado reais, com quem é e o "Parar" daquela sessão (C10).
import { MousePointer2 } from 'lucide-react'
import { useState } from 'react'
import { mensagemDeErro, useOrq } from '../estado'

export function FaixaDoMouse() {
  const { estado, avisar } = useOrq()
  const [ocupado, setOcupado] = useState(false)
  const dono = estado?.computer?.mouse
  if (!dono) return null
  async function parar(sessao: string): Promise<void> {
    setOcupado(true)
    try {
      const r = await window.orq.pararComputer(sessao)
      if (!r.ok) avisar(r.motivo ?? 'Não deu para parar o computer use desta sessão.', 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <div className="faixa atencao faixa-do-mouse" role="status">
      <MousePointer2 size={15} aria-hidden />
      <span>O agente está usando o mouse e o teclado ({dono.quem})</span>
      <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => void parar(dono.sessao)} title="Para o computer use desta sessão; a ação em curso termina">
        Parar
      </button>
    </div>
  )
}
