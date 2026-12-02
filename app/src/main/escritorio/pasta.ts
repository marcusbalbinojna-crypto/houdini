// Pessoa e pastas do modo escritório (U1, DESIGN_HOUDINI_NO_ESCRITORIO, Padrão 3). Só cria pastas, com a conta da
// pessoa e sem administrador; nunca roda git (M5). O disco é trocável nos testes: nada aqui toca a unidade de verdade
// sem o `discoReal`.
import { existsSync, mkdirSync } from 'node:fs'
import { win32 } from 'node:path'
import { type EstadoDaPessoa, type Escritorio, PASTA_BASE_SUGERIDA } from '@shared/escritorio'
import { motivoParaRecusarNome, nomeSugerido } from '@shared/nomeDaPessoa'

export class RecusaDoEscritorio extends Error {}

export type DiscoDoEscritorio = { existe(caminho: string): boolean; criarPasta(caminho: string): void }

/** `mkdirSync` sem `recursive`: cada pasta é criada de propósito, na ordem, e uma que faltar no meio é erro. */
export const discoReal: DiscoDoEscritorio = {
  existe: (caminho) => existsSync(caminho),
  criarPasta: (caminho) => mkdirSync(caminho)
}

/** Sempre a junção do Windows: os caminhos do escritório têm letra de unidade, em qualquer sistema que rode os testes. */
const juntar = (pasta: string, nome: string): string => win32.join(pasta, nome)

/** `<pastaBase>\<pessoa>`, nulo sem os dois. U3 usa para saber qual subpasta é a da pessoa. */
export const pastaDaPessoa = (e: Escritorio): string | null => (e.pessoa && e.pastaBase ? juntar(e.pastaBase, e.pessoa) : null)

/** Pasta base como fica gravada: letra de unidade, barras invertidas, sem barra no fim (salvo a raiz, `Z:\`). */
export function pastaBaseLimpa(pastaBase: string): string {
  const limpa = pastaBase.trim().replace(/\//g, '\\')
  return /^[A-Za-z]:\\$/.test(limpa) ? limpa : limpa.replace(/\\+$/, '')
}

/** A mesma regra de `validarEscritorio` (Decisão 132): letra de unidade, uma linha, até 200 caracteres. */
export function motivoParaRecusarPastaBase(pastaBase: string): string | null {
  if (!/^[A-Za-z]:\\/.test(pastaBase)) return 'a pasta base precisa começar com a letra de uma unidade, como Z:\\'
  if (pastaBase.length > 200 || /[\r\n\t]/.test(pastaBase)) return 'a pasta base precisa caber numa linha, com até 200 caracteres'
  return null
}

function criar(caminho: string, disco: DiscoDoEscritorio): void {
  try {
    disco.criarPasta(caminho)
  } catch (erro) {
    throw new RecusaDoEscritorio(`não consegui criar ${caminho} (${(erro as Error).message})`)
  }
}

/**
 * M2: a unidade precisa existir (unidade desconectada: recusa, nada gravado); cria a pasta base e a da pessoa, nessa
 * ordem, só se faltarem. Nunca roda git (M5). `jaExistia` leva à pergunta "É sua?" (S1, Decisão 144).
 */
export function criarPastaDaPessoa(pastaBase: string, pessoa: string, disco: DiscoDoEscritorio): { caminho: string; jaExistia: boolean } {
  const unidade = /^[A-Za-z]:\\/.exec(pastaBase)?.[0]
  if (!unidade || !disco.existe(unidade)) throw new RecusaDoEscritorio(`a unidade ${unidade ?? pastaBase} não está acessível neste PC; confira se ela está conectada`)
  const motivo = motivoParaRecusarNome(pessoa)
  if (motivo) throw new RecusaDoEscritorio(motivo)
  if (!disco.existe(pastaBase)) criar(pastaBase, disco)
  const caminho = juntar(pastaBase, pessoa)
  const jaExistia = disco.existe(caminho)
  if (!jaExistia) criar(caminho, disco)
  return { caminho, jaExistia }
}

/** M4: `<pasta da pessoa>\<nome>`, só se não existir. A pasta da pessoa precisa estar lá (unidade conectada). */
export function criarPastaDeProjeto(pastaDaPessoa: string, nome: string, disco: DiscoDoEscritorio): string {
  const motivo = motivoParaRecusarNome(nome)
  if (motivo) throw new RecusaDoEscritorio(motivo)
  if (!disco.existe(pastaDaPessoa)) throw new RecusaDoEscritorio(`a pasta ${pastaDaPessoa} não está acessível neste PC; confira se a unidade está conectada`)
  const caminho = juntar(pastaDaPessoa, nome)
  if (disco.existe(caminho)) throw new RecusaDoEscritorio(`já existe uma pasta com este nome em ${pastaDaPessoa}`)
  criar(caminho, disco)
  return caminho
}

/** A parte da pessoa no retrato (U1). `usuario`: o usuário do Windows, sugerido na pergunta do primeiro uso (A11). */
export function estadoDaPessoa(e: Escritorio, usuario: string): EstadoDaPessoa {
  const pasta = pastaDaPessoa(e)
  return {
    pessoa: e.pessoa,
    pastaBase: e.pastaBase ?? PASTA_BASE_SUGERIDA,
    pastaDaPessoa: pasta,
    primeiroUso: e.ligado && !pasta,
    nomeSugerido: nomeSugerido(usuario)
  }
}
