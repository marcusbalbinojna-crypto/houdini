import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { iniciarServico } from '../../../servico/index'
import { arquivosDoServico, nomeDoPipe } from '../../../servico/endereco'
import { PROTOCOLO } from '../../../servico/protocolo'
import type { ProcessoPty, PtySpawn } from '../../../servico/terminais'
import {
  type Fontes,
  NOME_DO_EXECUTAVEL,
  ServicoIndisponivel,
  confere,
  ehOServicoDe,
  encerrarAForca,
  entraDoNodePty,
  garantir,
  geracaoDe,
  identidadeDoPid,
  materializar,
  motivoDasGuardas,
  podar,
  podarBasesOrfas,
  situacaoDoServico,
  subir
} from './lancador'

const pastas: string[] = []
const limpar: (() => unknown)[] = []
afterEach(async () => {
  for (const f of limpar.splice(0).reverse()) await f()
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})
const temp = (prefixo: string) => {
  const p = mkdtempSync(join(tmpdir(), prefixo))
  pastas.push(p)
  return p
}
const escrever = (arquivo: string, conteudo: string) => {
  mkdirSync(join(arquivo, '..'), { recursive: true })
  writeFileSync(arquivo, conteudo)
}

/** Um "app instalado" de mentira: executável e arquivos pequenos no lugar dos de verdade. */
function fontesFalsas(): Fontes & { instalada: string } {
  const instalada = join(temp('orq-instalado-'), 'Programs', 'Houdini')
  escrever(join(instalada, 'Houdini.exe'), 'executável de mentira')
  for (const a of ['icudtl.dat', 'snapshot_blob.bin', 'v8_context_snapshot.bin']) escrever(join(instalada, a), a)
  const unpacked = join(instalada, 'resources', 'app.asar.unpacked')
  escrever(join(unpacked, 'out', 'servico', 'servico.cjs'), '// serviço v1')
  escrever(join(unpacked, 'scripts', 'gancho.cjs'), '// gancho')
  escrever(join(unpacked, 'scripts', 'statusline.cjs'), '// statusline')
  const pty = join(unpacked, 'node_modules', 'node-pty')
  escrever(join(pty, 'package.json'), JSON.stringify({ name: 'node-pty', version: '1.1.0' }))
  escrever(join(pty, 'lib', 'index.js'), 'module.exports = {}')
  escrever(join(pty, 'prebuilds', 'win32-x64', 'conpty.node'), 'nativo')
  escrever(join(pty, 'prebuilds', 'win32-x64', 'conpty.pdb'), 'símbolos')
  escrever(join(pty, 'prebuilds', 'darwin-x64', 'pty.node'), 'mac')
  escrever(join(pty, 'src', 'win', 'conpty.cc'), 'fonte')
  escrever(join(pty, 'binding.gyp'), '{}')
  return {
    instalada,
    executavel: join(instalada, 'Houdini.exe'),
    servico: join(unpacked, 'out', 'servico', 'servico.cjs'),
    nodePty: pty,
    scripts: join(unpacked, 'scripts'),
    versaoDoElectron: '45.4.1'
  }
}

const ptyFalso: PtySpawn = () => {
  const p: ProcessoPty = { pid: 1, onData: () => undefined, onExit: () => undefined, write: () => undefined, resize: () => undefined, kill: () => undefined }
  return p
}

/** O serviço de verdade (src/servico/index.ts), em processo, numa pasta de dados temporária. */
async function servicoVivo(dados: string, geracao = 'g-antiga') {
  const saidas: number[] = []
  const s = await iniciarServico({ dados, geracao, ociosoMs: undefined }, ptyFalso, join(dados, '..', 'geracao'), (c) => saidas.push(c))
  if (!s) throw new Error(`o serviço não subiu (${saidas.join(',')})`)
  limpar.push(() => s.encerrar('teste'))
  return s
}

