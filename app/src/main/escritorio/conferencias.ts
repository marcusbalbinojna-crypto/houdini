// As conferências do "Preparar este PC" (M6 antes do UAC, M9 depois), todas puras: quem lê o PC é o serviço da trava.
import { join } from 'node:path'
import { type ConferenciaAntes, VERSAO_MINIMA_DO_CLAUDE } from '@shared/escritorio'
import type { SituacaoDaFerramenta } from '@shared/ferramentas'
import type { SaidaDoComando } from '../comandoCurto'

/** "2.1.334" contra "2.1.314": negativo, zero ou positivo. Partes que faltam valem 0; o que não é número, também. */
export function compararVersoes(a: string, b: string): number {
  const partes = (v: string) => v.split('.').map((p) => Number.parseInt(p, 10) || 0)
  const x = partes(a)
  const y = partes(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** M6 (1), A10: ausente pede instalar; abaixo do mínimo de `blockWritesOutsideWorkingDirectories`, atualizar. */
export function conferirClaude(s: SituacaoDaFerramenta | undefined): ConferenciaAntes {
  if (!s?.instalada) return { id: 'claude', ok: false, impede: true, motivo: 'O Claude Code não está instalado neste PC.', acao: 'instalar' }
  if (!s.versao || compararVersoes(s.versao, VERSAO_MINIMA_DO_CLAUDE) < 0) {
    return {
      id: 'claude',
      ok: false,
      impede: true,
      motivo: `O Claude Code está na versão ${s.versao ?? 'desconhecida'}; a trava pede a ${VERSAO_MINIMA_DO_CLAUDE} ou mais nova.`,
      acao: 'atualizar'
    }
  }
  return { id: 'claude', ok: true, impede: false, motivo: null, acao: null }
}

/** A chave do registro que o "Preparar" procura (R9): o valor `Settings` ali é uma fonte mais alta que o arquivo. */
export const CHAVE_DO_HKLM = 'HKLM\\SOFTWARE\\Policies\\ClaudeCode'
/** O `reg.exe` do Windows pelo caminho inteiro, como o PowerShell do painel (`powershellDoWindows`). */
export function regDoWindows(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'reg.exe')
}
/** Argumentos do `reg.exe` (só leitura, visão de 64 bits). */
export const ARGUMENTOS_DO_HKLM = ['query', CHAVE_DO_HKLM, '/v', 'Settings', '/reg:64']

/** M6 (2): código 0 = o valor existe (impede); 1 = não existe (ok); outro ou tempo estourado = não deu para conferir (impede). */
export function interpretarHklm(saida: SaidaDoComando): ConferenciaAntes {
  if (!saida.estourou && saida.codigo === 1) return { id: 'hklm', ok: true, impede: false, motivo: null, acao: null }
  if (!saida.estourou && saida.codigo === 0) {
    return {
      id: 'hklm',
      ok: false,
      impede: true,
      motivo: `Há uma política do Claude Code no registro (${CHAVE_DO_HKLM}, valor Settings): ela vale mais que o arquivo do Houdini, que seria ignorado. Quem administra o PC precisa tirá-la antes.`,
      acao: null
    }
  }
  return { id: 'hklm', ok: false, impede: true, motivo: `Não consegui conferir o registro (${CHAVE_DO_HKLM}): tente de novo.`, acao: null }
}

const temItens = (v: unknown): boolean => Array.isArray(v) && v.length > 0

/**
 * M6 (3), S3 (Decisão 147): `permissions.additionalDirectories` ou `additionalDirectories` não vazios no
 * `~/.claude/settings.json` = aviso (a cerca vale fora das pastas listadas). Sem arquivo ou JSON ilegível: ok.
 */
export function conferirConfiguracaoDoUsuario(texto: string | null): ConferenciaAntes {
  const ok: ConferenciaAntes = { id: 'configuracao-da-pessoa', ok: true, impede: false, motivo: null, acao: null }
  if (!texto) return ok
  let lido: unknown
  try {
    lido = JSON.parse(texto.replace(/^﻿/, ''))
  } catch {
    return ok
  }
  if (!lido || typeof lido !== 'object') return ok
  const o = lido as { additionalDirectories?: unknown; permissions?: { additionalDirectories?: unknown } }
  const chave = temItens(o.permissions?.additionalDirectories) ? 'permissions.additionalDirectories' : temItens(o.additionalDirectories) ? 'additionalDirectories' : null
  if (!chave) return ok
  return {
    id: 'configuracao-da-pessoa',
    ok: false,
    impede: false,
    motivo: `A sua configuração do Claude Code (~/.claude/settings.json) tem ${chave}: o agente pode gravar nas pastas listadas ali também, fora da pasta de trabalho.`,
    acao: null
  }
}

export type FonteDoStatus = 'drop-ins' | 'remote' | 'hklm' | 'outra' | 'ausente'

/**
 * U0: T2, passo 6 (P-U9). A linha `Setting sources` do /status; a fonte entre parênteses depois de `Enterprise managed
 * settings` (documentação, managed-settings, "Read the source in /status"). Com `drop-ins` no parêntese (sozinho, com
 * `file +` ou num `merged`), o arquivo do Houdini vale. Sem ele, `remote` e `HKLM` são as fontes que o fazem ser
 * ignorado. Linha sem fonte gerenciada, ou com outra (`file`, `HKCU`, `plist`): `outra`, que não marca nada sozinha.
 * `linhas` já vem com a linha quebrada pela largura do terminal juntada à seguinte (`juntarLinhaDoStatus`).
 */
export function lerFontesDoStatus(linhas: string[]): { fonte: FonteDoStatus; linha: string | null } {
  const linha = linhas.find((l) => /Setting sources/i.test(l)) ?? null
  if (!linha) return { fonte: 'ausente', linha: null }
  const parentese = /Enterprise managed settings\s*\(([^)]*)\)/i.exec(linha)?.[1] ?? null
  if (parentese === null) return { fonte: 'outra', linha }
  if (/\bdrop-ins\b/i.test(parentese)) return { fonte: 'drop-ins', linha }
  if (/\bremote\b/i.test(parentese)) return { fonte: 'remote', linha }
  if (/\bHKLM\b/i.test(parentese)) return { fonte: 'hklm', linha }
  return { fonte: 'outra', linha }
}

/**
 * A tela do terminal tem largura fixa: a linha `Setting sources` pode continuar na seguinte, que começa com espaço.
 * Junta as duas (sem a margem da seguinte) para `lerFontesDoStatus`.
 */
export function juntarLinhaDoStatus(linhas: string[]): string[] {
  const i = linhas.findIndex((l) => /Setting sources/i.test(l))
  if (i < 0 || i + 1 >= linhas.length) return linhas
  const seguinte = linhas[i + 1]
  if (!/^\s+\S/.test(seguinte) || /^\s*\S[^:]{0,40}:\s/.test(seguinte)) return linhas
  return [...linhas.slice(0, i), `${linhas[i].trimEnd()} ${seguinte.trim()}`, ...linhas.slice(i + 2)]
}

/**
 * U0: T2, passo 6. Formato não conferido (a documentação diz só que o `claude doctor` lista cada entrada inválida com a
 * fonte e o campo): as linhas que falam de entrada descartada, menos as que negam ("no invalid", "0 skipped").
 */
export const descartesDoDoctor = (saida: string): string[] =>
  saida
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /\b(dropped|invalid|skipped)\b/i.test(l) && !/\b(no|none|0)\b/i.test(l))
