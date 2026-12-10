// Tarefas programadas (DEFINE_COMPUTER_USE_NO_APP, frente 2; DESIGN Decisões 137 a 142). No código e no disco o item
// se chama `programada` e cada execução `disparo`, nunca `task` (T5). Funções puras: o cron de 5 campos sem
// dependência (Decisão 142), a decisão de disparar, atrasar ou pular (T8, Decisão 138), a leitura da linha RESULTADO
// (T9, Decisão 139) e os textos das notificações (T12). O processo principal (`main/tarefas/`) guarda, confere o relógio
// e abre as sessões.
import { GASTO_INICIAL, type Gasto, MENSAGEM_DO_GASTO, ehGasto } from './gasto'

export const ESTADOS_DO_DISPARO = ['rodando', 'feito', 'precisa-de-voce', 'falhou', 'sem-resultado', 'pulado', 'parado-pelo-tempo'] as const
export type EstadoDoDisparo = (typeof ESTADOS_DO_DISPARO)[number]

/**
 * Um app da lista de uma Tarefa com computer use (T11): a chave do app (o executável minúsculo sem `.exe`, ou
 * `executável|título` no cliente remoto, Decisão 148) e o nome que a tela mostra. A lista é a aprovação: dentro dela
 * nada pede cartão, fora dela tudo é recusado sem cartão (R1).
 */
export type AppDaTarefa = { executavel: string; nome: string }

/**
 * Tarefa que mudou fora do Houdini com o app fechado (Decisão 151): fica pausada até o Marcus reconfirmar na tela
 * Tarefas. `motivo`: "mudou fora do Houdini" ou "o registro do Houdini não pôde ser lido" (sem selo legível).
 */
export type AReconfirmar = { desde: string; motivo: string }

/** Uma execução de uma Tarefa. Horários em ISO; nulos enquanto não aconteceram. */
export type Disparo = {
  id: string
  /** O horário do cron que este disparo cobre (o mais recente, quando vários do dia viraram um), ou a hora do "Rodar agora". */
  previstoPara: string
  inicio: string | null
  fim: string | null
  estado: EstadoDoDisparo
  /** Minutos de atraso em relação a `previstoPara`; 0 no horário. */
  atrasoMin: number
  /** Por que atrasou, pulou, parou ou falhou; "rodar agora" no disparo à mão. */
  motivo: string | null
  /** O resumo da linha RESULTADO, até 300 caracteres. */
  resumo: string | null
  /** O terminal do app (`T-xxxxxxxx`) da sessão que rodou. */
  sessao: string | null
}

export type OrigemDaProgramada = 'marcus' | `conversa:${string}`

export type Programada = {
  id: string
  nome: string
  pedido: string
  projetoId: string
  /** Cron de 5 campos, na hora local (T3). */
  horario: string
  gasto: Gasto
  ativa: boolean
  computerUse: boolean
  apps: AppDaTarefa[]
  atalhosDeSistema: boolean
  /** R5: 5 a 120, padrão 30. */
  tempoMaximoMin: number
  criadaEm: string
  origem: OrigemDaProgramada
  /** Até onde os horários do cron já foram decididos (disparados, atrasados ou pulados). Nada antes disso volta. */
  conferidoAte: string
  /** Os mais recentes primeiro; no máximo `LIMITE_DE_DISPAROS` (T5). */
  disparos: Disparo[]
  /** Pausada porque mudou fora do Houdini (Decisão 151); ausente ou nulo nas outras. Não roda nem por "Rodar agora". */
  aReconfirmar?: AReconfirmar | null
}

export const MOTIVO_MUDOU_FORA = 'mudou fora do Houdini'
export const MOTIVO_SEM_SELO = 'o registro do Houdini não pôde ser lido'

/** O que o formulário manda e o armazém guarda; o resto (`id`, `criadaEm`, `conferidoAte`, `disparos`) é do app. */
export type DadosDaProgramada = Pick<Programada, 'nome' | 'pedido' | 'projetoId' | 'horario' | 'gasto' | 'ativa' | 'computerUse' | 'apps' | 'atalhosDeSistema' | 'tempoMaximoMin'>