describe('geração (Decisão 88)', () => {
  it('muda só com o que o agente vivo usa: serviço, scripts, node-pty, Electron', () => {
    const f = fontesFalsas()
    const g = geracaoDe(f)
    expect(g).toMatch(/^[0-9a-f]{12}$/)
    expect(geracaoDe(f)).toBe(g)
    expect(geracaoDe({ ...f, versaoDoElectron: '46.0.0' })).not.toBe(g)
    writeFileSync(join(f.scripts, 'gancho.cjs'), '// gancho novo')
    expect(geracaoDe(f)).not.toBe(g)
  })

  it('o node-pty vai com o filtro do electron-builder', () => {
    expect(entraDoNodePty('lib/index.js')).toBe(true)
    expect(entraDoNodePty('prebuilds/win32-x64/conpty.node')).toBe(true)
    expect(entraDoNodePty('prebuilds\\win32-x64\\conpty.pdb')).toBe(false)
    expect(entraDoNodePty('prebuilds/darwin-x64/pty.node')).toBe(false)
    expect(entraDoNodePty('prebuilds/win32-arm64/pty.node')).toBe(false)
    expect(entraDoNodePty('src/win/conpty.cc')).toBe(false)
    expect(entraDoNodePty('binding.gyp')).toBe(false)
  })
})

describe('guardas da pasta do serviço (AT-S12)', () => {
  it('recusa pasta que começa pela instalada (filtro sem barra, como o instalador), o nome Houdini.exe e caminho longo', () => {
    const instalada = 'C:\\Users\\X\\AppData\\Local\\Programs\\Houdini'
    expect(motivoDasGuardas('C:\\Users\\X\\AppData\\Local\\Houdini\\servico\\abc\\g1', instalada, NOME_DO_EXECUTAVEL, 40)).toBeNull()
    expect(motivoDasGuardas('c:\\users\\x\\appdata\\local\\programs\\houdini\\servico', instalada, NOME_DO_EXECUTAVEL, 10)).toMatch(/dentro da pasta instalada/)
    expect(motivoDasGuardas(`${instalada}2\\servico`, instalada, NOME_DO_EXECUTAVEL, 10)).toMatch(/dentro da pasta instalada/)
    expect(motivoDasGuardas('C:\\s', instalada, 'Houdini.exe', 10)).toMatch(/Houdini\.exe/)
    expect(motivoDasGuardas(`C:\\${'x'.repeat(200)}`, instalada, NOME_DO_EXECUTAVEL, 60)).toMatch(/limite é 250/)
  })
})

