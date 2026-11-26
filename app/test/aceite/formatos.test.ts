// Aceite dos formatos internos (U4, R6): `npm run aceite -- formatos`. Lê os arquivos reais do Claude Code e do Codex
// desta máquina (as transcrições e rollouts mais recentes, metas e journals de subagentes, jobs do daemon) e roda o
// `claude agents --json`, e falha dizendo qual formato e qual campo sumiu. Só lê: não abre sessão nem gasta cota.
// ORQ_ACEITE_CASA_CLAUDE=<pasta> e ORQ_ACEITE_CASA_CODEX=<pasta> trocam ~/.claude e ~/.codex (por exemplo, uma cópia
// com um campo renomeado, para ver a falha); ORQ_ACEITE_SEM_AGENTES=1 não roda o `claude agents --json`.
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FORMATOS } from '../../src/shared/formatos'
import { FORA_DA_CONFERENCIA, conferirFormatos, mensagemDoProblema } from '../../src/main/uso/conferirFormatos'

/** A saída do `claude agents --json` (o mesmo comando que o app roda para o segundo plano), ou nulo. */
function agentesDoDaemon(): string | null {
  if (process.env.ORQ_ACEITE_SEM_AGENTES === '1') return null
  const env = { ...process.env }
  for (const chave of Object.keys(env)) if (/^ORQ_APP_/i.test(chave)) delete env[chave]
  // Comando fixo numa string só (com o shell no Windows, para achar o claude.cmd); nada vem de fora.
  const r = spawnSync('claude agents --json', { encoding: 'utf8', timeout: 25_000, shell: true, windowsHide: true, env })
  return r.status === 0 ? r.stdout : null
}

describe('aceite dos formatos internos', () => {
  it('os formatos que o app lê continuam com os campos que ele usa', () => {
    const casaDoClaude = process.env.ORQ_ACEITE_CASA_CLAUDE || join(homedir(), '.claude')
    const casaDoCodex = process.env.ORQ_ACEITE_CASA_CODEX || process.env.CODEX_HOME || join(homedir(), '.codex')
    const { problemas, conferidos } = conferirFormatos({ casaDoClaude, casaDoCodex, agentes: agentesDoDaemon })
    for (const c of conferidos) {
      const lido = c.pulado ? `fora nesta máquina: ${c.pulado}` : `${c.itens} item(ns) em ${c.arquivos} arquivo(s)`
      console.log(`[aceite formatos] ${FORMATOS[c.formato].nome}: ${lido}`)
    }
    for (const f of FORA_DA_CONFERENCIA) console.log(`[aceite formatos] não lido aqui: ${f}`)
    const mensagens = problemas.map(mensagemDoProblema)
    for (const m of mensagens) console.log(`[aceite formatos] FALHOU: ${m}`)
    expect(mensagens).toEqual([])
    // Um aceite que não leu nada não prova nada: as transcrições do Claude Code são obrigatórias.
    expect(conferidos.find((c) => c.formato === 'transcricao-claude')?.itens ?? 0).toBeGreaterThan(0)
  }, 120_000)
})