export const LIMITE_DE_DISPAROS = 50
export const LIMITE_DO_NOME_DA_TAREFA = 80
export const LIMITE_DO_PEDIDO_DA_TAREFA = 20_000
export const TEMPO_MAXIMO_PADRAO = 30
export const TEMPO_MAXIMO_MIN = 5
export const TEMPO_MAXIMO_MAX = 120
export const LIMITE_DO_RESUMO = 300
/** Quantos apps a lista de uma Tarefa com computer use aceita (T11). */
export const LIMITE_DE_APPS_DA_TAREFA = 20
/** O último horário pendente a até isto de agora dispara "no horário"; mais longe, atrasado (Decisão 138). */
export const TOLERANCIA_DO_HORARIO_MS = 2 * 60_000
/** Mais para trás que isto, horário perdido nem vira registro: o histórico guarda 50 disparos de qualquer jeito. */
export const JANELA_DOS_PERDIDOS_DIAS = 60

// ---- cron de 5 campos (Decisão 142) ----

export type CronLido = {
  minutos: number[]
  horas: number[]
  diasDoMes: Set<number>
  meses: Set<number>
  diasDaSemana: Set<number>
  /** O campo não começa por `*`: entra na regra do "ou" entre dia do mês e dia da semana, como o cron clássico. */
  diaDoMesRestrito: boolean
  diaDaSemanaRestrito: boolean
}

const CAMPOS_DO_CRON = [
  { nome: 'minuto', min: 0, max: 59 },
  { nome: 'hora', min: 0, max: 23 },
  { nome: 'dia do mês', min: 1, max: 31 },
  { nome: 'mês', min: 1, max: 12 },
  { nome: 'dia da semana', min: 0, max: 7 }
] as const

export const MENSAGEM_DOS_CAMPOS_DO_CRON = 'o horário avançado tem 5 campos separados por espaço: minuto hora dia-do-mês mês dia-da-semana (ex.: 30 8 * * 1-5)'

function lerCampo(texto: string, campo: (typeof CAMPOS_DO_CRON)[number]): Set<number> | string {
  const valores = new Set<number>()
  for (const item of texto.split(',')) {
    const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,3}))?$/.exec(item)
    if (!m) return `${campo.nome} inválido: "${item}"`
    const passo = m[2] === undefined ? 1 : Number(m[2])
    if (passo < 1) return `${campo.nome}: o passo precisa ser 1 ou mais`
    let de: number = campo.min
    let ate: number = campo.max
    if (m[1] !== '*') {
      const [a, b] = m[1].split('-').map(Number)
      de = a
      // "5/15" vai de 5 até o fim, como o cron clássico; "5" sozinho é só 5.
      ate = b !== undefined ? b : m[2] !== undefined ? campo.max : a
    }
    if (de < campo.min || de > campo.max || ate < campo.min || ate > campo.max) return `${campo.nome} fora de ${campo.min} a ${campo.max}: "${item}"`
    if (de > ate) return `${campo.nome}: faixa invertida "${item}"`
    for (let v = de; v <= ate; v += passo) valores.add(v)
  }
  return valores
}

/** Lê um cron de 5 campos. Recusa com a mensagem do campo (AT-T02). Domingo é 0 ou 7. */
export function lerCron(texto: unknown): { ok: true; cron: CronLido } | { ok: false; motivo: string } {
  if (typeof texto !== 'string') return { ok: false, motivo: MENSAGEM_DOS_CAMPOS_DO_CRON }
  const partes = texto.trim().split(/\s+/)
  if (partes.length !== 5 || partes.some((p) => !p)) return { ok: false, motivo: MENSAGEM_DOS_CAMPOS_DO_CRON }
  const lidos: Set<number>[] = []
  for (let i = 0; i < 5; i += 1) {
    const r = lerCampo(partes[i], CAMPOS_DO_CRON[i])
    if (typeof r === 'string') return { ok: false, motivo: r }
    lidos.push(r)
  }
  const semana = new Set([...lidos[4]].map((d) => (d === 7 ? 0 : d)))
  return {
    ok: true,
    cron: {
      minutos: [...lidos[0]].sort((a, b) => a - b),
      horas: [...lidos[1]].sort((a, b) => a - b),
      diasDoMes: lidos[2],
      meses: lidos[3],
      diasDaSemana: semana,
      diaDoMesRestrito: !partes[2].startsWith('*'),
      diaDaSemanaRestrito: !partes[4].startsWith('*')
    }
  }
}

