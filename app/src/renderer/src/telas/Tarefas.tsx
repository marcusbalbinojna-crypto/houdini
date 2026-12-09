// Tarefas programadas (T1, T7, T13): a lista com o próximo horário e a última execução, as ações de cada uma e o
// histórico da escolhida. O relógio, a execução e o arquivo ficam no processo principal (src/main/tarefas); aqui só
// o desenho e os pedidos pela ponte. O clique numa notificação chega com `nav.programada` e `nav.disparo`.
import { CalendarClock, Pause, Pencil, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Resultado } from '@shared/protocolo'
import { type Disparo, type EstadoDoDisparo, type ProgramadaNaTela, ROTULO_DO_ESTADO, motivoNoHistorico } from '@shared/tarefas'
import { EtiquetaDoGasto } from '../componentes/Gasto'
import { FormularioDaTarefa, textoDoHorario } from '../componentes/FormularioDaTarefa'
import { mensagemDeErro, useOrq } from '../estado'

/** A cor de cada estado, nas classes que a lista já usa para as lâmpadas. */
const TOM_DO_ESTADO: Record<EstadoDoDisparo, string> = {
  rodando: 'working',
  feito: 'done',
  'precisa-de-voce': 'waiting',
  falhou: 'erro',
  'sem-resultado': 'erro',
  pulado: 'neutro',
  'parado-pelo-tempo': 'erro'
}

const quando = (iso: string | null): string => (iso ? textoDoHorario(new Date(iso)) : '—')

function Estado({ disparo }: { disparo: Disparo }) {
  return (
    <span className="estado-disparo" data-tom={TOM_DO_ESTADO[disparo.estado]}>
      {ROTULO_DO_ESTADO[disparo.estado]}
    </span>
  )
}

