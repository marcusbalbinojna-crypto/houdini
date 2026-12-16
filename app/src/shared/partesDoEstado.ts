// O estado vai à tela por partes (S2 b do mapa dos travamentos). Antes, cada envio fazia o JSON.stringify do estado
// inteiro para comparar e mandava tudo pelo IPC, e a tela copiava tudo de novo pela ponte do preload. Agora o main
// guarda o texto de cada parte como a tela a tem e manda só o que mudou: os campos do topo, os itens das listas
// (projetos, sessões, tasks e conversas, pela chave de cada um) e o consumo de cada task do tracker de uso. A tela
// junta a mudança no estado que tem e chega ao mesmo estado que o envio inteiro daria; o item que não mudou continua
// sendo o mesmo objeto (os `memo` da tela o reconhecem). Versão fora da sequência: a tela pede o estado inteiro.
import type { Estado } from './protocolo'
import type { ConsumoDaTask } from './uso'

/** As listas do estado que vão item a item, e o campo que identifica cada item. */
const CHAVE_DA_LISTA = { projetos: 'id', sessoes: 'id', tasks: 'chave', conversas: 'chave' } as const
type NomeDaLista = keyof typeof CHAVE_DA_LISTA
const LISTAS = Object.keys(CHAVE_DA_LISTA) as NomeDaLista[]

export type MudancaDaLista = {
  /** Os itens novos ou mudados; com `inteira`, a lista toda. */
  itens: unknown[]
  /** As chaves na ordem nova, quando a ordem ou o conjunto mudou. Ausente: a ordem de antes. */
  chaves?: string[]
  /** A lista tem chave repetida: vai inteira, e a tela a troca. */
  inteira?: true
}

/** Uma mudança do estado em relação à versão `desde`, que a tela tem. `desde` 0: sobre nada (traz o estado inteiro). */
export type MudancaDoEstado = {
  versao: number
  desde: number
  /** O relógio do retrato vai sempre (não conta como mudança). */
  agora: number
  /** Campos do topo que mudaram, com o valor novo. O `uso` vem sem o `tasks`, que vai em `consumo`. */
  campos: Record<string, unknown>
  /** Campos do topo que saíram (os opcionais). */
  removidos: string[]
  listas: Partial<Record<NomeDaLista, MudancaDaLista>>
  /** O consumo por task do tracker (`uso.tasks`): os que mudaram e os que saíram. */
  consumo?: { itens: Record<string, ConsumoDaTask>; removidos: string[] }
}

/** O estado como a tela o tem, com a versão a que corresponde. */
export type EstadoNaTela = { versao: number; estado: Estado }

type Registro = Record<string, unknown>

/** O `uso` sem o consumo por task, que vai item a item. Nulo e ausente passam como estão. */
function usoSemConsumo(uso: unknown): unknown {
  if (!uso || typeof uso !== 'object') return uso
  const { tasks: _tasks, ...resto } = uso as Registro
  return resto
}

/**
 * O lado do main: compara o estado com o último mandado e monta a mudança. `mudanca` grava o que devolve como mandado
 * (nulo: nada mudou fora o relógio, e nada sai). `inteiro` dá o estado todo na versão da memória, para quem pede a base
 * (`estado.obter`), e devolve à parte o que ainda não tinha saído.
 */
