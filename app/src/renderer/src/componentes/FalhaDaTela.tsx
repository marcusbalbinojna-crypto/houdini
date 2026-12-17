// Mapa do congelamento, seção 6: sem um boundary, um erro no render desmontava a árvore inteira e sobrava o fundo
// escuro, sem saída (o `setMenu(null)` tira até o Ctrl+R). Aqui o erro vira uma tela com "Recarregar a tela", que pede
// ao main um `webContents.reload()`: o main, o motor e os terminais seguem, e a tela nova pede o estado inteiro.
import { Component, type ErrorInfo, type ReactNode } from 'react'

/** O texto do erro que vai à tela e ao diário do main: a mensagem, sem a pilha, com teto. */
export function textoDoErro(erro: unknown): string {
  const texto = erro instanceof Error ? erro.message || erro.name : typeof erro === 'string' ? erro : 'erro desconhecido'
  return texto.slice(0, 500)
}

/** Pede ao main que recarregue a tela; fora do Electron (sem a ponte), recarrega a página. */
export function recarregarATela(motivo: string): void {
  if (typeof window !== 'undefined' && window.orq?.recarregarTela) window.orq.recarregarTela(motivo)
  else location.reload()
}

type Estado = { erro: string | null }

export class FalhaDaTela extends Component<{ children: ReactNode }, Estado> {
  state: Estado = { erro: null }

  static getDerivedStateFromError(erro: unknown): Estado {
    return { erro: textoDoErro(erro) }
  }

  componentDidCatch(erro: unknown, info: ErrorInfo): void {
    console.error('[orquestrador] a tela caiu', erro, info.componentStack)
  }

  render(): ReactNode {
    const { erro } = this.state
    if (erro === null) return this.props.children
    return (
      <div role="alert" style={{ display: 'grid', placeItems: 'center', height: '100vh', padding: 24 }}>
        <div style={{ display: 'grid', gap: 12, maxWidth: 520, textAlign: 'center' }}>
          <p style={{ margin: 0, color: 'var(--texto)' }}>A tela do Houdini encontrou um erro e parou.</p>
          <p style={{ margin: 0, color: 'var(--texto-3)', fontSize: 12, overflowWrap: 'anywhere' }}>{erro}</p>
          <div>
            <button type="button" className="botao primario" onClick={() => recarregarATela(erro)}>
              Recarregar a tela
            </button>
          </div>
        </div>
      </div>
    )
  }
}
