// A lista de projetos do app (Decisões 23 a 25). Funções puras sobre a lista gravada no orquestrador.json: o motor
// guarda, a ponte chama. O Orca só acrescenta projetos; nunca tira nem renomeia.
import { randomBytes } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'
import type { Projeto } from '@shared/protocolo'
import { SKILLS_DESLIGADAS_POR_PADRAO, liberadasIniciais, validarLiberadas } from '@shared/skillsDoProjeto'
import type { RepoDoCli } from '../orca/sessoes'

export class RecusaDeLista extends Error {}

/**
 * Projeto como fica no orquestrador.json. `adicionadoEm` vazio: veio do formato antigo, antes da lista própria.
 * `skillsLiberadas`: as skills de `SKILLS_DESLIGADAS_POR_PADRAO` que as sessões do app neste projeto enxergam (P-4).
 * `logo`: caminho absoluto da imagem que o Marcus escolheu para o projeto. Ausente: o logo é procurado no repositório.
 */
export type ProjetoGuardado = {
  id: string
  nome: string
  caminho: string
  origem: 'orca' | 'app'
  orcaId: string | null
  adicionadoEm: string
  skillsLiberadas: string[]
  logo?: string
}

/** Caminho de logo como fica gravado: absoluto e de no máximo 1000 caracteres; o resto é descartado na leitura. */
const logoValido = (valor: unknown): valor is string => typeof valor === 'string' && valor.length > 0 && valor.length <= 1000 && isAbsolute(valor) && !/[\r\n\t]/.test(valor)

/** Projeto do Orca que o Marcus removeu no app: o `repo list` não o traz de volta (AT-S06). */
export type Removido = { orcaId: string | null; caminho: string }

export const LIMITE_DO_NOME = 80

/** Caminho para comparar: absoluto, com barras invertidas, sem barra no fim e sem diferenciar maiúsculas (Windows). */
export const normalizarCaminho = (p: string): string => resolve(p).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/** Caminho para gravar e mostrar: absoluto, com barras invertidas e sem barra no fim, na grafia original. */
const caminhoLimpo = (p: string): string => {
  const limpo = resolve(p).replace(/\//g, '\\')
  return /^[A-Za-z]:\\$/.test(limpo) ? limpo : limpo.replace(/\\+$/, '')
}

const nomeDaPasta = (caminho: string): string => basename(caminho.replace(/[\\/]+$/, '')) || caminho

/**
 * Projetos gravados antes da lista própria (todos vindos do `repo list`) viram `origem: 'orca'` com o id do Orca. Os
 * gravados antes das skills por projeto ganham o valor inicial (`liberadasIniciais`); com o campo, vale o gravado.
 * O `logo` só passa quando é um caminho absoluto; sem ele (ou inválido), o projeto segue válido, com o logo automático.
 */
export function migrarProjetosAntigos(lista: Projeto[]): ProjetoGuardado[] {
  const saida: ProjetoGuardado[] = []
  for (const p of lista) {
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.caminho !== 'string' || !p.caminho) continue
    const bruto = p as Partial<ProjetoGuardado>
    const origem = bruto.origem === 'app' ? 'app' : 'orca'
    const orcaId = typeof bruto.orcaId === 'string' && bruto.orcaId ? bruto.orcaId : bruto.origem === undefined ? p.id : null
    const nome = typeof p.nome === 'string' && p.nome ? p.nome.slice(0, LIMITE_DO_NOME) : nomeDaPasta(p.caminho)
    saida.push({
      id: p.id,
      nome,
      caminho: p.caminho,
      origem,
      orcaId,
      adicionadoEm: typeof bruto.adicionadoEm === 'string' ? bruto.adicionadoEm : '',
      skillsLiberadas: Array.isArray(bruto.skillsLiberadas) ? validarLiberadas(bruto.skillsLiberadas) : liberadasIniciais(nome, p.caminho),
      ...(logoValido(bruto.logo) ? { logo: bruto.logo } : {})
    })
  }
  return saida
}