function diaCasa(c: CronLido, dia: Date): boolean {
  if (!c.meses.has(dia.getMonth() + 1)) return false
  const doMes = c.diasDoMes.has(dia.getDate())
  const daSemana = c.diasDaSemana.has(dia.getDay())
  if (c.diaDoMesRestrito && c.diaDaSemanaRestrito) return doMes || daSemana
  if (c.diaDoMesRestrito) return doMes
  if (c.diaDaSemanaRestrito) return daSemana
  return true
}

const inicioDoDia = (t: number): Date => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/**
 * Os horários do cron em `(de, ate]`, na hora local, em ordem. Um horário que não existe no dia (mudança de horário de
 * verão) é pulado. Varre dia a dia, sem passar de `limiteDeDias`.
 */
function varrer(c: CronLido, de: number, ate: number, quantos: number, limiteDeDias: number): number[] {
  const achados: number[] = []
  const dia = inicioDoDia(de)
  for (let n = 0; n <= limiteDeDias && dia.getTime() <= ate; n += 1) {
    if (diaCasa(c, dia)) {
      for (const h of c.horas) {
        for (const m of c.minutos) {
          const t = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), h, m)
          // Hora inexistente no dia: o Date empurra para outra; não conta.
          if (t.getHours() !== h || t.getMinutes() !== m || t.getDate() !== dia.getDate()) continue
          const ms = t.getTime()
          if (ms <= de) continue
          if (ms > ate) return achados
          achados.push(ms)
          if (achados.length >= quantos) return achados
        }
      }
    }
    dia.setDate(dia.getDate() + 1)
  }
  return achados
}

/** Os próximos `n` horários depois de `de` (estritamente), até 366 dias à frente (T3: o formulário mostra 3). */
export function proximos(cron: CronLido | string, de: Date, n: number): Date[] {
  const c = typeof cron === 'string' ? lerCron(cron) : { ok: true as const, cron }
  if (!c.ok) return []
  return varrer(c.cron, de.getTime(), Number.POSITIVE_INFINITY, n, 366).map((t) => new Date(t))
}

/** Todos os horários em `(de, ate]`. */
export function horariosEntre(cron: CronLido, de: number, ate: number): number[] {
  if (ate <= de) return []
  return varrer(cron, de, ate, Number.POSITIVE_INFINITY, Math.ceil((ate - de) / 86_400_000) + 1)
}

// ---- atalhos do horário (T3) ----

export type TipoDeAtalho = 'todo-dia' | 'dias-uteis' | 'dias'
export type Atalho = { tipo: TipoDeAtalho; hora: number; minuto: number; /** Só em `dias`: 0 (domingo) a 6. */ dias: number[] }

export const NOMES_DOS_DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const

/** O cron de um atalho: `30 8 * * *`, `30 8 * * 1-5`, `30 8 * * 1,3,5`. Nulo com hora, minuto ou dias inválidos. */
export function cronDoAtalho(a: Atalho): string | null {
  if (!Number.isInteger(a.hora) || a.hora < 0 || a.hora > 23 || !Number.isInteger(a.minuto) || a.minuto < 0 || a.minuto > 59) return null
  if (a.tipo === 'todo-dia') return `${a.minuto} ${a.hora} * * *`
  if (a.tipo === 'dias-uteis') return `${a.minuto} ${a.hora} * * 1-5`
  const dias = [...new Set(a.dias)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((x, y) => x - y)
  return dias.length ? `${a.minuto} ${a.hora} * * ${dias.join(',')}` : null
}

/** O atalho que gerou este cron, para o formulário editar; nulo quando o cron é avançado. */
export function atalhoDoCron(cron: string): Atalho | null {
  const m = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|\d(?:,\d)*)$/.exec(cron.trim())
  if (!m) return null
  const minuto = Number(m[1])
  const hora = Number(m[2])
  if (minuto > 59 || hora > 23) return null
  if (m[3] === '*') return { tipo: 'todo-dia', hora, minuto, dias: [] }
  if (m[3] === '1-5') return { tipo: 'dias-uteis', hora, minuto, dias: [] }
  const dias = m[3].split(',').map(Number)
  if (dias.some((d) => d > 6) || cronDoAtalho({ tipo: 'dias', hora, minuto, dias }) !== cron.trim()) return null
  return { tipo: 'dias', hora, minuto, dias }
}

