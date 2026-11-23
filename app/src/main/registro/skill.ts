// A skill orq que o orquestrador usa: a do repositório (plugin/skill/orq) e a instalada no Claude Code.
// Portado do plugin; a origem passa a ser o repositório, não a pasta do plugin carregado no Orca.
import { cpSync, existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { EstadoDaSkill } from '@shared/protocolo'

const ARQUIVOS_CONFERIDOS = ['SKILL.md', join('scripts', 'orq.mjs'), join('scripts', 'registro.mjs')]

export const origemDaSkill = (raizDoRepo: string): string => join(raizDoRepo, 'plugin', 'skill', 'orq')

/** `ORQ_SKILL_DIR` troca o destino; serve para instalar em outro lugar e para os testes. */
export const destinoDaSkill = (): string => process.env.ORQ_SKILL_DIR || join(homedir(), '.claude', 'skills', 'orq')

export function estadoDaSkill(origem: string, destino = destinoDaSkill()): EstadoDaSkill {
  if (!existsSync(join(destino, 'SKILL.md'))) return 'ausente'
  for (const arquivo of ARQUIVOS_CONFERIDOS) {
    const instalado = join(destino, arquivo)
    if (!existsSync(instalado) || readFileSync(instalado, 'utf8') !== readFileSync(join(origem, arquivo), 'utf8')) return 'desatualizada'
  }
  return 'ok'
}

export function instalarSkill(origem: string, destino = destinoDaSkill()): string {
  if (!existsSync(join(origem, 'SKILL.md'))) throw new Error(`Skill não encontrada em ${origem}.`)
  cpSync(origem, destino, { recursive: true, force: true })
  return `Skill orq instalada em ${destino}. Sessões novas do Claude Code já a enxergam.`
}

export const AVISO_DA_SKILL: Record<Exclude<EstadoDaSkill, 'ok'>, string> = {
  ausente: 'A skill orq não está instalada. Use "Instalar a skill" para abrir conversas novas.',
  desatualizada: 'A skill orq instalada é diferente da do repositório. Use "Instalar a skill" para atualizar.'
}
