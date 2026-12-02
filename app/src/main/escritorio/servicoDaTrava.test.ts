import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CAMINHO_DA_TRAVA, ESCRITORIO_PADRAO, type Escritorio } from '@shared/escritorio'
import type { RetratoDasFerramentas, SituacaoDaFerramenta } from '@shared/ferramentas'
import type { SaidaDoComando } from '../comandoCurto'
import { MARCA } from './elevacao'
import { ESPERA_DO_CAMPO_MS, JSON_INVALIDO_DE_TESTE, MOTIVOS, criarTrava, lerSeExistir } from './servicoDaTrava'
import { MODELO_DE_TRAVA, TEXTO_DO_LIMITE } from './trava'

const REGUA = '─'.repeat(40)
/** A tela do `claude` parado, com o campo de entrada vazio. */
const TELA_PRONTA = ['Claude Code v2.1.334', '', REGUA, '❯ ', REGUA, '  ? for shortcuts']
/** A pergunta de confiança na pasta (um menu numerado com o rodapé do Claude Code). */
const TELA_DE_CONFIANCA = ['Do you trust the files in this folder?', '', '❯ 1. Yes, proceed', '  2. No, exit', '', 'Enter to confirm · Esc to exit']
const telaDoStatus = (fonte: string) => ['  Status   Config   Usage', '  Version: 2.1.334', `  Setting sources: User settings, Enterprise managed settings (${fonte})`, '  Model: Default']

type Opcoes = {
  escritorio?: Partial<Escritorio>
  claude?: SituacaoDaFerramenta | null
  /** Código do `reg query`: 1 = sem política (ok). */
  hklm?: number
  configuracao?: string | null
  /** O arquivo no disco antes de preparar (nulo: não existe). */
  disco?: string | null
  /** O que o PowerShell de fora escreve; `grava` diz se o arquivo aparece no disco. */
  elevacao?: { saida: string; grava?: string | null }
  /** A tela antes do /status e depois dele. */
  antes?: string[]
  depois?: string[]
  doctor?: string
  salvarFalha?: boolean
  /** O painel recusa abrir o terminal da conferência com esta mensagem. */
  conferenciaFalha?: string
  teste?: { jsonInvalido: boolean; statusManual: boolean }
}

