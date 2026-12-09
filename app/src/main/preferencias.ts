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
import { ESCRITORIO_PADRAO, type Escritorio } from '@shared/escritorio'
import { motivoParaRecusarNome } from '@shared/nomeDaPessoa'
import type { AppPermitido } from '@shared/computer'
import { CLIENTES_REMOTOS, chaveDoApp, conferirExecutavel, nomeDoExecutavel } from '../../scripts/houdini-computer/travas.mjs'
import { AVISO_DESFEITO, type Vigiar, vigiarPelaPasta } from './computer/estadoEmDisco'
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
  /** Modo escritório (Decisão 132). Desligado por padrão, inclusive em arquivo de antes desta versão. */
  escritorio: Escritorio
  /**
   * "Abrir com o Windows" das Tarefas (T7, Decisão 140): nulo é automático (liga com uma Tarefa ativa); falso, o Marcus
   * desmarcou na bandeja e fica desmarcado mesmo com Tarefas novas. Nulo em arquivo de antes desta versão.
   */
  abrirComOWindows: null | false
  /**
   * Computer use (DESIGN_COMPUTER_USE_NO_APP, C6): os apps em "Sempre permitir". O que vale é a memória do app: na
   * abertura, a lista lida aqui passa pelo selo (Decisão 151), e o vigia desfaz a mudança feita por fora (Decisão 147).
   */
  appsSemprePermitidos: AppPermitido[]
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

/** Decisão 132. Valor estranho em qualquer campo vira o padrão daquele campo; `ligado` só com `true` literal. */
export function validarEscritorio(valor: unknown): Escritorio {
  const e = (valor ?? {}) as Record<string, unknown>
  const p = (e.pcPreparado ?? null) as Record<string, unknown> | null
  return {
    ligado: e.ligado === true,
    // A mesma regra da pergunta do primeiro uso (Decisão 144): nome que não serve de pasta vira nulo.
    pessoa: typeof e.pessoa === 'string' && motivoParaRecusarNome(e.pessoa) === null ? e.pessoa : null,
    pastaBase: typeof e.pastaBase === 'string' && /^[A-Za-z]:\\[^\r\n\t]{0,197}$/.test(e.pastaBase) ? e.pastaBase : null,
    pcPreparado:
      p && Number.isInteger(p.versao) && (p.versao as number) >= 1 && typeof p.hash === 'string' && /^[0-9a-f]{64}$/.test(p.hash) && typeof p.em === 'string'
        ? { versao: p.versao as number, hash: p.hash, em: p.em }
        : null
  }
}

const PADRAO: Guardado = {
  v: 1,
  janela: { width: 1440, height: 900, maximizada: false },
  preferencias: { tela: 'conversas', sessao: null, task: null, lista: LISTA_PADRAO, painel: PAINEL_PADRAO, vistas: {}, vistaPadrao: VISTA_PADRAO, painelAberto: true, kanbanProjeto: null },
  projetos: [],
  projetosRemovidos: [],
  trazidasDoOrca: [],
  terminal: TERMINAL_PADRAO,
  escritorio: ESCRITORIO_PADRAO,
  abrirComOWindows: null,
  appsSemprePermitidos: []
}

const TELAS: Tela[] = ['conversas', 'quadro', 'fluxo', 'kanban', 'tarefas']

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
    painelAberto: typeof p.painelAberto === 'boolean' ? p.painelAberto : true,
    kanbanProjeto: validarKanbanProjeto(p.kanbanProjeto)
  }
}

/** Caminho do último projeto da aba Kanban (Decisão 117): texto de 1 a 1000 caracteres numa linha; senão nulo. */
export function validarKanbanProjeto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.length >= 1 && valor.length <= 1000 && !/[\r\n\t]/.test(valor) ? valor : null
}

export const LIMITE_DE_SEMPRE_PERMITIDOS = 50

/**
 * Por que um app não entra no "Sempre permitir" (C6), com as regras do `travas.mjs`: executável na lista negada ou
 * protegido, nome estranho, cliente remoto sem o título (a aprovação dele é por executável e título, Decisão 148).
 * Nulo: pode entrar. `chave` é a forma guardada (minúscula; `mstsc|titulo cortado` nos clientes remotos).
 */
