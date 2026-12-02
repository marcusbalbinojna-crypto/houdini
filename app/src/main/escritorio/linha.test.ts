// A linha do `claude` no PC preparado (U3). Nenhum teste daqui toca uma unidade de rede: `listar` é falso, e o
// `listarSubpastas` de verdade roda numa pasta temporária.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PASTA_BASE_SUGERIDA } from '@shared/escritorio'
import type { WorktreeDoWorker } from '../terminais/catalogo'
import { addDirDaSessao, filtrarExtras, listarSubpastas, regrasDasOutrasPessoas } from './linha'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const naRaiz = (repo: string): WorktreeDoWorker => ({ caminho: `${repo}\\.claude\\worktrees\\conversa-C-abc123`, branch: 'orq/conversa/C-abc123', repo })

describe('argumentos extras no PC preparado (M13, Decisão 143)', () => {
  it('tira o bypass, o --permission-mode com o valor seguinte e o --add-dir=; o resto fica na ordem (AT-U3-3)', () => {
    expect(filtrarExtras(['--dangerously-skip-permissions', '--permission-mode', 'bypassPermissions', '--add-dir=C:\\'])).toEqual({
      mantidos: [],
      ignorados: ['--dangerously-skip-permissions', '--permission-mode bypassPermissions', '--add-dir=C:\\']
    })
    expect(filtrarExtras(['--model=x', '--dangerously-skip-permissions', '--verbose'])).toEqual({ mantidos: ['--model=x', '--verbose'], ignorados: ['--dangerously-skip-permissions'] })
  })

  it('--settings= de fora vai para os ignorados (AT-U3-9)', () => {
    expect(filtrarExtras(['--settings=C:\\houdini-teste\\r3-1.json', '--model=x'])).toEqual({ mantidos: ['--model=x'], ignorados: ['--settings=C:\\houdini-teste\\r3-1.json'] })
  })

  it('as formas com =, sem valor, com o valor seguinte e em maiúsculas; a família do bypass inteira', () => {
    expect(filtrarExtras(['--permission-mode=auto', '--PERMISSION-MODE', 'plan', '--Allow-Dangerously-Skip-Permissions', '--add-dir', 'pasta', '--settings', 'arquivo.json'])).toEqual({
      mantidos: [],
      ignorados: ['--permission-mode=auto', '--PERMISSION-MODE plan', '--Allow-Dangerously-Skip-Permissions', '--add-dir pasta', '--settings arquivo.json']
    })
  })

  it('opção com valor seguida de outra opção: só ela sai; a outra fica', () => {
    expect(filtrarExtras(['--permission-mode', '--verbose'])).toEqual({ mantidos: ['--verbose'], ignorados: ['--permission-mode'] })
    expect(filtrarExtras(['--settings'])).toEqual({ mantidos: [], ignorados: ['--settings'] })
  })

  it('nada a tirar: os extras de hoje passam iguais', () => {
    expect(filtrarExtras([])).toEqual({ mantidos: [], ignorados: [] })
    expect(filtrarExtras(['--verbose', '--model', 'opus'])).toEqual({ mantidos: ['--verbose', '--model', 'opus'], ignorados: [] })
  })
})

describe('--add-dir da raiz quando a sessão roda numa worktree (M12)', () => {
  it('com worktree, a raiz do projeto com =; sem worktree, nada', () => {
    expect(addDirDaSessao(naRaiz('C:\\repo'), PASTA_BASE_SUGERIDA)).toEqual(['--add-dir=C:\\repo'])
    expect(addDirDaSessao(naRaiz('Z:\\projetos\\pessoa-a\\cliente'), 'Z:\\projetos')).toEqual(['--add-dir=Z:\\projetos\\pessoa-a\\cliente'])
    expect(addDirDaSessao(null, PASTA_BASE_SUGERIDA)).toEqual([])
  })

  it('nunca a raiz de uma unidade, nem a pasta base, nem uma pasta acima dela (AT-U3-2)', () => {
    expect(addDirDaSessao(naRaiz('Z:\\'), 'Z:\\projetos')).toEqual([])
    expect(addDirDaSessao(naRaiz('Z:'), 'Z:\\projetos')).toEqual([])
    expect(addDirDaSessao(naRaiz('C:\\'), 'Z:\\projetos')).toEqual([])
    expect(addDirDaSessao(naRaiz('Z:\\projetos'), 'Z:\\projetos')).toEqual([])
    expect(addDirDaSessao(naRaiz('z:\\Projetos\\'), 'Z:\\projetos')).toEqual([])
    expect(addDirDaSessao(naRaiz('Z:\\dados'), 'Z:\\dados\\projetos')).toEqual([])
    expect(addDirDaSessao(naRaiz('Z:/dados'), 'Z:\\dados\\projetos')).toEqual([])
  })

  it('pasta irmã com o mesmo começo do nome não é "acima" da base', () => {
    expect(addDirDaSessao(naRaiz('Z:\\proj'), 'Z:\\projetos')).toEqual(['--add-dir=Z:\\proj'])
  })
})

