// Migração única do `uso.json` (Decisão 161, D-003): descarta as ligações gravadas pelas pistas antigas do Orca e o
// campo `origem` das que ficam. Antes de qualquer descarte, o arquivo inteiro é copiado para `uso.json.antes-sem-orca`,
// ao lado, para dar para voltar à mão. A cópia nunca é sobrescrita; sem cópia, nada é descartado. Idempotente: depois
// da primeira vez, `semOrca` devolve nulo e nada é copiado nem gravado.
import { constants, copyFileSync } from 'node:fs'
import type { Ligacao } from './ligacoes'

export const SUFIXO_DA_COPIA = '.antes-sem-orca'

/** Ligação gravada por versão antiga: pode ter `origem` e `worker: 'orca:<sessão>'`. */
export function ehDoOrca(l: { origem?: unknown; worker?: unknown }): boolean {
  return l.origem === 'orca' || (typeof l.worker === 'string' && l.worker.startsWith('orca:'))
}

/**
 * O que muda: tira as ligações do Orca e o campo `origem` das que ficam. `null` = nada a mudar.
 * O `uso.json` não é validado item a item: entrada que não é lista devolve nulo, item que não é objeto fica como está.
 */
export function semOrca(ligacoes: readonly unknown[]): Ligacao[] | null {
  if (!Array.isArray(ligacoes)) return null
  let mudou = false
  const novas: Ligacao[] = []
  for (const item of ligacoes as unknown[]) {
    if (typeof item !== 'object' || item === null) {
      novas.push(item as Ligacao)
      continue
    }
    const l = item as Record<string, unknown>
    if (ehDoOrca(l)) {
      mudou = true
      continue
    }
    if ('origem' in l) {
      const { origem: _, ...resto } = l
      novas.push(resto as Ligacao)
      mudou = true
      continue
    }
    novas.push(l as Ligacao)
  }
  return mudou ? novas : null
}

/**
 * Antes de mudar o arquivo: copia `arquivo` para `arquivo + SUFIXO_DA_COPIA` com COPYFILE_EXCL.
 * EEXIST = cópia de uma tentativa anterior: fica como está, segue. Outro erro = não migra nesta abertura.
 */
export function copiarAntes(arquivo: string): 'copiado' | 'ja-havia' | 'falhou' {
  try {
    copyFileSync(arquivo, arquivo + SUFIXO_DA_COPIA, constants.COPYFILE_EXCL)
    return 'copiado'
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'ja-havia' : 'falhou'
  }
}
