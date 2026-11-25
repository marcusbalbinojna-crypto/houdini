// Integração do serviço de terminais (onda 1, manifesto item 22): o serviço de verdade (`out/servico/servico.cjs`,
// rodado pelo Node do sistema, solto como o app o solta) numa pasta de dados temporária, com `cmd.exe` no PTY. Não abre
// o Claude Code e não gasta cota. Nunca toca a pasta de dados real: toda pasta sai de `mkdtempSync(tmpdir())` e o teste
// recusa rodar fora dela (AT-S09). `afterAll` mata por PID os serviços que ele mesmo subiu e apaga as pastas.
// Rodar: npm run build && npm run aceite -- servico
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { arquivosDoServico, nomeDoPipe } from '../../src/servico/endereco'
import { PROTOCOLO, type Retrato } from '../../src/servico/protocolo'
import { criarEspelho } from '../../src/main/terminais/espelho'
import * as pty from 'node-pty'
import { type Gerente, type Spawn, criarGerente } from '../../src/main/terminais/gerente'
import { type Conexao, criarClienteDoServico } from '../../src/main/terminais/servico/cliente'
import { lerVivo, situacaoDoServico } from '../../src/main/terminais/servico/lancador'

const APP = resolve(__dirname, '..', '..')
const SERVICO = join(APP, 'out', 'servico', 'servico.cjs')
const CLI = join(APP, 'scripts', 'servico.mjs')
const CMD = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe'
const servicos: number[] = []
const pastas: string[] = []
const medicoes: Record<string, number | string> = {}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** AT-S09: o teste só roda numa pasta de dados dentro de os.tmpdir(). */
export function exigirTemporaria(pasta: string): void {
  const temp = `${resolve(tmpdir()).toLowerCase()}${sep}`
  if (!resolve(pasta).toLowerCase().startsWith(temp)) throw new Error(`o teste do serviço recusa a pasta de dados ${pasta}: só dentro de ${tmpdir()}`)
}

function novaPasta(): string {
  const p = mkdtempSync(join(tmpdir(), 'houdini-aceite-servico-'))
  exigirTemporaria(p)
  pastas.push(p)
  return p
}

function pidVivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function ate<T>(descricao: string, condicao: () => T | null | undefined | false | Promise<T | null | undefined | false>, limiteMs = 15_000): Promise<T> {
  const inicio = Date.now()
  for (;;) {
    const v = await condicao()
    if (v) return v
    if (Date.now() - inicio > limiteMs) throw new Error(`não aconteceu em ${limiteMs / 1000} s: ${descricao}`)
    await pausa(25)
  }
}

/** Sobe o serviço como o lançador faz: solto, sem stdio, fora da árvore do teste. */
async function subirServico(dados: string, extra: string[] = []): Promise<number> {
  exigirTemporaria(dados)
  const filho = spawn(process.execPath, [SERVICO, '--dados', dados, '--geracao', 'aceite', ...extra], { detached: true, stdio: 'ignore', windowsHide: true, cwd: dirname(SERVICO) })
  filho.unref()
  const vivo = await ate('o serviço gravar o vivo.json', () => lerVivo(dados), 10_000)
  servicos.push(vivo.pid)
  return vivo.pid
}

async function conectarApp(dados: string): Promise<Conexao> {
  const p = await situacaoDoServico(dados)
  if (p.situacao !== 'ligado') throw new Error(`serviço não ligado: ${p.situacao}`)
  return p.conexao
}

/** Um "app": cliente do serviço e gerente com espelhos locais, como o processo principal monta. */
function app(conexao: Conexao) {
  const saidas = new Map<string, string>()
  const saiu = new Map<string, number>()
  const cliente = criarClienteDoServico({ conexao: async () => conexao })
  const gerente = criarGerente({ spawn: cliente.spawn, aoProduzir: (id, d) => saidas.set(id, (saidas.get(id) ?? '') + d), aoEncerrar: (id, c) => saiu.set(id, c) })
  const abrir = (id: string, argumentos: string[] = ['/d'], pasta = tmpdir()) => gerente.abrir({ id, comando: CMD, argumentos, pasta, cols: 120, rows: 30, variaveis: {} })
  const saida = (id: string) => saidas.get(id) ?? ''
  return { conexao, cliente, gerente, saidas, saiu, abrir, saida, fechar: () => cliente.fechar() }
}

const prompt = (texto: string) => />\s*$/.test(texto.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd())

const mediana = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)]