describe('montagem da pasta da geração (Decisão 88, M6)', () => {
  it('copia o executável com outro nome, os três arquivos de dados, o serviço, o node-pty filtrado e os scripts; grava o materializado', async () => {
    const f = fontesFalsas()
    const base = join(temp('orq-local-'), 'Houdini', 'servico', 'abc')
    const pasta = await materializar({ base, geracao: 'g1', fontes: f, pastaInstalada: f.instalada, dados: 'C:/dados' })
    expect(pasta).toBe(join(base, 'g1'))
    for (const a of [NOME_DO_EXECUTAVEL, 'icudtl.dat', 'snapshot_blob.bin', 'v8_context_snapshot.bin', 'servico.cjs', 'scripts/gancho.cjs', 'scripts/statusline.cjs', 'node_modules/node-pty/lib/index.js', 'node_modules/node-pty/prebuilds/win32-x64/conpty.node']) {
      expect(existsSync(join(pasta, a)), a).toBe(true)
    }
    for (const a of ['Houdini.exe', 'node_modules/node-pty/src', 'node_modules/node-pty/binding.gyp', 'node_modules/node-pty/prebuilds/darwin-x64', 'node_modules/node-pty/prebuilds/win32-x64/conpty.pdb']) {
      expect(existsSync(join(pasta, a)), a).toBe(false)
    }
    expect(readFileSync(join(pasta, NOME_DO_EXECUTAVEL), 'utf8')).toBe('executável de mentira')
    const m = JSON.parse(readFileSync(join(pasta, 'materializado.json'), 'utf8'))
    expect(m).toMatchObject({ geracao: 'g1', electron: '45.4.1', protocolo: PROTOCOLO })
    expect(Object.keys(m.arquivos)).toContain('terminais.exe')
    expect(await confere(pasta, 'g1')).toBe(true)
    expect(JSON.parse(readFileSync(join(base, 'origem.json'), 'utf8'))).toEqual({ dados: 'C:/dados' })
    expect(readdirSync(base).filter((n) => n.startsWith('.montando'))).toEqual([])
  })

  it('pasta que confere é reaproveitada e nunca sobrescrita', async () => {
    const f = fontesFalsas()
    const base = temp('orq-local-')
    const pasta = await materializar({ base, geracao: 'g1', fontes: f, pastaInstalada: f.instalada, dados: 'C:/d' })
    const antes = statSync(join(pasta, 'servico.cjs')).mtimeMs
    writeFileSync(join(pasta, 'ganchos-12345678.json'), '{}')
    await new Promise((r) => setTimeout(r, 20))
    expect(await materializar({ base, geracao: 'g1', fontes: f, pastaInstalada: f.instalada, dados: 'C:/d' })).toBe(pasta)
    expect(statSync(join(pasta, 'servico.cjs')).mtimeMs).toBe(antes)
    expect(existsSync(join(pasta, 'ganchos-12345678.json'))).toBe(true)
  })

  it('pasta que não confere vai para .lixo-* e é montada de novo', async () => {
    const f = fontesFalsas()
    const base = temp('orq-local-')
    const pasta = await materializar({ base, geracao: 'g1', fontes: f, pastaInstalada: f.instalada, dados: 'C:/d' })
    writeFileSync(join(pasta, 'servico.cjs'), '// adulterado')
    expect(await confere(pasta, 'g1')).toBe(false)
    await materializar({ base, geracao: 'g1', fontes: f, pastaInstalada: f.instalada, dados: 'C:/d' })
    expect(readFileSync(join(pasta, 'servico.cjs'), 'utf8')).toBe('// serviço v1')
    expect(readdirSync(base).filter((n) => n.startsWith('.lixo-'))).toHaveLength(1)
  })

  it('base dentro da pasta instalada: serviço indisponível com o motivo, nada copiado', async () => {
    const f = fontesFalsas()
    const base = join(f.instalada, 'servico')
    const erro = await materializar({ base, geracao: 'g1', fontes: f, pastaInstalada: f.instalada, dados: 'C:/d' }).catch((e) => e)
    expect(erro).toBeInstanceOf(ServicoIndisponivel)
    expect(erro.message).toMatch(/dentro da pasta instalada/)
    expect(existsSync(join(base, 'g1'))).toBe(false)
  })

  it('falha de disco vira serviço indisponível com o motivo (AT-S15)', async () => {
    const f = fontesFalsas()
    rmSync(f.executavel)
    const erro = await materializar({ base: temp('orq-local-'), geracao: 'g1', fontes: f, pastaInstalada: f.instalada, dados: 'C:/d' }).catch((e) => e)
    expect(erro).toBeInstanceOf(ServicoIndisponivel)
    expect(erro.message).toMatch(/não consegui montar a pasta do serviço/)
  })
})

describe('poda (S3)', () => {
  it('ao subir, apaga as outras gerações e as sobras; a atual fica', async () => {
    const base = temp('orq-local-')
    for (const n of ['g1', 'g2', '.lixo-1', '.montando-9-x']) mkdirSync(join(base, n))
    writeFileSync(join(base, 'origem.json'), '{}')
    await podar(base, ['g2'])
    expect(readdirSync(base).sort()).toEqual(['g2', 'origem.json'])
  })

  it('nunca apaga a geração que está na lista de manter, nem parte dela', async () => {
    const base = temp('orq-local-')
    for (const n of ['g-nova', 'g-viva', 'g-velha']) escrever(join(base, n, 'scripts', 'gancho.cjs'), '//')
    await podar(base, ['g-nova', 'g-viva'])
    expect(readdirSync(base).sort()).toEqual(['g-nova', 'g-viva'])
    expect(existsSync(join(base, 'g-viva', 'scripts', 'gancho.cjs'))).toBe(true)
  })

  it('bases de pastas de dados que não existem mais são apagadas; as outras e a atual ficam', async () => {
    const raiz = temp('orq-raiz-')
    const dadosVivos = temp('orq-dados-')
    for (const [n, dados] of [
      ['a', join(raiz, 'nao-existe')],
      ['b', dadosVivos],
      ['c', join(raiz, 'tambem-nao')]
    ]) escrever(join(raiz, n, 'origem.json'), JSON.stringify({ dados }))
    mkdirSync(join(raiz, 'sem-origem'))
    await podarBasesOrfas(raiz, join(raiz, 'c'))
    expect(readdirSync(raiz).sort()).toEqual(['b', 'c', 'sem-origem'])
  })
})

