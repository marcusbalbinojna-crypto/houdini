// "Preparar este PC" (modo escritório, U2): mostra antes o caminho, o conteúdo exato e o limite da trava (M8, M10),
// as conferências sem administrador (M6) com o botão de cada uma, as etapas do preparo e, quando a leitura automática
// do /status não deu, o terminal do Claude Code com os três botões da confirmação à mão (Decisão 138). Quem decide e
// grava é o motor; a tela só pede.
import { CircleCheck, CircleX, LoaderCircle, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type ConferenciaAntes, type EstadoDaTrava, type EtapaDoPreparo, type ResultadoDoPreparo, VERSAO_MINIMA_DO_CLAUDE, type ViuNoStatus } from '@shared/escritorio'
import { mensagemDeErro, useOrq } from '../estado'
import { type PonteDoTerminal, TerminalDaSessao } from '../telas/TerminalDaSessao'

/** A mesma ponte do terminal do painel Ferramentas: a conferência roda num terminal dele. */
function ponteDoPainel(terminal: string): PonteDoTerminal {
  return {
    anexar: (cols, rows) => window.orq.anexarTerminalDaFerramenta(terminal, cols, rows),
    desanexar: () => window.orq.desanexarTerminalDaFerramenta(terminal),
    aoReceber: (ouvinte) => window.orq.aoReceberDoTerminalDaFerramenta(terminal, ouvinte),
    escrever: (texto) => window.orq.escreverNoTerminalDaFerramenta(terminal, texto),
    redimensionar: (cols, rows) => window.orq.redimensionarTerminalDaFerramenta(terminal, cols, rows)
  }
}

const TITULO_DA_CONFERENCIA: Record<ConferenciaAntes['id'], string> = {
  claude: `Claude Code ${VERSAO_MINIMA_DO_CLAUDE} ou mais novo, nesta conta do Windows`,
  hklm: 'Nenhuma política do Claude Code no registro do Windows (HKLM)',
  'configuracao-da-pessoa': 'Sua configuração do Claude Code sem pastas a mais (additionalDirectories)'
}

const TEXTO_DA_ETAPA: Partial<Record<EtapaDoPreparo, string>> = {
  conferindo: 'Conferindo o Claude Code e o registro…',
  'esperando-uac': 'Confirme na janela do Windows. Se ela pedir, digite a senha de administrador deste PC.',
  'conferindo-status': 'Conferindo no Claude Code (/status) se a trava foi carregada…'
}

const EM_ANDAMENTO: readonly EtapaDoPreparo[] = ['conferindo', 'esperando-uac', 'conferindo-status']

function LinhaDaConferencia({ c, ocupado, aoAgir }: { c: ConferenciaAntes; ocupado: boolean; aoAgir(acao: 'instalar' | 'atualizar'): void }) {
  const icone = c.ok ? <CircleCheck size={15} color="var(--trabalhando)" aria-hidden /> : c.impede ? <CircleX size={15} color="var(--erro)" aria-hidden /> : <TriangleAlert size={15} color="var(--esperando)" aria-hidden />
  return (
    <li className="conferencia-da-trava">
      {icone}
      <div className="projeto-info">
        <span>{TITULO_DA_CONFERENCIA[c.id]}</span>
        {c.motivo && <span className={c.impede ? 'conferencia-motivo erro' : 'conferencia-motivo'}>{c.motivo}</span>}
      </div>
      {c.acao && (
        <button type="button" className="botao pequeno" onClick={() => c.acao && aoAgir(c.acao)} disabled={ocupado} title="Abre o painel Ferramentas com o instalador oficial, sem administrador">
          {c.acao === 'instalar' ? 'Instalar o Claude Code' : 'Atualizar o Claude Code'}
        </button>
      )}
    </li>
  )
}

function ConfirmacaoDoStatus({ terminal, ocupado, aoResponder }: { terminal: string | null; ocupado: boolean; aoResponder(viu: ViuNoStatus): void }) {
  const { ferramentas } = useOrq()
  const ponte = useMemo(() => (terminal ? ponteDoPainel(terminal) : null), [terminal])
  const vivo = Boolean(terminal && ferramentas?.terminal?.id === terminal && ferramentas.terminal.vivo)
  return (
    <section className="confirmar-status" aria-label="Confirmar o /status">
      <p>
        Não consegui ler sozinho o que o Claude Code carregou. No terminal abaixo, digite <code>/status</code>, tecle Enter e veja a linha <b>Setting sources</b>. Depois diga o que
        aparece nela.
      </p>
      {terminal && ponte && (
        <div className="ferramenta-terminal">
          <header>
            <span className="projeto-nome">Claude Code na sua pasta</span>
            <span className={`etiqueta ${vivo ? '' : 'atencao'}`}>{vivo ? 'aberto' : 'fechado'}</span>
          </header>
          <TerminalDaSessao key={terminal} sessao={terminal} somenteLeitura={!vivo} ponte={ponte} rotulo="Terminal da conferência do /status" />
        </div>
      )}
      <div className="botoes-do-status">
        <button type="button" className="botao primario" onClick={() => aoResponder('drop-ins')} disabled={ocupado}>
          Enterprise managed settings (drop-ins)
        </button>
        <button type="button" className="botao" onClick={() => aoResponder('outra-fonte')} disabled={ocupado}>
          Outra fonte (remote ou HKLM)
        </button>
        <button type="button" className="botao fantasma" onClick={() => aoResponder('nao-vi')} disabled={ocupado}>
          Não consegui ver
        </button>
      </div>
    </section>
  )
}