/**
 * O eco de uma tecla no primeiro terminal (mediana de 5), com tudo parado e com os outros 9 produzindo saída sem
 * parar. Mede o mesmo nos dois modos: o gerente com o processo remoto do serviço ou com o node-pty dentro do processo.
 */
async function ecoComCarga(gerente: Gerente, saida: (id: string) => string, ids: string[]): Promise<{ quieto: number; carregado: number }> {
  const eco = async (tecla: string): Promise<number> => {
    const antes = saida(ids[0]).length
    const t0 = performance.now()
    gerente.escrever(ids[0], tecla)
    await ate(`o eco de ${tecla}`, () => saida(ids[0]).slice(antes).includes(tecla), 10_000)
    return performance.now() - t0
  }
  const quieto: number[] = []
  for (const tecla of 'abcde') quieto.push(await eco(tecla))
  for (const id of ids.slice(1)) gerente.escrever(id, 'for /L %i in (1,1,300000) do @echo saida-continua-%i\r')
  await ate('os outros produzindo', () => ids.slice(1).every((id) => saida(id).includes('saida-continua-500')), 30_000)
  const carregado: number[] = []
  for (const tecla of 'fghij') carregado.push(await eco(tecla))
  return { quieto: mediana(quieto), carregado: mediana(carregado) }
}

afterAll(async () => {
  for (const pid of servicos) if (pidVivo(pid)) process.kill(pid)
  await pausa(500)
  for (const p of pastas) rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  console.log('[aceite servico] medições:', JSON.stringify(medicoes))
})

