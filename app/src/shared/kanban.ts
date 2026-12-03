// Kanban de cartões por projeto (DESIGN_KANBAN_DE_PROJETOS, Decisões 116 a 118): formato `v: 1`, validação e as
// operações puras. A mesma função roda na tela (otimista) e no processo principal (verdade, sobre o disco).
// No código o item se chama "cartão", nunca "task": task é do registro do orquestrador.

export const VERSAO_DO_KANBAN = 1
export const COLUNAS_DO_KANBAN = ['ideias', 'a-fazer', 'fazendo', 'entregue'] as const
export type ColunaDoKanban = (typeof COLUNAS_DO_KANBAN)[number]
export const TITULO_DA_COLUNA: Record<ColunaDoKanban, string> = {
  ideias: 'Ideias',
  'a-fazer': 'A fazer',
  fazendo: 'Fazendo',
  entregue: 'Entregue'
}

export const LIMITE_DO_TITULO = 200
/** O mesmo limite do pedido da Nova conversa (`LIMITE_DO_TEXTO`). */
export const LIMITE_DA_DESCRICAO = 20_000
export const LIMITE_DE_CARTOES = 2000
const ID_DE_CARTAO = /^K-[0-9a-f]{8}$/

// U3: campos do gerenciador, todos opcionais (ausente = vazio), sem trocar `v`.
export const PRIORIDADES = ['alta', 'media', 'baixa'] as const
export type Prioridade = (typeof PRIORIDADES)[number]
export const ROTULO_DA_PRIORIDADE: Record<Prioridade, string> = { alta: 'Alta', media: 'Média', baixa: 'Baixa' }
export type Entrega = { id: string; texto: string; feita: boolean }
export const LIMITE_DE_ENTREGAS = 100
export const LIMITE_DO_TEXTO_DA_ENTREGA = 300
export const LIMITE_DE_ETIQUETAS = 10
export const LIMITE_DA_ETIQUETA = 30
const ID_DE_ENTREGA = /^E-[0-9a-f]{6}$/
const DATA_DO_PRAZO = /^(\d{4})-(\d{2})-(\d{2})$/
/** O mesmo formato que o IPC `conversa.nova` aceita (`main/ipc.ts`). */
const ID_DE_CONVERSA = /^C-[a-z0-9]{4,12}$/

/** U4: a conversa aberta pelo "Mandar ao orquestrador" e quando o cartão a gravou. */
export type ConversaDoCartao = { id: string; em: string }

/**
 * Campos desconhecidos (no cartão e na raiz) são mantidos como vieram: um app mais velho, com o mesmo `v`, nunca
 * apaga o campo que um mais novo gravou (U3 e U4 acrescentam campos sem trocar `v`).
 */
export type CartaoDoKanban = {
  /** 'K-' + 8 hex, único no arquivo. */
  id: string
  /** 1 a 200 caracteres, sem quebra de linha, sem espaço nas pontas. */
  titulo: string
  /** Markdown cru, até 20 000 caracteres. */
  descricao: string
  coluna: ColunaDoKanban
  /** Posição na coluna: 0, 1, 2… regravada a cada operação. */
  ordem: number
  criadoEm: string
  editadoEm: string
  /** Igual a `criadoEm` até o primeiro movimento. */
  movidoEm: string
  // U3, todos opcionais (ausente = vazio).
  /** Até 100; id 'E-' + 6 hex, único no cartão; texto de 1 a 300 caracteres numa linha. */
  entregas?: Entrega[]
  /** `null` ou ausente = nenhuma. */
  prioridade?: Prioridade | null
  /** Até 10; cada uma de 1 a 30 caracteres numa linha; sem repetir (sem diferenciar maiúsculas). */
  etiquetas?: string[]
  /** 'AAAA-MM-DD', uma data que existe no calendário; `null` ou ausente = sem prazo. */
  prazo?: string | null
  /** U4: a última conversa aberta a partir do cartão; ausente ou `null` = nunca mandado. Não muda a coluna. */
  conversa?: ConversaDoCartao | null
}

export type Kanban = { v: 1; cartoes: CartaoDoKanban[] }