// ---- validação (T2) ----

export type CampoDaProgramada = 'nome' | 'pedido' | 'projetoId' | 'horario' | 'gasto' | 'ativa' | 'computerUse' | 'apps' | 'atalhosDeSistema' | 'tempoMaximoMin'

export type ValidacaoDaProgramada = { ok: true; valor: DadosDaProgramada } | { ok: false; erros: Partial<Record<CampoDaProgramada, string>> }

/** Sem a central do computer use (aceite, testes): a Tarefa com computer use é recusada ao salvar. */
export const MENSAGEM_SEM_COMPUTER_USE = 'o computer use não está disponível neste Houdini'
export const MENSAGEM_SEM_APPS = 'escolha pelo menos um app: a lista é o que a Tarefa pode usar, e fora dela tudo é recusado'

/**
 * Os apps da lista como a tela Tarefas e o cartão "Confirmar a Tarefa" mostram (M3): o executável, que é o que a Tarefa
 * aprova, vai junto quando o nome é outro ("Calculadora (outlook)").
 */
export const textoDosApps = (apps: readonly { executavel: string; nome: string }[]): string =>
  apps.map((a) => (a.nome !== a.executavel ? `${a.nome} (${a.executavel})` : a.nome)).join(', ')

/** A conferência de um app da lista (R2, R8), que mora no processo principal (`conferirSemprePermitido`). */
export type ConferenciaDoApp = { chave: string; motivo: null } | { chave: null; motivo: string }

export type OpcoesDaValidacao = {
  /**
   * O computer use deste Houdini (T11). Ausente: a Tarefa com computer use é recusada. `indisponivel`: o motivo da
   * chave desabilitada (sem `node`, instalação alterada). `conferirApp`: a lista negada e os protegidos, com a chave.
   */
  computer?: { indisponivel: string | null; conferirApp(executavel: unknown): ConferenciaDoApp }
}

/**
 * A lista de apps da Tarefa (T11): cada um pela conferência do processo principal, sem repetir a chave, até 20. O nome
 * que não serve vira a chave. Devolve a mensagem do primeiro que não pode entrar.
 */
function validarApps(apps: unknown, conferir: (executavel: unknown) => ConferenciaDoApp): { ok: true; lista: AppDaTarefa[] } | { ok: false; motivo: string } {
  if (!Array.isArray(apps) || apps.some((a) => !a || typeof a !== 'object')) return { ok: false, motivo: 'lista de apps inválida' }
  const lista: AppDaTarefa[] = []
  for (const item of apps as Record<string, unknown>[]) {
    const r = conferir(item.executavel)
    if (r.chave === null) return { ok: false, motivo: `${typeof item.executavel === 'string' && item.executavel.trim() ? item.executavel.trim() : 'um app'}: ${r.motivo}` }
    if (lista.some((a) => a.executavel === r.chave)) continue
    const nome = typeof item.nome === 'string' && item.nome.trim() && item.nome.length <= 80 && !/[\r\n\t]/.test(item.nome) ? item.nome.trim() : r.chave
    lista.push({ executavel: r.chave, nome })
  }
  if (!lista.length) return { ok: false, motivo: MENSAGEM_SEM_APPS }
  if (lista.length > LIMITE_DE_APPS_DA_TAREFA) return { ok: false, motivo: `a lista passa de ${LIMITE_DE_APPS_DA_TAREFA} apps` }
  return { ok: true, lista }
}

