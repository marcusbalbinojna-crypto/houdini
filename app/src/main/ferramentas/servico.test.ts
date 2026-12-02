import { describe, expect, it } from 'vitest'
import type { RetratoDasFerramentas, SituacaoDaFerramenta } from '@shared/ferramentas'
import type { ProcessoDeTerminal } from '../terminais/gerente'
import { type DadosDoTerminalDaFerramenta, criarFerramentas } from './servico'

/** node-pty falso: guarda o que abriu e deixa o teste produzir saída e encerrar. */
function ptyFalso() {
  const abertos: { arquivo: string; argumentos: string[]; cwd: string; env: Record<string, string> }[] = []
  const controles: { produzir(d: string): void; sair(c: number): void; escritas: string[]; mortos: number }[] = []
  const spawn = (arquivo: string, argumentos: string[], opcoes: { cwd: string; env: Record<string, string> }): ProcessoDeTerminal => {
    let aoDado: (d: string) => void = () => undefined
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    const controle = { produzir: (d: string) => aoDado(d), sair: (c: number) => aoSair({ exitCode: c }), escritas: [] as string[], mortos: 0 }
    abertos.push({ arquivo, argumentos, cwd: opcoes.cwd, env: opcoes.env })
    controles.push(controle)
    return {
      onData: (o) => (aoDado = o),
      onExit: (o) => (aoSair = o),
      write: (d) => controle.escritas.push(d),
      resize: () => undefined,
      kill: () => {
        controle.mortos += 1
      }
    }
  }
  return { spawn, abertos, controles }
}

const todas = (instaladas: Partial<Record<string, string>>): SituacaoDaFerramenta[] =>
  (['claude', 'codex', 'node', 'git'] as const).map((id) => ({ id, instalada: id in instaladas, versao: instaladas[id] ?? null, caminho: id in instaladas ? `C:/${id}.exe` : null }))

function montar(opcoes: { instaladas?: Partial<Record<string, string>>; nodeAoAbrir?: boolean; agentes?: Partial<Record<'claude' | 'codex', string>>; escritorio?: boolean } = {}) {
  const pty = ptyFalso()
  let instaladas = opcoes.instaladas ?? {}
  const emitidos: RetratoDasFerramentas[] = []
  const dados: DadosDoTerminalDaFerramenta[] = []
  const ordem: string[] = []
  const pendentes: (() => void)[] = []
  // Travada, a detecção lê o PC na hora e só responde quando o teste soltar: uma detecção em curso.
  let trava: Promise<void> | null = null
  const f = criarFerramentas({
    spawn: pty.spawn,
    detectar: async () => {
      ordem.push('detectar')
      const lido = todas(instaladas)
      if (trava) await trava
      return lido
    },
    atualizarPath: async () => {
      ordem.push('path')
      return true
    },
    localizarAgente: (a) => opcoes.agentes?.[a] ?? null,
    powershell: 'C:/ps.exe',
    pasta: 'C:/u',
    nodeAoAbrir: opcoes.nodeAoAbrir ?? true,
    escritorioLigado: () => opcoes.escritorio ?? true,
    emitir: (r) => emitidos.push(r),
    emitirDados: (d) => dados.push(d),
    log: () => undefined,
    agora: () => 1000,
    ambiente: { PATH: 'C:/x', CLAUDECODE: '1' },
    depois: (fn) => pendentes.push(fn)
  })
  return {
    f,
    pty,
    emitidos,
    dados,
    ordem,
    soltarPendentes: () => pendentes.splice(0).forEach((fn) => fn()),
    instalarNoPc: (novas: Partial<Record<string, string>>) => {
      instaladas = { ...instaladas, ...novas }
    },
    travarDeteccao: (): (() => void) => {
      let soltar: () => void = () => undefined
      trava = new Promise<void>((r) => (soltar = r))
      return () => {
        trava = null
        soltar()
      }
    }
  }
}

const esperar = () => new Promise((r) => setTimeout(r, 0))