export const KANBAN_VAZIO: Kanban = { v: 1, cartoes: [] }

/** O que o processo principal devolve ao ler: o kanban, ou a frase do problema (com o caminho) e nada mais. */
export type LeituraDoKanban = { arquivo: string; kanban: Kanban; erro: null } | { arquivo: string; kanban: null; erro: string }

/** U1: título e descrição. U3 acrescenta entregas, prioridade, etiquetas e prazo. */
export type CamposEditaveis = Partial<Pick<CartaoDoKanban, 'titulo' | 'descricao' | 'entregas' | 'prioridade' | 'etiquetas' | 'prazo'>>
const CAMPOS_EDITAVEIS = ['titulo', 'descricao', 'entregas', 'prioridade', 'etiquetas', 'prazo'] as const

export type OperacaoDoKanban =
  | { tipo: 'criar'; id: string; coluna: ColunaDoKanban; titulo: string; descricao?: string }
  | { tipo: 'editar'; id: string; campos: CamposEditaveis }
  /** `posicao`: índice final na coluna de destino, já sem o próprio cartão; `null` (ou além do fim) = fim. */
  | { tipo: 'mover'; id: string; coluna: ColunaDoKanban; posicao: number | null }
  | { tipo: 'excluir'; id: string }
  /** U4: grava a conversa aberta pelo cartão (substitui a anterior), sem mudar coluna nem ordem. */
  | { tipo: 'ligar-conversa'; id: string; conversa: string }

export class ErroDoKanban extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'ErroDoKanban'
  }
}

/** Arquivo de `v` maior que o deste app: lido nunca, gravado nunca. */
export class ErroDeVersaoDoKanban extends ErroDoKanban {
  constructor() {
    super('gravado por uma versão mais nova do app')
    this.name = 'ErroDeVersaoDoKanban'
  }
}

const ehObjeto = (valor: unknown): valor is Record<string, unknown> => typeof valor === 'object' && valor !== null && !Array.isArray(valor)
const ehColuna = (valor: unknown): valor is ColunaDoKanban => (COLUNAS_DO_KANBAN as readonly unknown[]).includes(valor)
const ehData = (valor: unknown): valor is string => typeof valor === 'string' && valor.length > 0 && valor.length <= 40 && !Number.isNaN(Date.parse(valor))

/** O motivo de recusar o título, ou nulo. Usado pela validação e pela tela (botão de salvar desligado). */
export function motivoParaRecusarTitulo(titulo: unknown): string | null {
  if (typeof titulo !== 'string') return 'o título precisa ser texto'
  if (!titulo.trim()) return 'o título não pode ficar vazio'
  if (/[\r\n]/.test(titulo)) return 'o título precisa caber numa linha'
  if (titulo !== titulo.trim()) return 'o título não pode ter espaço nas pontas'
  if (titulo.length > LIMITE_DO_TITULO) return `o título pode ter até ${LIMITE_DO_TITULO} caracteres`
  return null
}

export function motivoParaRecusarDescricao(descricao: unknown): string | null {
  if (typeof descricao !== 'string') return 'a descrição precisa ser texto'
  if (descricao.length > LIMITE_DA_DESCRICAO) return `a descrição pode ter até ${LIMITE_DA_DESCRICAO.toLocaleString('pt-BR')} caracteres`
  return null
}

/** A data 'AAAA-MM-DD' em milissegundos UTC, ou nulo se não está no formato ou não existe (2026-02-30). */
function diaDoPrazo(valor: unknown): number | null {
  if (typeof valor !== 'string') return null
  const partes = DATA_DO_PRAZO.exec(valor)
  if (!partes) return null
  const [ano, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])]
  const data = new Date(Date.UTC(ano, mes - 1, dia))
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) return null
  return data.getTime()
}

/** O mesmo piso do campo de data da tela (min="2000-01-01"): pelo IPC também não entra ano 0100 a 1999. */
export const ANO_MINIMO_DO_PRAZO = 2000

