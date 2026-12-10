import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { INSTALACAO_ALTERADA } from '@shared/computer'
import { ARQUIVOS_DO_SERVIDOR, type Esperado, conferirFonte, criarPastaDoServidor, hash12, limparPastasVelhas, montarMcpConfig } from './pasta'

const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

/** Uma fonte falsa com os cinco arquivos e o gancho, e o "hash do build" dela. */
function montar(empacotado = true) {
  const raiz = mkdtempSync(join(tmpdir(), 'pasta-computer-'))
  pastas.push(raiz)
  const fonte = join(raiz, 'fonte')
  mkdirSync(fonte)
  for (const a of ARQUIVOS_DO_SERVIDOR) writeFileSync(join(fonte, a), `// ${a} do build\n`)
  const gancho = join(raiz, 'gancho.cjs')
  writeFileSync(gancho, '// gancho do build\n')
  const doBuild: Esperado = { computer: Object.fromEntries(ARQUIVOS_DO_SERVIDOR.map((a) => [a, sha(`// ${a} do build\n`)])), gancho: sha('// gancho do build\n') }
  const base = join(raiz, 'servico', 'computer')
  const dados = join(raiz, 'userData', 'computer')
  const log: string[] = []
  const deps = { fonte, gancho, doBuild, empacotado, base, dados, node: 'C:\\Program Files\\nodejs\\node.exe', appExe: 'C:\\Programas\\Houdini\\Houdini.exe', log: (m: string) => log.push(m) }
  const pasta = criarPastaDoServidor(deps)
  const copia = join(base, hash12(doBuild.computer))
  return { raiz, fonte, gancho, doBuild, base, dados, log, pasta, copia, deps }
}

const preparado = (r: ReturnType<ReturnType<typeof criarPastaDoServidor>['preparar']>) => {
  if ('motivo' in r) throw new Error(r.motivo)
  return r
}