/**
 * Confere o que o formulário mandou. `projetos`: os ids da lista de projetos do app. Cada campo errado volta com a
 * própria mensagem. Gasto ausente vale o Padrão; tempo máximo ausente, 30 min. Sem computer use, a lista de apps só
 * tem o formato conferido e fica como veio (como na U3; a proposta do orquestrador conta com isso, U5): ela não vale
 * nada sem a chave (a central só lê a lista da Tarefa com computer use) e passa pela lista negada quando a chave
 * liga. Os atalhos de sistema, que afrouxam, saem desligados sem computer use.
 */
export function validarProgramada(entrada: unknown, projetos: readonly string[], opcoes: OpcoesDaValidacao = {}): ValidacaoDaProgramada {
  const e = (entrada ?? {}) as Record<string, unknown>
  const erros: Partial<Record<CampoDaProgramada, string>> = {}
  const nome = typeof e.nome === 'string' ? e.nome.trim() : ''
  if (!nome) erros.nome = 'dê um nome à Tarefa'
  else if (nome.length > LIMITE_DO_NOME_DA_TAREFA || /[\r\n\t]/.test(nome)) erros.nome = `o nome tem até ${LIMITE_DO_NOME_DA_TAREFA} caracteres, numa linha`
  const pedido = typeof e.pedido === 'string' ? e.pedido.trim() : ''
  if (!pedido) erros.pedido = 'escreva o que a Tarefa deve fazer'
  else if (pedido.length > LIMITE_DO_PEDIDO_DA_TAREFA) erros.pedido = `o pedido tem até ${LIMITE_DO_PEDIDO_DA_TAREFA} caracteres`
  const projetoId = typeof e.projetoId === 'string' ? e.projetoId : ''
  if (!projetos.includes(projetoId)) erros.projetoId = 'escolha um projeto da lista'
  const horario = typeof e.horario === 'string' ? e.horario.trim().replace(/\s+/g, ' ') : ''
  const cron = lerCron(horario)
  if (!cron.ok) erros.horario = cron.motivo
  else if (!proximos(cron.cron, new Date(), 1).length) erros.horario = 'este horário não acontece no próximo ano'
  const gasto = e.gasto === undefined || e.gasto === null ? GASTO_INICIAL : e.gasto
  if (!ehGasto(gasto)) erros.gasto = MENSAGEM_DO_GASTO
  const ativa = e.ativa === undefined ? true : e.ativa
  if (typeof ativa !== 'boolean') erros.ativa = 'ativa aceita true ou false'
  const computerUse = e.computerUse === undefined ? false : e.computerUse
  let apps: AppDaTarefa[] = []
  if (typeof computerUse !== 'boolean') erros.computerUse = 'computer use aceita true ou false'
  else if (computerUse) {
    const c = opcoes.computer
    if (!c) erros.computerUse = MENSAGEM_SEM_COMPUTER_USE
    else if (c.indisponivel) erros.computerUse = c.indisponivel
    else {
      const lidos = validarApps(e.apps ?? [], c.conferirApp)
      if (lidos.ok) apps = lidos.lista
      else erros.apps = lidos.motivo
    }
  } else {
    const brutos = e.apps === undefined ? [] : e.apps
    if (!Array.isArray(brutos) || brutos.some((a) => !a || typeof (a as AppDaTarefa).executavel !== 'string' || typeof (a as AppDaTarefa).nome !== 'string')) {
      erros.apps = 'lista de apps inválida'
    } else apps = (brutos as AppDaTarefa[]).map((a) => ({ executavel: a.executavel, nome: a.nome }))
  }
  const atalhosDeSistema = e.atalhosDeSistema === undefined ? false : e.atalhosDeSistema
  if (typeof atalhosDeSistema !== 'boolean') erros.atalhosDeSistema = 'atalhos de sistema aceita true ou false'
  const tempo = e.tempoMaximoMin === undefined || e.tempoMaximoMin === null ? TEMPO_MAXIMO_PADRAO : e.tempoMaximoMin
  if (typeof tempo !== 'number' || !Number.isInteger(tempo) || tempo < TEMPO_MAXIMO_MIN || tempo > TEMPO_MAXIMO_MAX) {
    erros.tempoMaximoMin = `o tempo máximo vai de ${TEMPO_MAXIMO_MIN} a ${TEMPO_MAXIMO_MAX} minutos`
  }
  if (Object.keys(erros).length) return { ok: false, erros }
  return {
    ok: true,
    valor: {
      nome,
      pedido,
      projetoId,
      horario,
      gasto: gasto as Gasto,
      ativa: ativa as boolean,
      computerUse: computerUse as boolean,
      apps,
      atalhosDeSistema: computerUse === true && atalhosDeSistema === true,
      tempoMaximoMin: tempo as number
    }
  }
}