export function Tarefas() {
  const { estado, nav, irPara, avisar } = useOrq()
  const retrato = estado?.tarefas ?? null
  const programadas = retrato?.programadas ?? []
  const [formulario, setFormulario] = useState<{ programada: ProgramadaNaTela | null } | null>(null)
  const [apagando, setApagando] = useState<string | null>(null)
  const escolhida = programadas.find((p) => p.id === nav.programada) ?? programadas[0] ?? null

  // Veio de uma notificação: o disparo dela fica à vista no histórico.
  useEffect(() => {
    if (!nav.disparo) return
    document.querySelector(`[data-disparo="${CSS.escape(nav.disparo)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [nav.disparo, escolhida?.id])

  async function agir(fn: () => Promise<Resultado>, ok?: string): Promise<void> {
    try {
      const r = await fn()
      if (!r.ok) avisar(r.motivo ?? 'Não deu certo.', 'erro')
      else if (ok) avisar(ok, 'ok')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    }
  }

  const login = retrato?.abrirComOWindows
  const temAtiva = programadas.some((p) => p.ativa)

  return (
    <div className="quadro tarefas">
      <div className="quadro-barra">
        <CalendarClock size={18} aria-hidden />
        <h2 className="titulo-da-tela">Tarefas</h2>
        <button type="button" className="botao primario" style={{ marginLeft: 'auto' }} onClick={() => setFormulario({ programada: null })} disabled={!estado?.projetos.length}>
          <Plus size={14} aria-hidden />
          Nova Tarefa
        </button>
      </div>

      {retrato?.estragado && (
        <div className="faixa erro" role="alert">
          <span className="faixa-texto">
            O arquivo das Tarefas não pôde ser lido e as Tarefas começaram do zero. A cópia ficou em <span className="mono">{retrato.estragado.copia}</span>. Nenhuma
            Tarefa roda até você ver este aviso.
          </span>
          <button type="button" className="botao" onClick={() => void window.orq.verAvisoDasTarefas()}>
            Entendi
          </button>
        </div>
      )}
      {temAtiva && login && login.motivo && (
        <div className="faixa atencao">
          <span className="faixa-texto">{login.disponivel ? login.motivo : `As Tarefas só rodam com o Houdini aberto; abrir com o Windows: ${login.motivo}.`}</span>
        </div>
      )}

      {programadas.length === 0 ? (
        <div className="vazio">
          <h2>Nenhuma Tarefa</h2>
          <p>Uma Tarefa abre uma sessão do Claude Code no horário marcado, com o pedido que você escrever, e avisa quando termina.</p>
        </div>
      ) : (
        <div className="tarefas-corpo">
          <ul className="lista-tarefas" aria-label="Tarefas">
            {programadas.map((p) => {
              const ultima = p.disparos[0]
              const projeto = estado?.projetos.find((x) => x.id === p.projetoId)
              return (
                <li key={p.id} data-escolhida={p.id === escolhida?.id || undefined} data-pausada={!p.ativa || undefined}>
                  <button type="button" className="tarefa-linha" onClick={() => irPara({ programada: p.id, disparo: null })} aria-current={p.id === escolhida?.id ? 'true' : undefined}>
                    <span className="tarefa-nome">{p.nome}</span>
                    <span className="tarefa-meta">
                      {projeto?.nome ?? 'projeto fora da lista'} · {p.ativa ? `próxima ${quando(p.proximo)}` : 'pausada'}
                    </span>
                    <span className="tarefa-meta">{ultima ? <>última {quando(ultima.previstoPara)}: <Estado disparo={ultima} /></> : 'ainda não rodou'}</span>
                  </button>
                  <div className="tarefa-acoes">
                    {apagando === p.id ? (
                      <>
                        <span className="motivo">Apagar a Tarefa e o histórico?</span>
                        <button type="button" className="botao atencao pequeno" onClick={() => void agir(() => window.orq.apagarTarefa(p.id), 'Tarefa apagada.').then(() => setApagando(null))}>
                          Apagar
                        </button>
                        <button type="button" className="botao fantasma pequeno" onClick={() => setApagando(null)}>
                          Não
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="botao fantasma icone" title="Editar" aria-label={`Editar ${p.nome}`} onClick={() => setFormulario({ programada: p })}>
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="botao fantasma icone"
                          title={p.ativa ? 'Pausar' : 'Retomar'}
                          aria-label={`${p.ativa ? 'Pausar' : 'Retomar'} ${p.nome}`}
                          onClick={() => void agir(() => window.orq.pausarTarefa(p.id, !p.ativa))}
                        >
                          {p.ativa ? <Pause size={14} /> : <RotateCcw size={14} />}
                        </button>
                        <button
                          type="button"
                          className="botao fantasma icone"
                          title={p.sessaoEmCurso ? 'Já está rodando' : 'Rodar agora'}
                          aria-label={`Rodar ${p.nome} agora`}
                          disabled={Boolean(p.sessaoEmCurso)}
                          onClick={() => void agir(() => window.orq.rodarTarefaAgora(p.id))}
                        >
                          <Play size={14} />
                        </button>
                        <button type="button" className="botao fantasma icone" title="Apagar" aria-label={`Apagar ${p.nome}`} onClick={() => setApagando(p.id)}>
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>

          {escolhida && (
            <section className="historico-tarefa" aria-labelledby="titulo-historico">
              <header>
                <h3 id="titulo-historico">{escolhida.nome}</h3>
                <EtiquetaDoGasto gasto={escolhida.gasto} />
                <span className="dica mono" title="Horário (cron)">
                  {escolhida.horario}
                </span>
              </header>
              <p className="pedido-tarefa">{escolhida.pedido}</p>
              {escolhida.disparos.length === 0 ? (
                <p className="dica">Nenhuma execução ainda.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Previsto</th>
                      <th>Início</th>
                      <th>Fim</th>
                      <th>Estado</th>
                      <th>Motivo</th>
                      <th>Resumo</th>
                      <th>Sessão</th>
                    </tr>
                  </thead>
                  <tbody>
                    {escolhida.disparos.map((d) => {
                      const sessao = d.sessao ? estado?.sessoes.find((s) => s.id === d.sessao) : null
                      return (
                        <tr key={d.id} data-disparo={d.id} data-destaque={d.id === nav.disparo || undefined}>
                          <td>{quando(d.previstoPara)}</td>
                          <td>{quando(d.inicio)}</td>
                          <td>{quando(d.fim)}</td>
                          <td>
                            <Estado disparo={d} />
                          </td>
                          <td>{motivoNoHistorico(d) ?? ''}</td>
                          <td className="resumo-disparo">{d.resumo ?? ''}</td>
                          <td>
                            {sessao ? (
                              <button type="button" className="botao fantasma pequeno" onClick={() => irPara({ tela: 'conversas', sessao: sessao.id, task: null })}>
                                Abrir
                              </button>
                            ) : d.sessao ? (
                              <span className="dica" title={d.sessao}>
                                fora da lista
                              </span>
                            ) : (
                              ''
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </div>
      )}

      {formulario && <FormularioDaTarefa programada={formulario.programada} fechar={() => setFormulario(null)} />}
    </div>
  )
}