describe('serviço de terminais real, com cmd.exe (onda 1)', () => {
  it('pré-requisitos: o serviço foi construído e o teste recusa pasta de dados fora do temporário (AT-S09)', () => {
    expect(existsSync(SERVICO), 'rode "npm run build" antes').toBe(true)
    expect(() => exigirTemporaria(join(process.env.APPDATA ?? 'C:\\Users\\x\\AppData\\Roaming', 'orquestrador-app'))).toThrow(/recusa/)
    expect(() => exigirTemporaria(join(tmpdir(), 'houdini-x'))).not.toThrow()
  })

  it('endereço derivado da pasta; abrir, escrever e a saída voltam pelo pipe', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const vivo = lerVivo(dados)
    expect(vivo?.pipe).toBe(nomeDoPipe(dados, PROTOCOLO))
    expect(vivo?.token).toBe(arquivosDoServico(dados, PROTOCOLO).token)
    expect(readFileSync(arquivosDoServico(dados, PROTOCOLO).token, 'utf8')).toMatch(/^[0-9a-f]{64}$/)
    const a = app(await conectarApp(dados))
    a.abrir('T-00000001')
    await ate('o prompt do cmd', () => prompt(a.saida('T-00000001')))
    a.gerente.escrever('T-00000001', 'echo ola-do-servico\r')
    await ate('o eco do comando', () => a.saida('T-00000001').split('ola-do-servico').length > 2)
    expect(await a.gerente.espelho('T-00000001')?.linhas()).toEqual(expect.arrayContaining([expect.stringContaining('ola-do-servico')]))
    a.fechar()
  }, 60_000)

  it('o app some e volta: mesmo PID, a tela traz o que saiu com ele fora e a digitação funciona (AT-S01, AT-S02, M1 a M3)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    a.abrir('T-00000001')
    await ate('o prompt do cmd', () => prompt(a.saida('T-00000001')))
    const pid = await ate('o pid do processo', () => a.gerente.pid('T-00000001'))
    a.gerente.escrever('T-00000001', 'echo marca-antes & ping -n 3 127.0.0.1 >nul & echo marca-com-o-app-fora\r')
    // A marca aparece duas vezes: no comando digitado e na linha que o echo escreve.
    await ate('a primeira marca', () => a.saida('T-00000001').split('marca-antes').length > 2)
    // O app morre (a conexão cai sem nada ser encerrado); o processo segue trabalhando no serviço.
    a.fechar()
    expect((await a.gerente.espelho('T-00000001')?.linhas())?.some((l) => l.trim() === 'marca-com-o-app-fora')).toBe(false)
    await pausa(3_500)
    const b = app(await conectarApp(dados))
    expect(await b.cliente.listar()).toEqual([expect.objectContaining({ id: 'T-00000001', pid, vivo: true })])
    const r = await b.cliente.reanexar('T-00000001')
    b.gerente.reanexar(r)
    // A linha que o echo escreveu com o app fora está na tela que voltou.
    expect((await b.gerente.espelho('T-00000001')?.linhas())?.some((l) => l.trim() === 'marca-com-o-app-fora')).toBe(true)
    b.gerente.escrever('T-00000001', 'echo depois-de-voltar\r')
    await ate('o eco depois de reanexar', () => b.saida('T-00000001').split('depois-de-voltar').length > 2)
    expect(b.saiu.size).toBe(0)
    b.fechar()
  }, 60_000)

  it('reanexar no meio de saída contínua, com redimensionar no meio: os dois espelhos terminam com as mesmas linhas (P7, Decisão 92)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    a.abrir('T-00000001')
    await ate('o prompt do cmd', () => prompt(a.saida('T-00000001')))
    a.gerente.escrever('T-00000001', 'for /L %i in (1,1,30000) do @echo linha-%i\r')
    await ate('a saída começar', () => a.saida('T-00000001').includes('linha-300\r'))
    a.fechar()
    const b = app(await conectarApp(dados))
    const r = await b.cliente.reanexar('T-00000001')
    b.gerente.reanexar(r)
    // O reanexo caiu no meio da saída: o retrato não tem o fim, e o resto chega depois dele.
    expect(r.retrato.texto).not.toContain('linha-30000')
    b.gerente.redimensionar('T-00000001', 90, 24)
    await ate('o fim da saída', () => b.saida('T-00000001').includes('linha-30000\r') && prompt(b.saida('T-00000001')), 90_000)
    await pausa(500)
    const doServico = await b.conexao.pedir<Retrato>('retrato', { id: 'T-00000001' })
    const copia = criarEspelho(doServico.cols, doServico.rows, doServico)
    const local = b.gerente.espelho('T-00000001')
    expect([doServico.cols, doServico.rows]).toEqual([90, 24])
    expect(local?.recebidos()).toBe(doServico.ate)
    expect(await local?.linhas()).toEqual(await copia.linhas())
    expect(await local?.linhasSemApagado()).toEqual(await copia.linhasSemApagado())
    expect((await local?.retratoComPosicao())?.texto).toBe(doServico.texto)
    copia.descartar()
    b.fechar()
  }, 120_000)

  it('o processo sai com o app fora: o serviço guarda código e hora, o retrato ainda responde, e esquecer remove (AT-S07, M4)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    a.abrir('T-00000001', ['/d', '/c', 'echo ate-logo & ping -n 2 127.0.0.1 >nul & exit 3'])
    await ate('o pid', () => a.gerente.pid('T-00000001'))
    a.fechar()
    const b = app(await conectarApp(dados))
    const t = await ate('o processo sair', async () => (await b.cliente.listar()).find((x) => x.id === 'T-00000001' && !x.vivo), 15_000)
    expect(t).toMatchObject({ vivo: false, codigo: 3 })
    expect(t.saiuEm).toBeGreaterThan(0)
    const r = await b.conexao.pedir<Retrato>('retrato', { id: 'T-00000001' })
    expect(r).toMatchObject({ vivo: false, codigo: 3 })
    expect(r.texto).toContain('ate-logo')
    await b.cliente.esquecer('T-00000001')
    expect(await b.cliente.listar()).toEqual([])
    b.fechar()
  }, 60_000)

  it('duas pastas de dados, dois serviços: pipes diferentes e nenhum enxerga o terminal do outro (AT-S09, M7, SC6)', async () => {
    const [d1, d2] = [novaPasta(), novaPasta()]
    const [p1, p2] = [await subirServico(d1), await subirServico(d2)]
    expect(p1).not.toBe(p2)
    expect(nomeDoPipe(d1, PROTOCOLO)).not.toBe(nomeDoPipe(d2, PROTOCOLO))
    const a = app(await conectarApp(d1))
    const b = app(await conectarApp(d2))
    a.abrir('T-0000000a')
    b.abrir('T-0000000b')
    await ate('os dois pids', () => a.gerente.pid('T-0000000a') && b.gerente.pid('T-0000000b'))
    expect((await a.cliente.listar()).map((t) => t.id)).toEqual(['T-0000000a'])
    expect((await b.cliente.listar()).map((t) => t.id)).toEqual(['T-0000000b'])
    a.fechar()
    b.fechar()
  }, 60_000)

  it('encerrarTodos fecha os terminais; sem terminal e sem cliente o serviço sai sozinho e apaga o vivo.json e o token', async () => {
    const dados = novaPasta()
    const pid = await subirServico(dados, ['--ocioso-ms', '1000'])
    const a = app(await conectarApp(dados))
    a.abrir('T-00000001')
    await ate('o pid', () => a.gerente.pid('T-00000001'))
    expect(await a.cliente.encerrarTodos()).toBe(1)
    await ate('a saída do terminal chegar ao app', () => a.saiu.has('T-00000001'))
    a.fechar()
    await ate('o serviço sair sozinho', () => !pidVivo(pid), 10_000)
    expect(existsSync(arquivosDoServico(dados, PROTOCOLO).vivo)).toBe(false)
    expect(existsSync(arquivosDoServico(dados, PROTOCOLO).token)).toBe(false)
    expect(await situacaoDoServico(dados)).toEqual({ situacao: 'ausente' })
    expect(readFileSync(arquivosDoServico(dados, PROTOCOLO).diario, 'utf8')).toMatch(/"evento":"saiu","motivo":"ocioso"/)
  }, 60_000)

  it('npm run servico lista e encerra pelo núcleo, sem adivinhar a pasta de dados (AT-S11, M14)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    a.abrir('T-00000001')
    await ate('o pid', () => a.gerente.pid('T-00000001'))
    a.fechar()
    const cli = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', windowsHide: true })
    expect(cli('listar').status).toBe(2)
    const listar = cli('listar', '--dados', dados)
    expect(listar.status, listar.stderr).toBe(0)
    expect(listar.stdout).toMatch(/T-00000001 {2}pid \d+ {2}vivo/)
    const encerrar = cli('encerrar', '--dados', dados)
    expect(encerrar.stdout).toContain('1 terminal(is) encerrado(s)')
    expect(cli('listar', '--dados', dados).stdout).toContain('Nenhum terminal.')
    expect(cli('listar', '--dados', novaPasta()).stdout).toContain('Nenhum serviço de terminais vivo')
  }, 60_000)

  it('SC4 e SC5: reanexar 10 terminais e o eco de uma tecla com os outros 9 produzindo saída', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    const ids = Array.from({ length: 10 }, (_, i) => `T-0000010${i}`)
    for (const id of ids) a.abrir(id)
    await ate('os 10 prompts', () => ids.every((id) => prompt(a.saida(id))), 30_000)
    a.fechar()
    const inicio = Date.now()
    const b = app(await conectarApp(dados))
    expect((await b.cliente.listar()).filter((t) => t.vivo)).toHaveLength(10)
    for (const id of ids) b.gerente.reanexar(await b.cliente.reanexar(id))
    const reanexo = Date.now() - inicio
    medicoes.reanexar10Ms = reanexo
    expect(reanexo).toBeLessThan(5_000)

    const servico = await ecoComCarga(b.gerente, b.saida, ids)
    medicoes.saidaRecebidaMB = (ids.reduce((s, id) => s + b.saida(id).length, 0) / 1e6).toFixed(1)
    await b.cliente.encerrarTodos()
    b.fechar()

    // A mesma medida no modo "app" (node-pty dentro do processo, o caminho de hoje), para a meta do SC5.
    const saidasLocais = new Map<string, string>()
    const local = criarGerente({ spawn: pty.spawn as unknown as Spawn, aoProduzir: (id, d) => saidasLocais.set(id, (saidasLocais.get(id) ?? '') + d), aoEncerrar: () => undefined })
    const idsLocais = ids.map((id) => id.replace('T-0000010', 'T-0000020'))
    try {
      for (const id of idsLocais) local.abrir({ id, comando: CMD, argumentos: ['/d'], pasta: tmpdir(), cols: 120, rows: 30, variaveis: {} })
      await ate('os 10 prompts locais', () => idsLocais.every((id) => prompt(saidasLocais.get(id) ?? '')), 30_000)
      const doApp = await ecoComCarga(local, (id) => saidasLocais.get(id) ?? '', idsLocais)
      medicoes.ecoQuietoMs = Math.round(servico.quieto)
      medicoes.ecoCom9ProduzindoMs = Math.round(servico.carregado)
      medicoes.ecoQuietoNoAppMs = Math.round(doApp.quieto)
      medicoes.ecoCom9ProduzindoNoAppMs = Math.round(doApp.carregado)
      // SC5: com 10 terminais produzindo saída, o eco pelo serviço fica até 50 ms acima do eco no modo "app".
      expect(servico.carregado).toBeLessThanOrEqual(doApp.carregado + 50)
    } finally {
      local.encerrarTodos()
    }
  }, 240_000)
})
