// Entregas do cartão (M13, U3): a lista que se marca como feita, no diálogo. Cada gesto grava na hora a lista inteira
// com `editar({ entregas })`: marcar, editar o texto (Enter ou sair do campo), tirar ("×") e acrescentar (Enter).
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import {
  type CartaoDoKanban,
  type Entrega,
  LIMITE_DE_ENTREGAS,
  LIMITE_DO_TEXTO_DA_ENTREGA,
  motivoParaRecusarTextoDaEntrega,
  novoIdDeEntrega,
  progressoDasEntregas
} from '@shared/kanban'
import { useKanbanAtual } from './useKanban'

export function Entregas({ cartao }: { cartao: CartaoDoKanban }) {
  const { mudar } = useKanbanAtual()
  const entregas = cartao.entregas ?? []
  const { feitas, total } = progressoDasEntregas(entregas)
  const [nova, setNova] = useState('')
  const cheia = total >= LIMITE_DE_ENTREGAS

  const gravar = (lista: Entrega[]) => mudar({ tipo: 'editar', id: cartao.id, campos: { entregas: lista } })
  const trocar = (id: string, mudanca: Partial<Entrega>) => void gravar(entregas.map((e) => (e.id === id ? { ...e, ...mudanca } : e)))

  const acrescentar = async () => {
    const texto = nova.trim()
    if (cheia || motivoParaRecusarTextoDaEntrega(texto)) return
    const usados = new Set(entregas.map((e) => e.id))
    let id = novoIdDeEntrega()
    while (usados.has(id)) id = novoIdDeEntrega()
    if (await gravar([...entregas, { id, texto, feita: false }])) setNova('')
  }

  return (
    <section className="entregas" aria-label="Entregas">
      <div className="entregas-cabeca">
        <span className="rotulo">Entregas</span>
        {total > 0 && (
          <span className={`progresso-entregas${feitas === total ? ' completo' : ''}`}>
            {feitas}/{total}
          </span>
        )}
      </div>
      {total > 0 && (
        <ul>
          {entregas.map((e) => (
            <ItemDaEntrega key={e.id} entrega={e} marcar={(feita) => trocar(e.id, { feita })} renomear={(texto) => trocar(e.id, { texto })} tirar={() => void gravar(entregas.filter((x) => x.id !== e.id))} />
          ))}
        </ul>
      )}
      <div className="nova-entrega">
        <Plus size={14} aria-hidden />
        <input
          type="text"
          value={nova}
          maxLength={LIMITE_DO_TEXTO_DA_ENTREGA}
          disabled={cheia}
          placeholder={cheia ? `Até ${LIMITE_DE_ENTREGAS} entregas por cartão` : 'Acrescentar entrega (Enter)'}
          aria-label="Nova entrega"
          onChange={(e) => setNova(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void acrescentar()
            } else if (e.key === 'Escape' && nova) {
              // Esc com texto pela metade limpa o campo; vazio, deixa o diálogo fechar.
              e.stopPropagation()
              setNova('')
            }
          }}
        />
      </div>
    </section>
  )
}

function ItemDaEntrega({ entrega, marcar, renomear, tirar }: { entrega: Entrega; marcar(feita: boolean): void; renomear(texto: string): void; tirar(): void }) {
  // O texto em edição fica no campo; grava ao sair dele ou com Enter. Vazio não grava: volta ao que estava.
  const [texto, setTexto] = useState(entrega.texto)
  const [editando, setEditando] = useState(false)
  const valor = editando ? texto : entrega.texto
  const confirmar = () => {
    setEditando(false)
    const limpo = texto.trim()
    if (limpo !== entrega.texto && !motivoParaRecusarTextoDaEntrega(limpo)) renomear(limpo)
  }
  return (
    <li className={entrega.feita ? 'feita' : undefined}>
      <input type="checkbox" checked={entrega.feita} onChange={(e) => marcar(e.target.checked)} aria-label={`Feita: ${entrega.texto}`} />
      <input
        type="text"
        className="texto-da-entrega"
        value={valor}
        maxLength={LIMITE_DO_TEXTO_DA_ENTREGA}
        aria-label="Texto da entrega"
        onFocus={() => {
          setTexto(entrega.texto)
          setEditando(true)
        }}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          } else if (e.key === 'Escape' && texto !== entrega.texto) {
            e.stopPropagation()
            setTexto(entrega.texto)
          }
        }}
      />
      <button type="button" className="botao fantasma icone" onClick={tirar} aria-label={`Tirar a entrega "${entrega.texto}"`} title="Tirar">
        <X size={13} />
      </button>
    </li>
  )
}