// ---- horário perdido (T8, Decisão 138) ----

export type TipoDeIntervalo = 'suspenso' | 'bloqueada' | 'em-curso'
/** Um período anotado pelo relógio. `ate` nulo: ainda em curso. `programada`: só no `em-curso`. */
export type Intervalo = { de: number; ate: number | null; tipo: TipoDeIntervalo; programada?: string }

/** O que o relógio sabe do período perdido (Decisão 138). Tempos em ms. */
export type ContextoDoRelogio = {
  /** Esta Tarefa tem uma execução aberta agora. */
  emCurso: boolean
  /** A tela está bloqueada agora (só pesa na Tarefa com computer use, R6). */
  bloqueada: boolean
  /** Quando o processo do Houdini subiu. */
  iniciadoEm: number
  /** Quando o Windows ligou (`Date.now() - os.uptime() * 1000`). */
  ligadoEm: number
  intervalos: Intervalo[]
}

export const MOTIVOS_DA_PERDA = {
  emCurso: 'outra execução desta Tarefa estava em curso',
  bloqueada: 'a tela estava bloqueada',
  suspenso: 'o computador estava suspenso',
  desligado: 'o computador estava desligado',
  fechado: 'o Houdini estava fechado',
  semConferir: 'o Houdini não conferiu a tempo'
} as const

const dentro = (i: Intervalo, t: number): boolean => i.de <= t && (i.ate === null || t <= i.ate)

/** Por que um horário não rodou na hora, na ordem da tabela da Decisão 138. */
export function motivoDaPerda(horario: number, programada: Pick<Programada, 'id' | 'computerUse'>, contexto: ContextoDoRelogio): string {
  const { intervalos } = contexto
  if (intervalos.some((i) => i.tipo === 'em-curso' && i.programada === programada.id && dentro(i, horario))) return MOTIVOS_DA_PERDA.emCurso
  if (programada.computerUse && intervalos.some((i) => i.tipo === 'bloqueada' && dentro(i, horario))) return MOTIVOS_DA_PERDA.bloqueada
  if (intervalos.some((i) => i.tipo === 'suspenso' && dentro(i, horario))) return MOTIVOS_DA_PERDA.suspenso
  if (horario < contexto.ligadoEm) return MOTIVOS_DA_PERDA.desligado
  if (horario < contexto.iniciadoEm) return MOTIVOS_DA_PERDA.fechado
  return MOTIVOS_DA_PERDA.semConferir
}

export type DecisaoDoRelogio = {
  /** Disparo a abrir agora; nulo: nada a rodar. */
  disparo: { previstoPara: string; atrasoMin: number; motivo: string | null } | null
  /** Um registro por dia anterior com horário perdido, do mais antigo ao mais novo. */
  pulados: { previstoPara: string; motivo: string }[]
  /** O novo `conferidoAte`. */
  conferidoAte: string
  /** Há horário de hoje esperando (execução em curso, tela bloqueada): o motivo. Nulo sem espera. */
  esperando: string | null
}

const iso = (t: number): string => new Date(t).toISOString()

/**
 * Os horários do cron em `(conferidoAte, agora]` e o que fazer com eles (Decisão 138):
 * - nenhum: nada;
 * - de dias anteriores ao de `agora`: um `pulado` por dia, com o motivo real do último horário daquele dia;
 * - do dia de `agora`: um disparo só (T8), no horário se o último está a até 2 min, senão atrasado, com o motivo;
 * - execução desta Tarefa em curso, ou Tarefa com computer use e tela bloqueada: os de hoje esperam, e o
 *   `conferidoAte` não passa do primeiro deles (AT-T15).
 * `conferidoAte` no futuro (relógio do Windows mudado) volta para `agora`. Tarefa nova começa com `conferidoAte =
 * criadaEm`, então nada é retroativo.
 */
