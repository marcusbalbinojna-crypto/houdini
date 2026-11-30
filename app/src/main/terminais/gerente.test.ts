import { describe, expect, it } from 'vitest'
import { criarEspelho } from './espelho'
import { type ProcessoDeTerminal, ambienteLimpo, argumentosDoAgenteExterno, comandoDeAbertura, criarGerente } from './gerente'

/** node-pty falso: guarda o que foi aberto e deixa o teste produzir saída e encerrar. */
function ptyFalso() {
  const abertos: { arquivo: string; argumentos: string[]; opcoes: { cwd: string; env: Record<string, string>; cols: number; rows: number } }[] = []
  const controles: { produzir(d: string): void; sair(c: number): void; escritas: string[]; tamanhos: [number, number][]; mortos: number }[] = []
  const spawn = (arquivo: string, argumentos: string[], opcoes: { cwd: string; env: Record<string, string>; cols: number; rows: number; name: string }): ProcessoDeTerminal => {
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const controle = { produzir: (d: string) => aoDado(d), sair: (c: number) => aoSair({ exitCode: c }), escritas: [] as string[], tamanhos: [] as [number, number][], mortos: 0 }
    abertos.push({ arquivo, argumentos, opcoes })
    controles.push(controle)
    return {
      onData: (o) => (aoDado = o),
      onExit: (o) => (aoSair = o),
      write: (d) => controle.escritas.push(d),
      resize: (c, r) => controle.tamanhos.push([c, r]),
      kill: () => {
        controle.mortos += 1
      }
    }
  }
  return { spawn, abertos, controles }
}

const pedido = (id = 'T-00000001') => ({ id, comando: 'C:/claude.exe', argumentos: ['--session-id', 'x'], pasta: 'C:/p', cols: 100, rows: 30, variaveis: { ORQ_APP_TERMINAL: id } })

describe('ambiente do agente (Decisão 22, AT-T17)', () => {
  it('tira marcas do Claude Code, do Orca e do Electron, e põe as do canal', () => {
    const env = ambienteLimpo(
      { PATH: 'p', CLAUDECODE: '1', CLAUDE_CODE_CHILD_SESSION: '1', CLAUDE_PID: '9', CLAUDE_EFFORT: 'high', ORCA_TERMINAL: 't', ELECTRON_RUN_AS_NODE: '1', USERPROFILE: 'u' },
      { ORQ_APP_FICHA: 'f' }
    )
    expect(env).toEqual({ PATH: 'p', USERPROFILE: 'u', ORQ_APP_FICHA: 'f' })
  })

  it('não deixa passar o modelo dos subagentes nem o effort do ambiente do app: o modo de gasto vale (AT-G16, M14)', () => {
    const env = ambienteLimpo({ CLAUDE_CODE_SUBAGENT_MODEL: 'x', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: 'x', CLAUDE_CODE_EFFORT_LEVEL: 'max', PATH: 'p' }, {})
    expect(env).toEqual({ PATH: 'p' })
  })

  it('.cmd passa pelo cmd.exe com argumentos em lista; .exe vai direto', () => {
    expect(comandoDeAbertura('C:/x/codex.cmd', ['a b']).argumentos).toEqual(['/d', '/s', '/c', 'C:/x/codex.cmd', 'a b'])
    expect(comandoDeAbertura('C:/x/claude.exe', ['a'])).toEqual({ arquivo: 'C:/x/claude.exe', argumentos: ['a'] })
  })
})