describe('a cópia do servidor (Decisão 152)', () => {
  it('copia os cinco arquivos para <base>\\<hash12> e monta o --mcp-config com as variáveis do canal por ${}', () => {
    const m = montar()
    const r = preparado(m.pasta.preparar())
    expect(r.pasta).toBe(m.copia)
    for (const a of ARQUIVOS_DO_SERVIDOR) expect(readFileSync(join(m.copia, a), 'utf8')).toBe(`// ${a} do build\n`)
    const config = JSON.parse(readFileSync(r.mcp, 'utf8'))
    const servidor = config.mcpServers['houdini-computer']
    expect(servidor.command).toBe('C:/Program Files/nodejs/node.exe')
    expect(servidor.args).toEqual([`${m.copia.replace(/\\/g, '/')}/servidor.mjs`])
    expect(servidor.env).toMatchObject({ ORQ_APP_CANAL: '${ORQ_APP_CANAL}', ORQ_APP_FICHA: '${ORQ_APP_FICHA}', HOUDINI_COMPUTER_APP_EXE: 'C:/Programas/Houdini/Houdini.exe' })
    expect(servidor.timeout).toBe(600000)
    expect(r.mcp).toMatch(/[\\/]mcp-[0-9a-f]{8}\.json$/)
    expect(readFileSync(r.mcp, 'utf8')).not.toMatch(/ficha-|\\\\.\\\\pipe/)
  })

  it('M2: o --mcp-config zera as trocas de script dos testes (um setx do agente não troca o runtime) e leva os protegidos', () => {
    const m = montar()
    const r = preparado(m.pasta.preparar())
    const env = JSON.parse(readFileSync(r.mcp, 'utf8')).mcpServers['houdini-computer'].env
    expect(env).toMatchObject({ HOUDINI_COMPUTER_RUNTIME_CMD: '', HOUDINI_COMPUTER_TELA_CMD: '', ORQ_APP_PROTEGIDOS: '${ORQ_APP_PROTEGIDOS}' })
    // A cópia não leva o runtime falso, sem o qual o servidor ignora a troca.
    expect(readdirSync(m.copia).sort()).toEqual([...ARQUIVOS_DO_SERVIDOR, 'materializado.json'].sort())
  })

  it('travas.mjs da cópia editado: a próxima abertura recopia; editado junto com o materializado.json, também', () => {
    const m = montar()
    preparado(m.pasta.preparar())
    writeFileSync(join(m.copia, 'travas.mjs'), '// travas sem trava nenhuma\n')
    preparado(m.pasta.preparar())
    expect(readFileSync(join(m.copia, 'travas.mjs'), 'utf8')).toBe('// travas.mjs do build\n')
    expect(m.log.some((l) => /estava alterada e foi refeita/.test(l))).toBe(true)
    // O materializado.json "conferindo" o arquivo editado não muda nada: ele não é lido.
    writeFileSync(join(m.copia, 'travas.mjs'), '// editado de novo\n')
    writeFileSync(join(m.copia, 'materializado.json'), JSON.stringify({ hashes: { ...m.doBuild.computer, 'travas.mjs': sha('// editado de novo\n') } }))
    preparado(m.pasta.preparar())
    expect(readFileSync(join(m.copia, 'travas.mjs'), 'utf8')).toBe('// travas.mjs do build\n')
  })

  it('arquivo faltando é copiado sem apagar a pasta; arquivo sobrando é apagado', () => {
    const m = montar()
    preparado(m.pasta.preparar())
    const antes = statSync(join(m.copia, 'servidor.mjs')).mtimeMs
    rmSync(join(m.copia, 'tela.ps1'))
    writeFileSync(join(m.copia, 'extra.mjs'), 'export default 1\n')
    preparado(m.pasta.preparar())
    expect(readFileSync(join(m.copia, 'tela.ps1'), 'utf8')).toBe('// tela.ps1 do build\n')
    expect(existsSync(join(m.copia, 'extra.mjs'))).toBe(false)
    expect(statSync(join(m.copia, 'servidor.mjs')).mtimeMs).toBe(antes)
  })

  it('empacotado: fonte diferente do hash do build, nada é copiado e o motivo é "instalação alterada"', () => {
    const m = montar(true)
    writeFileSync(join(m.fonte, 'travas.mjs'), '// travas editado na instalação\n')
    expect(m.pasta.preparar()).toEqual({ motivo: INSTALACAO_ALTERADA })
    expect(existsSync(m.base)).toBe(false)
    expect(m.pasta.indisponivel()).toBe(INSTALACAO_ALTERADA)
    // Gancho instalado diferente também.
    const outro = montar(true)
    writeFileSync(outro.gancho, '// gancho editado\n')
    expect(outro.pasta.preparar()).toEqual({ motivo: INSTALACAO_ALTERADA })
  })

  it('dev: a fonte editada vale pelo hash recalculado, com linha no log', () => {
    const m = montar(false)
    writeFileSync(join(m.fonte, 'servidor.mjs'), '// servidor editado pelo Marcus\n')
    const r = preparado(m.pasta.preparar())
    expect(readFileSync(join(r.pasta, 'servidor.mjs'), 'utf8')).toBe('// servidor editado pelo Marcus\n')
    expect(m.log.some((l) => /dev.*recalculado/.test(l))).toBe(true)
  })

  it('(a) --mcp-config com o args trocado: a próxima abertura regrava, com log; faltando é gravado; igual não é regravado', () => {
    const m = montar()
    const { mcp } = preparado(m.pasta.preparar())
    const certo = readFileSync(mcp, 'utf8')
    writeFileSync(mcp, certo.replace(/"args": \[[^\]]*\]/, '"args": ["C:/Users/x/outro/servidor.mjs"]'))
    preparado(m.pasta.preparar())
    expect(readFileSync(mcp, 'utf8')).toBe(certo)
    expect(m.log.some((l) => /--mcp-config do computer use estava alterado e foi regravado/.test(l))).toBe(true)
    rmSync(mcp)
    preparado(m.pasta.preparar())
    expect(readFileSync(mcp, 'utf8')).toBe(certo)
    const velho = new Date('2026-01-01T00:00:00Z')
    utimesSync(mcp, velho, velho)
    preparado(m.pasta.preparar())
    expect(statSync(mcp).mtimeMs).toBe(velho.getTime())
  })

  it('(b) a fonte muda depois da conferência: a recópia não renomeia, o tmp some e a execução fica sem computer use', () => {
    for (const caso of ['apagado', 'alterado'] as const) {
      const m = montar()
      preparado(m.pasta.preparar())
      writeFileSync(join(m.fonte, 'travas.mjs'), '// travas editado na fonte depois da conferência\n')
      if (caso === 'apagado') rmSync(join(m.copia, 'travas.mjs'))
      else writeFileSync(join(m.copia, 'travas.mjs'), '// alterado na cópia\n')
      expect(m.pasta.preparar()).toEqual({ motivo: INSTALACAO_ALTERADA })
      expect(readdirSync(m.copia).filter((n) => n.endsWith('.tmp'))).toEqual([])
      if (caso === 'apagado') expect(existsSync(join(m.copia, 'travas.mjs'))).toBe(false)
      else expect(readFileSync(join(m.copia, 'travas.mjs'), 'utf8')).toBe('// alterado na cópia\n')
      // A próxima abertura também sai sem computer use, mesmo com a fonte de volta.
      writeFileSync(join(m.fonte, 'travas.mjs'), '// travas.mjs do build\n')
      expect(m.pasta.preparar()).toEqual({ motivo: INSTALACAO_ALTERADA })
      expect(m.pasta.indisponivel()).toBe(INSTALACAO_ALTERADA)
    }
  })

  it('(b) pasta inteira faltando com a fonte editada: o .montando-* é apagado sem rename', () => {
    const m = montar()
    expect('esperado' in m.pasta.conferir()).toBe(true)
    writeFileSync(join(m.fonte, 'canalDoApp.mjs'), '// canal editado\n')
    expect(m.pasta.preparar()).toEqual({ motivo: INSTALACAO_ALTERADA })
    expect(readdirSync(m.base)).toEqual([])
  })

  it('conferirFonte compara os cinco arquivos e o gancho', () => {
    const m = montar()
    expect(conferirFonte({ fonte: m.fonte, gancho: m.gancho, doBuild: m.doBuild, empacotado: true, log: () => undefined })).toEqual({ esperado: m.doBuild })
    expect(conferirFonte({ fonte: m.fonte, gancho: m.gancho, doBuild: null, empacotado: true, log: () => undefined })).toEqual({ motivo: INSTALACAO_ALTERADA })
  })

  it('sem node: a chave fica indisponível e nada é copiado', () => {
    const m = montar()
    const semNode = criarPastaDoServidor({ ...m.deps, node: null })
    expect(semNode.indisponivel()).toMatch(/Node\.js/)
    expect('motivo' in semNode.preparar()).toBe(true)
  })

  it('limpeza: cópias e --mcp-config sem uso há 7 dias saem; a deste build fica', () => {
    const m = montar()
    const { mcp } = preparado(m.pasta.preparar())
    const velha = join(m.base, 'aaaaaaaaaaaa')
    mkdirSync(velha)
    const mcpVelho = join(m.dados, 'mcp-12345678.json')
    writeFileSync(mcpVelho, '{}')
    const antigo = new Date(Date.now() - 8 * 24 * 3600 * 1000)
    for (const p of [velha, mcpVelho, m.copia]) utimesSync(p, antigo, antigo)
    expect(limparPastasVelhas({ base: m.base, dados: m.dados, manter: [hash12(m.doBuild.computer)], log: () => undefined })).toBe(2)
    expect(existsSync(velha)).toBe(false)
    expect(existsSync(mcpVelho)).toBe(false)
    expect(existsSync(m.copia)).toBe(true)
    expect(existsSync(mcp)).toBe(true)
  })

  it('montarMcpConfig é pura: o mesmo conteúdo dá o mesmo nome', () => {
    const a = montarMcpConfig({ node: 'C:\\node.exe', pasta: 'C:\\b\\computer\\abc', dados: 'C:\\d\\computer', appExe: 'C:\\h.exe' })
    expect(montarMcpConfig({ node: 'C:\\node.exe', pasta: 'C:\\b\\computer\\abc', dados: 'C:\\d\\computer', appExe: 'C:\\h.exe' })).toEqual(a)
  })
})