export function motivoParaRecusarPrazo(prazo: unknown): string | null {
  if (prazo === null) return null
  if (diaDoPrazo(prazo) === null) return 'o prazo precisa ser uma data AAAA-MM-DD que exista'
  return Number((prazo as string).slice(0, 4)) < ANO_MINIMO_DO_PRAZO ? `o prazo precisa ser de ${ANO_MINIMO_DO_PRAZO} em diante` : null
}

export function motivoParaRecusarPrioridade(prioridade: unknown): string | null {
  if (prioridade === null || (PRIORIDADES as readonly unknown[]).includes(prioridade)) return null
  return 'prioridade desconhecida (alta, media, baixa ou nenhuma)'
}

/** O motivo de recusar uma etiqueta sozinha (a tela usa antes de acrescentar), ou nulo. */
export function motivoParaRecusarEtiqueta(etiqueta: unknown): string | null {
  if (typeof etiqueta !== 'string' || !etiqueta.trim()) return 'a etiqueta não pode ficar vazia'
  if (/[\r\n]/.test(etiqueta)) return 'a etiqueta precisa caber numa linha'
  if (etiqueta.length > LIMITE_DA_ETIQUETA) return `a etiqueta pode ter até ${LIMITE_DA_ETIQUETA} caracteres`
  return null
}

const chaveDaEtiqueta = (etiqueta: string): string => etiqueta.trim().toLocaleLowerCase('pt-BR')

export function motivoParaRecusarEtiquetas(etiquetas: unknown): string | null {
  if (!Array.isArray(etiquetas)) return 'as etiquetas precisam ser uma lista'
  if (etiquetas.length > LIMITE_DE_ETIQUETAS) return `o cartão pode ter até ${LIMITE_DE_ETIQUETAS} etiquetas`
  const vistas = new Set<string>()
  for (const etiqueta of etiquetas) {
    const motivo = motivoParaRecusarEtiqueta(etiqueta)
    if (motivo) return motivo
    const chave = chaveDaEtiqueta(etiqueta as string)
    if (vistas.has(chave)) return `etiqueta repetida (${etiqueta as string})`
    vistas.add(chave)
  }
  return null
}

/** O motivo de recusar o texto de uma entrega (a tela usa antes de gravar), ou nulo. */
export function motivoParaRecusarTextoDaEntrega(texto: unknown): string | null {
  if (typeof texto !== 'string' || !texto.trim()) return 'a entrega não pode ficar vazia'
  if (/[\r\n]/.test(texto)) return 'a entrega precisa caber numa linha'
  if (texto.length > LIMITE_DO_TEXTO_DA_ENTREGA) return `a entrega pode ter até ${LIMITE_DO_TEXTO_DA_ENTREGA} caracteres`
  return null
}

export function motivoParaRecusarEntregas(entregas: unknown): string | null {
  if (!Array.isArray(entregas)) return 'as entregas precisam ser uma lista'
  if (entregas.length > LIMITE_DE_ENTREGAS) return `o cartão pode ter até ${LIMITE_DE_ENTREGAS} entregas`
  const vistos = new Set<string>()
  for (const [i, entrega] of entregas.entries()) {
    if (!ehObjeto(entrega)) return `entrega ${i + 1}: não é um objeto`
    if (typeof entrega.id !== 'string' || !ID_DE_ENTREGA.test(entrega.id)) return `entrega ${i + 1}: id inválido`
    if (vistos.has(entrega.id)) return `entrega ${i + 1}: id repetido (${entrega.id})`
    vistos.add(entrega.id)
    const texto = motivoParaRecusarTextoDaEntrega(entrega.texto)
    if (texto) return `entrega ${i + 1}: ${texto}`
    if (typeof entrega.feita !== 'boolean') return `entrega ${i + 1}: feita precisa ser verdadeiro ou falso`
  }
  return null
}

export function motivoParaRecusarConversa(conversa: unknown): string | null {
  if (conversa === null) return null
  if (!ehObjeto(conversa)) return 'a conversa do cartão não é um objeto'
  if (typeof conversa.id !== 'string' || !ID_DE_CONVERSA.test(conversa.id)) return 'id de conversa inválido'
  if (!ehData(conversa.em)) return 'a data da conversa do cartão não é uma data'
  return null
}

