// Integração do serviço de terminais (manifesto itens 22 e 31): o serviço de verdade (`out/servico/servico.cjs`,
// rodado pelo Node do sistema, solto como o app o solta) numa pasta de dados temporária, com `cmd.exe` no PTY. Não abre
// o Claude Code e não gasta cota. Nunca toca a pasta de dados real: toda pasta sai de `mkdtempSync(tmpdir())` e o teste
// recusa rodar fora dela (AT-S09). `afterAll` mata por PID os serviços que ele mesmo subiu e apaga as pastas.
// Onda 2: `gancho.cjs`, `statusline.cjs` e o `canal.mjs` da skill, reais, falando com o canal do serviço com o cliente
// fora; o ambiente deles é só o que o serviço deu ao terminal (nunca o canal do app que roda este teste).
// Rodar: npm run build && npm run aceite -- servico
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { arquivosDoServico, nomeDoPipe } from '../../src/servico/endereco'
import { type AmbienteDoCanal, type EventoDoCanalParaOApp, MOTIVO_APP_REINICIOU, PROTOCOLO, type Retrato } from '../../src/servico/protocolo'
import { criarEspelho } from '../../src/main/terminais/espelho'
import * as pty from 'node-pty'
import { type Gerente, type Spawn, criarGerente } from '../../src/main/terminais/gerente'
import { type Conexao, type ProcessoDoServico, criarClienteDoServico } from '../../src/main/terminais/servico/cliente'
import { lerVivo, situacaoDoServico } from '../../src/main/terminais/servico/lancador'

const APP = resolve(__dirname, '..', '..')
const SERVICO = join(APP, 'out', 'servico', 'servico.cjs')
const CLI = join(APP, 'scripts', 'servico.mjs')
const GANCHO = join(APP, 'scripts', 'gancho.cjs')
const STATUSLINE = join(APP, 'scripts', 'statusline.cjs')
const CANAL_MJS = resolve(APP, '..', 'plugin', 'skill', 'orq', 'scripts', 'canal.mjs')
const CMD = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe'
/**
 * O terminal do Houdini real em que este teste pode rodar (o orquestrador o roda) tem o canal, a ficha e as marcas do
 * Claude Code no ambiente. Nenhum filho deste teste (serviço, cmd.exe, scripts, canal.mjs) as herda: saem do ambiente do
 * processo do teste na carga, e o `rodar` só aceita o canal do serviço do teste (revisão final, A6). Os valores reais
 * ficam guardados só para conferir que nada os usou.
 */
const DO_TERMINAL_REAL = /^(ORQ_APP_.*|CLAUDECODE)$/i
const doTerminalReal: Record<string, string> = {}
for (const [chave, valor] of Object.entries(process.env)) {
  if (!DO_TERMINAL_REAL.test(chave)) continue
  if (valor) doTerminalReal[chave] = valor
  delete process.env[chave]
}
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
  const processos = new Map<string, ProcessoDoServico>()
  const canal: EventoDoCanalParaOApp[] = []
  const cliente = criarClienteDoServico({ conexao: async () => conexao })
  cliente.ouvirCanal({ evento: (e) => void canal.push(e), entregando: () => undefined, entregue: () => undefined })
  const gerente = criarGerente({ spawn: cliente.spawn, aoProduzir: (id, d) => saidas.set(id, (saidas.get(id) ?? '') + d), aoEncerrar: (id, c) => saiu.set(id, c) })
  const abrir = (id: string, argumentos: string[] = ['/d'], pasta = tmpdir()) =>
    gerente.abrir({
      id,
      comando: CMD,
      argumentos,
      pasta,
      cols: 120,
      rows: 30,
      variaveis: {},
      spawn: (a, b, o) => {
        const p = cliente.spawn(a, b, o)
        processos.set(id, p)
        return p
      }
    })
  const saida = (id: string) => saidas.get(id) ?? ''
  return { conexao, cliente, gerente, saidas, saiu, processos, canal, abrir, saida, fechar: () => cliente.fechar() }
}

/** O canal é o de um serviço de terminais (`houdini-canal-<chave>-<aleatório>`), nunca o do app real (`orquestrador-app-`). */
const CANAL_DE_SERVICO = /^\\\\\.\\pipe\\houdini-canal-[0-9a-f]{12}-[0-9a-f]{12}$/