export function PrepararEstePc({ trava, aoFechar }: { trava: EstadoDaTrava; aoFechar(): void }) {
  const { avisar, abrirFerramentas, ferramentas } = useOrq()
  const [conferencias, setConferencias] = useState<ConferenciaAntes[] | null>(null)
  const [conferindo, setConferindo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const montado = useRef(true)

  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  useEffect(() => {
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') aoFechar()
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [aoFechar])

  const conferir = useCallback(async () => {
    setConferindo(true)
    try {
      const r = await window.orq.conferirAntesDePreparar()
      if (montado.current) setConferencias(r.conferencias)
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      if (montado.current) setConferindo(false)
    }
  }, [avisar])

  // Ao abrir, e de novo quando o painel Ferramentas termina uma detecção (depois de instalar ou atualizar).
  const detectadoEm = ferramentas?.detectadoEm ?? null
  useEffect(() => {
    void conferir()
  }, [conferir, detectadoEm])

  function resultado(r: ResultadoDoPreparo): void {
    if (r.conferencias.length) setConferencias(r.conferencias)
    if (r.ok) {
      avisar('Este PC está preparado: o arquivo da trava está gravado e o Claude Code o carregou.', 'ok')
      aoFechar()
    }
  }

  async function fazer(acao: () => Promise<ResultadoDoPreparo>) {
    if (ocupado) return
    setOcupado(true)
    try {
      resultado(await acao())
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      if (montado.current) setOcupado(false)
    }
  }

  async function agir(acao: 'instalar' | 'atualizar') {
    try {
      if (acao === 'instalar') await window.orq.instalarFerramenta('claude')
      else await window.orq.atualizarFerramenta('claude')
      abrirFerramentas(true)
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    }
  }

  const impede = conferencias?.some((c) => c.impede) ?? false
  const avisa = conferencias?.some((c) => !c.ok && !c.impede) ?? false
  const andando = EM_ANDAMENTO.includes(trava.preparo)
  const etapa = TEXTO_DA_ETAPA[trava.preparo]

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div className="dialogo largo preparar-pc" role="dialog" aria-modal="true" aria-labelledby="titulo-preparar">
        <header>
          <h2 id="titulo-preparar">Preparar este PC</h2>
          <button type="button" className="botao fantasma icone" onClick={aoFechar} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <p>
            O Houdini grava um arquivo de configuração gerenciada do Claude Code neste PC. O Windows pede a confirmação de administrador uma vez; depois, o app confere no
            próprio Claude Code se o arquivo foi carregado.
          </p>
          <section className="secao-da-trava">
            <h3>Onde</h3>
            <code className="caminho-da-trava">{trava.caminho}</code>
          </section>
          <section className="secao-da-trava">
            <h3>O que vai ser gravado (modelo {trava.versaoDoModelo})</h3>
            <pre className="conteudo-da-trava">{trava.texto}</pre>
          </section>
          <section className="secao-da-trava limite-da-trava">
            <h3>O limite</h3>
            {trava.limite.split('\n\n').map((paragrafo) => (
              <p key={paragrafo}>{paragrafo}</p>
            ))}
          </section>
          <section className="secao-da-trava">
            <h3>Antes de pedir o administrador</h3>
            {conferencias ? (
              <ul className="lista-projetos conferencias-da-trava">
                {conferencias.map((c) => (
                  <LinhaDaConferencia key={c.id} c={c} ocupado={ocupado || andando} aoAgir={(a) => void agir(a)} />
                ))}
              </ul>
            ) : (
              <p className="dica">Conferindo…</p>
            )}
          </section>
          {trava.motivo && !andando && trava.preparo !== 'confirmar-status' && (
            <div className="faixa erro" role="status">
              <TriangleAlert size={15} aria-hidden />
              <span className="faixa-texto">{trava.motivo}</span>
            </div>
          )}
          {etapa && (
            <div className="faixa info" role="status">
              <LoaderCircle size={15} className="girando" aria-hidden />
              <span className="faixa-texto">{etapa}</span>
            </div>
          )}
          {trava.preparo === 'confirmar-status' && (
            <ConfirmacaoDoStatus terminal={trava.terminalDaConferencia} ocupado={ocupado} aoResponder={(viu) => void fazer(() => window.orq.confirmarStatus(viu))} />
          )}
        </div>
        <footer>
          <button type="button" className="botao" onClick={() => void conferir()} disabled={conferindo || ocupado || andando}>
            {conferindo ? <LoaderCircle size={14} className="girando" aria-hidden /> : <RefreshCw size={14} aria-hidden />}
            Conferir de novo
          </button>
          <button
            type="button"
            className="botao primario"
            onClick={() => void fazer(() => window.orq.prepararEstePc(avisa))}
            disabled={!conferencias || impede || ocupado || andando || conferindo}
            title={impede ? 'Resolva antes o que está marcado em vermelho' : undefined}
          >
            {avisa ? 'Preparar mesmo assim' : 'Preparar este PC'}
          </button>
        </footer>
      </div>
    </div>
  )
}