function montar(o: Opcoes = {}) {
  let escritorio: Escritorio = { ...ESCRITORIO_PADRAO, ligado: true, pessoa: 'Ana Maria', pastaBase: 'Z:\\projetos', ...o.escritorio }
  const disco = new Map<string, string>()
  if (o.disco !== undefined && o.disco !== null) disco.set(CAMINHO_DA_TRAVA, o.disco)
  const salvos: Partial<Escritorio>[] = []
  const chamadas: string[] = []
  const escritas: string[] = []
  const encerrados: string[] = []
  const conferencias: string[] = []
  const elevados: string[] = []
  const logs: string[] = []
  let mudancas = 0
  let relogio = 0
  let pediuStatus = false
  const claude: SituacaoDaFerramenta | null =
    o.claude === undefined ? { id: 'claude', instalada: true, versao: '2.1.334', caminho: 'C:/u/.local/bin/claude.exe' } : o.claude
  const retrato = (): RetratoDasFerramentas => ({ ferramentas: claude ? [claude] : [], detectando: false, detectadoEm: 1, terminal: null, reiniciarParaONode: false })
  const trava = criarTrava({
    escritorio: () => escritorio,
    salvar: (m) => {
      chamadas.push('salvar')
      if (o.salvarFalha) return false
      salvos.push(m)
      escritorio = { ...escritorio, ...m }
      return true
    },
    ferramentas: {
      retrato,
      detectar: async () => {
        chamadas.push('detectar')
        return retrato()
      },
      abrirConferencia: (pasta: string) => {
        chamadas.push('abrirConferencia')
        if (o.conferenciaFalha) throw new Error(o.conferenciaFalha)
        conferencias.push(pasta)
        return { ...retrato(), terminal: { id: 'F-claude-7', ferramenta: 'claude', acao: 'conferir', vivo: true, codigo: null } }
      },
      telaDoTerminal: async () => (pediuStatus ? (o.depois ?? telaDoStatus('drop-ins')) : (o.antes ?? TELA_PRONTA)),
      escrever: (_id: string, texto: string) => {
        escritas.push(texto)
        if (texto === '\r') pediuStatus = true
      },
      encerrar: (id: string) => {
        encerrados.push(id)
      }
    },
    ler: (caminho) => {
      chamadas.push('ler')
      return disco.get(caminho) ?? null
    },
    lerConfiguracaoDaPessoa: () => o.configuracao ?? null,
    comando: async (executavel: string, argumentos: string[]): Promise<SaidaDoComando> => {
      chamadas.push(`comando ${argumentos[0]}`)
      if (executavel === 'C:/Windows/System32/reg.exe') return { codigo: o.hklm ?? 1, saida: '', erro: '', estourou: false }
      return { codigo: 0, saida: o.doctor ?? 'Settings: ok', erro: '', estourou: false }
    },
    reg: 'C:/Windows/System32/reg.exe',
    rodarPowershell: async (script) => {
      chamadas.push('rodarPowershell')
      elevados.push(script)
      const fim = o.elevacao ?? { saida: `${MARCA} codigo=[0]`, grava: MODELO_DE_TRAVA.texto }
      if (fim.grava) disco.set(CAMINHO_DA_TRAVA, fim.grava)
      return { codigo: 0, saida: fim.saida, erro: '', estourou: false }
    },
    aoMudar: () => {
      mudancas += 1
    },
    log: (m) => logs.push(m),
    agora: () => relogio,
    pausa: async (ms) => {
      relogio += ms
    },
    teste: o.teste
  })
  return {
    trava,
    salvos,
    chamadas,
    escritas,
    encerrados,
    conferencias,
    elevados,
    logs,
    mudancas: () => mudancas,
    disco,
    escritorio: () => escritorio
  }
}

describe('AT-ESC-01: com o modo escritório desligado, a trava não faz nada', () => {
  it('conferir, preparar e confirmar recusam sem detectar, ler, elevar, gravar nem avisar a tela', async () => {
    const m = montar({ escritorio: { ligado: false } })
    for (const r of [await m.trava.conferirAntes(), await m.trava.preparar(true), await m.trava.confirmarStatus('drop-ins')]) {
      expect(r).toEqual({ ok: false, motivo: MOTIVOS.desligado, etapa: 'parado', conferencias: [] })
    }
    m.trava.conferirAgora()
    expect(m.chamadas).toEqual([])
    expect(m.elevados).toEqual([])
    expect(m.mudancas()).toBe(0)
  })
})

describe('o retrato da trava (AT-U2-1, AT-U2-5)', () => {
  it('sem pcPreparado: não preparado, com o caminho, o texto do modelo e o limite', () => {
    const e = montar().trava.estado()
    expect(e).toEqual({
      situacao: 'nao-preparado',
      versaoDoModelo: MODELO_DE_TRAVA.versao,
      versaoPreparada: null,
      caminho: CAMINHO_DA_TRAVA,
      texto: MODELO_DE_TRAVA.texto,
      limite: TEXTO_DO_LIMITE,
      motivo: null,
      avisoDaConfiguracao: null,
      preparo: 'parado',
      terminalDaConferencia: null
    })
  })

  it('com pcPreparado: preparado, com a versão preparada', () => {
    const e = montar({ escritorio: { pcPreparado: { versao: 1, hash: MODELO_DE_TRAVA.hash, em: '2026-12-02T00:00:00.000Z' } } }).trava.estado()
    expect(e.situacao).toBe('preparado')
    expect(e.versaoPreparada).toBe(1)
  })
})

