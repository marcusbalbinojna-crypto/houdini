// Preferências do app (C1), a lista de projetos do app (Decisão 23) e as sessões trazidas do Orca (Decisão 28), na
// pasta de dados do próprio app.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  type AparenciaDoTerminal,
  LISTA_PADRAO,
  PAINEL_PADRAO,
  type Preferencias,
  type PreferenciasDaLista,
  type PreferenciasDoPainel,
  type Projeto,
  SECOES_DO_PAINEL,
  type Tela,
  VISTA_PADRAO,
  type VistaDaConversa
} from '@shared/protocolo'
import { type ProjetoGuardado, type Removido, migrarProjetosAntigos, validarRemovidos } from './projetos/lista'

export type Janela = { x?: number; y?: number; width: number; height: number; maximizada: boolean }

/**
 * Onde os terminais novos rodam (M10): no serviço de terminais, que sobrevive ao app (padrão), ou dentro do app, como
 * antes, morrendo com ele. Terminais já vivos no serviço são reanexados qualquer que seja a preferência.
 */
export type OndeRodam = 'servico' | 'app'

/** Terminais do app: aparência (S3), argumentos extras do agente (vazio: vale a configuração do Claude Code), teto de workers e onde rodam. */
export type DoTerminal = { aparencia: AparenciaDoTerminal; argumentosDoAgente: string[]; limiteDeWorkers: number; ondeRodam: OndeRodam }

/** Sessão do Orca que veio para um terminal do app: some da lista do Orca enquanto não tiver terminal vivo lá. */
export type Trazida = { orcaSessionId: string; claudeSessionId: string; terminalApp: string; em: string }

export const LIMITE_DE_TRAZIDAS = 200

export type Guardado = {
  v: 1
  janela: Janela
  preferencias: Preferencias
  projetos: ProjetoGuardado[]
  projetosRemovidos: Removido[]
  trazidasDoOrca: Trazida[]
  terminal: DoTerminal
}

export const TERMINAL_PADRAO: DoTerminal = { aparencia: { fonte: 'Cascadia Mono', tamanho: 14, tema: 'tango-dark' }, argumentosDoAgente: [], limiteDeWorkers: 8, ondeRodam: 'servico' }

/** Só valores que fazem sentido: fonte com nome simples, tamanho entre 9 e 28, argumentos que começam com "--". */
export function validarTerminal(valor: unknown): DoTerminal {
  const t = (valor ?? {}) as Record<string, unknown>
  const a = (t.aparencia ?? {}) as Record<string, unknown>
  const fonte = typeof a.fonte === 'string' && /^[\w .'-]{1,60}$/.test(a.fonte) ? a.fonte : TERMINAL_PADRAO.aparencia.fonte
  const tamanho = typeof a.tamanho === 'number' && a.tamanho >= 9 && a.tamanho <= 28 ? a.tamanho : TERMINAL_PADRAO.aparencia.tamanho
  const argumentos = Array.isArray(t.argumentosDoAgente) ? t.argumentosDoAgente.filter((x): x is string => typeof x === 'string' && /^--?[\w-]+(=.*)?$|^[\w.:-]+$/.test(x)).slice(0, 10) : []
  const limite = typeof t.limiteDeWorkers === 'number' && t.limiteDeWorkers >= 1 && t.limiteDeWorkers <= 16 ? Math.floor(t.limiteDeWorkers) : TERMINAL_PADRAO.limiteDeWorkers
  // Arquivo de antes desta versão, ou valor estranho: o padrão, o serviço.
  const ondeRodam: OndeRodam = t.ondeRodam === 'app' ? 'app' : 'servico'
  return { aparencia: { fonte, tamanho, tema: 'tango-dark' }, argumentosDoAgente: argumentos, limiteDeWorkers: limite, ondeRodam }
}

const PADRAO: Guardado = {
  v: 1,
  janela: { width: 1440, height: 900, maximizada: false },
  preferencias: { tela: 'conversas', sessao: null, task: null, lista: LISTA_PADRAO, painel: PAINEL_PADRAO, vistas: {}, vistaPadrao: VISTA_PADRAO, painelAberto: true },
  projetos: [],
  projetosRemovidos: [],
  trazidasDoOrca: [],
  terminal: TERMINAL_PADRAO
}

const TELAS: Tela[] = ['conversas', 'quadro', 'fluxo']

function gravarJson(arquivo: string, valor: unknown): void {
  mkdirSync(dirname(arquivo), { recursive: true })
  const temporario = `${arquivo}.${process.pid}.tmp`
  writeFileSync(temporario, `${JSON.stringify(valor, null, 2)}\n`, 'utf8')
  renameSync(temporario, arquivo)
}

export const LIMITE_DE_RECOLHIDOS = 100
/** Fixar é para o punhado do dia: passou disso, saem as fixadas há mais tempo. */
export const LIMITE_DE_FIXADAS = 30

/** Nomes ou ids válidos, sem repetir, ficando os últimos `limite`. */
function listaDeNomes(valor: unknown, limite: number): string[] {
  const nomes = Array.isArray(valor) ? valor.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 200) : []
  return [...new Set(nomes)].slice(-limite)
}

/**
 * Seção das inativas, projetos e orquestradores recolhidos e sessões fixadas. Na primeira execução (e com valor
 * estranho), as inativas começam recolhidas e nada vem fixado. Arquivo de antes desta versão só tem
 * `filtroDaLista`: "todas" vira a seção aberta.
 */
