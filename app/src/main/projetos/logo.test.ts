import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CANDIDATAS_DE_LOGO, type DiscoDoLogo, LIMITE_DO_LOGO, criarResolvedorDeLogo, motivoParaRecusarLogo } from './logo'
import { normalizarCaminho } from './lista'

const PASTA = 'C:\\Projetos\\exemplo'
const ESCOLHIDA = 'D:\\Imagens\\marca.png'

/** Disco na memória: arquivo é conteúdo + mtime; conta as leituras para conferir o cache. */
function discoFalso(arquivos: Record<string, { bytes: Buffer; mtimeMs?: number }> = {}) {
  const mapa = new Map(Object.entries(arquivos).map(([c, a]) => [normalizarCaminho(c), { bytes: a.bytes, mtimeMs: a.mtimeMs ?? 1 }]))
  const leituras: string[] = []
  const disco: DiscoDoLogo = {
    info: (c) => {
      const a = mapa.get(normalizarCaminho(c))
      return a ? { tamanho: a.bytes.length, mtimeMs: a.mtimeMs } : null
    },
    ler: (c) => {
      leituras.push(c)
      const a = mapa.get(normalizarCaminho(c))
      if (!a) throw new Error('ENOENT')
      return a.bytes
    }
  }
  return {
    disco,
    leituras,
    gravar: (c: string, bytes: Buffer, mtimeMs = 1) => mapa.set(normalizarCaminho(c), { bytes, mtimeMs }),
    tirar: (c: string) => mapa.delete(normalizarCaminho(c))
  }
}

const no = (relativo: string) => join(PASTA, relativo)
const b64 = (texto: string) => Buffer.from(texto).toString('base64')

