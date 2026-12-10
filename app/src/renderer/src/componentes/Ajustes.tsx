// Ajustes (engrenagem do topo): as escolhas de como o app se apresenta, em linguagem simples. Cada escolha grava na
// hora nas preferências; não há botão de salvar. Hoje: a vista com que as sessões abrem, o painel lateral da task e o
// computer use (a lista "Sempre permitir", DESIGN_COMPUTER_USE_NO_APP C6).
import { LoaderCircle, MessageSquare, PanelRightClose, PanelRightOpen, Play, TerminalSquare, Trash2, X } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import type { AppAberto, AppPermitido, ResultadoDoSemprePermitir } from '@shared/computer'
import { mensagemDeErro, useOrq } from '../estado'

type Opcao<T extends string> = { valor: T; titulo: string; texto: string; icone: ReactNode }

/** Grupo de opções em cartões: um rádio de verdade por opção, para teclado e leitor de tela. */
function Escolha<T extends string>({ titulo, dica, valor, opcoes, aoMudar }: { titulo: string; dica: string; valor: T; opcoes: Opcao<T>[]; aoMudar(valor: T): void }) {
  const id = useId()
  return (
    <fieldset className="ajuste">
      <legend className="ajuste-titulo">{titulo}</legend>
      <p className="ajuste-dica" id={`${id}-dica`}>
        {dica}
      </p>
      <div className="ajuste-opcoes">
        {opcoes.map((o) => (
          <label key={o.valor} className="ajuste-opcao">
            <input type="radio" name={id} value={o.valor} checked={valor === o.valor} onChange={() => aoMudar(o.valor)} aria-describedby={`${id}-dica`} />
            <span className="ajuste-icone" aria-hidden>
              {o.icone}
            </span>
            <span className="ajuste-texto">
              <span className="ajuste-nome">{o.titulo}</span>
              <span className="ajuste-explica">{o.texto}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * Computer use (C6, R2, R8): os apps que qualquer sessão com computer use controla sem pedir. A validação (lista negada,
 * pastas do Houdini, cliente remoto com o título) é do processo principal: a recusa volta com o motivo. Os apps que
 * entraram na lista com o Houdini fechado esperam aqui o "Permitir sempre" ou o "Descartar" (Decisão 151).
 */
function SecaoDoComputer() {
  const { estado, avisar } = useOrq()
  const id = useId()
  const computer = estado?.computer
  const [ocupado, setOcupado] = useState(false)
  const [abertos, setAbertos] = useState<AppAberto[] | null>(null)
  const [escolhido, setEscolhido] = useState('')
  const [digitado, setDigitado] = useState('')
  if (!computer) return null
  const lista = computer.semprePermitidos

  async function rodar(acao: () => Promise<ResultadoDoSemprePermitir>, aoGravar?: () => void): Promise<void> {
    setOcupado(true)
    try {
      const r = await acao()
      if (!r.ok) avisar(r.motivo ?? 'A lista não foi gravada.', 'erro')
      else aoGravar?.()
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  const gravar = (nova: AppPermitido[], aoGravar?: () => void) => rodar(() => window.orq.salvarSemprePermitidos(nova), aoGravar)
  async function verAbertos(): Promise<void> {
    setOcupado(true)
    try {
      setAbertos(await window.orq.appsAbertos())
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }
  function acrescentar(app: AppPermitido): void {
    if (lista.some((a) => a.executavel.toLowerCase() === app.executavel.toLowerCase())) {
      avisar(`${app.nome} já está na lista.`, 'neutro')
      return
    }
    void gravar([...lista, app], () => {
      setEscolhido('')
      setDigitado('')
    })
  }
  const aberto = abertos?.find((a) => `${a.executavel}|${a.titulo}` === escolhido)
  // Os cartões "Permitir nesta conversa" (U2) ficam na conversa dona; aqui, só os que entraram fora do Houdini.
  const foraDoHoudini = computer.pendentes.filter((p) => p.tipo === 'fora-do-houdini')

  return (
    <fieldset className="ajuste ajuste-computer">
      <legend className="ajuste-titulo">Computer use</legend>
      <p className="ajuste-dica" id={`${id}-dica`}>
        Apps que as sessões com computer use controlam sem pedir. O terminal, o PowerShell, o Editor do Registro e o próprio Houdini nunca entram.
      </p>
      {foraDoHoudini.length > 0 && (
        <ul className="computer-pendentes" aria-label="Apps esperando você">
          {foraDoHoudini.map((p) => (
            <li key={p.id} className="cartao atencao">
              <span className="texto">
                <b>Sempre permitir {p.app.nome}?</b> Este app entrou na lista fora do Houdini.
                <span className="mono dica"> {p.app.executavel}</span>
              </span>
              <span className="acoes">
                <button type="button" className="botao primario pequeno" disabled={ocupado} onClick={() => void rodar(() => window.orq.responderPendenteDoComputer(p.id, true))}>
                  Permitir sempre
                </button>
                <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => void rodar(() => window.orq.responderPendenteDoComputer(p.id, false))}>
                  Descartar
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {lista.length ? (
        <ul className="computer-permitidos" aria-label="Sempre permitir" aria-describedby={`${id}-dica`}>
          {lista.map((a) => (
            <li key={a.executavel}>
              <span className="computer-app">{a.nome}</span>
              {a.nome !== a.executavel && <span className="mono dica">{a.executavel}</span>}
              <button
                type="button"
                className="botao fantasma icone pequeno"
                disabled={ocupado}
                onClick={() => void gravar(lista.filter((x) => x.executavel !== a.executavel))}
                aria-label={`Tirar ${a.nome} da lista`}
                title="Tirar da lista"
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dica">Nenhum app na lista. Sem ela, o agente não controla app nenhum.</p>
      )}
      <div className="computer-acrescentar">
        {abertos ? (
          <>
            <select value={escolhido} onChange={(e) => setEscolhido(e.target.value)} disabled={ocupado} aria-label="Apps abertos agora">
              <option value="">{abertos.length ? 'Escolha um app aberto…' : 'Nenhum app aberto que possa entrar'}</option>
              {abertos.map((a) => (
                <option key={`${a.executavel}|${a.titulo}`} value={`${a.executavel}|${a.titulo}`}>
                  {a.nome} · {a.titulo}
                </option>
              ))}
            </select>
            <button type="button" className="botao pequeno" disabled={ocupado || !aberto} onClick={() => aberto && acrescentar({ executavel: aberto.executavel, nome: aberto.nome })}>
              Acrescentar
            </button>
          </>
        ) : (
          <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => void verAbertos()}>
            {ocupado && <LoaderCircle size={14} className="girando" aria-hidden />}
            Escolher entre os apps abertos
          </button>
        )}
      </div>
      <form
        className="computer-acrescentar"
        onSubmit={(e) => {
          e.preventDefault()
          const executavel = digitado.trim()
          if (executavel) acrescentar({ executavel, nome: executavel })
        }}
      >
        <input
          type="text"
          value={digitado}
          onChange={(e) => setDigitado(e.target.value)}
          placeholder="ou digite o executável (excel, calculatorapp)"
          aria-label="Executável do app"
          title="O nome do executável, sem .exe. Para a Conexão de Área de Trabalho Remota: mstsc|título da janela."
          maxLength={160}
          disabled={ocupado}
        />
        <button type="submit" className="botao pequeno" disabled={ocupado || !digitado.trim()}>
          Acrescentar
        </button>
      </form>
      <div className="computer-parar-tudo">
        <span className="dica">{computer.pararTudo ? 'O computer use está parado em todas as sessões.' : 'Para tudo de uma vez, também pelo ícone perto do relógio.'}</span>
        <button
          type="button"
          className={`botao pequeno${computer.pararTudo ? '' : ' atencao'}`}
          disabled={ocupado}
          onClick={() =>
            void window.orq.pararTodoComputer(!computer.pararTudo).then(
              (r) => !r.ok && avisar(r.motivo ?? 'Não deu para mudar o computer use.', 'erro'),
              (erro) => avisar(mensagemDeErro(erro), 'erro')
            )
          }
        >
          {computer.pararTudo ? <Play size={13} aria-hidden /> : null}
          {computer.pararTudo ? 'Retomar o computer use' : 'Parar o computer use'}
        </button>
      </div>
    </fieldset>
  )
}

export function Ajustes() {
  const { abrirAjustes, vistaPadrao, mudarVistaPadrao, painelAberto, abrirPainel } = useOrq()

  useEffect(() => {
    const fechar = (e: KeyboardEvent) => e.key === 'Escape' && abrirAjustes(false)
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [abrirAjustes])

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && abrirAjustes(false)}>
      <div className="dialogo ajustes" role="dialog" aria-modal="true" aria-labelledby="titulo-ajustes">
        <header>
          <h2 id="titulo-ajustes">Ajustes</h2>
          <button type="button" className="botao fantasma icone" onClick={() => abrirAjustes(false)} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <Escolha
            titulo="Abrir sessões em"
            dica="Como uma conversa aparece quando você a abre. Dá para trocar em cada conversa pelo botão Chat | Terminal; a troca feita lá vale só para ela."
            valor={vistaPadrao}
            aoMudar={mudarVistaPadrao}
            opcoes={[
              { valor: 'chat', titulo: 'Chat', texto: 'As mensagens e um campo para escrever.', icone: <MessageSquare size={18} /> },
              { valor: 'terminal', titulo: 'Terminal', texto: 'A tela original do Claude Code.', icone: <TerminalSquare size={18} /> }
            ]}
          />
          <Escolha
            titulo="Painel da task, à direita"
            dica="O resumo da task da conversa aberta. Recolhido, sobra mais espaço para a conversa; ele volta pelo botão na borda direita."
            valor={painelAberto ? 'aberto' : 'recolhido'}
            aoMudar={(v) => abrirPainel(v === 'aberto')}
            opcoes={[
              { valor: 'aberto', titulo: 'Mostrar', texto: 'O painel fica ao lado da conversa.', icone: <PanelRightOpen size={18} /> },
              { valor: 'recolhido', titulo: 'Recolher', texto: 'Só uma faixa fina na borda.', icone: <PanelRightClose size={18} /> }
            ]}
          />
          <SecaoDoComputer />
          <p className="dica">As escolhas ficam gravadas e valem na próxima vez que você abrir o app.</p>
        </div>
      </div>
    </div>
  )
}