export function validarRemovidos(valor: unknown): Removido[] {
  if (!Array.isArray(valor)) return []
  return valor
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object' && typeof (r as Removido).caminho === 'string')
    .map((r) => ({ orcaId: typeof r.orcaId === 'string' && r.orcaId ? r.orcaId : null, caminho: r.caminho as string }))
}

/**
 * A cada leitura do Orca: repo já na lista pelo `orcaId` não muda; repo cuja pasta já está na lista sem `orcaId`
 * passa a ter o `orcaId` (o `id` fica); repo novo que não foi removido entra com o id do Orca; quem sumiu do Orca fica.
 */
export function mesclarComOrca(lista: ProjetoGuardado[], repos: RepoDoCli[], removidos: Removido[], agora: string): ProjetoGuardado[] {
  const saida = lista.map((p) => ({ ...p }))
  const fora = new Set<string>()
  for (const r of removidos) {
    if (r.orcaId) fora.add(r.orcaId)
    fora.add(normalizarCaminho(r.caminho))
  }
  for (const repo of repos) {
    if (!repo?.id || !repo.path) continue
    const caminho = normalizarCaminho(repo.path)
    if (saida.some((p) => p.orcaId === repo.id)) continue
    const mesmaPasta = saida.find((p) => !p.orcaId && normalizarCaminho(p.caminho) === caminho)
    if (mesmaPasta) {
      mesmaPasta.orcaId = repo.id
      continue
    }
    if (fora.has(repo.id) || fora.has(caminho)) continue
    const nome = (repo.displayName || nomeDaPasta(repo.path)).slice(0, LIMITE_DO_NOME)
    const pasta = caminhoLimpo(repo.path)
    saida.push({ id: repo.id, orcaId: repo.id, origem: 'orca', nome, caminho: pasta, adicionadoEm: agora, skillsLiberadas: liberadasIniciais(nome, pasta) })
  }
  return saida
}

export type SistemaDeArquivos = { ehPasta(caminho: string): boolean; temGit(caminho: string): boolean; novoId(): string }

export const sistemaReal: SistemaDeArquivos = {
  ehPasta: (caminho) => {
    try {
      return statSync(caminho).isDirectory()
    } catch {
      return false
    }
  },
  // `.git` pode ser pasta (repositório) ou arquivo (worktree): os dois contam.
  temGit: (caminho) => existsSync(join(caminho, '.git')),
  novoId: () => `P-${randomBytes(4).toString('hex')}`
}

export const AVISO_SEM_GIT = 'Esta pasta não é um repositório git: conversas abrem nela, mas workers com worktree não.'

/** Pasta escolhida no seletor vira projeto do app (Decisão 24). Lança `RecusaDeLista` com o motivo. */
export function adicionarPasta(
  lista: ProjetoGuardado[],
  removidos: Removido[],
  escolhida: string,
  agora: string,
  sistema: SistemaDeArquivos = sistemaReal
): { lista: ProjetoGuardado[]; removidos: Removido[]; projeto: ProjetoGuardado; aviso: string | null } {
  const caminho = caminhoLimpo(escolhida)
  const chave = normalizarCaminho(caminho)
  if (lista.some((p) => normalizarCaminho(p.caminho) === chave)) throw new RecusaDeLista('esta pasta já está na lista')
  if (!sistema.ehPasta(caminho)) throw new RecusaDeLista('a pasta escolhida não existe ou não é uma pasta')
  let id = sistema.novoId()
  while (lista.some((p) => p.id === id)) id = sistema.novoId()
  const nome = nomeDaPasta(caminho).slice(0, LIMITE_DO_NOME)
  const projeto: ProjetoGuardado = { id, nome, caminho, origem: 'app', orcaId: null, adicionadoEm: agora, skillsLiberadas: liberadasIniciais(nome, caminho) }
  return {
    lista: [...lista, projeto],
    removidos: removidos.filter((r) => normalizarCaminho(r.caminho) !== chave),
    projeto,
    aviso: sistema.temGit(caminho) ? null : AVISO_SEM_GIT
  }
}