describe('linha do Codex e do agy', () => {
  it('Codex: -m e -c model_reasoning_effort, e o pedido por último', () => {
    expect(argumentosDoAgenteExterno('codex', 'faça', { modelo: 'gpt-6.2-sol', effort: 'high' })).toEqual(['-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort=high', 'faça'])
    expect(argumentosDoAgenteExterno('codex', 'faça', { modelo: null, effort: null })).toEqual(['faça'])
  })

  it('agy: --model, --effort e -i com o pedido (interativo, não -p)', () => {
    expect(argumentosDoAgenteExterno('agy', 'faça', { modelo: 'gemini-pro-orchestrator', effort: 'low' })).toEqual(['--model', 'gemini-pro-orchestrator', '--effort', 'low', '-i', 'faça'])
    expect(argumentosDoAgenteExterno('agy', 'faça', { modelo: 'gemini-4-neon-high', effort: null })).toEqual(['--model', 'gemini-4-neon-high', '-i', 'faça'])
    // O log de onde o app lê o id da conversa, antes do -i (que leva o pedido).
    expect(argumentosDoAgenteExterno('agy', 'faça', { modelo: null, effort: null }, 'C:/dados/agy/T-1.log')).toEqual(['--log-file', 'C:/dados/agy/T-1.log', '-i', 'faça'])
    // O Codex não tem log: ignorado.
    expect(argumentosDoAgenteExterno('codex', 'faça', { modelo: null, effort: null }, 'C:/x.log')).toEqual(['faça'])
  })

  it('OpenCode: --standalone e --session com o id do app; pedido e modelo fora da linha, nunca --auto', () => {
    const sessao = 'ses_01a22daf848bAbCdEfGhIjKlMn'
    const args = argumentosDoAgenteExterno('opencode', 'faça', { modelo: 'opencode-go/glm-5.3', effort: null }, null, sessao)
    expect(args).toEqual(['--standalone', '--session', sessao])
    expect(args.join(' ')).not.toMatch(/faça|glm|--auto|--prompt/)
    // O log do agy não entra; sem o id da sessão, não abre.
    expect(argumentosDoAgenteExterno('opencode', 'faça', { modelo: 'opencode-go/glm-5.3', effort: null }, 'C:/x.log', sessao)).toEqual(['--standalone', '--session', sessao])
    expect(() => argumentosDoAgenteExterno('opencode', 'faça', { modelo: 'opencode-go/glm-5.3', effort: null })).toThrow('id de sessão')
  })
})