describe('conferências antes do UAC (M6)', () => {
  it('conferirAntes devolve as três, sem elevar nem mudar a etapa', async () => {
    const m = montar({ claude: { id: 'claude', instalada: true, versao: '2.1.300', caminho: 'C:/c.exe' } })
    const r = await m.trava.conferirAntes()
    expect(r.ok).toBe(false)
    expect(r.conferencias.map((c) => c.id)).toEqual(['claude', 'hklm', 'configuracao-da-pessoa'])
    expect(r.conferencias[0]).toMatchObject({ impede: true, acao: 'atualizar' })
    expect(r.motivo).toContain('2.1.300')
    expect(m.elevados).toEqual([])
    expect(m.trava.estado().preparo).toBe('parado')
  })

  it('AT-U2-2: sem o Claude Code, impede com a ação de instalar e não pede o UAC', async () => {
    const m = montar({ claude: null })
    const r = await m.trava.preparar(true)
    expect(r.ok).toBe(false)
    expect(r.conferencias[0]).toMatchObject({ id: 'claude', impede: true, acao: 'instalar' })
    expect(m.chamadas).not.toContain('rodarPowershell')
    expect(m.salvos).toEqual([])
  })

  it('AT-U2-3: política no HKLM impede antes do UAC, citando o registro', async () => {
    const m = montar({ hklm: 0 })
    const r = await m.trava.preparar(true)
    expect(r.ok).toBe(false)
    expect(r.motivo).toContain('HKLM\\SOFTWARE\\Policies\\ClaudeCode')
    expect(m.chamadas).not.toContain('rodarPowershell')
    expect(m.chamadas).not.toContain('abrirConferencia')
    expect(m.trava.estado()).toMatchObject({ situacao: 'nao-preparado', motivo: r.motivo, preparo: 'parado' })
  })

  it('AT-U2-4: additionalDirectories avisa; sem "mesmo assim" devolve as conferências, com ele eleva', async () => {
    const configuracao = '{"permissions":{"additionalDirectories":["C:\\\\x"]}}'
    const m = montar({ configuracao })
    const r = await m.trava.preparar(false)
    expect(r).toMatchObject({ ok: false, motivo: null, etapa: 'parado' })
    expect(r.conferencias[2]).toMatchObject({ ok: false, impede: false })
    expect(m.chamadas).not.toContain('rodarPowershell')
    expect(m.trava.estado().avisoDaConfiguracao).toContain('permissions.additionalDirectories')
    const n = montar({ configuracao })
    expect((await n.trava.preparar(true)).ok).toBe(true)
    expect(n.chamadas).toContain('rodarPowershell')
  })

  it('sem a pessoa (primeiro uso por responder): recusa sem conferir nem elevar', async () => {
    const m = montar({ escritorio: { pessoa: null } })
    const r = await m.trava.preparar(true)
    expect(r.motivo).toBe(MOTIVOS.semPessoa)
    expect(m.chamadas).toEqual([])
  })
})