/** Tira da lista. Um projeto com `orcaId` fica lembrado como removido, para o Orca não o trazer de volta (Decisão 25). */
export function removerProjeto(lista: ProjetoGuardado[], removidos: Removido[], id: string): { lista: ProjetoGuardado[]; removidos: Removido[] } {
  const projeto = lista.find((p) => p.id === id)
  if (!projeto) throw new RecusaDeLista('este projeto não está na lista')
  const chave = normalizarCaminho(projeto.caminho)
  const outros = removidos.filter((r) => !(r.orcaId && r.orcaId === projeto.orcaId) && normalizarCaminho(r.caminho) !== chave)
  return {
    lista: lista.filter((p) => p.id !== id),
    removidos: projeto.orcaId ? [...outros, { orcaId: projeto.orcaId, caminho: projeto.caminho }] : outros
  }
}

/** Nome dado pelo Marcus (C1): uma linha, até 80 caracteres. O Orca nunca o troca depois. */
export function renomearProjeto(lista: ProjetoGuardado[], id: string, nome: string): ProjetoGuardado[] {
  const limpo = nome.trim()
  if (!limpo || limpo.length > LIMITE_DO_NOME || /[\r\n\t]/.test(limpo)) throw new RecusaDeLista(`o nome precisa ter de 1 a ${LIMITE_DO_NOME} caracteres, numa linha`)
  if (!lista.some((p) => p.id === id)) throw new RecusaDeLista('este projeto não está na lista')
  return lista.map((p) => (p.id === id ? { ...p, nome: limpo } : p))
}

/**
 * Libera ou esconde uma skill de `SKILLS_DESLIGADAS_POR_PADRAO` nas sessões do app deste projeto (D-002). Vale para as
 * sessões abertas ou retomadas depois: a que está viva segue com o --settings com que abriu.
 */
export function liberarSkill(lista: ProjetoGuardado[], id: string, skill: string, liberada: boolean): ProjetoGuardado[] {
  if (!(SKILLS_DESLIGADAS_POR_PADRAO as readonly string[]).includes(skill)) throw new RecusaDeLista('esta skill não está na lista das que o app desliga')
  if (!lista.some((p) => p.id === id)) throw new RecusaDeLista('este projeto não está na lista')
  return lista.map((p) => (p.id === id ? { ...p, skillsLiberadas: validarLiberadas(liberada ? [...p.skillsLiberadas, skill] : p.skillsLiberadas.filter((s) => s !== skill)) } : p))
}

/**
 * Logo escolhido pelo Marcus para o projeto, ou nulo para voltar ao automático (procurado no repositório). A imagem
 * em si (formato, tamanho, se existe) é conferida antes, em `motivoParaRecusarLogo`; aqui só o caminho.
 */
export function definirLogo(lista: ProjetoGuardado[], id: string, caminho: string | null): ProjetoGuardado[] {
  if (caminho !== null && !logoValido(caminho)) throw new RecusaDeLista('o caminho da imagem precisa ser absoluto, numa linha')
  if (!lista.some((p) => p.id === id)) throw new RecusaDeLista('este projeto não está na lista')
  return lista.map((p) => {
    if (p.id !== id) return p
    const { logo: _antigo, ...resto } = p
    return caminho === null ? resto : { ...resto, logo: caminho }
  })
}

/** A pasta ainda está lá, e é repositório git? Conferido no ciclo de 60 s (S1, S3). */
export function situacaoDaPasta(caminho: string, sistema: Pick<SistemaDeArquivos, 'ehPasta' | 'temGit'> = sistemaReal): { pastaExiste: boolean; git: boolean } {
  const pastaExiste = sistema.ehPasta(caminho)
  return { pastaExiste, git: pastaExiste && sistema.temGit(caminho) }
}
