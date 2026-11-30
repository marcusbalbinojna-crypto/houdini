import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AMBIENTE_FIXO_DO_OPENCODE,
  ID_DE_SESSAO_DO_OPENCODE,
  PERMISSOES_DO_OPENCODE,
  ambienteDoOpencode,
  argumentosDoOpencode,
  configDoOpencode,
  criarExportadorDoOpencode,
  ehArquivoDeSegredo,
  novoIdDeSessaoDoOpencode,
  segredoNaPasta,
  telaProntaParaOPedido,
  ultimaRespostaDoOpencode
} from './opencode'
import type { SaidaDoComando } from '../comandoCurto'

/** Telas reais da TUI do OpenCode 2.4.3 (ver `_origem` no arquivo). */
const TELAS = JSON.parse(readFileSync(resolve(__dirname, '__fixtures__', 'opencode-telas.json'), 'utf8')) as Record<'parado' | 'trabalhando' | 'permissao' | 'retomadaPresa', string[]>

describe('config injetada do OpenCode', () => {
  it('o curinga ask vem primeiro; execute, rede, pasta de fora, subagente e skill negados por último', () => {
    expect(PERMISSOES_DO_OPENCODE[0]).toEqual({ action: '*', resource: '*', effect: 'ask' })
    const fim = PERMISSOES_DO_OPENCODE.slice(-7)
    expect(fim.map((r) => r.action)).toEqual(['execute', 'webfetch', 'websearch', 'browser', 'external_directory', 'subagent', 'skill'])
    expect(fim.every((r) => r.resource === '*' && r.effect === 'deny')).toBe(true)
    // Nada libera o shell: ele fica no ask do curinga, com algumas linhas negadas.
    expect(PERMISSOES_DO_OPENCODE.filter((r) => r.action === 'shell').every((r) => r.effect === 'deny')).toBe(true)
    expect(PERMISSOES_DO_OPENCODE.some((r) => r.action === 'shell' && r.resource === 'git push*')).toBe(true)
  })

  it('segredos negados para ler e editar depois do allow geral; só os de exemplo voltam a ler', () => {
    const indice = (action: string, resource: string, effect: string) => PERMISSOES_DO_OPENCODE.findIndex((r) => r.action === action && r.resource === resource && r.effect === effect)
    for (const segredo of ['*.env', '.env', '.env.*', '*.pem', '*.key', '*.pfx', '*.p12', '~/.local/share/opencode/*']) {
      expect(indice('read', segredo, 'deny')).toBeGreaterThan(indice('read', '*', 'allow'))
      expect(indice('edit', segredo, 'deny')).toBeGreaterThan(indice('edit', '*', 'allow'))
    }
    expect(indice('read', '*.env.example', 'allow')).toBeGreaterThan(indice('read', '*.env.*', 'deny'))
    expect(PERMISSOES_DO_OPENCODE.some((r) => r.action === 'edit' && r.resource.includes('example') && r.effect === 'allow')).toBe(false)
  })

  it('modelo nos agentes internos, só o provedor dele, atualização desligada', () => {
    const c = configDoOpencode('opencode-go/glm-5.3')
    expect(c.model).toBe('opencode-go/glm-5.3')
    expect(c.enabled_providers).toEqual(['opencode-go'])
    expect(c.update).toBe('disable')
    expect(c.agents).toEqual({
      build: { model: 'opencode-go/glm-5.3' },
      plan: { model: 'opencode-go/glm-5.3' },
      title: { model: 'opencode-go/glm-5.3' },
      summary: { model: 'opencode-go/glm-5.3' },
      compaction: { model: 'opencode-go/glm-5.3' }
    })
    expect(c.permissions).toBe(PERMISSOES_DO_OPENCODE)
  })

  it('ambiente: sem gratuitos, sem config do projeto, sem atualização, sem skills do Claude, e a config em JSON', () => {
    const amb = ambienteDoOpencode('opencode-go/kimi-k3')
    expect(amb).toMatchObject({
      OPENCODE_DISABLE_FREE_MODELS: '1',
      OPENCODE_DISABLE_PROJECT_CONFIG: '1',
      OPENCODE_DISABLE_AUTOUPDATE: '1',
      OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1'
    })
    expect(JSON.parse(amb.OPENCODE_CONFIG_CONTENT)).toEqual(JSON.parse(JSON.stringify(configDoOpencode('opencode-go/kimi-k3'))))
    expect(Object.keys(AMBIENTE_FIXO_DO_OPENCODE)).not.toContain('OPENCODE_CONFIG_CONTENT')
  })
})