describe('logo do projeto', () => {
  it('lista de candidatas: caminhos fixos, sem curinga, com o favicon antes do logo', () => {
    expect(CANDIDATAS_DE_LOGO.every((c) => !c.includes('*') && !c.startsWith('/'))).toBe(true)
    expect(new Set(CANDIDATAS_DE_LOGO).size).toBe(CANDIDATAS_DE_LOGO.length)
    expect(CANDIDATAS_DE_LOGO.indexOf('public/favicon.svg')).toBeLessThan(CANDIDATAS_DE_LOGO.indexOf('public/logo.png'))
    expect(CANDIDATAS_DE_LOGO).toContain('app/public/favicon.ico')
    expect(CANDIDATAS_DE_LOGO).toContain('build/icon.png')
    expect(CANDIDATAS_DE_LOGO).toContain('src/assets/logo.svg')
    // O ícone do próprio orquestrador (Houdini) fica em app/resources/icone.png.
    expect(CANDIDATAS_DE_LOGO).toContain('app/resources/icone.png')
    expect(CANDIDATAS_DE_LOGO).toContain('app/resources/icon.png')
  })

  it('ordem: a escolhida vem antes do repositório; no repositório vale a primeira candidata que existir', () => {
    const d = discoFalso({ [no('public/logo.png')]: { bytes: Buffer.from('logo') }, [no('favicon.ico')]: { bytes: Buffer.from('ico') } })
    const logos = criarResolvedorDeLogo(d.disco)
    expect(logos.logoDe({ caminho: PASTA })).toEqual({ dados: `data:image/x-icon;base64,${b64('ico')}`, origem: 'repositorio' })
    d.gravar(no('public/favicon.svg'), Buffer.from('<svg/>'))
    expect(logos.logoDe({ caminho: PASTA })).toEqual({ dados: `data:image/svg+xml;base64,${b64('<svg/>')}`, origem: 'repositorio' })
    d.gravar(ESCOLHIDA, Buffer.from('png'))
    expect(logos.logoDe({ caminho: PASTA, logo: ESCOLHIDA })).toEqual({ dados: `data:image/png;base64,${b64('png')}`, origem: 'escolhido' })
  })

  it('sem nenhuma candidata: nulo, e a tela mostra as iniciais', () => {
    expect(criarResolvedorDeLogo(discoFalso().disco).logoDe({ caminho: PASTA })).toBeNull()
  })

  it('teto de tamanho: imagem acima de 256 KB é ignorada e cai para a próxima; vazia também', () => {
    const grande = Buffer.alloc(LIMITE_DO_LOGO + 1, 1)
    const d = discoFalso({
      [ESCOLHIDA]: { bytes: grande },
      [no('public/favicon.svg')]: { bytes: grande },
      [no('public/favicon.png')]: { bytes: Buffer.alloc(0) },
      [no('public/favicon.ico')]: { bytes: Buffer.alloc(LIMITE_DO_LOGO, 2) }
    })
    const logo = criarResolvedorDeLogo(d.disco).logoDe({ caminho: PASTA, logo: ESCOLHIDA })
    expect(logo?.origem).toBe('repositorio')
    expect(logo?.dados.startsWith('data:image/x-icon;base64,')).toBe(true)
    // A grande nem é lida: o tamanho vem do stat.
    expect(d.leituras.map(normalizarCaminho)).toEqual([normalizarCaminho(no('public/favicon.ico'))])
  })

  it('cache por caminho e mtime: o ciclo seguinte não relê; arquivo trocado é relido', () => {
    const d = discoFalso({ [no('public/favicon.png')]: { bytes: Buffer.from('a'), mtimeMs: 10 } })
    const logos = criarResolvedorDeLogo(d.disco)
    const projetos = [{ id: 'p1', caminho: PASTA }]
    expect(logos.logosDe(projetos).get('p1')?.dados).toBe(`data:image/png;base64,${b64('a')}`)
    logos.logosDe(projetos)
    logos.logosDe(projetos)
    expect(d.leituras).toHaveLength(1)
    d.gravar(no('public/favicon.png'), Buffer.from('b'), 20)
    expect(logos.logosDe(projetos).get('p1')?.dados).toBe(`data:image/png;base64,${b64('b')}`)
    expect(d.leituras).toHaveLength(2)
  })

  it('cache só com o que está em uso: imagem que saiu de cena é esquecida e relida se voltar', () => {
    const d = discoFalso({ [no('logo.svg')]: { bytes: Buffer.from('<svg/>') } })
    const logos = criarResolvedorDeLogo(d.disco)
    logos.logosDe([{ id: 'p1', caminho: PASTA }])
    expect(logos.logosDe([]).size).toBe(0)
    logos.logosDe([{ id: 'p1', caminho: PASTA }])
    expect(d.leituras).toHaveLength(2)
  })

  it('imagem escolhida que sumiu do disco: cai para o automático, sem erro', () => {
    const d = discoFalso({ [ESCOLHIDA]: { bytes: Buffer.from('png') }, [no('public/favicon.svg')]: { bytes: Buffer.from('<svg/>') } })
    const logos = criarResolvedorDeLogo(d.disco)
    expect(logos.logoDe({ caminho: PASTA, logo: ESCOLHIDA })?.origem).toBe('escolhido')
    d.tirar(ESCOLHIDA)
    expect(logos.logoDe({ caminho: PASTA, logo: ESCOLHIDA })?.origem).toBe('repositorio')
    d.tirar(no('public/favicon.svg'))
    expect(logos.logoDe({ caminho: PASTA, logo: ESCOLHIDA })).toBeNull()
  })

  it('leitura que falha (arquivo preso ou sem permissão) só pula para a próxima', () => {
    const d = discoFalso({ [no('public/favicon.svg')]: { bytes: Buffer.from('<svg/>') }, [no('favicon.ico')]: { bytes: Buffer.from('ico') } })
    const disco: DiscoDoLogo = {
      ...d.disco,
      ler: (c) => {
        if (c.endsWith('.svg')) throw new Error('EBUSY')
        return d.disco.ler(c)
      }
    }
    expect(criarResolvedorDeLogo(disco).logoDe({ caminho: PASTA })?.dados).toBe(`data:image/x-icon;base64,${b64('ico')}`)
  })

  it('ao escolher: recusa formato fora da lista, caminho relativo, arquivo que não existe, vazio ou grande demais', () => {
    const d = discoFalso({
      [ESCOLHIDA]: { bytes: Buffer.from('png') },
      'D:\\Imagens\\vazia.webp': { bytes: Buffer.alloc(0) },
      'D:\\Imagens\\grande.jpg': { bytes: Buffer.alloc(LIMITE_DO_LOGO + 1) },
      'D:\\Imagens\\notas.txt': { bytes: Buffer.from('x') }
    })
    expect(motivoParaRecusarLogo(ESCOLHIDA, d.disco)).toBeNull()
    expect(motivoParaRecusarLogo('D:\\Imagens\\MARCA.PNG', discoFalso({ 'D:\\Imagens\\MARCA.PNG': { bytes: Buffer.from('x') } }).disco)).toBeNull()
    expect(motivoParaRecusarLogo('D:\\Imagens\\notas.txt', d.disco)).toBe('a imagem precisa ser png, jpg, svg, ico ou webp')
    expect(motivoParaRecusarLogo('marca.png', d.disco)).toBe('o caminho da imagem precisa ser absoluto')
    expect(motivoParaRecusarLogo('D:\\Imagens\\sumiu.png', d.disco)).toBe('a imagem escolhida não existe')
    expect(motivoParaRecusarLogo('D:\\Imagens\\vazia.webp', d.disco)).toBe('a imagem escolhida está vazia')
    expect(motivoParaRecusarLogo('D:\\Imagens\\grande.jpg', d.disco)).toBe('a imagem passa de 256 KB; escolha uma menor')
  })
})

describe('o próprio repositório do orquestrador', () => {
  it('acha o ícone do Houdini (app/resources/icone.png) no disco de verdade', () => {
    const raiz = fileURLToPath(new URL('../../../../', import.meta.url))
    const logo = criarResolvedorDeLogo().logoDe({ caminho: raiz })
    expect(logo?.origem).toBe('repositorio')
    expect(logo?.dados).toBe(`data:image/png;base64,${readFileSync(join(raiz, 'app/resources/icone.png')).toString('base64')}`)
  })
})
