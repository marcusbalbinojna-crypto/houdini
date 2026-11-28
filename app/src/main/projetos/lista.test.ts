import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AVISO_SEM_GIT,
  type ProjetoGuardado,
  type SistemaDeArquivos,
  adicionarPasta,
  definirLogo,
  liberarSkill,
  mesclarComOrca,
  migrarProjetosAntigos,
  normalizarCaminho,
  removerProjeto,
  renomearProjeto,
  situacaoDaPasta
} from './lista'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const AGORA = '2026-11-23T12:00:00.000Z'
// Skills por projeto (P-4), na ordem da lista do app.
const DO_AXION = ['dominio-db', 'dominio-instrutor', 'dominio-sistema', 'escala-trabalho', 'reforma-tributaria', 'orcamento']
const HYPERFRAMES = ['hyperframes', 'hyperframes-animation', 'hyperframes-audio', 'hyperframes-cli', 'hyperframes-core', 'hyperframes-creative', 'hyperframes-keyframes', 'hyperframes-registry', 'hyperframes-studio']
const orquestrador: ProjetoGuardado = { id: 'r-orq', nome: 'orquestrador', caminho: 'C:\\Users\\<usuario>\\Documents\\Projetos\\orquestrador', origem: 'orca', orcaId: 'r-orq', adicionadoEm: '', skillsLiberadas: [] }
const sistema = (pastasQueExistem: string[], comGit: string[] = pastasQueExistem): SistemaDeArquivos => {
  let n = 0
  return {
    ehPasta: (c) => pastasQueExistem.some((p) => normalizarCaminho(p) === normalizarCaminho(c)),
    temGit: (c) => comGit.some((p) => normalizarCaminho(p) === normalizarCaminho(c)),
    novoId: () => `P-0000000${(n += 1)}`
  }
}