/** O ambiente de um filho do teste: o deste processo (já sem o do terminal real) e só o canal dado pelo serviço. */
function ambienteDoFilho(ambiente: AmbienteDoCanal): NodeJS.ProcessEnv {
  if (!ambiente || !CANAL_DE_SERVICO.test(ambiente.ORQ_APP_CANAL ?? '') || !ambiente.ORQ_APP_TERMINAL || !ambiente.ORQ_APP_FICHA) {
    throw new Error(`o teste só roda scripts com o canal do serviço do teste; veio ${JSON.stringify(ambiente)}`)
  }
  const env: NodeJS.ProcessEnv = {}
  for (const [chave, valor] of Object.entries(process.env)) if (!DO_TERMINAL_REAL.test(chave)) env[chave] = valor
  return { ...env, ORQ_APP_CANAL: ambiente.ORQ_APP_CANAL, ORQ_APP_TERMINAL: ambiente.ORQ_APP_TERMINAL, ORQ_APP_FICHA: ambiente.ORQ_APP_FICHA }
}

/**
 * Roda um script de verdade com o ambiente do canal de um terminal (o do serviço) e espera ele sair. Resolve quando a
 * saída fecha (`close`), não no `exit`: a última linha do stdout pode chegar depois do fim do processo (revisão final, A6).
 */