describe('detecção pelo serviço', () => {
  it('relê o PATH antes de detectar e emite o retrato', async () => {
    const m = montar({ instaladas: { claude: '2.1.334' } })
    expect(m.f.retrato().ferramentas).toBeNull()
    const r = await m.f.detectar()
    expect(m.ordem).toEqual(['path', 'detectar'])
    expect(r.ferramentas?.find((x) => x.id === 'claude')?.versao).toBe('2.1.334')
    expect(r.detectadoEm).toBe(1000)
    expect(r.detectando).toBe(false)
    // Começou (detectando) e terminou.
    expect(m.emitidos.map((e) => e.detectando)).toEqual([true, false])
  })

  it('a detecção da abertura do app não relê o PATH', async () => {
    const m = montar()
    await m.f.detectar(false)
    expect(m.ordem).toEqual(['detectar'])
  })

  it('pedidos juntos esperam a mesma detecção', async () => {
    const m = montar()
    await Promise.all([m.f.detectar(), m.f.detectar()])
    expect(m.ordem).toEqual(['path', 'detectar'])
  })

  it('o Node que apareceu depois de abrir pede reinício do Houdini', async () => {
    const m = montar({ nodeAoAbrir: false, instaladas: { node: '24.15.0' } })
    expect((await m.f.detectar()).reiniciarParaONode).toBe(true)
    const n = montar({ nodeAoAbrir: true, instaladas: { node: '24.15.0' } })
    expect((await n.f.detectar()).reiniciarParaONode).toBe(false)
  })
})

describe('instalar num terminal do app', () => {
  it('abre o PowerShell com o instalador oficial, na pasta do usuário e com o ambiente limpo', async () => {
    const m = montar()
    await m.f.detectar()
    const r = m.f.instalar('node')
    expect(r.terminal).toEqual({ id: 'F-node-1', ferramenta: 'node', acao: 'instalar', vivo: true, codigo: null })
    expect(m.pty.abertos).toHaveLength(1)
    const aberto = m.pty.abertos[0]
    expect(aberto.arquivo).toBe('C:/ps.exe')
    expect(aberto.argumentos.at(-1)).toContain('winget install --id OpenJS.NodeJS.LTS -e')
    expect(aberto.cwd).toBe('C:/u')
    expect(aberto.env.CLAUDECODE).toBeUndefined()
    expect(aberto.env.PATH).toBe('C:/x')
  })

  it('ao terminar, relê o PATH e detecta de novo sozinho', async () => {
    const m = montar()
    await m.f.detectar()
    m.f.instalar('git')
    m.ordem.length = 0
    m.instalarNoPc({ git: '2.54.0' })
    m.pty.controles[0].sair(0)
    expect(m.f.retrato().terminal).toMatchObject({ vivo: false, codigo: 0 })
    await esperar()
    await esperar()
    expect(m.ordem).toEqual(['path', 'detectar'])
    const ultimo = m.emitidos.at(-1) as RetratoDasFerramentas
    expect(ultimo.ferramentas?.find((x) => x.id === 'git')).toMatchObject({ instalada: true, versao: '2.54.0' })
    expect(ultimo.terminal).toMatchObject({ ferramenta: 'git', vivo: false, codigo: 0 })
  })

  it('o terminal que sai durante uma detecção em curso pede outra depois dela, sem reaproveitar a que já corria', async () => {
    const m = montar()
    await m.f.detectar()
    m.f.instalar('git')
    m.ordem.length = 0
    // "Conferir de novo" com o instalador ainda rodando: lê o PC antes de o Git aparecer.
    const soltar = m.travarDeteccao()
    const conferir = m.f.detectar()
    await esperar()
    expect(m.ordem).toEqual(['path', 'detectar'])
    m.instalarNoPc({ git: '2.54.0' })
    m.pty.controles[0].sair(0)
    soltar()
    const retrato = await conferir
    // Quem esperava a detecção antiga recebe a nova, e o painel não mostra o retrato velho como final.
    expect(m.ordem).toEqual(['path', 'detectar', 'path', 'detectar'])
    expect(retrato.ferramentas?.find((x) => x.id === 'git')).toMatchObject({ instalada: true, versao: '2.54.0' })
    expect(retrato.detectando).toBe(false)
    const finais = m.emitidos.filter((r) => !r.detectando)
    expect(finais.at(-1)?.ferramentas?.find((x) => x.id === 'git')).toMatchObject({ instalada: true })
    expect(finais.some((r) => r.ferramentas?.find((x) => x.id === 'git')?.instalada === false && r.terminal?.vivo === false)).toBe(false)
  })

  it('recusa id fora da lista, ferramenta já instalada e um segundo terminal com o primeiro vivo', async () => {
    const m = montar({ instaladas: { claude: '2.1.334' } })
    await m.f.detectar()
    expect(() => m.f.instalar('agy')).toThrow('ferramenta desconhecida')
    expect(() => m.f.instalar('rm -rf')).toThrow('ferramenta desconhecida')
    expect(() => m.f.instalar('claude')).toThrow('o Claude Code já está instalado (2.1.334)')
    m.f.instalar('node')
    expect(() => m.f.instalar('git')).toThrow(/ainda está aberto no painel/)
    expect(m.pty.abertos).toHaveLength(1)
    // Depois que o primeiro sai, o segundo abre; a tela do anterior é descartada.
    m.pty.controles[0].sair(1)
    expect(m.f.instalar('git').terminal?.id).toBe('F-git-2')
  })
})