describe('situação do serviço e prova de ausência (Decisão 94, A-S10)', () => {
  it('sem vivo.json e sem pipe: ausente', async () => {
    expect(await situacaoDoServico(temp('orq-dados-'))).toEqual({ situacao: 'ausente' })
  })

  it('vivo.json de um PID que não existe mais: ausente (o serviço caiu, AT-S04)', async () => {
    const dados = temp('orq-dados-')
    const a = arquivosDoServico(dados, PROTOCOLO)
    escrever(a.vivo, JSON.stringify({ pid: 999999, protocolo: 1, pipe: nomeDoPipe(dados, 1), token: a.token, iniciadoEm: 1, geracao: 'g' }))
    expect(await situacaoDoServico(dados, { identidadeDoPid: async () => 'nenhum' })).toEqual({ situacao: 'ausente' })
    // PID reaproveitado por outro programa também não é o serviço.
    expect(await situacaoDoServico(dados, { identidadeDoPid: async () => 'outro' })).toEqual({ situacao: 'ausente' })
  })

  it('vivo.json velho com o PID reaproveitado por outro node.exe: ausente pela linha de comando, não inalcançável (achado 1)', async () => {
    const dados = temp('orq-dados-')
    const a = arquivosDoServico(dados, PROTOCOLO)
    escrever(a.vivo, JSON.stringify({ pid: 4321, protocolo: 1, pipe: nomeDoPipe(dados, 1), token: a.token, iniciadoEm: 1, geracao: 'g' }))
    const outroNode = (pid: number, d: string) => identidadeDoPid(pid, d, { imagem: async () => 'node.exe', linhaDeComando: async () => '"C:\\Program Files\\nodejs\\node.exe" C:\\mcp\\servidor.js --stdio' })
    expect(await situacaoDoServico(dados, { identidadeDoPid: outroNode })).toEqual({ situacao: 'ausente' })
  })

  it('identidade do PID: serviço só com a linha de comando desta pasta de dados; erro do tasklist ou da linha não prova nada (achados 1 e 11)', async () => {
    const dados = 'C:\\Users\\X\\AppData\\Roaming\\orquestrador-app'
    const linhaDoServico = `C:\\L\\Houdini\\servico\\abc\\g\\terminais.exe C:\\L\\Houdini\\servico\\abc\\g\\servico.cjs --dados ${dados} --geracao g`
    const com = (imagem: string, linha: string) => identidadeDoPid(1, dados, { imagem: async () => imagem, linhaDeComando: async () => linha })
    expect(await com('terminais.exe', linhaDoServico)).toBe('servico')
    expect(await com('node.exe', linhaDoServico)).toBe('servico')
    expect(await com('node.exe', linhaDoServico.replace('orquestrador-app', 'outra-pasta'))).toBe('outro')
    expect(await com('node.exe', 'node C:\\mcp\\x.js')).toBe('outro')
    expect(await com('chrome.exe', linhaDoServico)).toBe('outro')
    expect(await com('nenhum', '')).toBe('nenhum')
    expect(await com('desconhecido', '')).toBe('desconhecido')
    expect(await com('node.exe', '')).toBe('desconhecido')
    expect(ehOServicoDe(linhaDoServico.toUpperCase(), dados)).toBe(true)
  })

  it('sem conseguir conferir quem é o PID do vivo.json: inalcançável (na dúvida, nada é retomado)', async () => {
    const dados = temp('orq-dados-')
    const a = arquivosDoServico(dados, PROTOCOLO)
    escrever(a.vivo, JSON.stringify({ pid: 4321, protocolo: 1, pipe: nomeDoPipe(dados, 1), token: a.token, iniciadoEm: 1, geracao: 'g' }))
    const r = await situacaoDoServico(dados, { identidadeDoPid: async () => 'desconhecido' })
    expect(r).toMatchObject({ situacao: 'inalcancavel', motivo: expect.stringMatching(/não consegui conferir/) })
  })

  it('pipe mudo e o PID do vivo.json é de um serviço vivo: inalcançável, sem prova de ausência', async () => {
    const dados = temp('orq-dados-')
    const a = arquivosDoServico(dados, PROTOCOLO)
    escrever(a.vivo, JSON.stringify({ pid: process.pid, protocolo: 1, pipe: nomeDoPipe(dados, 1), token: a.token, iniciadoEm: 1, geracao: 'g' }))
    const r = await situacaoDoServico(dados, { identidadeDoPid: async () => 'servico' })
    expect(r).toMatchObject({ situacao: 'inalcancavel', vivo: { pid: process.pid } })
  })

  it('serviço vivo com o token do arquivo trocado: inalcançável (AT-S06)', async () => {
    const dados = temp('orq-dados-')
    await servicoVivo(dados)
    writeFileSync(arquivosDoServico(dados, PROTOCOLO).token, 'outro valor')
    const r = await situacaoDoServico(dados)
    expect(r.situacao).toBe('inalcancavel')
    if (r.situacao === 'inalcancavel') expect(r.motivo).toMatch(/recusou o aperto de mão/)
  })

  it('serviço vivo: ligado, pelo vivo.json', async () => {
    const dados = temp('orq-dados-')
    await servicoVivo(dados, 'g-xyz')
    const r = await situacaoDoServico(dados)
    expect(r.situacao).toBe('ligado')
    if (r.situacao === 'ligado') {
      expect(r.conexao.ola.servico.geracao).toBe('g-xyz')
      r.conexao.fechar()
    }
  })

  it('sem vivo.json, acha o serviço pelo pipe do protocolo e o token desta versão', async () => {
    const dados = temp('orq-dados-')
    await servicoVivo(dados)
    rmSync(arquivosDoServico(dados, PROTOCOLO).vivo)
    const r = await situacaoDoServico(dados)
    expect(r.situacao).toBe('ligado')
    if (r.situacao === 'ligado') r.conexao.fechar()
  })

  it('outra pasta de dados nunca enxerga o serviço desta (M7, AT-S09)', async () => {
    const dados = temp('orq-dados-')
    await servicoVivo(dados)
    expect(await situacaoDoServico(temp('orq-dados-'))).toEqual({ situacao: 'ausente' })
  })
})

