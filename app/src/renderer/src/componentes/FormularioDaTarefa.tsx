// Formulário de uma Tarefa programada (T1, T2, T3): nome, pedido, projeto, horário por atalho ou avançado (cron de
// 5 campos, com os próximos 3 horários), modo de gasto e tempo máximo. Quem valida de verdade é o processo principal
// (validarProgramada); aqui só o desenho e as mensagens por campo que ele devolve. Na U4, o computer use (T11): a chave,
// a lista de apps (escolhida entre os abertos ou digitada; a lista negada é recusada pelo processo principal) e o campo
// "Atalhos de sistema" (R4), desligado por padrão.
import { LoaderCircle, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { AppAberto } from '@shared/computer'
import { type Gasto, ehGasto } from '@shared/gasto'
import {
  type AppDaTarefa,
  type Atalho,
  type CampoDaProgramada,
  LIMITE_DE_APPS_DA_TAREFA,
  LIMITE_DO_NOME_DA_TAREFA,
  LIMITE_DO_PEDIDO_DA_TAREFA,
  NOMES_DOS_DIAS,
  type ProgramadaNaTela,
  TEMPO_MAXIMO_MAX,
  TEMPO_MAXIMO_MIN,
  TEMPO_MAXIMO_PADRAO,
  type TipoDeAtalho,
  atalhoDoCron,
  cronDoAtalho,
  lerCron,
  proximos
} from '@shared/tarefas'
import { mensagemDeErro, useOrq } from '../estado'
import { SwitchDoComputer } from './AcoesNoComputador'
import { SeletorDeGasto } from './Gasto'

type ModoDoHorario = TipoDeAtalho | 'avancado'

const ROTULO_DO_MODO: Record<ModoDoHorario, string> = { 'todo-dia': 'Todo dia', 'dias-uteis': 'Dias úteis', dias: 'Dias da semana', avancado: 'Avançado' }

const dois = (n: number): string => String(n).padStart(2, '0')

/** "seg 09/12 08:00": os próximos horários, na hora local. */
export const textoDoHorario = (d: Date): string =>
  `${NOMES_DOS_DIAS[d.getDay()]} ${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`

export function FormularioDaTarefa({ programada, fechar }: { programada: ProgramadaNaTela | null; fechar: () => void }) {
  const { estado, avisar } = useOrq()
  const projetos = estado?.projetos ?? []
  const inicial = programada ? atalhoDoCron(programada.horario) : null

  const [nome, setNome] = useState(programada?.nome ?? '')
  const [pedido, setPedido] = useState(programada?.pedido ?? '')
  const [projeto, setProjeto] = useState(programada?.projetoId ?? projetos.find((p) => p.pastaExiste)?.id ?? projetos[0]?.id ?? '')
  const [modo, setModo] = useState<ModoDoHorario>(programada && !inicial ? 'avancado' : (inicial?.tipo ?? 'todo-dia'))
  const [hora, setHora] = useState(inicial ? `${dois(inicial.hora)}:${dois(inicial.minuto)}` : '08:00')
  const [dias, setDias] = useState<number[]>(inicial?.tipo === 'dias' ? inicial.dias : [1, 3, 5])
  const [cron, setCron] = useState(programada?.horario ?? '0 8 * * *')
  const [gasto, setGasto] = useState<Gasto>(programada && ehGasto(programada.gasto) ? programada.gasto : 'padrao')
  const [tempo, setTempo] = useState(String(programada?.tempoMaximoMin ?? TEMPO_MAXIMO_PADRAO))
  const [computerUse, setComputerUse] = useState(programada?.computerUse ?? false)
  const [apps, setApps] = useState<AppDaTarefa[]>(programada?.apps ?? [])
  const [atalhosDeSistema, setAtalhosDeSistema] = useState(programada?.atalhosDeSistema ?? false)
  const [abertos, setAbertos] = useState<AppAberto[] | null>(null)
  const [buscandoAbertos, setBuscandoAbertos] = useState(false)
  const [escolhido, setEscolhido] = useState('')
  const [digitado, setDigitado] = useState('')
  const [erros, setErros] = useState<Partial<Record<CampoDaProgramada, string>>>({})
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    const fecharComEsc = (e: KeyboardEvent) => e.key === 'Escape' && fechar()
    window.addEventListener('keydown', fecharComEsc)
    return () => window.removeEventListener('keydown', fecharComEsc)
  }, [fechar])

  /** O cron que vai ser gravado: o do atalho, ou o digitado no avançado. Nulo: a hora do atalho está incompleta. */
  const horario = useMemo((): string | null => {
    if (modo === 'avancado') return cron.trim()
    const [h, m] = hora.split(':').map(Number)
    const atalho: Atalho = { tipo: modo, hora: h, minuto: m, dias: [...dias].sort((a, b) => a - b) }
    if (modo === 'dias' && dias.length === 0) return null
    return cronDoAtalho(atalho)
  }, [modo, cron, hora, dias])

  const previa = useMemo((): { ok: true; datas: Date[] } | { ok: false; motivo: string } => {
    if (!horario) return { ok: false, motivo: modo === 'dias' ? 'escolha pelo menos um dia' : 'escolha a hora' }
    const lido = lerCron(horario)
    return lido.ok ? { ok: true, datas: proximos(lido.cron, new Date(), 3) } : { ok: false, motivo: lido.motivo }
  }, [horario, modo])

  async function salvar(): Promise<void> {
    if (salvando) return
    setSalvando(true)
    try {
      const dados = {
        nome,
        pedido,
        projetoId: projeto,
        horario: horario ?? '',
        gasto,
        ativa: programada?.ativa ?? true,
        computerUse,
        apps: computerUse ? apps : [],
        atalhosDeSistema: computerUse && atalhosDeSistema,
        tempoMaximoMin: Number(tempo)
      }
      const r = await window.orq.salvarTarefa(programada?.id ?? null, dados)
      if (r.ok) {
        avisar(programada ? 'Tarefa salva.' : 'Tarefa criada.', 'ok')
        fechar()
        return
      }
      setErros(r.erros ?? {})
      if (!r.erros) avisar(r.motivo ?? 'Não deu para salvar a Tarefa.', 'erro')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setSalvando(false)
    }
  }

  const erro = (campo: CampoDaProgramada) => erros[campo] && <span className="motivo">{erros[campo]}</span>

  // Computer use: a chave desabilitada diz o porquê (sem `node`, instalação alterada); a Tarefa que já o tinha mostra.
  const indisponivel = estado?.computer?.indisponivel ?? (estado && !estado.computer ? 'o computer use não está disponível neste Houdini' : null)
  async function verAbertos(): Promise<void> {
    setBuscandoAbertos(true)
    try {
      setAbertos(await window.orq.appsAbertos())
    } catch (e) {
      avisar(mensagemDeErro(e), 'erro')
    } finally {
      setBuscandoAbertos(false)
    }
  }
  function acrescentar(app: AppDaTarefa): void {
    if (apps.some((a) => a.executavel.toLowerCase() === app.executavel.toLowerCase())) {
      avisar(`${app.nome} já está na lista.`, 'neutro')
      return
    }
    setApps((atual) => [...atual, app])
    setEscolhido('')
    setDigitado('')
  }
  const aberto = abertos?.find((a) => `${a.executavel}|${a.titulo}` === escolhido)

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && fechar()}>
      <div className="dialogo largo formulario-tarefa" role="dialog" aria-modal="true" aria-labelledby="titulo-tarefa">
        <header>
          <h2 id="titulo-tarefa">{programada ? 'Editar Tarefa' : 'Nova Tarefa'}</h2>
          <button type="button" className="botao fantasma icone" onClick={fechar} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <div className="campo">
            <label className="rotulo" htmlFor="tarefa-nome">
              Nome
            </label>
            <input id="tarefa-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={LIMITE_DO_NOME_DA_TAREFA} placeholder="Downloads novos" autoFocus />
            {erro('nome')}
          </div>
          <div className="campo">
            <label className="rotulo" htmlFor="tarefa-projeto">
              Projeto
            </label>
            <select id="tarefa-projeto" value={projeto} onChange={(e) => setProjeto(e.target.value)}>
              {projetos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.pastaExiste ? p.nome : `${p.nome} (pasta não encontrada)`}
                </option>
              ))}
            </select>
            <span className="dica">A sessão abre na pasta do projeto, sem task nem branch.</span>
            {erro('projetoId')}
          </div>
          <div className="campo">
            <label className="rotulo" htmlFor="tarefa-pedido">
              Pedido
            </label>
            <textarea id="tarefa-pedido" value={pedido} onChange={(e) => setPedido(e.target.value)} maxLength={LIMITE_DO_PEDIDO_DA_TAREFA} placeholder="O que o Claude Code faz a cada horário." />
            {erro('pedido')}
          </div>
          <fieldset className="campo horario-tarefa">
            <legend className="rotulo">Horário</legend>
            <div className="opcoes-horario" role="radiogroup" aria-label="Tipo de horário">
              {(Object.keys(ROTULO_DO_MODO) as ModoDoHorario[]).map((m) => (
                <label key={m} data-marcado={m === modo || undefined}>
                  <input type="radio" name="tarefa-modo" checked={m === modo} onChange={() => setModo(m)} />
                  {ROTULO_DO_MODO[m]}
                </label>
              ))}
            </div>
            {modo === 'avancado' ? (
              <input className="mono" aria-label="Horário avançado (cron de 5 campos)" value={cron} onChange={(e) => setCron(e.target.value)} placeholder="30 8 * * 1-5" spellCheck={false} />
            ) : (
              <div className="linha-horario">
                <input type="time" aria-label="Hora" value={hora} onChange={(e) => setHora(e.target.value)} />
                {modo === 'dias' && (
                  <div className="dias-da-semana" role="group" aria-label="Dias da semana">
                    {NOMES_DOS_DIAS.map((n, i) => (
                      <label key={n} data-marcado={dias.includes(i) || undefined}>
                        <input type="checkbox" checked={dias.includes(i)} onChange={(e) => setDias((atual) => (e.target.checked ? [...atual, i] : atual.filter((d) => d !== i)))} />
                        {n}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
            {previa.ok ? (
              <span className="dica" aria-live="polite">
                Próximos: {previa.datas.length ? previa.datas.map(textoDoHorario).join(' · ') : 'nenhum'}
              </span>
            ) : (
              <span className="motivo" aria-live="polite">
                {previa.motivo}
              </span>
            )}
            {erro('horario')}
          </fieldset>
          <div className="campo">
            <span className="rotulo" id="rotulo-gasto">
              Modo de gasto
            </span>
            <SeletorDeGasto valor={gasto} mudar={setGasto} desativado={salvando} />
            {erro('gasto')}
          </div>
          <div className="campo">
            <label className="rotulo" htmlFor="tarefa-tempo">
              Tempo máximo (minutos)
            </label>
            <input id="tarefa-tempo" type="number" min={TEMPO_MAXIMO_MIN} max={TEMPO_MAXIMO_MAX} value={tempo} onChange={(e) => setTempo(e.target.value)} className="tempo-tarefa" />
            <span className="dica">Passou disso, a sessão é encerrada e a execução fica como parada pelo tempo.</span>
            {erro('tempoMaximoMin')}
          </div>
          <fieldset className="campo computer-da-tarefa">
            <legend className="rotulo">Computer use</legend>
            <SwitchDoComputer
              ligado={computerUse}
              mudar={setComputerUse}
              desativado={salvando || (!!indisponivel && !computerUse)}
              dica={indisponivel ?? 'A Tarefa controla o mouse e o teclado reais, só nos apps da lista abaixo.'}
            />
            {indisponivel && <span className="dica">{indisponivel}</span>}
            {erro('computerUse')}
            {computerUse && (
              <>
                <span className="dica">A lista é a aprovação: dentro dela, nada pede cartão; fora dela, tudo é recusado.</span>
                {apps.length ? (
                  <ul className="computer-permitidos" aria-label="Apps da Tarefa">
                    {apps.map((a) => (
                      <li key={a.executavel}>
                        <span className="computer-app">{a.nome}</span>
                        {a.nome !== a.executavel && <span className="mono dica">{a.executavel}</span>}
                        <button
                          type="button"
                          className="botao fantasma icone pequeno"
                          disabled={salvando}
                          onClick={() => setApps((atual) => atual.filter((x) => x.executavel !== a.executavel))}
                          aria-label={`Tirar ${a.nome} da lista`}
                          title="Tirar da lista"
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="dica">Nenhum app na lista ainda.</p>
                )}
                {apps.length < LIMITE_DE_APPS_DA_TAREFA && (
                  <>
                    <div className="computer-acrescentar">
                      {abertos ? (
                        <>
                          <select value={escolhido} onChange={(e) => setEscolhido(e.target.value)} disabled={salvando} aria-label="Apps abertos agora">
                            <option value="">{abertos.length ? 'Escolha um app aberto…' : 'Nenhum app aberto que possa entrar'}</option>
                            {abertos.map((a) => (
                              <option key={`${a.executavel}|${a.titulo}`} value={`${a.executavel}|${a.titulo}`}>
                                {a.nome} · {a.titulo}
                              </option>
                            ))}
                          </select>
                          <button type="button" className="botao pequeno" disabled={salvando || !aberto} onClick={() => aberto && acrescentar({ executavel: aberto.executavel, nome: aberto.nome })}>
                            Acrescentar
                          </button>
                        </>
                      ) : (
                        <button type="button" className="botao pequeno" disabled={salvando || buscandoAbertos} onClick={() => void verAbertos()}>
                          {buscandoAbertos && <LoaderCircle size={14} className="girando" aria-hidden />}
                          Escolher entre os apps abertos
                        </button>
                      )}
                    </div>
                    <div className="computer-acrescentar">
                      <input
                        type="text"
                        value={digitado}
                        onChange={(e) => setDigitado(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return
                          e.preventDefault()
                          const executavel = digitado.trim()
                          if (executavel) acrescentar({ executavel, nome: executavel })
                        }}
                        placeholder="ou digite o executável (excel, calculatorapp)"
                        aria-label="Executável do app"
                        title="O nome do executável, sem .exe. Para a Conexão de Área de Trabalho Remota: mstsc|título da janela."
                        maxLength={160}
                        disabled={salvando}
                      />
                      <button type="button" className="botao pequeno" disabled={salvando || !digitado.trim()} onClick={() => acrescentar({ executavel: digitado.trim(), nome: digitado.trim() })}>
                        Acrescentar
                      </button>
                    </div>
                  </>
                )}
                {erro('apps')}
                <SwitchDoComputer
                  rotulo="Atalhos de sistema"
                  dica="Ligado: a Tarefa pode usar Alt+F4, Win+R e outros atalhos do Windows. Desligado, eles continuam recusados."
                  ligado={atalhosDeSistema}
                  mudar={setAtalhosDeSistema}
                  desativado={salvando}
                />
                {erro('atalhosDeSistema')}
              </>
            )}
          </fieldset>
        </div>
        <footer>
          <button type="button" className="botao fantasma" onClick={fechar}>
            Cancelar
          </button>
          <button type="button" className="botao primario" onClick={() => void salvar()} disabled={salvando || !nome.trim() || !pedido.trim() || !projeto}>
            {salvando && <LoaderCircle size={14} className="girando" aria-hidden />}
            {programada ? 'Salvar' : 'Criar Tarefa'}
          </button>
        </footer>
      </div>
    </div>
  )
}