describe('preparar: elevação, conferência e resultado (M8, M9, M11)', () => {
  it('AT-U2-6: grava, lê drop-ins no /status da pasta da pessoa, roda o doctor e só então marca', async () => {
    const m = montar()
    const r = await m.trava.preparar(false)
    expect(r).toEqual({ ok: true, motivo: null, etapa: 'parado', conferencias: [] })
    expect(m.elevados).toHaveLength(1)
    expect(m.conferencias).toEqual(['Z:\\projetos\\Ana Maria'])
    expect(m.escritas).toEqual(['/status', '\r'])
    expect(m.encerrados).toEqual(['F-claude-7'])
    // Ordem: o UAC antes da conferência; o doctor depois do /status; gravar por último.
    const ordem = m.chamadas.filter((c) => ['rodarPowershell', 'abrirConferencia', 'comando doctor', 'salvar'].includes(c))
    expect(ordem).toEqual(['rodarPowershell', 'abrirConferencia', 'comando doctor', 'salvar'])
    expect(m.salvos).toHaveLength(1)
    expect(m.salvos[0].pcPreparado).toMatchObject({ versao: 1, hash: MODELO_DE_TRAVA.hash })
    expect(m.salvos[0].pcPreparado?.em).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(m.trava.estado()).toMatchObject({ situacao: 'preparado', motivo: null, preparo: 'parado', terminalDaConferencia: null })
  })

  it('AT-U2-7: UAC cancelado: "nada foi gravado", nada salvo, continua não preparado', async () => {
    const m = montar({ elevacao: { saida: `${MARCA} cancelada A operação foi cancelada pelo usuário.` } })
    const r = await m.trava.preparar(false)
    expect(r.motivo).toBe(MOTIVOS.cancelada)
    expect(r.motivo).toContain('nada foi gravado')
    expect(m.chamadas).not.toContain('salvar')
    expect(m.chamadas).not.toContain('abrirConferencia')
    expect(m.trava.estado()).toMatchObject({ situacao: 'nao-preparado', motivo: MOTIVOS.cancelada })
  })

  it('AT-U2-12: código 2 dá "o script falhou e nada foi gravado"; código 0 com HKLM no /status dá "outra fonte"', async () => {
    const dois = montar({ elevacao: { saida: `${MARCA} codigo=[2]` } })
    expect((await dois.trava.preparar(false)).motivo).toBe('O script falhou e nada foi gravado (código 2).')
    expect(dois.chamadas).not.toContain('salvar')
    const hklm = montar({ depois: telaDoStatus('HKLM') })
    const r = await hklm.trava.preparar(false)
    expect(r.motivo).toBe(MOTIVOS.outraFonte('HKLM'))
    expect(r.motivo).toContain('O Claude Code está usando outra fonte')
    expect(hklm.chamadas).not.toContain('salvar')
    expect(hklm.encerrados).toEqual(['F-claude-7'])
    expect(hklm.trava.estado().situacao).toBe('nao-preparado')
    const remoto = montar({ depois: telaDoStatus('remote') })
    expect((await remoto.trava.preparar(false)).motivo).toBe(MOTIVOS.outraFonte('remote'))
  })

  it('código 3 (ACL) dá o motivo da pasta; nada salvo', async () => {
    const m = montar({ elevacao: { saida: `${MARCA} codigo=[3]` } })
    expect((await m.trava.preparar(false)).motivo).toMatch(/não está protegida como esperado.*nada foi gravado/)
    expect(m.chamadas).not.toContain('salvar')
  })

  it('sem código da elevação: o arquivo decide (igual segue; diferente, "não sei se gravou")', async () => {
    const segue = montar({ elevacao: { saida: `${MARCA} codigo=[]`, grava: MODELO_DE_TRAVA.texto } })
    expect((await segue.trava.preparar(false)).ok).toBe(true)
    const para = montar({ elevacao: { saida: '' } })
    expect((await para.trava.preparar(false)).motivo).toBe(MOTIVOS.semCodigo)
    expect(para.chamadas).not.toContain('salvar')
  })

  it('código 0 com o arquivo diferente do modelo no disco: não marca', async () => {
    const m = montar({ elevacao: { saida: `${MARCA} codigo=[0]`, grava: '{"permissions":{}}' } })
    expect((await m.trava.preparar(false)).motivo).toMatch(/não é igual ao modelo/)
    expect(m.chamadas).not.toContain('abrirConferencia')
    expect(m.chamadas).not.toContain('salvar')
  })

  it('o doctor com entrada descartada impede', async () => {
    const m = montar({ doctor: 'houdini.json: permissions.ask[2]: invalid rule (dropped)' })
    const r = await m.trava.preparar(false)
    expect(r.motivo).toMatch(/descartou entradas do arquivo da trava/)
    expect(m.chamadas).not.toContain('salvar')
  })

  it('Decisão 141: arquivo já igual ao modelo (com CRLF e BOM) pula o UAC, mas confere o /status antes de marcar', async () => {
    const m = montar({ disco: `\uFEFF${MODELO_DE_TRAVA.texto.replace(/\n/g, '\r\n')}` })
    expect((await m.trava.preparar(false)).ok).toBe(true)
    expect(m.elevados).toEqual([])
    expect(m.chamadas).toContain('abrirConferencia')
    expect(m.salvos).toHaveLength(1)
  })

  it('ORQ_ESCRITORIO_TESTE=json-invalido eleva o JSON quebrado, mesmo com o arquivo já igual', async () => {
    const m = montar({ disco: MODELO_DE_TRAVA.texto, teste: { jsonInvalido: true, statusManual: false }, elevacao: { saida: `${MARCA} codigo=[2]` } })
    const r = await m.trava.preparar(false)
    expect(r.motivo).toBe('O script falhou e nada foi gravado (código 2).')
    const interno = /'-EncodedCommand','([^']+)'/.exec(m.elevados[0])?.[1] ?? ''
    const elevado = Buffer.from(interno, 'base64').toString('utf16le')
    const b64 = /FromBase64String\('([^']+)'\)/.exec(elevado)?.[1] ?? ''
    expect(Buffer.from(b64, 'base64').toString('utf8')).toBe(JSON_INVALIDO_DE_TESTE)
  })

  it('as preferências que não gravam viram motivo, nunca sucesso', async () => {
    const m = montar({ salvarFalha: true })
    const r = await m.trava.preparar(false)
    expect(r).toMatchObject({ ok: false, motivo: MOTIVOS.naoGravouPreferencia })
    expect(m.trava.estado().situacao).toBe('nao-preparado')
  })

  it('um preparo por vez: o segundo pedido recebe o mesmo resultado, com um UAC só', async () => {
    const m = montar()
    const [a, b] = await Promise.all([m.trava.preparar(false), m.trava.preparar(false)])
    expect(a).toBe(b)
    expect(m.elevados).toHaveLength(1)
  })

  it('o claude que não abre na pasta da pessoa: motivo dizendo que o arquivo está gravado, nada salvo', async () => {
    const m = montar({ conferenciaFalha: 'o terminal "Instalando o Node.js" ainda está aberto no painel' })
    const r = await m.trava.preparar(false)
    expect(r.motivo).toMatch(/^O arquivo da trava está gravado, mas não consegui abrir o Claude Code na sua pasta/)
    expect(r.motivo).toContain('ainda está aberto no painel')
    expect(m.chamadas).not.toContain('salvar')
    // Na próxima tentativa o arquivo já está igual: sem UAC de novo (Decisão 141).
    expect(m.elevados).toHaveLength(1)
  })
})