export function conferirSemprePermitido(executavel: unknown, appExe = ''): { chave: string; motivo: null } | { chave: null; motivo: string } {
  const texto = typeof executavel === 'string' ? executavel.trim() : ''
  const [baseBruta, ...resto] = texto.split('|')
  const base = nomeDoExecutavel(baseBruta)
  if (!base || !/^[\w.+\- ]{1,80}$/.test(base)) return { chave: null, motivo: 'falta o nome do executável' }
  const recusa = conferirExecutavel({ executavel: base }, { appExe })
  if (recusa) return { chave: null, motivo: recusa.motivo }
  const remoto = (CLIENTES_REMOTOS as string[]).includes(base)
  const titulo = resto.join('|').trim()
  if (remoto && !titulo) return { chave: null, motivo: `${base} é a área de trabalho remota: diga também o título da janela (o computador remoto)` }
  if (!remoto && resto.length) return { chave: null, motivo: `${base} não é cliente remoto: a chave é só o executável` }
  const chave = chaveDoApp(base, titulo)
  if (chave.length > 160 || chave.endsWith('|')) return { chave: null, motivo: 'o título da janela remota não serve' }
  return { chave, motivo: null }
}

/** Lista "Sempre permitir" só com o que pode entrar, sem repetir a chave, até 50. Nome estranho vira o executável. */
export function validarSemprePermitidos(valor: unknown, appExe = ''): AppPermitido[] {
  if (!Array.isArray(valor)) return []
  const vistos = new Set<string>()
  const lista: AppPermitido[] = []
  for (const item of valor) {
    if (!item || typeof item !== 'object') continue
    const { chave } = conferirSemprePermitido((item as Record<string, unknown>).executavel, appExe)
    if (!chave || vistos.has(chave)) continue
    vistos.add(chave)
    const nome = (item as Record<string, unknown>).nome
    lista.push({ executavel: chave, nome: typeof nome === 'string' && nome.trim() && nome.length <= 80 && !/[\r\n\t]/.test(nome) ? nome.trim() : chave })
  }
  return lista.slice(0, LIMITE_DE_SEMPRE_PERMITIDOS)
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
        terminal: validarTerminal(lido.terminal),
        escritorio: validarEscritorio(lido.escritorio),
        abrirComOWindows: lido.abrirComOWindows === false ? false : null,
        appsSemprePermitidos: validarSemprePermitidos(lido.appsSemprePermitidos)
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
    salvarOndeRodam: (ondeRodam: OndeRodam): boolean => salvar({ terminal: { ...atual.terminal, ondeRodam } }),
    escritorio: (): Escritorio => atual.escritorio,
    /** Grava a parte do modo escritório que mudou, revalidada (Decisão 132). Falso quando não gravou. */
    salvarEscritorio: (m: Partial<Escritorio>): boolean => salvar({ escritorio: validarEscritorio({ ...atual.escritorio, ...m }) }),
    abrirComOWindows: (): null | false => atual.abrirComOWindows,
    /** Desmarcar na bandeja grava `false`; marcar de novo volta ao automático (nulo). Falso quando não gravou. */
    salvarAbrirComOWindows: (marcado: boolean): boolean => salvar({ abrirComOWindows: marcado ? null : false }),
    /** Computer use (C6): a lista "Sempre permitir" da memória. Na abertura, a lida do arquivo, antes do selo. */
    semprePermitidos: (): AppPermitido[] => atual.appsSemprePermitidos,
    /** Grava a lista revalidada. A ordem com o selo fica com a central do computer use. Falso quando não gravou. */
    salvarSemprePermitidos: (lista: AppPermitido[]): boolean => salvar({ appsSemprePermitidos: validarSemprePermitidos(lista) }),
    /**
     * Barreira 4 da Decisão 147: o `appsSemprePermitidos` do `orquestrador.json` mudado por fora volta ao da memória
     * na hora, com log e aviso. Só esse campo é regravado; os outros ficam como estão no arquivo. Devolve o "parar".
     */
    vigiarSemprePermitidos(o: { log(mensagem: string): void; notificar(titulo: string, corpo: string): void; vigiar?: Vigiar }): () => void {
      const conferir = (): void => {
        let lido: Record<string, unknown> | null = null
        try {
          const valor = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : null
          lido = valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
        } catch {
          lido = null
        }
        const noArquivo = lido ? (lido.appsSemprePermitidos ?? []) : null
        if (noArquivo !== null && JSON.stringify(noArquivo) === JSON.stringify(atual.appsSemprePermitidos)) return
        try {
          gravarJson(arquivo, lido ? { ...lido, appsSemprePermitidos: atual.appsSemprePermitidos } : atual)
        } catch (erro) {
          o.log(`computer use: não regravei o orquestrador.json (${(erro as Error).message})`)
        }
        o.log('computer use: o "Sempre permitir" do orquestrador.json mudou fora do Houdini e voltou ao que o app tem na memória')
        o.notificar('Houdini', AVISO_DESFEITO)
      }
      try {
        return (o.vigiar ?? vigiarPelaPasta)(pasta, 'orquestrador.json', conferir)
      } catch (erro) {
        o.log(`computer use: o vigia do orquestrador.json não ligou (${(erro as Error).message})`)
        return () => undefined
      }
    }
  }
}

export type Guarda = ReturnType<typeof criarGuarda>