export function decidirDisparos(programada: Pick<Programada, 'id' | 'horario' | 'computerUse' | 'conferidoAte'>, agora: Date, contexto: ContextoDoRelogio): DecisaoDoRelogio {
  const t = agora.getTime()
  const nada: DecisaoDoRelogio = { disparo: null, pulados: [], conferidoAte: iso(t), esperando: null }
  const cron = lerCron(programada.horario)
  const conferido = Date.parse(programada.conferidoAte)
  if (!cron.ok || !Number.isFinite(conferido) || conferido >= t) return nada
  const desde = Math.max(conferido, t - JANELA_DOS_PERDIDOS_DIAS * 86_400_000)
  const horarios = horariosEntre(cron.cron, desde, t)
  if (!horarios.length) return nada
  const hoje = inicioDoDia(t).getTime()
  const porDia = new Map<number, number>()
  for (const h of horarios) if (h < hoje) porDia.set(inicioDoDia(h).getTime(), h)
  const pulados = [...porDia.values()].map((h) => ({ previstoPara: iso(h), motivo: motivoDaPerda(h, programada, contexto) }))
  const deHoje = horarios.filter((h) => h >= hoje)
  if (!deHoje.length) return { ...nada, pulados }
  const espera = contexto.emCurso ? MOTIVOS_DA_PERDA.emCurso : programada.computerUse && contexto.bloqueada ? MOTIVOS_DA_PERDA.bloqueada : null
  if (espera) return { disparo: null, pulados, conferidoAte: iso(deHoje[0] - 1), esperando: espera }
  const ultimo = deHoje[deHoje.length - 1]
  const atraso = t - ultimo
  const disparo =
    atraso <= TOLERANCIA_DO_HORARIO_MS
      ? { previstoPara: iso(ultimo), atrasoMin: 0, motivo: null }
      : { previstoPara: iso(ultimo), atrasoMin: Math.floor(atraso / 60_000), motivo: motivoDaPerda(ultimo, programada, contexto) }
  return { disparo, pulados, conferidoAte: iso(t), esperando: null }
}

// ---- resultado (T9, Decisão 139) ----

/** Vai no fim do pedido de toda sessão de Tarefa (com ou sem computer use). */
export const INSTRUCAO_DO_RESULTADO = [
  'Esta é uma Tarefa programada do Houdini, rodando sem ninguém olhando. Faça o que o pedido descreve. Nunca digite senha.',
  'Termine sempre com uma última linha, sozinha:',
  'RESULTADO: FEITO | RESULTADO: PRECISA DE VOCÊ | RESULTADO: FALHOU',
  'seguida de " — " e um resumo de até 300 caracteres do que foi feito ou do que faltou.'
].join('\n')

export type ResultadoDaTarefa = { estado: 'feito' | 'precisa-de-voce' | 'falhou'; resumo: string }