describe('adotar ou subir (Decisão 90)', () => {
  it('serviço vivo de outra geração é adotado: não monta nada nem sobe outro (AT-S10)', async () => {
    const dados = temp('orq-dados-')
    await servicoVivo(dados, 'g-anterior')
    const f = fontesFalsas()
    let montou = 0
    let lancou = 0
    const r = await garantir({
      dados,
      base: temp('orq-local-'),
      fontes: f,
      pastaInstalada: f.instalada,
      podeSubir: true,
      materializar: async () => {
        montou += 1
        return ''
      },
      lancar: () => {
        lancou += 1
        return null
      }
    })
    expect(r.situacao).toBe('ligado')
    if (r.situacao === 'ligado') {
      expect(r.conexao.ola.servico.geracao).toBe('g-anterior')
      expect(r.conexao.ola.servico.geracao).not.toBe(geracaoDe(f))
      r.conexao.fechar()
    }
    expect([montou, lancou]).toEqual([0, 0])
  })

  it('ausente e a preferência é "app": procura, mas não sobe', async () => {
    const f = fontesFalsas()
    const r = await garantir({ dados: temp('orq-dados-'), base: temp('orq-local-'), fontes: f, pastaInstalada: f.instalada, podeSubir: false })
    expect(r).toEqual({ situacao: 'ausente' })
  })

  it('ausente: monta, lança e espera o pipe responder', async () => {
    const dados = temp('orq-dados-')
    const f = fontesFalsas()
    const base = temp('orq-local-')
    const r = await garantir({
      dados,
      base,
      fontes: f,
      pastaInstalada: f.instalada,
      podeSubir: true,
      intervaloMs: 20,
      lancar: (_pasta, d, geracao) => {
        void servicoVivo(d, geracao)
        return null
      }
    })
    expect(r.situacao).toBe('subiu')
    if (r.situacao !== 'subiu') return
    expect(r.geracao).toBe(geracaoDe(f))
    expect(existsSync(join(base, geracaoDe(f), NOME_DO_EXECUTAVEL))).toBe(true)
    r.conexao.fechar()
  })

  it('subir refaz a prova na hora: com um serviço vivo e mudo, não monta, não poda e não lança; a pasta da geração dele fica inteira (achado 3)', async () => {
    const dados = temp('orq-dados-')
    await servicoVivo(dados, 'g-antiga')
    writeFileSync(arquivosDoServico(dados, PROTOCOLO).token, 'outro valor')
    const base = temp('orq-local-')
    escrever(join(base, 'g-antiga', 'scripts', 'gancho.cjs'), '// usado pelos agentes vivos do serviço antigo')
    const f = fontesFalsas()
    let montou = 0
    let lancou = 0
    const r = await subir({
      dados,
      base,
      fontes: f,
      pastaInstalada: f.instalada,
      materializar: async () => {
        montou += 1
        return join(base, 'g-nova')
      },
      lancar: () => {
        lancou += 1
        return null
      }
    })
    expect(r.situacao).toBe('inalcancavel')
    expect([montou, lancou]).toEqual([0, 0])
    await new Promise((res) => setTimeout(res, 50))
    expect(existsSync(join(base, 'g-antiga', 'scripts', 'gancho.cjs'))).toBe(true)
  })

  it('subir com um serviço vivo e ligado devolve esse para adotar, sem montar nem lançar', async () => {
    const dados = temp('orq-dados-')
    await servicoVivo(dados, 'g-viva')
    const f = fontesFalsas()
    let lancou = 0
    const r = await subir({
      dados,
      base: temp('orq-local-'),
      fontes: f,
      pastaInstalada: f.instalada,
      lancar: () => {
        lancou += 1
        return null
      }
    })
    expect(r.situacao).toBe('ligado')
    if (r.situacao === 'ligado') r.conexao.fechar()
    expect(lancou).toBe(0)
  })

  it('o serviço não responde no prazo: indisponível com o motivo (AT-S15)', async () => {
    const f = fontesFalsas()
    const erro = await subir({ dados: temp('orq-dados-'), base: temp('orq-local-'), fontes: f, pastaInstalada: f.instalada, esperaMs: 150, intervaloMs: 20, lancar: () => null }).catch((e) => e)
    expect(erro).toBeInstanceOf(ServicoIndisponivel)
    expect(erro.message).toMatch(/não respondeu em 0 s|não respondeu/)
  })

  it('o processo do serviço sai com erro: indisponível na hora, com o código', async () => {
    const f = fontesFalsas()
    const erro = await subir({
      dados: temp('orq-dados-'),
      base: temp('orq-local-'),
      fontes: f,
      pastaInstalada: f.instalada,
      intervaloMs: 20,
      lancar: () => ({ on: (_e: string, f: (c: number) => void) => setTimeout(() => f(1), 10) }) as never
    }).catch((e) => e)
    expect(erro.message).toMatch(/saiu com o código 1/)
  })
})

describe('encerrar à força (caixa da Decisão 102)', () => {
  const vivo = { pid: 4242, protocolo: 1, pipe: 'p', token: 't', iniciadoEm: 1, geracao: 'g' }

  it('mata o PID só se a linha de comando for a do serviço desta pasta de dados', async () => {
    const mortos: number[] = []
    const dados = 'C:\\Users\\X\\AppData\\Roaming\\orquestrador-app'
    const linhaDoServico = async () => `"C:\\L\\Houdini\\servico\\abc\\g\\terminais.exe" C:\\L\\Houdini\\servico\\abc\\g\\servico.cjs --dados ${dados} --geracao g`
    expect(await encerrarAForca(dados, vivo, { linhaDeComando: linhaDoServico, matar: (p) => mortos.push(p) })).toBe(true)
    expect(await encerrarAForca(dados, vivo, { linhaDeComando: async () => 'node C:\\outro\\script.js', matar: (p) => mortos.push(p) })).toBe(false)
    expect(await encerrarAForca(dados, vivo, { linhaDeComando: async () => '', matar: (p) => mortos.push(p) })).toBe(false)
    expect(mortos).toEqual([4242])
  })
})