/** As regras dos quatro campos de U3, as mesmas no arquivo e na operação. Ausente (`undefined`) é sempre válido. */
const MOTIVO_DO_CAMPO = {
  entregas: motivoParaRecusarEntregas,
  prioridade: motivoParaRecusarPrioridade,
  etiquetas: motivoParaRecusarEtiquetas,
  prazo: motivoParaRecusarPrazo
} as const
const CAMPOS_DE_U3 = Object.keys(MOTIVO_DO_CAMPO) as (keyof typeof MOTIVO_DO_CAMPO)[]

function validarCartao(valor: unknown, indice: number): CartaoDoKanban {
  const falha = (motivo: string) => new ErroDoKanban(`cartão ${indice + 1}: ${motivo}`)
  if (!ehObjeto(valor)) throw falha('não é um objeto')
  if (typeof valor.id !== 'string' || !ID_DE_CARTAO.test(valor.id)) throw falha('id inválido')
  const titulo = motivoParaRecusarTitulo(valor.titulo)
  if (titulo) throw falha(titulo)
  const descricao = motivoParaRecusarDescricao(valor.descricao)
  if (descricao) throw falha(descricao)
  if (!ehColuna(valor.coluna)) throw falha('coluna desconhecida')
  if (typeof valor.ordem !== 'number' || !Number.isFinite(valor.ordem)) throw falha('ordem inválida')
  for (const campo of ['criadoEm', 'editadoEm', 'movidoEm'] as const) {
    if (!ehData(valor[campo])) throw falha(`${campo} não é uma data`)
  }
  for (const campo of CAMPOS_DE_U3) {
    const motivo = valor[campo] === undefined ? null : MOTIVO_DO_CAMPO[campo](valor[campo])
    if (motivo) throw falha(motivo)
  }
  const conversa = valor.conversa === undefined ? null : motivoParaRecusarConversa(valor.conversa)
  if (conversa) throw falha(conversa)
  // Cópia rasa: os campos desconhecidos vão junto, como vieram.
  return { ...valor } as CartaoDoKanban
}

const comparar = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Cartões de cada coluna ordenados por `ordem`, depois `criadoEm`, depois `id`, e renumerados 0, 1, 2… */
function normalizar(cartoes: CartaoDoKanban[]): CartaoDoKanban[] {
  return COLUNAS_DO_KANBAN.flatMap((coluna) =>
    cartoes
      .filter((c) => c.coluna === coluna)
      .sort((a, b) => a.ordem - b.ordem || comparar(a.criadoEm, b.criadoEm) || comparar(a.id, b.id))
      .map((c, ordem) => (c.ordem === ordem ? c : { ...c, ordem }))
  )
}

/** Confere o formato e devolve uma cópia normalizada. Lança `ErroDoKanban` (ou `ErroDeVersaoDoKanban`) com a frase. */
export function validarKanban(valor: unknown): Kanban {
  if (!ehObjeto(valor)) throw new ErroDoKanban('o conteúdo não é um objeto')
  if (typeof valor.v !== 'number') throw new ErroDoKanban('falta a versão (v)')
  if (valor.v > VERSAO_DO_KANBAN) throw new ErroDeVersaoDoKanban()
  if (valor.v !== VERSAO_DO_KANBAN) throw new ErroDoKanban(`versão ${valor.v} desconhecida`)
  if (!Array.isArray(valor.cartoes)) throw new ErroDoKanban('a lista de cartões não existe')
  if (valor.cartoes.length > LIMITE_DE_CARTOES) throw new ErroDoKanban(`o kanban pode ter até ${LIMITE_DE_CARTOES} cartões`)
  const cartoes = valor.cartoes.map(validarCartao)
  const vistos = new Set<string>()
  cartoes.forEach((c, i) => {
    if (vistos.has(c.id)) throw new ErroDoKanban(`cartão ${i + 1}: id repetido (${c.id})`)
    vistos.add(c.id)
  })
  return { ...valor, v: VERSAO_DO_KANBAN, cartoes: normalizar(cartoes) } as Kanban
}