export function validarLista(lista: unknown, filtroAntigo: unknown): PreferenciasDaLista {
  const l = (lista ?? {}) as Record<string, unknown>
  return {
    inativasAbertas: typeof l.inativasAbertas === 'boolean' ? l.inativasAbertas : filtroAntigo === 'todas',
    projetosRecolhidos: listaDeNomes(l.projetosRecolhidos, LIMITE_DE_RECOLHIDOS),
    orquestradoresRecolhidos: listaDeNomes(l.orquestradoresRecolhidos, LIMITE_DE_RECOLHIDOS),
    fixadas: listaDeNomes(l.fixadas, LIMITE_DE_FIXADAS)
  }
}

/** Seções do painel da task: cada uma fica como o Marcus deixou; a que faltar (ou vier estranha) volta ao padrão. */
export function validarPainel(painel: unknown): PreferenciasDoPainel {
  const p = (painel ?? {}) as Record<string, unknown>
  return Object.fromEntries(SECOES_DO_PAINEL.map((s) => [s, typeof p[s] === 'boolean' ? p[s] : PAINEL_PADRAO[s]])) as PreferenciasDoPainel
}

/** Sessões com a vista guardada: as escolhidas por último ficam; terminal encerrado há muito tempo sai sozinho. */
export const LIMITE_DE_VISTAS = 200

/** Vista do centro por sessão do app: só ids de terminal e os dois valores; o resto some. */
export function validarVistas(vistas: unknown): Record<string, VistaDaConversa> {
  if (!vistas || typeof vistas !== 'object' || Array.isArray(vistas)) return {}
  const validas = Object.entries(vistas as Record<string, unknown>).filter(
    (par): par is [string, VistaDaConversa] => /^[A-Za-z0-9_-]{1,120}$/.test(par[0]) && (par[1] === 'chat' || par[1] === 'terminal')
  )
  return Object.fromEntries(validas.slice(-LIMITE_DE_VISTAS))
}

export function validarPreferencias(valor: unknown): Preferencias {
  const p = (valor ?? {}) as Record<string, unknown>
  const texto = (v: unknown) => (typeof v === 'string' && v.length <= 200 ? v : null)
  return {
    tela: TELAS.includes(p.tela as Tela) ? (p.tela as Tela) : 'conversas',
    sessao: texto(p.sessao),
    task: texto(p.task),
    lista: validarLista(p.lista, p.filtroDaLista),
    painel: validarPainel(p.painel),
    vistas: validarVistas(p.vistas),
    // Arquivo de antes desta versão, ou valor estranho: terminal e painel aberto, como era.
    vistaPadrao: p.vistaPadrao === 'chat' || p.vistaPadrao === 'terminal' ? p.vistaPadrao : VISTA_PADRAO,
    painelAberto: typeof p.painelAberto === 'boolean' ? p.painelAberto : true
  }
}

export function validarTrazidas(valor: unknown): Trazida[] {
  if (!Array.isArray(valor)) return []
  const texto = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200
  return valor
    .filter((t): t is Trazida => Boolean(t) && texto(t.orcaSessionId) && texto(t.claudeSessionId) && texto(t.terminalApp))
    .map((t) => ({ orcaSessionId: t.orcaSessionId, claudeSessionId: t.claudeSessionId, terminalApp: t.terminalApp, em: typeof t.em === 'string' ? t.em : '' }))
    .slice(-LIMITE_DE_TRAZIDAS)
}

export function criarGuarda(pasta: string) {
  const arquivo = join(pasta, 'orquestrador.json')
  let atual: Guardado = PADRAO
  try {
    if (existsSync(arquivo)) {
      const lido = JSON.parse(readFileSync(arquivo, 'utf8')) as Partial<Guardado>
      atual = {
        v: 1,
        janela: { ...PADRAO.janela, ...(lido.janela ?? {}) },
        preferencias: validarPreferencias(lido.preferencias),
        projetos: Array.isArray(lido.projetos) ? migrarProjetosAntigos(lido.projetos as Projeto[]) : [],
        projetosRemovidos: validarRemovidos(lido.projetosRemovidos),
        trazidasDoOrca: validarTrazidas(lido.trazidasDoOrca),
        terminal: validarTerminal(lido.terminal)
      }
    }
  } catch {
    atual = PADRAO
  }
  /** Falso quando não gravou: o app segue com o que tem na memória, e quem chamou pode avisar o Marcus. */
  const salvar = (mudanca: Partial<Guardado>): boolean => {
    atual = { ...atual, ...mudanca }
    try {
      gravarJson(arquivo, atual)
      return true
    } catch {
      return false
    }
  }
  return {
    janela: (): Janela => atual.janela,
    salvarJanela: (janela: Janela) => {
      salvar({ janela })
    },
    preferencias: (): Preferencias => atual.preferencias,
    salvarPreferencias: (preferencias: unknown) => {
      salvar({ preferencias: validarPreferencias(preferencias) })
    },
    projetos: (): ProjetoGuardado[] => atual.projetos,
    salvarProjetos: (projetos: Projeto[]) => salvar({ projetos: migrarProjetosAntigos(projetos) }),
    removidos: (): Removido[] => atual.projetosRemovidos,
    salvarRemovidos: (removidos: Removido[]) => salvar({ projetosRemovidos: removidos }),
    trazidas: (): Trazida[] => atual.trazidasDoOrca,
    salvarTrazidas: (trazidas: Trazida[]) => salvar({ trazidasDoOrca: trazidas.slice(-LIMITE_DE_TRAZIDAS) }),
    terminal: (): DoTerminal => atual.terminal,
    /** Troca onde os terminais novos rodam (bandeja, S2). Falso quando não gravou. */
    salvarOndeRodam: (ondeRodam: OndeRodam): boolean => salvar({ terminal: { ...atual.terminal, ondeRodam } })
  }
}

export type Guarda = ReturnType<typeof criarGuarda>