export function criarEnvioPorPartes() {
  let versao = 0
  /** O texto de cada campo do topo como a tela o tem. */
  let campos = new Map<string, string>()
  /** Por lista: as chaves na ordem e o texto de cada item. Nula: a tela não tem a lista por item (foi inteira). */
  let listas = new Map<NomeDaLista, { chaves: string[]; itens: Map<string, string> } | null>()
  /** O texto do consumo de cada task. */
  let consumo = new Map<string, string>()

  function compararLista(nome: NomeDaLista, lista: unknown): { mudanca: MudancaDaLista; bytes: number } | null {
    const campo = CHAVE_DA_LISTA[nome]
    const itens = (Array.isArray(lista) ? lista : []) as Registro[]
    const chaves = itens.map((item) => String(item?.[campo]))
    const textos = itens.map((item) => JSON.stringify(item))
    const novos = new Map<string, string>()
    chaves.forEach((chave, i) => novos.set(chave, textos[i]))
    if (novos.size !== chaves.length) {
      listas.set(nome, null)
      return { mudanca: { itens, inteira: true }, bytes: textos.reduce((s, t) => s + t.length, 0) }
    }
    const antes = listas.get(nome)
    listas.set(nome, { chaves, itens: novos })
    let bytes = 0
    const mudados: unknown[] = []
    chaves.forEach((chave, i) => {
      if (antes?.itens.get(chave) === textos[i]) return
      mudados.push(itens[i])
      bytes += textos[i].length
    })
    const mesmaOrdem = Boolean(antes) && antes?.chaves.length === chaves.length && chaves.every((c, i) => c === antes?.chaves[i])
    if (!mudados.length && mesmaOrdem) return null
    const mudanca: MudancaDaLista = { itens: mudados }
    if (!mesmaOrdem) {
      mudanca.chaves = chaves
      bytes += chaves.reduce((s, c) => s + c.length + 3, 0)
    }
    return { mudanca, bytes }
  }

  function compararConsumo(uso: unknown): { itens: Record<string, ConsumoDaTask>; removidos: string[]; bytes: number } | null {
    const tasks = (uso && typeof uso === 'object' ? ((uso as Registro).tasks ?? {}) : {}) as Record<string, ConsumoDaTask>
    const novos = new Map<string, string>()
    const itens: Record<string, ConsumoDaTask> = {}
    let bytes = 0
    for (const [chave, valor] of Object.entries(tasks)) {
      const texto = JSON.stringify(valor)
      novos.set(chave, texto)
      if (consumo.get(chave) === texto) continue
      itens[chave] = valor
      bytes += texto.length + chave.length
    }
    const removidos = [...consumo.keys()].filter((chave) => !novos.has(chave))
    consumo = novos
    if (!removidos.length && !Object.keys(itens).length) return null
    return { itens, removidos, bytes }
  }

  /** A mudança desde o último envio, com o tamanho aproximado do que sai; nula se só o relógio andou. */
  function mudanca(estado: Estado): { mudanca: MudancaDoEstado; bytes: number } | null {
    const m: MudancaDoEstado = { versao: versao + 1, desde: versao, agora: estado.agora, campos: {}, removidos: [], listas: {} }
    let bytes = 0
    const vistos = new Set<string>()
    for (const [k, v] of Object.entries(estado)) {
      if (k === 'agora' || Object.hasOwn(CHAVE_DA_LISTA, k) || v === undefined) continue
      vistos.add(k)
      const valor = k === 'uso' ? usoSemConsumo(v) : v
      const texto = JSON.stringify(valor)
      if (campos.get(k) === texto) continue
      campos.set(k, texto)
      m.campos[k] = valor
      bytes += texto.length + k.length
    }
    for (const k of [...campos.keys()]) {
      if (vistos.has(k)) continue
      campos.delete(k)
      m.removidos.push(k)
      bytes += k.length
    }
    for (const nome of LISTAS) {
      const r = compararLista(nome, estado[nome])
      if (!r) continue
      m.listas[nome] = r.mudanca
      bytes += r.bytes
    }
    const c = compararConsumo(estado.uso)
    if (c) {
      m.consumo = { itens: c.itens, removidos: c.removidos }
      bytes += c.bytes
    }
    if (!Object.keys(m.campos).length && !m.removidos.length && !Object.keys(m.listas).length && !m.consumo) return null
    versao = m.versao
    return { mudanca: m, bytes }
  }

  /** O tamanho aproximado do que a memória tem (o estado inteiro); as listas que foram inteiras não entram. */
  function tamanho(): number {
    let bytes = 0
    for (const [k, texto] of campos) bytes += k.length + texto.length
    for (const lista of listas.values()) for (const texto of lista?.itens.values() ?? []) bytes += texto.length
    for (const [k, texto] of consumo) bytes += k.length + texto.length
    return bytes
  }

  return {
    mudanca,
    /**
     * O estado inteiro para quem pede a base (a tela que abre, recarrega ou achou um buraco na sequência). A memória não
     * é zerada: o que mudou desde o último envio vem em `pendente`, que o chamador manda à tela ANTES de responder (a
     * tela que já estava em dia recebe a mudança e segue na sequência), e o inteiro é a memória depois disso, na versão
     * dela. Assim, um segundo chamador não deixa a tela sem a mudança nem a tira de sequência. `bytes`: o tamanho do
     * inteiro.
     */
    inteiro(estado: Estado): { naTela: EstadoNaTela; pendente: { mudanca: MudancaDoEstado; bytes: number } | null; bytes: number } {
      const pendente = mudanca(estado)
      return { naTela: { versao, estado }, pendente, bytes: tamanho() }
    }
  }
}