describe('login', () => {
  it('abre o claude sem argumento e o codex login, pelo executável achado', async () => {
    const m = montar({ agentes: { claude: 'C:/u/.local/bin/claude.exe', codex: 'C:/npm/codex.cmd' } })
    m.f.login('claude')
    expect(m.pty.abertos[0]).toMatchObject({ arquivo: 'C:/u/.local/bin/claude.exe', argumentos: [] })
    m.pty.controles[0].sair(0)
    m.f.login('codex')
    // .cmd passa pelo cmd.exe (comandoDeAbertura do gerente).
    expect(m.pty.abertos[1].argumentos).toEqual(['/d', '/s', '/c', 'C:/npm/codex.cmd', 'login'])
    expect(m.f.retrato().terminal).toMatchObject({ ferramenta: 'codex', acao: 'login' })
  })

  it('recusa sem login (node, git) e agente ausente, com o texto que leva ao painel', () => {
    const m = montar()
    expect(() => m.f.login('node')).toThrow('só o Claude Code e o Codex têm login pelo painel')
    expect(() => m.f.login('codex')).toThrow('não achei o Codex no PATH. Instale ou confira em Ferramentas.')
    expect(m.pty.abertos).toHaveLength(0)
  })
})

describe('modo escritório: atualizar e a conferência do /status', () => {
  it('AT-ESC-01: com o modo escritório desligado, atualizar e abrirConferencia recusam sem abrir terminal; instalar e login seguem', async () => {
    const m = montar({ instaladas: { claude: '2.1.300' }, agentes: { claude: 'C:/claude.exe', codex: 'C:/codex.exe' }, escritorio: false })
    await m.f.detectar()
    expect(() => m.f.atualizar('claude')).toThrow('isso só existe com o modo escritório ligado')
    expect(() => m.f.abrirConferencia('C:/p')).toThrow('isso só existe com o modo escritório ligado')
    expect(m.pty.abertos).toHaveLength(0)
    expect(m.f.retrato().terminal).toBeNull()
    // O resto do painel não depende do modo.
    expect(m.f.instalar('node').terminal).toMatchObject({ ferramenta: 'node', acao: 'instalar' })
    expect(m.pty.abertos).toHaveLength(1)
  })

  it('atualizar abre o instalador oficial do Claude Code mesmo instalado (AT-U2-2); outra ferramenta é recusada', async () => {
    const m = montar({ instaladas: { claude: '2.1.300' } })
    await m.f.detectar()
    expect(() => m.f.atualizar('codex')).toThrow('só o Claude Code se atualiza pelo painel')
    expect(() => m.f.atualizar('rm -rf')).toThrow('só o Claude Code se atualiza pelo painel')
    expect(m.pty.abertos).toHaveLength(0)
    const r = m.f.atualizar('claude')
    expect(r.terminal).toEqual({ id: 'F-claude-1', ferramenta: 'claude', acao: 'atualizar', vivo: true, codigo: null })
    expect(m.pty.abertos[0].arquivo).toBe('C:/ps.exe')
    expect(m.pty.abertos[0].argumentos.at(-1)).toContain('irm https://claude.ai/install.ps1 | iex')
    expect(m.pty.abertos[0].cwd).toBe('C:/u')
    // Um terminal por vez, como o instalar.
    expect(() => m.f.atualizar('claude')).toThrow(/ainda está aberto no painel/)
  })

  it('abrirConferencia abre o claude sem argumento na pasta pedida, sem o ambiente do app', () => {
    const m = montar({ agentes: { claude: 'C:/u/.local/bin/claude.exe' } })
    const r = m.f.abrirConferencia('Z:/projetos/Ana')
    expect(r.terminal).toMatchObject({ id: 'F-claude-1', ferramenta: 'claude', acao: 'conferir', vivo: true })
    expect(m.pty.abertos[0]).toMatchObject({ arquivo: 'C:/u/.local/bin/claude.exe', argumentos: [], cwd: 'Z:/projetos/Ana' })
    expect(m.pty.abertos[0].env.CLAUDECODE).toBeUndefined()
    expect(() => m.f.abrirConferencia('Z:/projetos/Ana')).toThrow(/ainda está aberto no painel/)
  })

  it('abrirConferencia sem o claude recusa com o texto que leva ao painel', () => {
    const m = montar()
    expect(() => m.f.abrirConferencia('Z:/p')).toThrow('Instale ou confira em Ferramentas.')
    expect(m.pty.abertos).toHaveLength(0)
  })

  it('telaDoTerminal devolve as linhas visíveis; terminal esquecido, nulo', async () => {
    const m = montar({ agentes: { claude: 'C:/claude.exe' } })
    const id = m.f.abrirConferencia('C:/p').terminal?.id as string
    m.pty.controles[0].produzir('Setting sources: Enterprise managed settings (drop-ins)\r\n')
    const linhas = await m.f.telaDoTerminal(id)
    expect(linhas?.some((l) => l.includes('(drop-ins)'))).toBe(true)
    expect(await m.f.telaDoTerminal('F-claude-99')).toBeNull()
  })
})

