// Formulário de uma Tarefa programada (T1, T2, T3): nome, pedido, projeto, horário por atalho ou avançado (cron de
// 5 campos, com os próximos 3 horários), modo de gasto e tempo máximo. Quem valida de verdade é o processo principal
// (validarProgramada); aqui só o desenho e as mensagens por campo que ele devolve. Sem a parte de computer use (U4).
import { LoaderCircle, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { type Gasto, ehGasto } from '@shared/gasto'
import {
  type Atalho,
  type CampoDaProgramada,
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
        computerUse: false,
        apps: [],
        atalhosDeSistema: false,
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
          {erro('computerUse')}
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
