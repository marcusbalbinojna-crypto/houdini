// Painel Ferramentas: Claude Code, Codex, Node e Git, cada um instalado (com a versão) ou ausente. "Instalar" roda o
// instalador oficial num terminal do app, aqui embaixo; ao terminar, o motor relê o PATH e confere de novo sozinho.
// "Fazer login" abre o próprio agente no mesmo terminal. O app não lê nem grava credencial.
import { LoaderCircle, LogIn, RefreshCw, Square, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  DADOS_DAS_FERRAMENTAS,
  FERRAMENTAS,
  type IdDaFerramenta,
  type SituacaoDaFerramenta,
  type TerminalDaFerramenta,
  situacaoDoTerminal,
  temLogin,
  tituloDoTerminal
} from '@shared/ferramentas'
import { mensagemDeErro, useAgora, useOrq } from '../estado'
import { type PonteDoTerminal, TerminalDaSessao } from '../telas/TerminalDaSessao'
import { tempoDesde } from '../util'

function ponteDaFerramenta(terminal: string): PonteDoTerminal {
  return {
    anexar: (cols, rows) => window.orq.anexarTerminalDaFerramenta(terminal, cols, rows),
    desanexar: () => window.orq.desanexarTerminalDaFerramenta(terminal),
    aoReceber: (ouvinte) => window.orq.aoReceberDoTerminalDaFerramenta(terminal, ouvinte),
    escrever: (texto) => window.orq.escreverNoTerminalDaFerramenta(terminal, texto),
    redimensionar: (cols, rows) => window.orq.redimensionarTerminalDaFerramenta(terminal, cols, rows)
  }
}

function EtiquetaDaSituacao({ id, situacao }: { id: IdDaFerramenta; situacao: SituacaoDaFerramenta | undefined }) {
  if (!situacao) return <span className="etiqueta">conferindo…</span>
  if (situacao.instalada) return <span className="etiqueta ok">{situacao.versao ? `instalado · ${situacao.versao}` : 'instalado'}</span>
  return <span className={`etiqueta ${DADOS_DAS_FERRAMENTAS[id].obrigatoria ? 'erro' : ''}`}>{DADOS_DAS_FERRAMENTAS[id].obrigatoria ? 'ausente' : 'ausente · opcional'}</span>
}

function LinhaDaFerramenta({
  id,
  situacao,
  ocupado,
  terminalVivo,
  semLoginDoClaude,
  aoInstalar,
  aoLogar
}: {
  id: IdDaFerramenta
  situacao: SituacaoDaFerramenta | undefined
  ocupado: boolean
  terminalVivo: boolean
  semLoginDoClaude: boolean
  aoInstalar(): void
  aoLogar(): void
}) {
  const dados = DADOS_DAS_FERRAMENTAS[id]
  const ausente = situacao ? !situacao.instalada : false
  const bloqueado = ocupado || terminalVivo
  return (
    <li className="ferramenta-linha">
      <div className="projeto-info">
        <div className="ferramenta-cabeca">
          <span className="projeto-nome">{dados.nome}</span>
          <EtiquetaDaSituacao id={id} situacao={situacao} />
        </div>
        <span className="ferramenta-papel">{dados.papel}</span>
        {situacao?.caminho && (
          <span className="projeto-caminho" title={situacao.caminho}>
            {situacao.caminho}
          </span>
        )}
        {ausente && (
          <span className="ferramenta-comando" title={`Fonte: ${dados.fonte}`}>
            <code>{dados.instalador}</code>
          </span>
        )}
        {id === 'claude' && situacao?.instalada && semLoginDoClaude && (
          <span className="ferramenta-dica">A cota do Fable não achou login do Claude Code nesta conta. Use “Fazer login”.</span>
        )}
      </div>
      <div className="projeto-acoes">
        {ausente && (
          <button type="button" className="botao primario pequeno" onClick={aoInstalar} disabled={bloqueado} title={terminalVivo ? 'Espere o terminal aberto terminar' : `Roda: ${dados.instalador}`}>
            Instalar
          </button>
        )}
        {situacao?.instalada && temLogin(id) && (
          <button type="button" className="botao pequeno" onClick={aoLogar} disabled={bloqueado} title={id === 'codex' ? 'Abre o codex login num terminal do app' : 'Abre o claude num terminal do app; ele pede o login se faltar'}>
            <LogIn size={13} aria-hidden />
            Fazer login
          </button>
        )}
      </div>
    </li>
  )
}