describe('confirmação à mão do /status (AT-U2-11)', () => {
  it('sem a linha Setting sources: espera a pessoa, com o terminal aberto e nada salvo', async () => {
    const m = montar({ depois: ['  Status   Config', '  Model: Default'] })
    const r = await m.trava.preparar(false)
    expect(r).toMatchObject({ ok: false, motivo: null, etapa: 'confirmar-status' })
    expect(m.chamadas).not.toContain('salvar')
    expect(m.encerrados).toEqual([])
    expect(m.trava.estado()).toMatchObject({ preparo: 'confirmar-status', terminalDaConferencia: 'F-claude-7', situacao: 'nao-preparado' })
    // Confirmado com drop-ins: doctor e marca; o terminal fecha.
    const ok = await m.trava.confirmarStatus('drop-ins')
    expect(ok.ok).toBe(true)
    expect(m.salvos).toHaveLength(1)
    expect(m.encerrados).toEqual(['F-claude-7'])
    expect(m.trava.estado()).toMatchObject({ situacao: 'preparado', preparo: 'parado', terminalDaConferencia: null })
  })

  it('"outra fonte" e "não vi" não marcam e dão o motivo', async () => {
    for (const [viu, motivo] of [
      ['outra-fonte', MOTIVOS.outraFonte('remote ou HKLM')],
      ['nao-vi', MOTIVOS.semConfirmacao]
    ] as const) {
      const m = montar({ teste: { jsonInvalido: false, statusManual: true } })
      expect((await m.trava.preparar(false)).etapa).toBe('confirmar-status')
      const r = await m.trava.confirmarStatus(viu)
      expect(r).toMatchObject({ ok: false, motivo })
      expect(m.chamadas).not.toContain('salvar')
      expect(m.encerrados).toEqual(['F-claude-7'])
      expect(m.trava.estado()).toMatchObject({ situacao: 'nao-preparado', motivo, preparo: 'parado' })
    }
  })

  it('ORQ_ESCRITORIO_STATUS_MANUAL=1 pula a leitura automática: nada é digitado no terminal', async () => {
    const m = montar({ teste: { jsonInvalido: false, statusManual: true } })
    expect((await m.trava.preparar(false)).etapa).toBe('confirmar-status')
    expect(m.escritas).toEqual([])
  })

  it('a pergunta de confiança na pasta vai direto à confirmação à mão', async () => {
    const m = montar({ antes: TELA_DE_CONFIANCA })
    expect((await m.trava.preparar(false)).etapa).toBe('confirmar-status')
    expect(m.escritas).toEqual([])
  })

  it('o campo que não aparece em 20 s também vai à confirmação à mão', async () => {
    const m = montar({ antes: ['carregando…'] })
    expect((await m.trava.preparar(false)).etapa).toBe('confirmar-status')
    expect(m.escritas).toEqual([])
    expect(ESPERA_DO_CAMPO_MS).toBe(20_000)
  })

  it('confirmar fora da etapa recusa sem mudar nada', async () => {
    const m = montar()
    const r = await m.trava.confirmarStatus('drop-ins')
    expect(r).toMatchObject({ ok: false, motivo: MOTIVOS.semEspera })
    expect(m.chamadas).toEqual([])
  })

  it('preparar de novo durante a espera fecha o terminal anterior e recomeça sem pedir o UAC de novo', async () => {
    const m = montar({ teste: { jsonInvalido: false, statusManual: true } })
    await m.trava.preparar(false)
    expect(m.elevados).toHaveLength(1)
    await m.trava.preparar(false)
    expect(m.encerrados).toEqual(['F-claude-7'])
    expect(m.elevados).toHaveLength(1)
    expect(m.trava.estado().preparo).toBe('confirmar-status')
  })
})

