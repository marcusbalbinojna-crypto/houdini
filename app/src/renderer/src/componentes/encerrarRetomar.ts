// Encerrar e retomar uma sessão do app, como o cabeçalho da conversa sempre fez, agora também no menu de botão direito
// da lista. Encerrar pede um segundo clique em até 4 s; Retomar avisa o motivo quando não dá.
import { useEffect, useState } from 'react'
import { mensagemDeErro, useOrq } from '../estado'

export function useEncerrarRetomar(sessao: string) {
  const { avisar } = useOrq()
  const [confirmarEncerrar, setConfirmarEncerrar] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    if (!confirmarEncerrar) return
    const espera = setTimeout(() => setConfirmarEncerrar(false), 4000)
    return () => clearTimeout(espera)
  }, [confirmarEncerrar])

  async function retomar() {
    setOcupado(true)
    try {
      const r = await window.orq.retomarSessao(sessao)
      if (!r.ok) avisar(r.motivo ?? 'Não foi possível retomar.', 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }

  /** Primeiro clique: só arma a confirmação. Segundo, em até 4 s: encerra só esta sessão. */
  async function encerrar() {
    if (!confirmarEncerrar) return setConfirmarEncerrar(true)
    setConfirmarEncerrar(false)
    try {
      await window.orq.encerrarTerminal(sessao)
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    }
  }

  return { confirmarEncerrar, ocupado, retomar, encerrar }
}
