// Kanban (DESIGN_KANBAN_DE_PROJETOS): um projeto por vez, escolhido no seletor e lembrado pelo caminho da pasta, com
// quatro colunas fixas de cartões gravados em <projeto>/.claude/orq/kanban/. Nada aqui abre terminal, conversa,
// orquestrador ou worker (M6): cada gesto só grava o arquivo do kanban.
import { useEffect, useMemo } from 'react'
import { COLUNAS_DO_KANBAN, mesmoCaminho } from '@shared/kanban'
import type { ProjetoNaTela } from '@shared/protocolo'
import { LogoDoProjeto } from '../componentes/LogoDoProjeto'
import { ColunaDoKanban } from '../componentes/kanban/ColunaDoKanban'
import { KanbanContexto, useKanban } from '../componentes/kanban/useKanban'
import { useOrq } from '../estado'

const comMaiuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1)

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
          <div className="colunas kanban">
            {COLUNAS_DO_KANBAN.map((coluna) => (
              <ColunaDoKanban key={coluna} coluna={coluna} />
            ))}
          </div>
        </KanbanContexto.Provider>
      )}
    </div>
  )
}