describe('linha e sessão do OpenCode', () => {
  it('--standalone e --session, sem --auto, sem --prompt e sem modelo na linha', () => {
    const args = argumentosDoOpencode('ses_01a22da5c00ci32HMdbk0mMhmu')
    expect(args).toEqual(['--standalone', '--session', 'ses_01a22da5c00ci32HMdbk0mMhmu'])
    for (const proibida of ['--auto', '--yolo', '--dangerously-skip-permissions', '--prompt', '--model']) expect(args).not.toContain(proibida)
  })

  it('id novo no formato que a V2 aceita, diferente a cada chamada', () => {
    const a = novoIdDeSessaoDoOpencode(1_796_062_807_179)
    const b = novoIdDeSessaoDoOpencode(1_796_062_807_179)
    expect(a).toMatch(ID_DE_SESSAO_DO_OPENCODE)
    expect(b).toMatch(ID_DE_SESSAO_DO_OPENCODE)
    expect(a.slice(0, 16)).toBe('ses_01a22daf848b')
    expect(a).not.toBe(b)
    expect(ID_DE_SESSAO_DO_OPENCODE.test('ses_curto')).toBe(false)
  })
})

describe('arquivos de segredo na pasta do worker', () => {
  const pastas: string[] = []
  const nova = (): string => {
    const p = mkdtempSync(join(tmpdir(), 'orq-opencode-'))
    pastas.push(p)
    return p
  }
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })

  it('reconhece .env, *.env, .env.* (menos exemplo e sample), chaves e certificados, sem ligar para maiúscula', () => {
    for (const n of ['.env', '.env.local', '.ENV.production', 'prod.env', 'chave.pem', 'id.key', 'a1.pfx', 'cert.P12']) expect(ehArquivoDeSegredo(n)).toBe(true)
    for (const n of ['.env.example', '.env.sample', '.ENV.EXAMPLE', 'env.ts', 'environment.md', 'keys.json', 'pem.txt', '.envrc']) expect(ehArquivoDeSegredo(n)).toBe(false)
  })

  it('acha o primeiro, em qualquer pasta, menos node_modules e .git; pasta limpa é nula', () => {
    const p = nova()
    mkdirSync(join(p, 'src', 'fundo'), { recursive: true })
    mkdirSync(join(p, 'node_modules', 'pacote'), { recursive: true })
    mkdirSync(join(p, '.git'), { recursive: true })
    writeFileSync(join(p, '.env.example'), 'A=1')
    writeFileSync(join(p, 'node_modules', 'pacote', '.env'), 'A=1')
    writeFileSync(join(p, 'node_modules', 'pacote', 'teste.pem'), 'x')
    writeFileSync(join(p, '.git', 'x.key'), 'x')
    writeFileSync(join(p, 'src', 'fundo', 'ok.ts'), '')
    expect(segredoNaPasta(p)).toBeNull()
    writeFileSync(join(p, 'src', 'fundo', 'cliente.pfx'), 'x')
    expect(segredoNaPasta(p)).toBe('src/fundo/cliente.pfx')
  })

  it('.env na raiz e pasta que não existe', () => {
    const p = nova()
    writeFileSync(join(p, '.env'), 'SEGREDO=1')
    expect(segredoNaPasta(p)).toBe('.env')
    expect(segredoNaPasta(join(p, 'nao-existe'))).toBeNull()
  })

  it('não segue junção (a de node_modules da worktree aponta para fora)', () => {
    const p = nova()
    const fora = nova()
    writeFileSync(join(fora, '.env'), 'x')
    try {
      symlinkSync(fora, join(p, 'ligada'), 'junction')
    } catch {
      return // sem permissão para criar junção nesta máquina
    }
    expect(segredoNaPasta(p)).toBeNull()
  })
})

