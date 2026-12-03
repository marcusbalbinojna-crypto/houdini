// Kanban (DESIGN_KANBAN_DE_PROJETOS): um projeto por vez, escolhido no seletor e lembrado pelo caminho da pasta, com
// quatro colunas fixas de cartões gravados em <projeto>/.claude/orq/kanban/. Nada aqui abre terminal, conversa,
// orquestrador ou worker (M6): cada gesto só grava o arquivo do kanban.
import { PointerActivationConstraints, PointerSensor } from '@dnd-kit/dom'
import { DragDropProvider } from '@dnd-kit/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { COLUNAS_DO_KANBAN, mesmoCaminho } from '@shared/kanban'
import type { ProjetoNaTela } from '@shared/protocolo'
import { LogoDoProjeto } from '../componentes/LogoDoProjeto'
import { ColunaDoKanban } from '../componentes/kanban/ColunaDoKanban'
import { operacaoDoArraste } from '../componentes/kanban/arrastar'
import { KanbanContexto, useKanban } from '../componentes/kanban/useKanban'
import { useOrq } from '../estado'

const comMaiuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1)

/** Onde o ponteiro não pega o cartão: campos e o "Mover para…". O título (botão) pega, mas só depois de 8 px. */
const NAO_ARRASTA = 'input, select, textarea, a[href], [contenteditable]:not([contenteditable="false"])'

/**
 * Sensores (Decisão 120): o de teclado como vem; o de ponteiro só depois de 8 px, para o clique no título continuar
 * abrindo o cartão, e sem nascer em campos nem no seletor de coluna.
 */
const PONTEIRO = PointerSensor.configure({
  activationConstraints: [new PointerActivationConstraints.Distance({ value: 8 })],
  preventActivation: (evento) => evento.target instanceof Element && Boolean(evento.target.closest(NAO_ARRASTA))
})
const sensores: Parameters<typeof DragDropProvider>[0]['sensors'] = (padrao) => [...padrao.filter((s) => s !== PointerSensor), PONTEIRO]