/** Os cartões de uma coluna, na ordem gravada. */
export function cartoesDaColuna(kanban: Kanban, coluna: ColunaDoKanban): CartaoDoKanban[] {
  return kanban.cartoes.filter((c) => c.coluna === coluna).sort((a, b) => a.ordem - b.ordem)
}

/** Confere a forma de uma operação vinda da tela. Chave a mais é recusada ("campo desconhecido"). */
export function validarOperacao(valor: unknown): OperacaoDoKanban {
  if (!ehObjeto(valor)) throw new ErroDoKanban('operação inválida')
  const chaves = (permitidas: readonly string[]) => {
    const sobra = Object.keys(valor).find((k) => !permitidas.includes(k))
    if (sobra) throw new ErroDoKanban(`campo desconhecido na operação: ${sobra}`)
  }
  if (typeof valor.id !== 'string' || !ID_DE_CARTAO.test(valor.id)) throw new ErroDoKanban('id de cartão inválido')
  const id = valor.id
  const exigir = (motivo: string | null) => {
    if (motivo) throw new ErroDoKanban(motivo)
  }
  switch (valor.tipo) {
    case 'criar': {
      chaves(['tipo', 'id', 'coluna', 'titulo', 'descricao'])
      if (!ehColuna(valor.coluna)) throw new ErroDoKanban('coluna desconhecida')
      const titulo = typeof valor.titulo === 'string' ? valor.titulo.trim() : valor.titulo
      exigir(motivoParaRecusarTitulo(titulo))
      if (valor.descricao !== undefined) exigir(motivoParaRecusarDescricao(valor.descricao))
      return { tipo: 'criar', id, coluna: valor.coluna, titulo: titulo as string, ...(valor.descricao !== undefined ? { descricao: valor.descricao as string } : {}) }
    }
    case 'editar': {
      chaves(['tipo', 'id', 'campos'])
      if (!ehObjeto(valor.campos)) throw new ErroDoKanban('campos inválidos')
      const sobra = Object.keys(valor.campos).find((k) => !(CAMPOS_EDITAVEIS as readonly string[]).includes(k))
      if (sobra) throw new ErroDoKanban(`campo desconhecido: ${sobra}`)
      const campos: CamposEditaveis = {}
      if (valor.campos.titulo !== undefined) {
        const titulo = typeof valor.campos.titulo === 'string' ? valor.campos.titulo.trim() : valor.campos.titulo
        exigir(motivoParaRecusarTitulo(titulo))
        campos.titulo = titulo as string
      }
      if (valor.campos.descricao !== undefined) {
        exigir(motivoParaRecusarDescricao(valor.campos.descricao))
        campos.descricao = valor.campos.descricao as string
      }
      const { entregas, prioridade, etiquetas, prazo } = valor.campos
      if (entregas !== undefined) {
        // Tira o espaço das pontas de cada texto e guarda só os três campos de uma entrega.
        const limpas = Array.isArray(entregas)
          ? entregas.map((e: unknown) => (ehObjeto(e) ? { id: e.id, texto: typeof e.texto === 'string' ? e.texto.trim() : e.texto, feita: e.feita } : e))
          : entregas
        exigir(motivoParaRecusarEntregas(limpas))
        campos.entregas = limpas as Entrega[]
      }
      if (prioridade !== undefined) {
        exigir(motivoParaRecusarPrioridade(prioridade))
        campos.prioridade = prioridade as Prioridade | null
      }
      if (etiquetas !== undefined) {
        const limpas = Array.isArray(etiquetas) ? etiquetas.map((e: unknown) => (typeof e === 'string' ? e.trim() : e)) : etiquetas
        exigir(motivoParaRecusarEtiquetas(limpas))
        campos.etiquetas = limpas as string[]
      }
      if (prazo !== undefined) {
        exigir(motivoParaRecusarPrazo(prazo))
        campos.prazo = prazo as string | null
      }
      if (!Object.keys(campos).length) throw new ErroDoKanban('nada para editar')
      return { tipo: 'editar', id, campos }
    }
    case 'mover': {
      chaves(['tipo', 'id', 'coluna', 'posicao'])
      if (!ehColuna(valor.coluna)) throw new ErroDoKanban('coluna desconhecida')
      const posicao = valor.posicao
      if (posicao !== null && !(typeof posicao === 'number' && Number.isInteger(posicao) && posicao >= 0)) throw new ErroDoKanban('posição inválida')
      return { tipo: 'mover', id, coluna: valor.coluna, posicao: posicao as number | null }
    }
    case 'excluir':
      chaves(['tipo', 'id'])
      return { tipo: 'excluir', id }
    case 'ligar-conversa':
      chaves(['tipo', 'id', 'conversa'])
      if (typeof valor.conversa !== 'string' || !ID_DE_CONVERSA.test(valor.conversa)) throw new ErroDoKanban('id de conversa inválido')
      return { tipo: 'ligar-conversa', id, conversa: valor.conversa }
    default:
      throw new ErroDoKanban('tipo de operação desconhecido')
  }
}