describe('tela do OpenCode pronta para o pedido inicial', () => {
  it('campo vazio com o modelo pedido no rodapé', () => {
    expect(telaProntaParaOPedido(TELAS.parado, 'opencode-go/glm-5.3-flash')).toBe(true)
  })

  it('o rodapé ainda no modelo padrão do servidor: espera; passado o tempo, só o campo vale', () => {
    const padrao = TELAS.parado.map((l) => l.replace('GLM-5.3-Flash OpenCode Go', 'Gemini 4 Neon OpenCode'))
    expect(telaProntaParaOPedido(padrao, 'opencode-go/glm-5.3-flash')).toBe(false)
    expect(telaProntaParaOPedido(padrao, 'opencode-go/glm-5.3-flash', true)).toBe(true)
    const indisponivel = TELAS.parado.map((l) => l.replace('GLM-5.3-Flash OpenCode Go', 'glm-5.3-flash (unavailable) opencode-go'))
    expect(telaProntaParaOPedido(indisponivel, 'opencode-go/glm-5.3-flash')).toBe(false)
  })

  it('trabalhando, permissão aberta ou sessão sem o campo vazio: não', () => {
    for (const tela of [TELAS.trabalhando, TELAS.permissao, TELAS.retomadaPresa, []]) {
      expect(telaProntaParaOPedido(tela, 'opencode-go/glm-5.3-flash', true)).toBe(false)
    }
  })
})

/** Export real da sessão do worker T-bb9a63a0 (ver `_origem` no arquivo). */
const EXPORT = JSON.parse(readFileSync(resolve(__dirname, '__fixtures__', 'opencode-export.json'), 'utf8')) as { messages: Record<string, unknown>[] }
const FIM_DO_WORKER = 'STATUS: DONE\nSUMMARY: Criado `teste-opencode.txt` na raiz do worktree com a linha única `ola do opencode` e arquivos da raiz conferidos via listagem.'

describe('última resposta do OpenCode pelo export da sessão', () => {
  it('a sessão real: o texto inteiro da última resposta, sem raciocínio nem ferramentas, e o turno fechado', () => {
    expect(ultimaRespostaDoOpencode(EXPORT)).toEqual({ texto: FIM_DO_WORKER, parado: true })
  })

  it('export lido antes da marca idle: a resposta já gravada, ainda não parado', () => {
    expect(ultimaRespostaDoOpencode({ ...EXPORT, messages: EXPORT.messages.slice(0, -1) })).toEqual({ texto: FIM_DO_WORKER, parado: false })
  })

  it('turno novo sem texto (interrompido, só ferramentas): vazio, não a resposta do turno anterior', () => {
    const pedido = { id: 'msg_novo', type: 'user', text: 'continue', files: [], agents: [] }
    const ferramentas = EXPORT.messages[1]
    expect(ultimaRespostaDoOpencode({ ...EXPORT, messages: [...EXPORT.messages, pedido, ferramentas] })).toEqual({ texto: '', parado: false })
  })

  it('várias partes de texto na mesma resposta saem juntas; JSON sem a forma do export é nulo', () => {
    const resposta = { type: 'assistant', content: [{ type: 'text', text: 'um' }, { type: 'reasoning', text: 'x' }, { type: 'text', text: 'dois' }] }
    expect(ultimaRespostaDoOpencode({ messages: [resposta, { type: 'idle' }] })).toEqual({ texto: 'um\n\ndois', parado: true })
    expect(ultimaRespostaDoOpencode(null)).toBeNull()
    expect(ultimaRespostaDoOpencode({ info: {} })).toBeNull()
  })

  it('o exportador roda `session export --standalone <id>` com o ambiente fixo e lê o JSON; falha vira nulo', async () => {
    const chamadas: { exe: string; args: string[]; env?: Record<string, string> }[] = []
    let saida: SaidaDoComando = { codigo: 0, saida: JSON.stringify(EXPORT), erro: '', estourou: false }
    const exportar = criarExportadorDoOpencode(
      async (exe, args, opcoes) => {
        chamadas.push({ exe, args, env: opcoes?.env })
        return saida
      },
      () => 'C:/bin/opencode.exe'
    )
    const id = 'ses_01a22dd55c68HnXWOMX4h9TrCA'
    expect(ultimaRespostaDoOpencode(await exportar(id))?.texto).toBe(FIM_DO_WORKER)
    expect(chamadas).toEqual([{ exe: 'C:/bin/opencode.exe', args: ['session', 'export', '--standalone', id], env: { ...AMBIENTE_FIXO_DO_OPENCODE } }])
    saida = { codigo: 1, saida: '', erro: `Session not found: ${id}`, estourou: false }
    expect(await exportar(id)).toBeNull()
    saida = { codigo: 0, saida: 'não é json', erro: '', estourou: false }
    expect(await exportar(id)).toBeNull()
    expect(await exportar('ses_x; rm')).toBeNull()
    expect(chamadas).toHaveLength(3)
    expect(await criarExportadorDoOpencode(async () => saida, () => null)(id)).toBeNull()
  })
})