function TerminalDoPainel({ terminal }: { terminal: TerminalDaFerramenta }) {
  const { avisar } = useOrq()
  const ponte = useMemo(() => ponteDaFerramenta(terminal.id), [terminal.id])
  async function encerrar() {
    try {
      await window.orq.encerrarTerminalDaFerramenta(terminal.id)
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    }
  }
  const titulo = tituloDoTerminal(terminal)
  return (
    <section className="ferramenta-terminal" aria-label={titulo}>
      <header>
        <span className="projeto-nome">{titulo}</span>
        <span className={`etiqueta ${terminal.vivo ? '' : terminal.codigo === 0 ? 'ok' : 'atencao'}`}>{situacaoDoTerminal(terminal)}</span>
        {terminal.vivo && (
          <button type="button" className="botao fantasma pequeno" onClick={() => void encerrar()}>
            <Square size={12} aria-hidden />
            Encerrar
          </button>
        )}
      </header>
      <TerminalDaSessao key={terminal.id} sessao={terminal.id} somenteLeitura={!terminal.vivo} ponte={ponte} rotulo={titulo} />
    </section>
  )
}

export function Ferramentas() {
  const { estado, ferramentas: retrato, avisar, abrirFerramentas } = useOrq()
  const agora = useAgora()
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') abrirFerramentas(false)
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [abrirFerramentas])

  async function fazer(acao: () => Promise<unknown>) {
    if (ocupado) return
    setOcupado(true)
    try {
      await acao()
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }

  const situacoes = retrato?.ferramentas ?? null
  const terminal = retrato?.terminal ?? null
  const terminalVivo = Boolean(terminal?.vivo)
  const semLoginDoClaude = estado?.uso?.fable?.motivo === 'sem-login'

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && abrirFerramentas(false)}>
      <div className="dialogo largo painel-ferramentas" role="dialog" aria-modal="true" aria-labelledby="titulo-ferramentas">
        <header>
          <h2 id="titulo-ferramentas">Ferramentas</h2>
          <button type="button" className="botao fantasma icone" onClick={() => abrirFerramentas(false)} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <p className="dica">
            O que o Houdini usa neste PC. “Instalar” roda o instalador oficial num terminal aqui embaixo; responda nele se algo perguntar. Ao terminar, o painel confere de novo
            sozinho.
          </p>
          {retrato?.reiniciarParaONode && (
            <div className="faixa atencao" role="status">
              <TriangleAlert size={15} aria-hidden />
              <span className="faixa-texto">O Node apareceu depois que o Houdini abriu. Reinicie o Houdini (ícone perto do relógio) para os ganchos e a statusline usarem ele.</span>
            </div>
          )}
          <ul className="lista-projetos lista-ferramentas">
            {FERRAMENTAS.map((id) => (
              <LinhaDaFerramenta
                key={id}
                id={id}
                situacao={situacoes?.find((s) => s.id === id)}
                ocupado={ocupado}
                terminalVivo={terminalVivo}
                semLoginDoClaude={semLoginDoClaude}
                aoInstalar={() => void fazer(() => window.orq.instalarFerramenta(id))}
                aoLogar={() => temLogin(id) && void fazer(() => window.orq.loginNaFerramenta(id))}
              />
            ))}
          </ul>
          {terminal && <TerminalDoPainel terminal={terminal} />}
        </div>
        <footer>
          <span className="dica ferramentas-conferido">
            {retrato?.detectando ? 'Conferindo…' : retrato?.detectadoEm ? `Conferido ${tempoDesde(retrato.detectadoEm, agora)}` : 'Ainda não conferido'}
          </span>
          <button type="button" className="botao" onClick={() => void fazer(() => window.orq.detectarFerramentas())} disabled={ocupado || Boolean(retrato?.detectando)}>
            {retrato?.detectando ? <LoaderCircle size={14} className="girando" aria-hidden /> : <RefreshCw size={14} aria-hidden />}
            Conferir de novo
          </button>
        </footer>
      </div>
    </div>
  )
}