export type EnvioPorPartes = ReturnType<typeof criarEnvioPorPartes>

/**
 * O lado da tela: junta a mudança no estado que ela tem. `ignorar`: mudança velha (a tela já tem uma versão igual ou
 * mais nova, vinda do estado inteiro). `pedir-inteiro`: falta uma versão no meio (ou a mudança não fecha com o que a
 * tela tem), e só o estado inteiro conserta.
 */
export function juntarMudanca(atual: EstadoNaTela | null, m: MudancaDoEstado): EstadoNaTela | 'ignorar' | 'pedir-inteiro' {
  if (atual && m.versao <= atual.versao) return 'ignorar'
  if (m.desde !== 0 && m.desde !== atual?.versao) return 'pedir-inteiro'
  const antes = (m.desde === 0 || !atual ? {} : atual.estado) as Registro
  const novo: Registro = { ...antes, agora: m.agora }
  for (const k of m.removidos) delete novo[k]
  for (const [k, v] of Object.entries(m.campos)) if (k !== 'uso') novo[k] = v

  for (const nome of LISTAS) {
    const ml = m.listas[nome]
    if (!ml) continue
    if (ml.inteira) {
      novo[nome] = ml.itens
      continue
    }
    const campo = CHAVE_DA_LISTA[nome]
    const anteriores = (Array.isArray(antes[nome]) ? antes[nome] : []) as Registro[]
    const porChave = new Map(anteriores.map((item) => [String(item?.[campo]), item as unknown]))
    for (const item of ml.itens) porChave.set(String((item as Registro)?.[campo]), item)
    const chaves = ml.chaves ?? anteriores.map((item) => String(item?.[campo]))
    const lista: unknown[] = []
    for (const chave of chaves) {
      if (!porChave.has(chave)) return 'pedir-inteiro'
      lista.push(porChave.get(chave))
    }
    novo[nome] = lista
  }

  // O uso: a parte de cima vem em `campos.uso`; o consumo por task, em `consumo`, sobre o que a tela tinha.
  if ('uso' in m.campos || m.consumo) {
    const usoAntes = antes.uso as Registro | null | undefined
    const base = 'uso' in m.campos ? m.campos.uso : m.removidos.includes('uso') ? undefined : usoAntes
    if (base && typeof base === 'object') {
      const tasks: Record<string, unknown> = { ...((usoAntes && typeof usoAntes === 'object' ? usoAntes.tasks : null) ?? {}) }
      for (const chave of m.consumo?.removidos ?? []) delete tasks[chave]
      Object.assign(tasks, m.consumo?.itens ?? {})
      novo.uso = { ...(base as Registro), tasks }
    } else if ('uso' in m.campos) novo.uso = base
  }
  return { versao: m.versao, estado: novo as unknown as Estado }
}
