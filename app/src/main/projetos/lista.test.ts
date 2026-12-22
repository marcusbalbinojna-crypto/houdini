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
const orquestrador: ProjetoGuardado = { id: 'r-orq', nome: 'orquestrador', caminho: 'C:\\projetos\\orquestrador', adicionadoEm: '', skillsLiberadas: [] }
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
    expect(normalizarCaminho('c:/projetos/orquestrador/')).toBe(normalizarCaminho('C:\\Projetos\\Orquestrador'))
    expect(normalizarCaminho('C:\\Projetos\\Orquestrador\\\\')).toBe('c:\\projetos\\orquestrador')
  })

  it('adicionar pasta: projeto do app com id P-, nome da pasta (AT-S01)', () => {
    const r = adicionarPasta([orquestrador], 'D:\\teste-orq', AGORA, sistema(['D:\\teste-orq']))
    expect(r.projeto).toEqual({ id: 'P-00000001', nome: 'teste-orq', caminho: 'D:\\teste-orq', adicionadoEm: AGORA, skillsLiberadas: [] })
    expect(r.lista.map((p) => p.id)).toEqual(['r-orq', 'P-00000001'])
    expect(r.aviso).toBeNull()
  })

  it('pasta repetida em outra grafia é recusada e a lista não muda (AT-S03)', () => {
    const lista = [orquestrador]
    expect(() => adicionarPasta(lista, 'c:/projetos/orquestrador/', AGORA, sistema([orquestrador.caminho]))).toThrow('esta pasta já está na lista')
    expect(lista).toEqual([orquestrador])
  })

  it('pasta inexistente é recusada; pasta sem .git entra com o aviso (S3)', () => {
    expect(() => adicionarPasta([], 'D:\\sumiu', AGORA, sistema([]))).toThrow('não existe')
    const r = adicionarPasta([], 'D:\\sem-git', AGORA, sistema(['D:\\sem-git'], []))
    expect(r.aviso).toBe(AVISO_SEM_GIT)
  })

  it('remover tira da lista e o removido não volta; a mesma pasta pode ser adicionada de novo (AT-R06)', () => {
    const app: ProjetoGuardado = { id: 'P-1', nome: 'x', caminho: 'D:\\x', adicionadoEm: AGORA, skillsLiberadas: [] }
    const lista = removerProjeto([orquestrador, app], 'r-orq')
    expect(lista).toEqual([app])
    // Gravada e relida, a lista continua sem ele.
    expect(migrarProjetosAntigos(JSON.parse(JSON.stringify(lista)))).toEqual([app])
    expect(() => removerProjeto(lista, 'r-orq')).toThrow('não está na lista')
    const r = adicionarPasta(lista, orquestrador.caminho.toLowerCase(), AGORA, sistema([orquestrador.caminho]))
    expect(r.lista.map((p) => p.id)).toEqual(['P-1', 'P-00000001'])
  })

  it('renomear: uma linha, até 80 caracteres (C1)', () => {
    expect(renomearProjeto([orquestrador], 'r-orq', '  Meu orquestrador ')[0].nome).toBe('Meu orquestrador')
    expect(() => renomearProjeto([orquestrador], 'r-orq', 'a\nb')).toThrow()
    expect(() => renomearProjeto([orquestrador], 'r-orq', 'x'.repeat(81))).toThrow()
    expect(() => renomearProjeto([orquestrador], 'r-orq', '   ')).toThrow()
  })

  it('lista no formato mais antigo, sem origem: cada projeto vira projeto do app com o mesmo id (AT-R12)', () => {
    expect(migrarProjetosAntigos([{ id: 'r1', nome: 'p', caminho: 'C:\\p' }])).toEqual([{ id: 'r1', nome: 'p', caminho: 'C:\\p', adicionadoEm: '', skillsLiberadas: [] }])
    const novo: ProjetoGuardado = { id: 'P-1', nome: 'x', caminho: 'D:\\x', adicionadoEm: AGORA, skillsLiberadas: [] }
    expect(migrarProjetosAntigos([novo])).toEqual([novo])
  })

  it('arquivo de 21/12: os 9 projetos voltam com os mesmos ids, skills e logo, sem os campos de origem (AT-R10)', () => {
    // O formato do orquestrador.json de 21/12, com ids e nomes fictícios: 7 projetos com o id do repositório antigo
    // (um UUID, repetido em `orcaId`) e `adicionadoEm` vazio, 2 adicionados no app; um com logo escolhido.
    const uuid = (n: number) => `0f0e0d0c-0b0a-4908-8706-05040302010${n}`
    const antigos = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      id: uuid(n),
      nome: `projeto-${n}`,
      caminho: `C:\\Projetos\\projeto-${n}`,
      origem: 'orca',
      orcaId: uuid(n),
      adicionadoEm: '',
      skillsLiberadas: n === 1 ? DO_AXION : n === 2 ? ['logo-design'] : [],
      ...(n === 3 ? { logo: 'C:\\Projetos\\projeto-3\\marca.png' } : {})
    }))
    const doApp = [8, 9].map((n) => ({
      id: `P-0000000${n}`,
      nome: `pasta-${n}`,
      caminho: `D:\\pasta-${n}`,
      origem: 'app',
      orcaId: null,
      adicionadoEm: AGORA,
      skillsLiberadas: n === 9 ? HYPERFRAMES : []
    }))
    const arquivo = JSON.parse(JSON.stringify([...antigos, ...doApp]))
    const lidos = migrarProjetosAntigos(arquivo)
    expect(lidos).toEqual(arquivo.map(({ origem: _o, orcaId: _i, ...resto }: Record<string, unknown>) => resto))
    expect(lidos.map((p) => p.id)).toEqual(arquivo.map((p: { id: string }) => p.id))
    expect(lidos.every((p) => !('origem' in p) && !('orcaId' in p))).toBe(true)
    expect(lidos[2].logo).toBe('C:\\Projetos\\projeto-3\\marca.png')
  })

  it('skills por projeto: projeto sem o campo ganha o valor inicial; com o campo, vale o gravado, mesmo vazio (P-4, D-002)', () => {
    const antigos = [
      { id: 'r-hub', nome: 'axion-hub', caminho: 'C:\\Projetos\\axion-hub' },
      { id: 'r-vid', nome: 'cortes', caminho: 'C:\\Users\\x\\Videos\\cortes' },
      { id: 'r-orq', nome: 'orquestrador', caminho: 'C:\\Projetos\\orquestrador' }
    ]
    expect(migrarProjetosAntigos(antigos).map((p) => p.skillsLiberadas)).toEqual([DO_AXION, HYPERFRAMES, []])
    // O usuário tirou todas no projeto do Axion e liberou uma no orquestrador: a leitura seguinte não recalcula.
    const editados = [
      { ...antigos[0], skillsLiberadas: [] },
      { ...antigos[2], skillsLiberadas: ['logo-design', 'não-existe', 'logo-design'] }
    ]
    expect(migrarProjetosAntigos(editados).map((p) => p.skillsLiberadas)).toEqual([[], ['logo-design']])
    // O que foi gravado volta igual depois de passar pelo JSON do orquestrador.json.
    const gravados = migrarProjetosAntigos(antigos)
    expect(migrarProjetosAntigos(JSON.parse(JSON.stringify(gravados)))).toEqual(gravados)
  })

  it('skills por projeto: pasta adicionada também entra com o valor inicial', () => {
    expect(adicionarPasta([], 'D:\\projetos\\axion', AGORA, sistema(['D:\\projetos\\axion'])).projeto.skillsLiberadas).toEqual(DO_AXION)
    expect(adicionarPasta([], 'D:\\Videos', AGORA, sistema(['D:\\Videos'])).projeto.skillsLiberadas).toEqual(HYPERFRAMES)
    expect(adicionarPasta([], 'D:\\x', AGORA, sistema(['D:\\x'])).projeto.skillsLiberadas).toEqual([])
  })

  it('liberar skill: liga e desliga só no projeto pedido; skill fora da lista e projeto fora da lista são recusados', () => {
    const hub: ProjetoGuardado = { id: 'r-hub', nome: 'loja', caminho: 'C:\\projetos\\loja', adicionadoEm: '', skillsLiberadas: DO_AXION }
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
    const base = { id: 'r-orq', nome: 'orquestrador', caminho: orquestrador.caminho, adicionadoEm: '', skillsLiberadas: [] }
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