describe('a janela no terminal do painel', () => {
  it('anexar devolve a tela; o que chega durante o retrato vai depois; depois, direto', async () => {
    const m = montar()
    await m.f.detectar()
    const { terminal } = m.f.instalar('node')
    const id = terminal?.id as string
    m.pty.controles[0].produzir('Baixando...\r\n')
    // Antes de anexar, nada vai à janela.
    expect(m.dados).toEqual([])
    const tela = await m.f.anexar(id, 100, 30)
    expect(tela).toContain('Baixando...')
    m.pty.controles[0].produzir('a')
    expect(m.dados).toEqual([])
    m.soltarPendentes()
    expect(m.dados).toEqual([{ terminal: id, dados: 'a' }])
    m.pty.controles[0].produzir('b')
    expect(m.dados.at(-1)).toEqual({ terminal: id, dados: 'b' })
    m.f.desanexar(id)
    m.pty.controles[0].produzir('c')
    expect(m.dados).toHaveLength(2)
  })

  it('escrever vai ao processo; terminal que saiu ou de outro id é recusado', async () => {
    const m = montar()
    await m.f.detectar()
    const id = m.f.instalar('git').terminal?.id as string
    m.f.escrever(id, 'Y\r')
    expect(m.pty.controles[0].escritas).toEqual(['Y\r'])
    expect(() => m.f.escrever('F-git-99', 'x')).toThrow('não está mais aberto')
    m.f.encerrar(id)
    expect(m.pty.controles[0].mortos).toBe(1)
    m.pty.controles[0].sair(1)
    expect(() => m.f.escrever(id, 'x')).toThrow('este terminal já terminou')
  })

  it('fechar o app encerra o terminal aberto', async () => {
    const m = montar()
    await m.f.detectar()
    m.f.instalar('claude')
    m.f.fechar()
    expect(m.pty.controles[0].mortos).toBe(1)
  })
})