export function Kanban() {
  const { estado, nav, kanbanProjeto, escolherProjetoDoKanban, abrirProjetos } = useOrq()
  const projetos = useMemo(() => estado?.projetos ?? [], [estado?.projetos])

  // O guardado (pelo caminho); sem ele, o da sessão escolhida em Conversas, depois o primeiro com pasta (S1).
  const guardado = projetos.find((p) => mesmoCaminho(p.caminho, kanbanProjeto)) ?? null
  const daSessao = estado?.sessoes.find((s) => s.id === nav.sessao)?.projetoId
  const sugerido = projetos.find((p) => p.id === daSessao && p.pastaExiste) ?? projetos.find((p) => p.pastaExiste) ?? projetos[0] ?? null
  const projeto: ProjetoNaTela | null = guardado ?? sugerido

  // Primeira vez na aba: a sugestão vira a escolha, para a aba reabrir no mesmo projeto. Um caminho guardado que saiu da
  // lista continua guardado: adicionar a pasta de novo reencontra o kanban (M7).
  useEffect(() => {
    if (!kanbanProjeto && sugerido) escolherProjetoDoKanban(sugerido.caminho)
  }, [kanbanProjeto, sugerido, escolherProjetoDoKanban])

  // Remontagem da grade a cada soltura que vira operação. O reordenar otimista do @dnd-kit move o <li> do cartão no DOM
  // (de uma coluna para outra, inclusive); o React, que não sabe disso, tentaria tirá-lo da lista antiga e quebraria
  // ("removeChild"). Com a grade nova, o React só tira a grade velha inteira. O foco volta ao cartão (teclado).
  // A troca da grade e a operação otimista vão no mesmo commit, síncrono (flushSync): o @dnd-kit chama o onDragEnd
  // dentro de um startTransition, e a resposta da gravação, urgente, poderia passar na frente da grade nova.
  const [geracao, setGeracao] = useState(0)
  const focarDepois = useRef<string | null>(null)
  useEffect(() => {
    const id = focarDepois.current
    focarDepois.current = null
    if (id) document.querySelector<HTMLElement>(`.colunas.kanban [data-cartao="${CSS.escape(id)}"]`)?.focus()
  }, [geracao])

  const semPasta = Boolean(projeto && !projeto.pastaExiste)
  const leitura = useKanban(projeto && !semPasta ? projeto : null)
  const valor = useMemo(
    () => (projeto && leitura.kanban ? { projeto, kanban: leitura.kanban, mudar: leitura.mudar } : null),
    [projeto, leitura.kanban, leitura.mudar]
  )

  return (
    <div className="quadro kanban">
      <div className="quadro-barra">
        {projeto && <LogoDoProjeto projeto={projeto} tamanho="medio" />}
        <label className="sr" htmlFor="kanban-projeto">
          Projeto do kanban
        </label>
        <select
          id="kanban-projeto"
          value={projeto?.id ?? ''}
          onChange={(e) => {
            const escolhido = projetos.find((p) => p.id === e.target.value)
            if (escolhido) escolherProjetoDoKanban(escolhido.caminho)
          }}
          disabled={!projetos.length}
        >
          {!projetos.length && <option value="">Nenhum projeto</option>}
          {projetos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.pastaExiste ? p.nome : `${p.nome} (pasta não encontrada)`}
            </option>
          ))}
        </select>
        {leitura.arquivo && !leitura.erro && (
          <span className="dica kanban-arquivo" title={leitura.arquivo}>
            Gravado só nesta máquina, na pasta do projeto, fora do git
          </span>
        )}
      </div>
      {!projetos.length && (
        <div className="faixa info">
          <span className="faixa-texto">Adicione a pasta de um projeto para começar um kanban.</span>
          <button type="button" className="botao pequeno" onClick={() => abrirProjetos(true)}>
            Projetos
          </button>
        </div>
      )}
      {semPasta && projeto && (
        <div className="faixa erro" role="alert">
          <span className="faixa-texto">
            A pasta deste projeto não foi encontrada ({projeto.caminho}). Ela foi renomeada, apagada ou está num disco desligado.
          </span>
        </div>
      )}
      {leitura.erro && (
        <div className="faixa erro" role="alert">
          {/* Com `arquivo`, o problema é o kanban.json (M9); sem, a leitura foi recusada antes (pasta, projeto). */}
          <span className="faixa-texto">
            {comMaiuscula(leitura.erro)}
            {leitura.arquivo ? '. Nada será gravado nele até ele ser corrigido ou apagado.' : ''}
          </span>
        </div>
      )}
      {leitura.carregando && <span className="dica kanban-carregando">Lendo o kanban…</span>}
      {valor && (
        <KanbanContexto.Provider value={valor}>
          <DragDropProvider
            sensors={sensores}
            onDragEnd={(evento) => {
              // Esc (ou o arraste cancelado de outro jeito): o @dnd-kit devolve o cartão e nada é gravado.
              if (evento.canceled) return
              const { source, target } = evento.operation
              const op = operacaoDoArraste(source, target)
              if (!op) return
              const elemento = source?.element
              focarDepois.current = elemento && elemento.contains(document.activeElement) ? op.id : null
              // A mesma operação otimista do "Mover para…": se a gravação falhar, a tela volta ao disco e avisa (M12).
              flushSync(() => {
                setGeracao((g) => g + 1)
                void valor.mudar(op)
              })
            }}
          >
            <div className="colunas kanban" key={geracao}>
              {COLUNAS_DO_KANBAN.map((coluna) => (
                <ColunaDoKanban key={coluna} coluna={coluna} />
              ))}
            </div>
          </DragDropProvider>
        </KanbanContexto.Provider>
      )}
    </div>
  )
}
