// Confirmação do "Trazer para o app" (Decisões 26 a 31): diz o que vai acontecer, mostra os avisos e, com mais de
// uma transcrição possível, deixa o Marcus escolher. Nada fecha no Orca antes do "Trazer".
import { ArrowDownToLine, LoaderCircle, ShieldAlert, TriangleAlert, Wrench, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { pedeFerramentas } from '@shared/ferramentas'
import type { PreparoDoTrazer, Sessao } from '@shared/protocolo'
import { mensagemDeErro, useOrq } from '../estado'

/** Decisão 31 (D-006): a sessão trazida não herda o modo sem permissões do Orca. */
export const AVISO_DE_PERMISSOES =
  'No Orca esta sessão rodava sem pedir permissões (--dangerously-skip-permissions). No app ela retoma com a sua configuração normal do Claude Code e vai pedir permissões que antes não pedia.'

const quando = (ms: number): string => new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

/**
 * A recusa no diálogo. Quando ela aponta para o painel Ferramentas (falta o Claude Code; nada foi fechado no Orca),
 * leva o botão "Abrir Ferramentas", como o aviso flutuante: fecha o diálogo e abre o painel.
 */
export function RecusaDoTrazer({ erro, aoFechar, abrirFerramentas }: { erro: string; aoFechar(): void; abrirFerramentas(abertas: boolean): void }) {
  return (
    <div className="recusa-trazer">
      <p className="motivo" role="alert">
        {erro.charAt(0).toUpperCase() + erro.slice(1)}
      </p>
      {pedeFerramentas(erro) && (
        <button
          type="button"
          className="botao pequeno"
          onClick={() => {
            aoFechar()
            abrirFerramentas(true)
          }}
        >
          <Wrench size={13} aria-hidden />
          Abrir Ferramentas
        </button>
      )}
    </div>
  )
}

export function TrazerParaOApp({ sessao, aoFechar }: { sessao: Sessao; aoFechar(): void }) {
  const { irPara, avisar, abrirFerramentas } = useOrq()
  const [preparo, setPreparo] = useState<PreparoDoTrazer | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [escolhida, setEscolhida] = useState<string | null>(null)
  const [trazendo, setTrazendo] = useState(false)

  useEffect(() => {
    let vivo = true
    window.orq
      .prepararTrazer(sessao.id)
      .then((p) => {
        if (!vivo) return
        setPreparo(p)
        // Com uma candidata só, ela é a escolha. Com mais, o app nunca escolhe (S2).
        if (p.candidatas.length === 1) setEscolhida(p.candidatas[0].claudeSessionId)
      })
      .catch((e) => vivo && setErro(mensagemDeErro(e)))
    return () => {
      vivo = false
    }
  }, [sessao.id])

  useEffect(() => {
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !trazendo) aoFechar()
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [aoFechar, trazendo])

  async function trazer() {
    if (!escolhida || trazendo) return
    setTrazendo(true)
    setErro(null)
    try {
      const { sessao: nova } = await window.orq.trazer(sessao.id, escolhida)
      aoFechar()
      irPara({ tela: 'conversas', sessao: nova })
      avisar('A sessão veio para o app. A primeira mensagem relê a conversa inteira, como qualquer retomada.', 'ok')
    } catch (e) {
      setErro(mensagemDeErro(e))
      setTrazendo(false)
    }
  }

  const varias = (preparo?.candidatas.length ?? 0) > 1
  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && !trazendo && aoFechar()}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="titulo-trazer">
        <header>
          <h2 id="titulo-trazer">Trazer para o app</h2>
          <button type="button" className="botao fantasma icone" onClick={aoFechar} disabled={trazendo} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          {!preparo && !erro && (
            <p className="dica">
              <LoaderCircle size={13} className="girando" aria-hidden /> Procurando a transcrição desta sessão…
            </p>
          )}
          {preparo && (
            <>
              <p>
                {sessao.adormecida
                  ? 'Esta sessão não tem terminal aberto no Orca: não há o que fechar lá. '
                  : 'O terminal desta sessão será fechado no Orca, e o app espera o Orca confirmar. '}
                Depois, a mesma conversa será retomada num terminal do app, na pasta <span className="mono">{preparo.pasta}</span>.
              </p>
              <ul className="avisos-trazer">
                {preparo.avisos.map((a) => (
                  <li key={a}>
                    <TriangleAlert size={14} color="var(--esperando)" aria-hidden />
                    {a}
                  </li>
                ))}
                <li>
                  <ShieldAlert size={14} color="var(--esperando)" aria-hidden />
                  {AVISO_DE_PERMISSOES}
                </li>
              </ul>
              {varias && (
                <fieldset className="candidatas">
                  <legend className="rotulo">Mais de uma conversa combina com esta sessão. Escolha a certa:</legend>
                  {preparo.candidatas.map((c) => (
                    <label key={c.claudeSessionId} className="candidata">
                      <input type="radio" name="candidata" value={c.claudeSessionId} checked={escolhida === c.claudeSessionId} onChange={() => setEscolhida(c.claudeSessionId)} />
                      <span>
                        <span className="dica mono">
                          {quando(c.modificadaEm)} · {c.claudeSessionId.slice(0, 8)}
                        </span>
                        <span className="candidata-texto">
                          <b>Primeira:</b> {c.primeira || '—'}
                        </span>
                        <span className="candidata-texto">
                          <b>Última:</b> {c.ultima || '—'}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          {erro && (
            <RecusaDoTrazer erro={erro} aoFechar={aoFechar} abrirFerramentas={abrirFerramentas} />
          )}
        </div>
        <footer>
          <button type="button" className="botao fantasma" onClick={aoFechar} disabled={trazendo}>
            Cancelar
          </button>
          <button type="button" className="botao primario" onClick={() => void trazer()} disabled={!preparo || !escolhida || trazendo}>
            {trazendo ? <LoaderCircle size={14} className="girando" aria-hidden /> : <ArrowDownToLine size={14} aria-hidden />}
            {trazendo ? 'Trazendo…' : 'Trazer'}
          </button>
        </footer>
      </div>
    </div>
  )
}