describe('lista de projetos', () => {
  it('normaliza maiúsculas, barras e barra no fim (AT-S03)', () => {
    expect(normalizarCaminho('c:/Users/<usuario>/documents/projetos/orquestrador/')).toBe(normalizarCaminho('C:\\Users\\<usuario>\\Documents\\Projetos\\orquestrador'))
    expect(normalizarCaminho('C:\\Users\\<usuario>\\Documents\\Projetos\\orquestrador\\\\')).toBe('c:\\Users\\<usuario>\\documents\\projetos\\orquestrador')
  })

  it('adicionar pasta: projeto do app com id P-, nome da pasta, sem o Orca (AT-S01)', () => {
    const r = adicionarPasta([orquestrador], [], 'D:\\teste-orq', AGORA, sistema(['D:\\teste-orq']))
    expect(r.projeto).toEqual({ id: 'P-00000001', nome: 'teste-orq', caminho: 'D:\\teste-orq', origem: 'app', orcaId: null, adicionadoEm: AGORA, skillsLiberadas: [] })
    expect(r.lista.map((p) => p.id)).toEqual(['r-orq', 'P-00000001'])
    expect(r.aviso).toBeNull()
  })

  it('pasta repetida em outra grafia é recusada e a lista não muda (AT-S03)', () => {
    const lista = [orquestrador]
    expect(() => adicionarPasta(lista, [], 'c:/Users/<usuario>/documents/projetos/orquestrador/', AGORA, sistema([orquestrador.caminho]))).toThrow('esta pasta já está na lista')
    expect(lista).toEqual([orquestrador])
  })

  it('pasta inexistente é recusada; pasta sem .git entra com o aviso (S3)', () => {
    expect(() => adicionarPasta([], [], 'D:\\sumiu', AGORA, sistema([]))).toThrow('não existe')
    const r = adicionarPasta([], [], 'D:\\sem-git', AGORA, sistema(['D:\\sem-git'], []))
    expect(r.aviso).toBe(AVISO_SEM_GIT)
  })

  it('adicionar de novo uma pasta removida tira a pasta dos removidos', () => {
    const r = adicionarPasta([], [{ orcaId: 'r-orq', caminho: orquestrador.caminho }], orquestrador.caminho.toLowerCase(), AGORA, sistema([orquestrador.caminho]))
    expect(r.removidos).toEqual([])
    // Na próxima leitura do Orca, a pasta ganha o orcaId e mantém o id do app.
    const depois = mesclarComOrca(r.lista, [{ id: 'r-orq', path: 'C:/Users/<usuario>/Documents/Projetos/orquestrador', displayName: 'orquestrador' }], r.removidos, AGORA)
    expect(depois).toHaveLength(1)
    expect(depois[0]).toMatchObject({ id: 'P-00000001', orcaId: 'r-orq', origem: 'app' })
  })

  it('o Orca acrescenta com o id dele e não renomeia o que o Marcus renomeou (P1, AT-S04)', () => {
    const repos = [
      { id: 'r-orq', path: 'C:/Users/<usuario>/Documents/Projetos/orquestrador', displayName: 'outro nome' },
      { id: 'r-hub', path: 'C:/Users/<usuario>/Documents/Projetos/axion-hub', displayName: 'axion-hub' }
    ]
    const lista = mesclarComOrca([{ ...orquestrador, nome: 'meu nome' }], repos, [], AGORA)
    expect(lista).toEqual([
      { ...orquestrador, nome: 'meu nome' },
      { id: 'r-hub', orcaId: 'r-hub', origem: 'orca', nome: 'axion-hub', caminho: 'C:\\Users\\<usuario>\\Documents\\Projetos\\axion-hub', adicionadoEm: AGORA, skillsLiberadas: DO_AXION }
    ])
  })

  it('projeto que some do Orca continua na lista (AT-S05)', () => {
    const lista = mesclarComOrca([orquestrador], [{ id: 'r-hub', path: 'C:/axion-hub' }], [], AGORA)
    const depois = mesclarComOrca(lista, [], [], AGORA)
    expect(depois.map((p) => p.id)).toEqual(['r-orq', 'r-hub'])
  })

  it('removido com orcaId não volta na leitura do Orca (AT-S06)', () => {
    const { lista, removidos } = removerProjeto([orquestrador], [], 'r-orq')
    expect(lista).toEqual([])
    expect(removidos).toEqual([{ orcaId: 'r-orq', caminho: orquestrador.caminho }])
    expect(mesclarComOrca(lista, [{ id: 'r-orq', path: orquestrador.caminho }], removidos, AGORA)).toEqual([])
    // Nem com outro id do Orca para a mesma pasta.
    expect(mesclarComOrca(lista, [{ id: 'r-novo', path: orquestrador.caminho.toUpperCase() }], removidos, AGORA)).toEqual([])
  })

  it('removido sem orcaId não fica lembrado', () => {
    const app: ProjetoGuardado = { id: 'P-1', nome: 'x', caminho: 'D:\\x', origem: 'app', orcaId: null, adicionadoEm: AGORA, skillsLiberadas: [] }
    expect(removerProjeto([app], [], 'P-1')).toEqual({ lista: [], removidos: [] })
    expect(() => removerProjeto([], [], 'P-1')).toThrow('não está na lista')
  })

  it('renomear: uma linha, até 80 caracteres (C1)', () => {
    expect(renomearProjeto([orquestrador], 'r-orq', '  Orquestrador do Marcus ')[0].nome).toBe('Orquestrador do Marcus')
    expect(() => renomearProjeto([orquestrador], 'r-orq', 'a\nb')).toThrow()
    expect(() => renomearProjeto([orquestrador], 'r-orq', 'x'.repeat(81))).toThrow()
    expect(() => renomearProjeto([orquestrador], 'r-orq', '   ')).toThrow()
  })

  it('projetos no formato antigo viram origem orca com o id do Orca', () => {
    expect(migrarProjetosAntigos([{ id: 'r1', nome: 'p', caminho: 'C:\\p' }])).toEqual([{ id: 'r1', nome: 'p', caminho: 'C:\\p', origem: 'orca', orcaId: 'r1', adicionadoEm: '', skillsLiberadas: [] }])
    const novo: ProjetoGuardado = { id: 'P-1', nome: 'x', caminho: 'D:\\x', origem: 'app', orcaId: null, adicionadoEm: AGORA, skillsLiberadas: [] }
    expect(migrarProjetosAntigos([novo])).toEqual([novo])
  })

  it('skills por projeto: projeto sem o campo ganha o valor inicial; com o campo, vale o gravado, mesmo vazio (P-4, D-002)', () => {
    const antigos = [
      { id: 'r-hub', nome: 'axion-hub', caminho: 'C:\\Projetos\\axion-hub' },
      { id: 'r-vid', nome: 'cortes', caminho: 'C:\\Users\\<usuario>\\Videos\\cortes' },
      { id: 'r-orq', nome: 'orquestrador', caminho: 'C:\\Projetos\\orquestrador' }
    ]
    expect(migrarProjetosAntigos(antigos).map((p) => p.skillsLiberadas)).toEqual([DO_AXION, HYPERFRAMES, []])
    // O Marcus tirou todas no projeto do Axion e liberou uma no orquestrador: a leitura seguinte não recalcula.
    const editados = [
      { ...antigos[0], skillsLiberadas: [] },
      { ...antigos[2], skillsLiberadas: ['logo-design', 'não-existe', 'logo-design'] }
    ]
    expect(migrarProjetosAntigos(editados).map((p) => p.skillsLiberadas)).toEqual([[], ['logo-design']])
    // O que foi gravado volta igual depois de passar pelo JSON do orquestrador.json.
    const gravados = migrarProjetosAntigos(antigos)
    expect(migrarProjetosAntigos(JSON.parse(JSON.stringify(gravados)))).toEqual(gravados)
  })

  it('skills por projeto: pasta adicionada e projeto novo do Orca também entram com o valor inicial', () => {
    const r = adicionarPasta([], [], 'D:\\Axion\\Inteligencia V2', AGORA, sistema(['D:\\Axion\\Inteligencia V2']))
    expect(r.projeto.skillsLiberadas).toEqual(DO_AXION)
    const lista = mesclarComOrca([], [{ id: 'r-vid', path: 'D:/Videos', displayName: 'Videos' }, { id: 'r-x', path: 'D:/x' }], [], AGORA)
    expect(lista.map((p) => p.skillsLiberadas)).toEqual([HYPERFRAMES, []])
  })

  it('liberar skill: liga e desliga só no projeto pedido; skill fora da lista e projeto fora da lista são recusados', () => {
    const hub: ProjetoGuardado = { id: 'r-hub', nome: 'axion-hub', caminho: 'C:\\axion-hub', origem: 'orca', orcaId: 'r-hub', adicionadoEm: '', skillsLiberadas: DO_AXION }
    const ligada = liberarSkill([orquestrador, hub], 'r-orq', 'logo-design', true)
    expect(ligada.map((p) => p.skillsLiberadas)).toEqual([['logo-design'], DO_AXION])
    // Ligar de novo não repete; a ordem é a da lista do app.
    expect(liberarSkill(liberarSkill(ligada, 'r-orq', 'hyperframes', true), 'r-orq', 'logo-design', true)[0].skillsLiberadas).toEqual(['hyperframes', 'logo-design'])
    const desligada = liberarSkill(ligada, 'r-hub', 'orcamento', false)
    expect(desligada[1].skillsLiberadas).toEqual(DO_AXION.filter((s) => s !== 'orcamento'))
    expect(desligada[0].skillsLiberadas).toEqual(['logo-design'])
    // A lista de entrada não muda.
    expect(orquestrador.skillsLiberadas).toEqual([])
    expect(() => liberarSkill([orquestrador], 'r-orq', 'frota-ia', true)).toThrow('não está na lista das que o app desliga')
    expect(() => liberarSkill([orquestrador], 'r-nao', 'logo-design', true)).toThrow('este projeto não está na lista')
  })

  it('situação da pasta: sumida e sem git (AT-S07, S3)', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'orq-lista-'))
    pastas.push(raiz)
    mkdirSync(join(raiz, 'com-git', '.git'), { recursive: true })
    mkdirSync(join(raiz, 'worktree'))
    writeFileSync(join(raiz, 'worktree', '.git'), 'gitdir: x')
    mkdirSync(join(raiz, 'sem-git'))
    expect(situacaoDaPasta(join(raiz, 'com-git'))).toEqual({ pastaExiste: true, git: true })
    expect(situacaoDaPasta(join(raiz, 'worktree'))).toEqual({ pastaExiste: true, git: true })
    expect(situacaoDaPasta(join(raiz, 'sem-git'))).toEqual({ pastaExiste: true, git: false })
    expect(situacaoDaPasta(join(raiz, 'renomeada'))).toEqual({ pastaExiste: false, git: false })
  })

  it('logo escolhido: projeto guardado sem o campo segue válido; com caminho absoluto fica; inválido é descartado', () => {
    const base = { id: 'r-orq', nome: 'orquestrador', caminho: orquestrador.caminho, origem: 'orca' as const, orcaId: 'r-orq', adicionadoEm: '', skillsLiberadas: [] }
    expect(migrarProjetosAntigos([base])).toEqual([base])
    expect(migrarProjetosAntigos([base])[0]).not.toHaveProperty('logo')
    expect(migrarProjetosAntigos([{ ...base, logo: 'D:\\Imagens\\marca.png' }])[0].logo).toBe('D:\\Imagens\\marca.png')
    for (const ruim of ['', 'marca.png', 42, null, 'D:\\a\nb.png', `D:\\${'x'.repeat(1000)}.png`]) {
      expect(migrarProjetosAntigos([{ ...base, logo: ruim } as never])[0]).not.toHaveProperty('logo')
    }
  })

  it('definir logo: grava o caminho, troca, volta ao automático tirando o campo; recusa caminho relativo e projeto fora da lista', () => {
    const lista = [orquestrador]
    const com = definirLogo(lista, 'r-orq', 'D:\\Imagens\\marca.png')
    expect(com[0]).toEqual({ ...orquestrador, logo: 'D:\\Imagens\\marca.png' })
    expect(lista[0]).not.toHaveProperty('logo')
    expect(definirLogo(com, 'r-orq', 'D:\\Imagens\\outra.svg')[0].logo).toBe('D:\\Imagens\\outra.svg')
    const sem = definirLogo(com, 'r-orq', null)
    expect(sem[0]).toEqual(orquestrador)
    expect(sem[0]).not.toHaveProperty('logo')
    expect(() => definirLogo(lista, 'r-orq', 'marca.png')).toThrow('o caminho da imagem precisa ser absoluto')
    expect(() => definirLogo(lista, 'r-nao', null)).toThrow('este projeto não está na lista')
  })
})