function rodar(argumentos: string[], ambiente: AmbienteDoCanal, entrada?: string): Promise<{ codigo: number | null; saida: string }> {
  return new Promise((resolver, rejeitar) => {
    const filho = spawn(process.execPath, argumentos, { env: ambienteDoFilho(ambiente), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let saida = ''
    let codigo: number | null = null
    filho.stdout.setEncoding('utf8')
    filho.stdout.on('data', (d: string) => (saida += d))
    filho.stderr.setEncoding('utf8')
    filho.stderr.on('data', (d: string) => (saida += d))
    filho.on('error', rejeitar)
    filho.on('exit', (c) => (codigo = c))
    filho.on('close', (c) => resolver({ codigo: codigo ?? c, saida }))
    filho.stdin.end(entrada ?? '')
  })
}

/** O `pedir` do canal.mjs da skill, de verdade, num processo à parte. A resposta (ou o erro) volta em JSON. */
function pedirPeloCanalMjs(ambiente: AmbienteDoCanal, comando: string, dados: Record<string, unknown>, limiteMs = 60_000) {
  const codigo = `import(${JSON.stringify(pathToFileURL(CANAL_MJS).href)}).then((m) => m.pedir(${JSON.stringify(comando)}, ${JSON.stringify(dados)}, ${limiteMs})).then((r) => console.log(JSON.stringify({ ok: true, resultado: r })), (e) => console.log(JSON.stringify({ ok: false, motivo: e.message })))`
  const inicio = Date.now()
  return rodar(['--input-type=module', '-e', codigo], ambiente).then((r) => ({ ...(JSON.parse(r.saida.trim().split(/\r?\n/).at(-1) ?? '{}') as { ok: boolean; resultado?: unknown; motivo?: string }), ms: Date.now() - inicio }))
}

/** Abre um cmd.exe no serviço com o canal dele e devolve o ambiente que o serviço deu ao terminal. */
async function terminalComCanal(a: ReturnType<typeof app>, id: string, argumentos?: string[]): Promise<AmbienteDoCanal> {
  a.abrir(id, argumentos)
  await ate('o pid', () => a.gerente.pid(id))
  expect(a.processos.get(id)?.canal, 'o serviço abriu o terminal com o canal dele').toBeTruthy()
  const ambiente = await a.cliente.ambiente(id)
  // Sem o ambiente do serviço, o rodar recusa: o canal.mjs nunca cai no canal do app real (revisão final, A6).
  expect(ambiente, 'o serviço deu o ambiente do canal ao terminal').toBeTruthy()
  expect(ambiente?.ORQ_APP_CANAL).toMatch(CANAL_DE_SERVICO)
  return ambiente as AmbienteDoCanal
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

describe('canal do serviço com os scripts reais, com o cliente fora (onda 2)', () => {
  it('pré-requisitos: os scripts dos agentes e o canal.mjs da skill existem', () => {
    for (const a of [GANCHO, STATUSLINE, CANAL_MJS]) expect(existsSync(a), a).toBe(true)
  })

  it('gancho.cjs e statusline.cjs com o app fora: a fila chega em ordem, só a última statusline, também de um terminal que já saiu (AT-S19, M16, SC7)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    expect(a.conexao.ola.capacidades).toEqual(['terminais', 'canal', 'digitar-linha'])
    const vivo = await terminalComCanal(a, 'T-00000001')
    // Este sai sozinho logo depois: os ganchos dele ficam guardados mesmo assim.
    const breve = await terminalComCanal(a, 'T-00000002', ['/d', '/c', 'ping -n 3 127.0.0.1 >nul & exit 0'])
    expect(vivo.ORQ_APP_CANAL).toMatch(/^\\\\\.\\pipe\\houdini-canal-[0-9a-f]{12}-[0-9a-f]{12}$/)
    // Nada do terminal real chegou aqui: o processo do teste não tem o canal dele, e o do serviço é outro.
    expect(Object.keys(process.env).filter((k) => DO_TERMINAL_REAL.test(k))).toEqual([])
    if (doTerminalReal.ORQ_APP_FICHA) expect(vivo.ORQ_APP_FICHA).not.toBe(doTerminalReal.ORQ_APP_FICHA)
    if (doTerminalReal.ORQ_APP_CANAL) expect(vivo.ORQ_APP_CANAL).not.toBe(doTerminalReal.ORQ_APP_CANAL)
    // Um filho do teste vê só o canal do serviço, sem CLAUDECODE nem o canal do terminal real.
    const visto = await rodar(['-e', 'console.log(JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(ORQ_APP_|CLAUDECODE$)/i.test(k)))))'], vivo)
    expect(JSON.parse(visto.saida.trim())).toEqual({ ORQ_APP_CANAL: vivo.ORQ_APP_CANAL, ORQ_APP_TERMINAL: vivo.ORQ_APP_TERMINAL, ORQ_APP_FICHA: vivo.ORQ_APP_FICHA })
    expect(() => ambienteDoFilho({ ORQ_APP_CANAL: String.raw`\\.\pipe\orquestrador-app-abc`, ORQ_APP_TERMINAL: 'T-1', ORQ_APP_FICHA: 'x' })).toThrow(/só roda scripts com o canal do serviço/)
    a.fechar()

    const evento = (nome: string, extra: Record<string, unknown> = {}) => JSON.stringify({ hook_event_name: nome, session_id: 's1', ...extra })
    for (const [amb, e] of [
      [vivo, evento('UserPromptSubmit')],
      [breve, evento('PreToolUse', { tool_name: 'Bash' })],
      [vivo, evento('PreToolUse', { tool_name: 'Read' })],
      [vivo, evento('Stop', { last_assistant_message: 'pronto' })],
      [breve, evento('SessionEnd')]
    ] as const) {
      expect((await rodar([GANCHO], amb, e)).codigo).toBe(0)
      await pausa(150)
    }
    for (const n of [1, 2]) {
      const statusline = JSON.stringify({ session_id: 's1', version: '2.1', model: { id: 'claude-x' }, rate_limits: { volta: n }, cwd: 'C:/segredo' })
      expect((await rodar([STATUSLINE], vivo, statusline)).codigo).toBe(0)
      await pausa(150)
    }
    await ate('o terminal breve sair', async () => {
      const b = app(await conectarApp(dados))
      const t = (await b.cliente.listar()).find((x) => x.id === 'T-00000002')
      b.fechar()
      return t && !t.vivo
    })

    const b = app(await conectarApp(dados))
    const entrega = await b.cliente.entregarCanal(b.conexao)
    const recebidos = b.canal.filter((e) => e.t === 'canal')
    const resumo = recebidos.map((e) => (e.t === 'canal' ? `${e.terminal}:${e.tipo}:${(e.corpo.evento as { hook_event_name?: string } | undefined)?.hook_event_name ?? ''}` : ''))
    expect(resumo).toEqual([
      'T-00000001:gancho:UserPromptSubmit',
      'T-00000002:gancho:PreToolUse',
      'T-00000001:gancho:PreToolUse',
      'T-00000001:gancho:Stop',
      'T-00000002:gancho:SessionEnd',
      'T-00000001:statusline:'
    ])
    const seqs = recebidos.map((e) => (e.t === 'canal' ? e.seq : 0))
    expect([...seqs].sort((x, y) => x - y)).toEqual(seqs)
    const statusline = recebidos.at(-1)
    expect(statusline?.t === 'canal' && statusline.corpo.dados).toEqual({ session_id: 's1', version: '2.1', model: 'claude-x', rate_limits: { volta: 2 } })
    expect(JSON.stringify(recebidos)).not.toContain(vivo.ORQ_APP_FICHA)
    expect(entrega).toEqual({ perdidos: {}, ate: Math.max(...seqs) })
    // Confirmado, sai da fila: outro app não recebe de novo.
    b.cliente.canalRecebido(entrega?.ate ?? 0)
    await pausa(200)
    b.fechar()
    const c = app(await conectarApp(dados))
    await c.cliente.entregarCanal(c.conexao)
    expect(c.canal).toEqual([])
    await c.cliente.encerrarTodos()
    c.fechar()
  }, 90_000)

  it('canal.mjs com o app fora: o comando espera e é respondido quando o app volta, com a hora da chegada (AT-S20, M17)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    const amb = await terminalComCanal(a, 'T-00000001')
    a.fechar()
    const pedido = pedirPeloCanalMjs(amb, 'listar', { task: 'importar' })
    await pausa(3_000)
    const b = app(await conectarApp(dados))
    await b.cliente.entregarCanal(b.conexao)
    const comando = await ate('o comando chegar ao app que voltou', () => b.canal.find((e) => e.t === 'comando'))
    expect(comando).toMatchObject({ t: 'comando', terminal: 'T-00000001', corpo: { tipo: 'worker', comando: 'listar', task: 'importar', terminal: 'T-00000001' } })
    expect(Date.now() - (comando as { recebidoEm: number }).recebidoEm).toBeGreaterThanOrEqual(2_500)
    expect(JSON.stringify(comando)).not.toContain(amb.ORQ_APP_FICHA)
    b.cliente.comandoResposta((comando as { seq: number }).seq, { ok: true, resultado: [{ id: 'T-0000beef', estado: 'done' }] })
    const r = await pedido
    expect(r).toMatchObject({ ok: true, resultado: [{ id: 'T-0000beef', estado: 'done' }] })
    expect(r.ms).toBeGreaterThanOrEqual(3_000)
    await b.cliente.encerrarTodos()
    b.fechar()
  }, 60_000)

  it('canal.mjs sem o app voltar: a resposta diz que o Houdini não voltou e que o comando não foi executado (AT-S21, M19; relógio encurtado)', async () => {
    const dados = novaPasta()
    await subirServico(dados, ['--espera-comum-ms', '2000'])
    const a = app(await conectarApp(dados))
    const amb = await terminalComCanal(a, 'T-00000001')
    a.fechar()
    const r = await pedirPeloCanalMjs(amb, 'listar', { task: 'importar' })
    expect(r).toMatchObject({ ok: false, motivo: 'o Houdini não voltou em 2 s; o comando não foi executado' })
    expect(r.ms).toBeGreaterThanOrEqual(1_800)
    expect(r.ms).toBeLessThan(10_000)
    // Um app que vier depois não recebe o comando que já foi respondido.
    const b = app(await conectarApp(dados))
    await b.cliente.entregarCanal(b.conexao)
    expect(b.canal.filter((e) => e.t === 'comando')).toEqual([])
    await b.cliente.encerrarTodos()
    b.fechar()
  }, 60_000)

  it('canal.mjs com esperar: o app A recebe e some; o app B recebe o mesmo seq com a hora original e responde (AT-S17, SC8)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    const amb = await terminalComCanal(a, 'T-00000001')
    await a.cliente.entregarCanal(a.conexao)
    const pedido = pedirPeloCanalMjs(amb, 'esperar', { id: 'T-0000beef', limite: 30 }, 60_000)
    const noA = await ate('o esperar chegar ao app A', () => a.canal.find((e) => e.t === 'comando'))
    a.fechar()
    await pausa(1_000)
    const b = app(await conectarApp(dados))
    await b.cliente.entregarCanal(b.conexao)
    const noB = await ate('o esperar chegar ao app B', () => b.canal.find((e) => e.t === 'comando'))
    expect(noB).toEqual(noA)
    b.cliente.comandoResposta((noB as { seq: number }).seq, { ok: true, resultado: { id: 'T-0000beef', estado: 'done', esgotou: false } })
    expect(await pedido).toMatchObject({ ok: true, resultado: { estado: 'done', esgotou: false } })
    await b.cliente.encerrarTodos()
    b.fechar()
  }, 60_000)

  it('comando com efeito que o app recebeu e não respondeu: "o app reiniciou"; o app seguinte não o recebe (AT-S22, M18, SC9)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    const amb = await terminalComCanal(a, 'T-00000001')
    await a.cliente.entregarCanal(a.conexao)
    const pedido = pedirPeloCanalMjs(amb, 'abrir', { task: 'importar', papel: 'Eco', brief: 'b.md' })
    await ate('o abrir chegar ao app A', () => a.canal.find((e) => e.t === 'comando'))
    a.fechar()
    expect(await pedido).toMatchObject({ ok: false, motivo: MOTIVO_APP_REINICIOU })
    const b = app(await conectarApp(dados))
    await b.cliente.entregarCanal(b.conexao)
    await pausa(300)
    expect(b.canal.filter((e) => e.t === 'comando')).toEqual([])
    await b.cliente.encerrarTodos()
    b.fechar()
  }, 60_000)

  it('ficha de outro terminal ou errada: "ficha desconhecida", e nada chega ao app (AT-S23, M20)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    const um = await terminalComCanal(a, 'T-00000001')
    const outro = await terminalComCanal(a, 'T-00000002')
    a.fechar()
    expect(await pedirPeloCanalMjs({ ...um, ORQ_APP_FICHA: outro.ORQ_APP_FICHA }, 'listar', { task: 'x' })).toMatchObject({ ok: false, motivo: 'ficha desconhecida' })
    expect(await pedirPeloCanalMjs({ ...um, ORQ_APP_FICHA: 'f'.repeat(48) }, 'listar', { task: 'x' })).toMatchObject({ ok: false, motivo: 'ficha desconhecida' })
    expect((await rodar([GANCHO], { ...um, ORQ_APP_FICHA: 'errada' }, JSON.stringify({ hook_event_name: 'Stop' }))).codigo).toBe(0)
    await pausa(200)
    const b = app(await conectarApp(dados))
    expect(await b.cliente.entregarCanal(b.conexao)).toEqual({ perdidos: {}, ate: 0 })
    expect(b.canal).toEqual([])
    await b.cliente.encerrarTodos()
    b.fechar()
  }, 60_000)

  it('aviso digitado pelo serviço: com o cliente fechado logo depois do pedido, o texto e o Enter saem inteiros (AT-S24, M21)', async () => {
    const dados = novaPasta()
    await subirServico(dados)
    const a = app(await conectarApp(dados))
    await terminalComCanal(a, 'T-00000001')
    await ate('o prompt do cmd', () => prompt(a.saida('T-00000001')))
    const linha = a.processos.get('T-00000001')?.digitarLinha?.('echo aviso-inteiro-%USERDOMAIN:~0,0%ok')
    expect(linha).toBeInstanceOf(Promise)
    void linha?.catch(() => undefined)
    // O app morre logo depois de pedir: entre o texto e o Enter há 300 ms, e é o serviço quem os escreve.
    await pausa(50)
    a.fechar()
    await pausa(1_500)
    const b = app(await conectarApp(dados))
    b.gerente.reanexar(await b.cliente.reanexar('T-00000001'))
    // O eco do comando e a linha que ele escreveu: o Enter chegou.
    const linhas = (await b.gerente.espelho('T-00000001')?.linhas()) ?? []
    expect(linhas.some((l) => l.trim() === 'aviso-inteiro-ok')).toBe(true)
    await b.cliente.encerrarTodos()
    b.fechar()
  }, 60_000)
})
