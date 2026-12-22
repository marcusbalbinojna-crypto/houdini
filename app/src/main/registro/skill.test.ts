import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { estadoDaSkill, instalarSkill, origemDaSkill } from './skill'

const raizDoRepo = resolve(__dirname, '..', '..', '..', '..')

const pastas: string[] = []
const pastaTemporaria = () => {
  const p = mkdtempSync(join(tmpdir(), 'orq-skill-teste-'))
  pastas.push(p)
  return p
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

describe('skill orq (AT-R20)', () => {
  it('a origem é skill/orq na raiz do repositório', () => {
    expect(origemDaSkill('/r')).toBe(join('/r', 'skill', 'orq'))
    expect(existsSync(join(origemDaSkill(raizDoRepo), 'SKILL.md'))).toBe(true)
  })

  it('com o SKILL.md antigo no destino fica desatualizada, e ok depois de instalar', () => {
    const origem = origemDaSkill(raizDoRepo)
    const destino = join(pastaTemporaria(), 'orq')
    expect(estadoDaSkill(origem, destino)).toBe('ausente')
    instalarSkill(origem, destino)
    writeFileSync(join(destino, 'SKILL.md'), '# skill antiga\n', 'utf8')
    expect(estadoDaSkill(origem, destino)).toBe('desatualizada')
    instalarSkill(origem, destino)
    expect(estadoDaSkill(origem, destino)).toBe('ok')
  })
})