describe('gerente de terminais', () => {
  it('abre com o ambiente limpo e TERM de xterm (sem ele o Claude Code troca o ❯ do campo por >), repassa a saída e alimenta o espelho', async () => {
    const pty = ptyFalso()
    const saidas: string[] = []
    const g = criarGerente({ spawn: pty.spawn, aoProduzir: (_, d) => saidas.push(d), aoEncerrar: () => undefined, ambiente: { PATH: 'p', CLAUDECODE: '1' } })
    g.abrir(pedido())
    expect(pty.abertos[0].opcoes.env).toEqual({ PATH: 'p', TERM: 'xterm-256color', ORQ_APP_TERMINAL: 'T-00000001' })
    expect(pty.abertos[0].opcoes.cwd).toBe('C:/p')
    pty.controles[0].produzir('\x1b[32molá\x1b[0m')
    expect(saidas).toEqual(['\x1b[32molá\x1b[0m'])
    expect(await g.espelho('T-00000001')!.retrato()).toContain('olá')
  })

  it('escreve e redimensiona só terminal vivo, com limites de tamanho', () => {
    const pty = ptyFalso()
    const g = criarGerente({ spawn: pty.spawn, aoProduzir: () => undefined, aoEncerrar: () => undefined })
    expect(() => g.escrever('T-nada', 'x')).toThrow()
    g.abrir(pedido())
    g.escrever('T-00000001', 'oi\r')
    g.redimensionar('T-00000001', 10, 1)
    g.redimensionar('T-00000001', 10, 1)
    expect(pty.controles[0].escritas).toEqual(['oi\r'])
    expect(pty.controles[0].tamanhos).toEqual([[20, 5]])
  })

  it('não abre o mesmo id duas vezes; ao sair, avisa uma vez e guarda o espelho', () => {
    const pty = ptyFalso()
    const encerrados: [string, number][] = []
    const g = criarGerente({ spawn: pty.spawn, aoProduzir: () => undefined, aoEncerrar: (id, c) => encerrados.push([id, c]) })
    g.abrir(pedido())
    expect(() => g.abrir(pedido())).toThrow()
    pty.controles[0].sair(1)
    expect(encerrados).toEqual([['T-00000001', 1]])
    expect(g.vivo('T-00000001')).toBe(false)
    expect(g.espelho('T-00000001')).not.toBeNull()
    g.abrir(pedido())
    expect(g.vivo('T-00000001')).toBe(true)
    pty.controles[0].sair(0)
    expect(encerrados).toHaveLength(1)
  })

  it('o id do terminal vai nas opções do Spawn; cada pedido pode trazer o Spawn do modo em vigor', () => {
    const local = ptyFalso()
    const servico = ptyFalso()
    const g = criarGerente({ spawn: local.spawn, aoProduzir: () => undefined, aoEncerrar: () => undefined })
    g.abrir(pedido('T-00000001'))
    g.abrir({ ...pedido('T-00000002'), spawn: servico.spawn as never })
    expect(local.abertos.map((a) => (a.opcoes as { id?: string }).id)).toEqual(['T-00000001'])
    expect(servico.abertos.map((a) => (a.opcoes as { id?: string }).id)).toEqual(['T-00000002'])
  })

  it('reanexar: sem spawn, espelho a partir do retrato, mesmo mapa de vivos, escreve e encerra como os outros', async () => {
    const pty = ptyFalso()
    const encerrados: [string, number][] = []
    const saidas: string[] = []
    const g = criarGerente({ spawn: pty.spawn, aoProduzir: (_, d) => saidas.push(d), aoEncerrar: (id, c) => encerrados.push([id, c]) })
    const servico = criarEspelho(50, 8)
    servico.escrever('tela de antes\r\n❯ ')
    const r = await servico.retratoComPosicao()
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const escritas: string[] = []
    const processo: ProcessoDeTerminal = { remoto: true, pid: 321, onData: (o) => (aoDado = o), onExit: (o) => (aoSair = o), write: (d) => escritas.push(d), resize: () => undefined, kill: () => undefined, onResize: () => undefined }
    g.reanexar({ id: 'T-00000009', processo, cols: r.cols, rows: r.rows, retrato: r })
    expect(pty.abertos).toEqual([])
    expect(g.vivo('T-00000009')).toBe(true)
    expect(g.remoto('T-00000009')).toBe(true)
    expect(g.pid('T-00000009')).toBe(321)
    expect(g.espelho('T-00000009')?.recebidos()).toBe(r.ate)
    expect(await g.espelho('T-00000009')?.linhas()).toEqual(await servico.linhas())
    expect(() => g.reanexar({ id: 'T-00000009', processo, cols: 50, rows: 8, retrato: r })).toThrow()
    aoDado('mais')
    expect(saidas).toEqual(['mais'])
    g.escrever('T-00000009', 'oi')
    expect(escritas).toEqual(['oi'])
    aoSair({ exitCode: 0 })
    expect(encerrados).toEqual([['T-00000009', 0]])
    servico.descartar()
  })

  it('processo remoto: o espelho muda de tamanho quando o serviço avisa, não na hora do pedido; retrato novo troca a tela', async () => {
    const g = criarGerente({ spawn: ptyFalso().spawn, aoProduzir: () => undefined, aoEncerrar: () => undefined })
    let aoTamanho: (c: number, r: number) => void = () => undefined
    let aoRetrato: (r: { texto: string; ate: number; cols: number; rows: number }) => void = () => undefined
    const pedidos: [number, number][] = []
    const processo: ProcessoDeTerminal = {
      remoto: true,
      onData: () => undefined,
      onExit: () => undefined,
      write: () => undefined,
      resize: (c, r) => pedidos.push([c, r]),
      kill: () => undefined,
      onResize: (o) => (aoTamanho = o),
      onRetrato: (o) => (aoRetrato = o)
    }
    g.reanexar({ id: 'T-00000009', processo, cols: 40, rows: 6, retrato: { texto: '', ate: 0 } })
    g.redimensionar('T-00000009', 100, 30)
    expect(pedidos).toEqual([[100, 30]])
    expect(g.espelho('T-00000009')?.tamanho()).toEqual({ cols: 40, rows: 6 })
    aoTamanho(100, 30)
    expect(g.espelho('T-00000009')?.tamanho()).toEqual({ cols: 100, rows: 30 })
    aoRetrato({ texto: 'outra tela', ate: 500, cols: 70, rows: 9 })
    expect(g.espelho('T-00000009')?.recebidos()).toBe(500)
    expect((await g.espelho('T-00000009')?.linhas())?.[0]).toContain('outra tela')
  })

  it('encerrarLocais mata só os do modo app; os remotos seguem', () => {
    const pty = ptyFalso()
    const g = criarGerente({ spawn: pty.spawn, aoProduzir: () => undefined, aoEncerrar: () => undefined })
    g.abrir(pedido('T-00000001'))
    let mortos = 0
    g.reanexar({ id: 'T-00000002', processo: { remoto: true, onData: () => undefined, onExit: () => undefined, write: () => undefined, resize: () => undefined, kill: () => (mortos += 1) }, cols: 40, rows: 6, retrato: { texto: '', ate: 0 } })
    g.encerrarLocais()
    expect(pty.controles[0].mortos).toBe(1)
    expect(mortos).toBe(0)
  })

  it('encerrar e encerrarTodos matam os processos vivos', () => {
    const pty = ptyFalso()
    const g = criarGerente({ spawn: pty.spawn, aoProduzir: () => undefined, aoEncerrar: () => undefined })
    g.abrir(pedido('T-00000001'))
    g.abrir(pedido('T-00000002'))
    g.encerrarTodos()
    expect(pty.controles.map((c) => c.mortos)).toEqual([1, 1])
  })
})