describe('aviso de modelo novo (U4, M16, M17, S3)', () => {
  const MODELO_ANTIGO = '{\n  "permissions": { "deny": [] }\n}\n'
  const preparadoAntes = { pcPreparado: { versao: MODELO_DE_TRAVA.versao - 1, hash: 'hash-do-modelo-antigo', em: '2026-11-01T00:00:00.000Z' } }
  const preparadoAgora = { pcPreparado: { versao: MODELO_DE_TRAVA.versao, hash: MODELO_DE_TRAVA.hash, em: '2026-12-02T00:00:00.000Z' } }
  const ADICIONAIS = JSON.stringify({ permissions: { additionalDirectories: ['C:\\x'] } })

  it('AT-ESC-01: com o modo desligado e um PC preparado com o modelo antigo, conferirAgora não lê nada nem avisa', () => {
    const m = montar({ escritorio: { ligado: false, ...preparadoAntes }, configuracao: ADICIONAIS })
    m.trava.conferirAgora()
    expect(m.chamadas).toEqual([])
    expect(m.mudancas()).toBe(0)
  })

  it('sem pcPreparado: conferirAgora não lê o disco e a situação continua não preparado', () => {
    const m = montar({ configuracao: ADICIONAIS })
    m.trava.conferirAgora()
    expect(m.chamadas).toEqual([])
    expect(m.mudancas()).toBe(0)
    expect(m.trava.estado().situacao).toBe('nao-preparado')
    expect(m.trava.estado().avisoDaConfiguracao).toBeNull()
  })

  it('arquivo igual ao modelo (CRLF e BOM) com o PC preparado: continua preparado, sem avisar a tela', () => {
    const m = montar({ escritorio: preparadoAgora, disco: `\uFEFF${MODELO_DE_TRAVA.texto.replace(/\n/g, '\r\n')}` })
    m.trava.conferirAgora()
    expect(m.chamadas).toEqual(['ler'])
    expect(m.trava.estado().situacao).toBe('preparado')
    expect(m.mudancas()).toBe(0)
  })

  it('AT-U4-1: preferências de um modelo antigo já dão modelo novo antes de ler o disco, e o disco antigo confirma', () => {
    const m = montar({ escritorio: preparadoAntes, disco: MODELO_ANTIGO })
    expect(m.trava.estado().situacao).toBe('modelo-novo')
    expect(m.trava.estado().versaoPreparada).toBe(MODELO_DE_TRAVA.versao - 1)
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('modelo-novo')
    expect(m.mudancas()).toBe(0)
  })

  it('AT-U4-2: o arquivo some depois de preparado: arquivo-sumiu, a tela é avisada uma vez só', () => {
    const m = montar({ escritorio: preparadoAgora, disco: MODELO_DE_TRAVA.texto })
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('preparado')
    m.disco.delete(CAMINHO_DA_TRAVA)
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('arquivo-sumiu')
    expect(m.mudancas()).toBe(1)
    m.trava.conferirAgora()
    expect(m.mudancas()).toBe(1)
    expect(m.salvos).toEqual([])
    expect(m.elevados).toEqual([])
  })

  it('arquivo mudado ou ilegível: arquivo-diferente; volta a preparado quando o disco volta ao modelo', () => {
    const m = montar({ escritorio: preparadoAgora, disco: MODELO_ANTIGO })
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('arquivo-diferente')
    m.disco.set(CAMINHO_DA_TRAVA, '{ "permissions": ')
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('arquivo-diferente')
    m.disco.set(CAMINHO_DA_TRAVA, MODELO_DE_TRAVA.texto)
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('preparado')
    expect(m.mudancas()).toBe(2)
  })

  it('S3: additionalDirectories na configuração da pessoa vira aviso no retrato do PC preparado', () => {
    const m = montar({ escritorio: preparadoAgora, disco: MODELO_DE_TRAVA.texto, configuracao: ADICIONAIS })
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('preparado')
    expect(m.trava.estado().avisoDaConfiguracao).toContain('permissions.additionalDirectories')
    expect(m.mudancas()).toBe(1)
  })

  it('AT-U4-4: depois do modelo novo, preparar grava o pcPreparado do modelo e a situação vira preparado', async () => {
    const m = montar({ escritorio: preparadoAntes, disco: MODELO_ANTIGO })
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('modelo-novo')
    const r = await m.trava.preparar(false)
    expect(r.ok).toBe(true)
    expect(m.elevados).toHaveLength(1)
    expect(m.salvos.at(-1)?.pcPreparado).toMatchObject({ versao: MODELO_DE_TRAVA.versao, hash: MODELO_DE_TRAVA.hash })
    expect(m.trava.estado().situacao).toBe('preparado')
    expect(m.trava.estado().versaoPreparada).toBe(MODELO_DE_TRAVA.versao)
    m.trava.conferirAgora()
    expect(m.trava.estado().situacao).toBe('preparado')
  })
})

describe('leitura do disco', () => {
  it('lerSeExistir: o texto, nulo sem o arquivo, e lança em outra falha (pasta no lugar do arquivo)', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'houdini-trava-'))
    try {
      writeFileSync(join(pasta, 'houdini.json'), '{"a":1}')
      expect(lerSeExistir(join(pasta, 'houdini.json'))).toBe('{"a":1}')
      expect(lerSeExistir(join(pasta, 'nao-existe.json'))).toBeNull()
      expect(() => lerSeExistir(pasta)).toThrow()
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })
})
