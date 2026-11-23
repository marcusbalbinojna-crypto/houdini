// A skill orq que o orquestrador usa: onde está no plugin, onde fica instalada e se as duas cópias batem.
import { cpSync, existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type EstadoDaSkill = 'ok' | 'ausente' | 'desatualizada'

const ARQUIVOS_CONFERIDOS = ['SKILL.md', join('scripts', 'orq.mjs'), join('scripts', 'registro.mjs')]

export const origemDaSkill = (): string => fileURLToPath(new URL('../skill/orq', import.meta.url))
/** `ORQ_SKILL_DIR` troca o destino; serve para instalar em outro lugar e para os testes. */
export const destinoDaSkill = (): string => process.env.ORQ_SKILL_DIR || join(homedir(), '.claude', 'skills', 'orq')

export function estadoDaSkill(): EstadoDaSkill {
  const origem = origemDaSkill()
  const destino = destinoDaSkill()
  if (!existsSync(join(destino, 'SKILL.md'))) return 'ausente'
  for (const arquivo of ARQUIVOS_CONFERIDOS) {
    const instalado = join(destino, arquivo)
    if (!existsSync(instalado) || readFileSync(instalado, 'utf8') !== readFileSync(join(origem, arquivo), 'utf8')) {
      return 'desatualizada'
    }
  }
  return 'ok'
}

export function instalarSkill(): string {
  const origem = origemDaSkill()
  if (!existsSync(join(origem, 'SKILL.md'))) return `Skill não encontrada em ${origem}.`
  const destino = destinoDaSkill()
  cpSync(origem, destino, { recursive: true, force: true })
  return `Skill orq instalada em ${destino}. Sessões novas do Claude Code já a enxergam.`
}

export const AVISO_DA_SKILL: Record<Exclude<EstadoDaSkill, 'ok'>, string> = {
  ausente: 'A skill orq não está instalada. Rode o comando "Orquestrador: instalar ou atualizar a skill orq" na paleta do Orca.',
  desatualizada:
    'A skill orq instalada é diferente da que vem com o plugin. Rode o comando "Orquestrador: instalar ou atualizar a skill orq" na paleta do Orca.'
}