/** Troca os cartões das colunas tocadas pelas listas dadas (já na ordem), renumera e valida o resultado. */
function comColunas(k: Kanban, colunas: Partial<Record<ColunaDoKanban, CartaoDoKanban[]>>): Kanban {
  const tocadas = Object.keys(colunas) as ColunaDoKanban[]
  const intactos = k.cartoes.filter((c) => !tocadas.includes(c.coluna))
  const novos = tocadas.flatMap((coluna) => (colunas[coluna] ?? []).map((c, ordem) => ({ ...c, coluna, ordem })))
  return validarKanban({ ...k, cartoes: [...intactos, ...novos] })
}

/** Campo vazio de U3 (`null`, `[]` ou ausente) vale o mesmo; listas comparam pelo conteúdo. */
function mesmoValor(campo: (typeof CAMPOS_EDITAVEIS)[number], a: unknown, b: unknown): boolean {
  const vazio = campo === 'entregas' || campo === 'etiquetas' ? [] : campo === 'prioridade' || campo === 'prazo' ? null : undefined
  return JSON.stringify(a ?? vazio) === JSON.stringify(b ?? vazio)
}

/**
 * Aplica a operação e devolve o kanban novo, já validado. Devolve **o mesmo objeto** quando nada muda (mover para o
 * mesmo lugar, editar com os mesmos valores): quem chama não grava. Pura: não toca em `k`.
 */
export function aplicarOperacao(k: Kanban, op: OperacaoDoKanban, agora: string): Kanban {
  const atual = k.cartoes.find((c) => c.id === op.id)
  if (op.tipo === 'criar') {
    if (atual) throw new ErroDoKanban('já existe um cartão com este id')
    const novo: CartaoDoKanban = {
      id: op.id,
      titulo: op.titulo,
      descricao: op.descricao ?? '',
      coluna: op.coluna,
      ordem: 0,
      criadoEm: agora,
      editadoEm: agora,
      movidoEm: agora
    }
    return comColunas(k, { [op.coluna]: [...cartoesDaColuna(k, op.coluna), novo] })
  }
  if (!atual) throw new ErroDoKanban('o cartão não existe mais; a tela foi atualizada')
  switch (op.tipo) {
    case 'editar': {
      const mudou = CAMPOS_EDITAVEIS.some((campo) => op.campos[campo] !== undefined && !mesmoValor(campo, op.campos[campo], atual[campo]))
      if (!mudou) return k
      const editado = { ...atual, ...op.campos, editadoEm: agora }
      return comColunas(k, { [atual.coluna]: cartoesDaColuna(k, atual.coluna).map((c) => (c.id === op.id ? editado : c)) })
    }
    case 'mover': {
      const origem = cartoesDaColuna(k, atual.coluna)
      const destino = cartoesDaColuna(k, op.coluna).filter((c) => c.id !== op.id)
      const posicao = op.posicao === null ? destino.length : Math.min(Math.max(op.posicao, 0), destino.length)
      if (atual.coluna === op.coluna && origem.indexOf(atual) === posicao) return k
      destino.splice(posicao, 0, { ...atual, coluna: op.coluna, movidoEm: agora })
      if (atual.coluna === op.coluna) return comColunas(k, { [op.coluna]: destino })
      return comColunas(k, { [atual.coluna]: origem.filter((c) => c.id !== op.id), [op.coluna]: destino })
    }
    case 'excluir':
      return comColunas(k, { [atual.coluna]: cartoesDaColuna(k, atual.coluna).filter((c) => c.id !== op.id) })
    case 'ligar-conversa': {
      // A mesma conversa de novo não muda nada; outra substitui a anterior. Coluna, ordem e datas do cartão ficam.
      if (atual.conversa?.id === op.conversa) return k
      const ligado = { ...atual, conversa: { id: op.conversa, em: agora } }
      return validarKanban({ ...k, cartoes: k.cartoes.map((c) => (c.id === op.id ? ligado : c)) })
    }
  }
}