const LINHA_DO_RESULTADO = /^RESULTADO\s*:\s*(FEITO|PRECISA\s+DE\s+VOC[EÊ]|FALHOU)[*_`]*\s*(?:[—–:.-]+\s*([\s\S]*))?$/iu

/**
 * A linha `RESULTADO:` em qualquer das últimas 5 linhas da mensagem, sem diferença de maiúsculas, com ou sem acento em
 * "VOCÊ", com travessão, hífen, dois-pontos ou ponto, e com o negrito do markdown em volta. O resumo é cortado em 300. Nulo sem a linha.
 */
export function lerResultado(texto: unknown): ResultadoDaTarefa | null {
  if (typeof texto !== 'string') return null
  const linhas = texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-5)
  for (let i = linhas.length - 1; i >= 0; i -= 1) {
    const limpa = linhas[i].replace(/^[>*_`#\s-]+/, '')
    const m = LINHA_DO_RESULTADO.exec(limpa)
    if (!m) continue
    const palavra = m[1].toUpperCase().replace(/\s+/g, ' ')
    const estado = palavra === 'FEITO' ? 'feito' : palavra === 'FALHOU' ? 'falhou' : 'precisa-de-voce'
    const resumo = (m[2] ?? '').replace(/[*_`\s]+$/, '').trim()
    return { estado, resumo: resumo.length > LIMITE_DO_RESUMO ? `${resumo.slice(0, LIMITE_DO_RESUMO - 1)}…` : resumo }
  }
  return null
}

/** O pedido que a sessão da Tarefa recebe (Decisão 137). */
export const pedidoDaSessao = (pedido: string): string => `${pedido}\n\n${INSTRUCAO_DO_RESULTADO}`

// ---- textos (T12, T13) ----

/** `125` → "2h05". */
export function formatarAtraso(minutos: number): string {
  const m = Math.max(0, Math.floor(minutos))
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`
}

export const ROTULO_DO_ESTADO: Record<EstadoDoDisparo, string> = {
  rodando: 'rodando',
  feito: 'feito',
  'precisa-de-voce': 'precisa de você',
  falhou: 'falhou',
  'sem-resultado': 'sem resultado',
  pulado: 'pulado',
  'parado-pelo-tempo': 'parado pelo tempo máximo'
}

/** Motivo do disparo cuja ação real foi recusada pela tela bloqueada no meio da execução (R6). */
export const MOTIVO_TELA_BLOQUEADA = 'tela bloqueada'

/** Motivo do disparo que parou sem a linha RESULTADO. */
export const MOTIVO_SEM_RESULTADO = 'a sessão parou sem a linha RESULTADO'

/** O corpo da notificação de fim (T12); o título é o nome da Tarefa. */
export function textoDaNotificacao(d: Pick<Disparo, 'estado' | 'atrasoMin' | 'motivo' | 'resumo'>): string {
  switch (d.estado) {
    case 'feito':
      return d.atrasoMin > 0 ? `atrasada e feita (${formatarAtraso(d.atrasoMin)} de atraso${d.motivo ? `: ${d.motivo}` : ''})` : 'feito'
    case 'precisa-de-voce':
      return d.motivo === MOTIVO_TELA_BLOQUEADA ? 'precisa de você (tela bloqueada)' : 'precisa de você'
    case 'falhou':
    case 'sem-resultado':
      return `falhou: ${d.resumo || d.motivo || MOTIVO_SEM_RESULTADO}`
    case 'parado-pelo-tempo':
      return 'parada pelo tempo máximo'
    case 'pulado':
      return `pulada (${d.motivo ?? MOTIVOS_DA_PERDA.semConferir})`
    case 'rodando':
      return 'rodando'
  }
}

/** Vários dias pulados com o mesmo motivo na mesma conferência viram um aviso só (T12). */
export const textoDasPuladas = (quantas: number, motivo: string): string => (quantas <= 1 ? `pulada (${motivo})` : `pulada ${quantas} vezes (${motivo})`)

/** A linha do motivo no histórico (T13): o atraso com o motivo, ou só o motivo. */
export function motivoNoHistorico(d: Pick<Disparo, 'estado' | 'atrasoMin' | 'motivo'>): string | null {
  if (d.atrasoMin > 0 && d.estado !== 'pulado') return `rodou com ${formatarAtraso(d.atrasoMin)} de atraso${d.motivo ? `: ${d.motivo}` : ''}`
  return d.motivo
}

// ---- retrato para a tela (T1, T7, T13) ----

/** Uma Tarefa como a tela a vê: o próximo horário (nulo pausada ou sem próximo) e a sessão da execução em curso. */
export type ProgramadaNaTela = Programada & { proximo: string | null; sessaoEmCurso: string | null }

export type RetratoDasTarefas = {
  programadas: ProgramadaNaTela[]
  /** O tarefas.json não pôde ser lido nesta abertura: onde a cópia ficou. O relógio espera o Marcus ver. */
  estragado: { copia: string } | null
  /** "Abrir com o Windows" (T7): só no app instalado; `motivo` é o aviso da tela quando desmarcado. */
  abrirComOWindows: { disponivel: boolean; marcado: boolean; ligado: boolean; motivo: string | null }
}

/** Resposta de salvar uma Tarefa: com recusa, a mensagem de cada campo. */
export type SalvamentoDaTarefa = { ok: boolean; motivo: string | null; erros?: Partial<Record<CampoDaProgramada, string>>; programada?: string }