describe('leitura das outras pessoas negada (M15)', () => {
  it('uma regra Read para cada outra pessoa, nenhuma para a pasta da pessoa (AT-U3-5)', () => {
    const listadas: string[] = []
    const r = regrasDasOutrasPessoas('Z:\\projetos', 'pessoa-a', (p) => {
      listadas.push(p)
      return ['pessoa-a', 'pessoa-b']
    })
    expect(r).toEqual({ regras: ['Read(//z/projetos/pessoa-b/**)'], motivo: null, puladas: [], alemDoLimite: [] })
    expect(listadas).toEqual(['Z:\\projetos'])
  })

  it('a pasta da pessoa sem diferenciar maiúsculas; nomes com espaço, acento e @ entram como estão', () => {
    const r = regrasDasOutrasPessoas('Z:\\projetos', 'José Teste', () => ['JOSÉ TESTE', 'Ana Maria', 'ana@fiscal', 'Cliente Ácido'])
    expect(r.regras).toEqual(['Read(//z/projetos/Ana Maria/**)', 'Read(//z/projetos/ana@fiscal/**)', 'Read(//z/projetos/Cliente Ácido/**)'])
  })

  it('subpasta com sinal das regras ou nome reservado fica fora, em puladas, para o log', () => {
    const r = regrasDasOutrasPessoas('Z:\\projetos', 'pessoa-a', () => ['pessoa-b', 'a(b)', 'x[1]', 'CON'])
    expect(r.regras).toEqual(['Read(//z/projetos/pessoa-b/**)'])
    expect(r.puladas).toEqual(['a(b)', 'x[1]', 'CON'])
  })

  it('pasta base ilegível: nenhuma regra e o motivo; nunca lança (AT-U3-8)', () => {
    const r = regrasDasOutrasPessoas('Z:\\projetos', 'pessoa-a', () => {
      throw new Error('ENOENT: no such file or directory')
    })
    expect(r.regras).toEqual([])
    expect(r.puladas).toEqual([])
    expect(r.motivo).toContain('não consegui listar Z:\\projetos')
    expect(r.motivo).toContain('ENOENT')
  })

  it('pasta base vazia ou só com a pessoa: nenhuma regra, sem motivo', () => {
    expect(regrasDasOutrasPessoas('Z:\\projetos', 'pessoa-a', () => [])).toEqual({ regras: [], motivo: null, puladas: [], alemDoLimite: [] })
    expect(regrasDasOutrasPessoas('Z:\\projetos', 'pessoa-a', () => ['pessoa-a'])).toEqual({ regras: [], motivo: null, puladas: [], alemDoLimite: [] })
  })

  it('no máximo 200 regras por sessão; as que sobram voltam em alemDoLimite, para o log', () => {
    const nomes = Array.from({ length: 250 }, (_, i) => `p${i}`)
    const r = regrasDasOutrasPessoas('Z:\\projetos', 'pessoa-a', () => nomes)
    expect(r.regras).toHaveLength(200)
    expect(r.alemDoLimite).toEqual(nomes.slice(200))
  })

  it('listarSubpastas devolve só as pastas; pasta que não existe lança', () => {
    const base = mkdtempSync(join(tmpdir(), 'orq-linha-'))
    pastas.push(base)
    mkdirSync(join(base, 'pessoa-a'))
    mkdirSync(join(base, 'pessoa-b'))
    writeFileSync(join(base, 'solto.txt'), 'x')
    expect(listarSubpastas(base).sort()).toEqual(['pessoa-a', 'pessoa-b'])
    expect(() => listarSubpastas(join(base, 'nao-existe'))).toThrow()
  })
})
