// Detalhe do cartão (M4, S4): a descrição em markdown formatada, editar título e descrição, excluir com confirmação na
// própria janela e as datas de criação, edição e movimento. Desenhado num portal, fora do cartão, para não depender de
// transformações do cartão (o arrastar de U2 move o cartão por `transform`).
import { Pencil, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { type CamposEditaveis, LIMITE_DA_DESCRICAO, LIMITE_DO_TITULO, TITULO_DA_COLUNA, motivoParaRecusarDescricao, motivoParaRecusarTitulo } from '@shared/kanban'
import { Markdown } from '../basicos'
import { useKanbanAtual } from './useKanban'

type Modo = 'ver' | 'editar' | 'excluir'

const dataHora = (iso: string): string => {
  const data = new Date(iso)
  return Number.isNaN(data.getTime()) ? iso : data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

export function DialogoDoCartao({ id, fechar }: { id: string; fechar(): void }) {
  const { kanban, mudar } = useKanbanAtual()
  const cartao = kanban.cartoes.find((c) => c.id === id) ?? null
  const [modo, setModo] = useState<Modo>('ver')
  const [titulo, setTitulo] = useState(cartao?.titulo ?? '')
  const [descricao, setDescricao] = useState(cartao?.descricao ?? '')
  const [gravando, setGravando] = useState(false)

  const campos: CamposEditaveis = {}
  if (cartao && titulo.trim() !== cartao.titulo) campos.titulo = titulo.trim()
  if (cartao && descricao !== cartao.descricao) campos.descricao = descricao
  const mudou = Object.keys(campos).length > 0
  const motivo = motivoParaRecusarTitulo(titulo.trim()) ?? motivoParaRecusarDescricao(descricao)

  // Esc: no meio da edição ou da confirmação, volta a ver; vendo, fecha.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      if (modo === 'ver' || (modo === 'editar' && !mudou)) fechar()
      else setModo('ver')
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [modo, mudou, fechar])

  // O cartão saiu do kanban (excluído aqui ou relido do disco): a janela fecha.
  useEffect(() => {
    if (!cartao) fechar()
  }, [cartao, fechar])
  if (!cartao) return null

  const editar = () => {
    setTitulo(cartao.titulo)
    setDescricao(cartao.descricao)
    setModo('editar')
  }
  const salvar = async () => {
    if (!mudou || motivo || gravando) return
    setGravando(true)
    const ok = await mudar({ tipo: 'editar', id, campos })
    setGravando(false)
    if (ok) setModo('ver')
  }
  const excluir = async () => {
    setGravando(true)
    const ok = await mudar({ tipo: 'excluir', id })
    setGravando(false)
    if (ok) fechar()
  }

  return createPortal(
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && modo === 'ver' && fechar()}>
      <div className="dialogo largo dialogo-cartao" role="dialog" aria-modal="true" aria-labelledby="titulo-do-cartao">
        <header>
          <h2 id="titulo-do-cartao">{modo === 'editar' ? 'Editar cartão' : cartao.titulo}</h2>
          <button type="button" className="botao fantasma icone" onClick={fechar} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          {modo === 'editar' ? (
            <>
              <div className="campo">
                <label className="rotulo" htmlFor="cartao-titulo">
                  Título
                </label>
                <input
                  id="cartao-titulo"
                  type="text"
                  autoFocus
                  value={titulo}
                  maxLength={LIMITE_DO_TITULO}
                  onChange={(e) => setTitulo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void salvar()
                  }}
                />
              </div>
              <div className="campo">
                <label className="rotulo" htmlFor="cartao-descricao">
                  Descrição <span className="dica">(markdown)</span>
                </label>
                <textarea
                  id="cartao-descricao"
                  value={descricao}
                  maxLength={LIMITE_DA_DESCRICAO}
                  placeholder="Detalhes, links, o que precisa ser entregue…"
                  onChange={(e) => setDescricao(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void salvar()
                  }}
                />
              </div>
            </>
          ) : (
            <>
              <div className="linha-do-cartao">
                <span className="etiqueta">{TITULO_DA_COLUNA[cartao.coluna]}</span>
              </div>
              {cartao.descricao.trim() ? <Markdown texto={cartao.descricao} /> : <span className="dica">Sem descrição.</span>}
            </>
          )}
          <p className="datas-do-cartao">
            Criado em {dataHora(cartao.criadoEm)} · editado em {dataHora(cartao.editadoEm)} · movido em {dataHora(cartao.movidoEm)}
          </p>
        </div>
        <footer>
          {modo === 'ver' && (
            <>
              <button type="button" className="botao fantasma" onClick={() => setModo('excluir')} style={{ marginRight: 'auto' }}>
                <Trash2 size={14} aria-hidden />
                Excluir
              </button>
              <button type="button" className="botao primario" onClick={editar}>
                <Pencil size={14} aria-hidden />
                Editar
              </button>
            </>
          )}
          {modo === 'editar' && (
            <>
              {motivo && mudou && (
                <span className="motivo" style={{ marginRight: 'auto' }}>
                  {motivo.charAt(0).toUpperCase() + motivo.slice(1)}.
                </span>
              )}
              <button type="button" className="botao fantasma" onClick={() => setModo('ver')} disabled={gravando}>
                Cancelar
              </button>
              <button type="button" className="botao primario" onClick={() => void salvar()} disabled={!mudou || Boolean(motivo) || gravando}>
                Salvar
                <kbd className="mono" style={{ opacity: 0.6, fontSize: 11 }}>
                  Ctrl+Enter
                </kbd>
              </button>
            </>
          )}
          {modo === 'excluir' && (
            <>
              <span className="motivo" style={{ marginRight: 'auto' }}>
                Excluir este cartão? Não dá para desfazer.
              </span>
              <button type="button" className="botao fantasma" onClick={() => setModo('ver')} disabled={gravando}>
                Cancelar
              </button>
              <button type="button" className="botao atencao" onClick={() => void excluir()} disabled={gravando} autoFocus>
                <Trash2 size={14} aria-hidden />
                Excluir de vez
              </button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body
  )
}
