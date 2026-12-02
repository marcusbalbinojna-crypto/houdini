// Aviso de modelo novo (U4, M16, Decisão 145): o modelo de trava que este Houdini traz, comparado com o `pcPreparado`
// das preferências e com o `houdini.json` no disco. Só lê: quem grava é o "Preparar este PC".
import { CAMINHO_DA_TRAVA, type PcPreparado, type SituacaoDaTrava } from '@shared/escritorio'
import { hashDaTrava } from './trava'

/** O arquivo da trava no disco. `hash` nulo: existe, mas não deu para ler ou não é um JSON válido. */
export type ArquivoDaTrava = { existe: false } | { existe: true; hash: string | null }

/**
 * Lê `CAMINHO_DA_TRAVA` e tira o hash canônico do JSON (BOM, fim de linha, indentação e ordem de chaves não contam,
 * AT-U4-3). `ler` devolve nulo quando o arquivo não existe e lança quando não deu para ler.
 */
export function lerArquivoDaTrava(ler: (caminho: string) => string | null): ArquivoDaTrava {
  let texto: string | null
  try {
    texto = ler(CAMINHO_DA_TRAVA)
  } catch {
    return { existe: true, hash: null }
  }
  if (texto === null) return { existe: false }
  try {
    return { existe: true, hash: hashDaTrava(JSON.parse(texto.replace(/^﻿/, ''))) }
  } catch {
    return { existe: true, hash: null }
  }
}

/**
 * Decisão 145, nesta ordem: sem `pcPreparado`, não preparado; arquivo ausente, sumiu; ilegível, diferente; algum
 * hash diferente do modelo, modelo novo quando a versão preparada é menor que a do modelo, senão diferente.
 */
export function compararTrava(a: { pcPreparado: PcPreparado | null; modelo: { versao: number; hash: string }; arquivo: ArquivoDaTrava }): SituacaoDaTrava {
  if (!a.pcPreparado) return 'nao-preparado'
  if (!a.arquivo.existe) return 'arquivo-sumiu'
  if (a.arquivo.hash === null) return 'arquivo-diferente'
  if (a.pcPreparado.hash !== a.modelo.hash || a.arquivo.hash !== a.modelo.hash) return a.pcPreparado.versao < a.modelo.versao ? 'modelo-novo' : 'arquivo-diferente'
  return 'preparado'
}