/** 'K-' + 8 hex, pelo `crypto.getRandomValues` (existe no renderer e no Node). */
export function novoIdDeCartao(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4))
  return `K-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/** 'E-' + 6 hex, pelo `crypto.getRandomValues`. Único no cartão: quem acrescenta confere (a validação recusa repetido). */
export function novoIdDeEntrega(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(3))
  return `E-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/** Quantas entregas estão feitas e quantas existem ("2/5"). Sem entregas: 0/0, e o cartão não mostra nada. */
export function progressoDasEntregas(entregas: readonly Entrega[] | null | undefined): { feitas: number; total: number } {
  const lista = entregas ?? []
  return { feitas: lista.filter((e) => e.feita).length, total: lista.length }
}

/** A data local do relógio em 'AAAA-MM-DD' (o "hoje" do `chipDoPrazo`). */
export function dataLocal(agora: Date = new Date()): string {
  const dois = (n: number) => String(n).padStart(2, '0')
  return `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`
}

export type ChipDoPrazo = {
  tipo: 'venceu' | 'hoje' | 'amanha' | 'data'
  /** O que aparece no chip: "venceu", "hoje", "amanhã" ou a data (05/12, com o ano quando não é o de hoje). */
  rotulo: string
  /** A data inteira, DD/MM/AAAA, para a dica. */
  data: string
}

/**
 * O chip do prazo comparado a `hoje` (os dois 'AAAA-MM-DD', datas de calendário, sem fuso). Antes de hoje: "venceu";
 * hoje; amanhã; depois disso, a data, sem alerta. Sem prazo (ou prazo que não é data): nulo.
 */
export function chipDoPrazo(prazo: string | null | undefined, hoje: string): ChipDoPrazo | null {
  const dia = diaDoPrazo(prazo)
  const diaDeHoje = diaDoPrazo(hoje)
  if (dia === null || diaDeHoje === null || !prazo) return null
  const [ano, mes, d] = prazo.split('-')
  const data = `${d}/${mes}/${ano}`
  const dias = Math.round((dia - diaDeHoje) / 86_400_000)
  if (dias < 0) return { tipo: 'venceu', rotulo: 'venceu', data }
  if (dias === 0) return { tipo: 'hoje', rotulo: 'hoje', data }
  if (dias === 1) return { tipo: 'amanha', rotulo: 'amanhã', data }
  return { tipo: 'data', rotulo: ano === hoje.slice(0, 4) ? `${d}/${mes}` : data, data }
}

/**
 * Mesma pasta no Windows: `/` vale `\`, separador no fim não conta, maiúsculas não contam. É assim que a aba acha o
 * projeto guardado nas preferências pelo caminho, e não pelo id `P-`, que muda ao remover e adicionar a pasta.
 */
export function mesmoCaminho(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const limpo = (c: string) => c.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
  return limpo(a) === limpo(b)
}

/** A primeira linha com texto da descrição, sem as marcas de markdown do começo, para o cartão fechado. */
export function resumoDaDescricao(descricao: string): string {
  const linha = descricao.split(/\r?\n/).find((l) => l.trim()) ?? ''
  return linha
    .trim()
    .replace(/^(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, '')
    .replace(/[*_`~]/g, '')
    .trim()
}
