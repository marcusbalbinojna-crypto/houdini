// O registro pendente (Decisão 110, contrato para a U4): `atualizacao.json` na pasta de dados, gravado antes de o app
// sair para o instalador e conferido (e apagado) na abertura seguinte. É o que atravessa a saída: a versão de antes e a
// que estava sendo instalada.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const ARQUIVO_PENDENTE = 'atualizacao.json'

export type Instalando = { de: string; para: string; em: number }
export type RegistroPendente = { v: 1; instalando: Instalando | null }

export type Pendente = {
  ler(): RegistroPendente | null
  gravar(instalando: Instalando): void
  limpar(): void
}

function valido(x: unknown): x is Instalando {
  const i = x as Instalando
  return Boolean(i) && typeof i.de === 'string' && typeof i.para === 'string' && typeof i.em === 'number'
}

export function criarPendente(arquivo: string): Pendente {
  return {
    /** Nulo sem arquivo, ou com um que não é deste formato. */
    ler(): RegistroPendente | null {
      try {
        const r = JSON.parse(readFileSync(arquivo, 'utf8')) as { v?: unknown; instalando?: unknown }
        if (r?.v !== 1) return null
        return { v: 1, instalando: valido(r.instalando) ? { de: r.instalando.de, para: r.instalando.para, em: r.instalando.em } : null }
      } catch {
        return null
      }
    },
    /** Atômica: grava ao lado e troca. Lança se não conseguiu (o clique não segue sem o registro). */
    gravar(instalando: Instalando): void {
      mkdirSync(dirname(arquivo), { recursive: true })
      const temporario = `${arquivo}.${process.pid}.tmp`
      writeFileSync(temporario, `${JSON.stringify({ v: 1, instalando } satisfies RegistroPendente, null, 2)}\n`)
      renameSync(temporario, arquivo)
    },
    limpar(): void {
      if (existsSync(arquivo)) rmSync(arquivo, { force: true })
    }
  }
}

export type Conferencia = {
  /** A atualização anterior deu certo: a versão de antes (S4). */
  atualizadaDe: string | null
  /** O app saiu para instalar e a versão não mudou. */
  naoTerminou: { para: string; motivo: string } | null
}

/**
 * Ao abrir: a versão do app é a `para` → deu certo; continua a `de` → a instalação não terminou. Outra versão (o
 * Marcus instalou outra à mão), ou nenhum registro: nada a dizer. Quem chama apaga o registro nos três casos.
 */
export function conferirAoAbrir(versao: string, registro: RegistroPendente | null): Conferencia {
  const i = registro?.instalando
  if (!i) return { atualizadaDe: null, naoTerminou: null }
  if (versao === i.para) return { atualizadaDe: i.de, naoTerminou: null }
  if (versao === i.de) return { atualizadaDe: null, naoTerminou: { para: i.para, motivo: `A instalação da versão ${i.para} não terminou; o Houdini segue na ${versao}` } }
  return { atualizadaDe: null, naoTerminou: null }
}
