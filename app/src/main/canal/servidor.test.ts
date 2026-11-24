import { connect } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { LIMITE_DA_MENSAGEM, type MensagemDoCanal, criarCanal } from './servidor'

/** Cliente igual ao do script: uma linha, espera a resposta. */
function pedir(caminho: string, mensagem: unknown, bruto?: string): Promise<{ ok: boolean; resultado?: unknown; motivo?: string }> {
  return new Promise((resolve, reject) => {
    const s = connect(caminho, () => s.write(bruto ?? `${JSON.stringify(mensagem)}\n`))
    let resto = ''
    s.setEncoding('utf8')
    s.on('data', (c) => (resto += c))
    s.on('end', () => resolve(JSON.parse(resto)))
    s.on('error', reject)
  })
}

const fechar: (() => void)[] = []
afterEach(() => {
  for (const f of fechar.splice(0)) f()
})

async function montar() {
  const ganchos: [string, Record<string, unknown>][] = []
  const comandos: [string, MensagemDoCanal][] = []
  const statuslines: [string, string, Record<string, unknown>][] = []
  const canal = criarCanal({
    aoGancho: (t, e) => ganchos.push([t, e]),
    aoStatusline: (t, conta, dados) => statuslines.push([t, conta, dados]),
    aoComando: async (t, m) => {
      comandos.push([t, m])
      if (m.comando === 'proibido') throw new Error('só o orquestrador de uma task confirmada abre workers')
      return { eco: m.comando }
    }
  })
  await canal.iniciar()
  fechar.push(() => canal.fechar())
  return { canal, ganchos, comandos, statuslines }
}

describe('canal local', () => {
  it('statusline (tracker de uso): com a ficha certa repassa conta e dados; ficha errada e dados que não são objeto são recusados', async () => {
    const { canal, statuslines } = await montar()
    const ficha = canal.novaFicha('T-00000001')
    const dados = { session_id: 's', rate_limits: { seven_day: { used_percentage: 90, resets_at: 1 } } }
    expect(await pedir(canal.caminho, { tipo: 'statusline', terminal: 'T-00000001', ficha, conta: 'C:/x', dados })).toEqual({ ok: true })
    expect(await pedir(canal.caminho, { tipo: 'statusline', terminal: 'T-00000001', ficha: 'errada', conta: '', dados })).toEqual({ ok: false, motivo: 'ficha desconhecida' })
    expect(await pedir(canal.caminho, { tipo: 'statusline', terminal: 'T-00000001', ficha, dados: [1] })).toEqual({ ok: false, motivo: 'statusline sem dados' })
    expect(statuslines).toEqual([['T-00000001', 'C:/x', dados]])
  })

  it('aceita gancho com a ficha certa e repassa o evento', async () => {
    const { canal, ganchos } = await montar()
    const ficha = canal.novaFicha('T-00000001')
    expect(await pedir(canal.caminho, { tipo: 'gancho', terminal: 'T-00000001', ficha, evento: { hook_event_name: 'Stop' } })).toEqual({ ok: true })
    expect(ganchos).toEqual([['T-00000001', { hook_event_name: 'Stop' }]])
  })

  it('recusa ficha errada, ficha de outro terminal e ficha esquecida', async () => {
    const { canal, ganchos } = await montar()
    const ficha1 = canal.novaFicha('T-00000001')
    canal.novaFicha('T-00000002')
    expect((await pedir(canal.caminho, { tipo: 'gancho', terminal: 'T-00000002', ficha: ficha1 })).motivo).toBe('ficha desconhecida')
    expect((await pedir(canal.caminho, { tipo: 'gancho', terminal: 'T-00000001', ficha: 'x' })).ok).toBe(false)
    canal.esquecer('T-00000001')
    expect((await pedir(canal.caminho, { tipo: 'gancho', terminal: 'T-00000001', ficha: ficha1 })).ok).toBe(false)
    expect(ganchos).toEqual([])
  })

  it('comando de worker responde o resultado ou o motivo da recusa', async () => {
    const { canal } = await montar()
    const ficha = canal.novaFicha('T-00000001')
    expect(await pedir(canal.caminho, { tipo: 'worker', comando: 'listar', terminal: 'T-00000001', ficha })).toEqual({ ok: true, resultado: { eco: 'listar' } })
    expect(await pedir(canal.caminho, { tipo: 'worker', comando: 'proibido', terminal: 'T-00000001', ficha })).toEqual({
      ok: false,
      motivo: 'só o orquestrador de uma task confirmada abre workers'
    })
  })

  it('recusa mensagem grande demais e JSON inválido', async () => {
    const { canal } = await montar()
    expect((await pedir(canal.caminho, null, `${'x'.repeat(LIMITE_DA_MENSAGEM + 10)}\n`)).motivo).toBe('mensagem grande demais')
    expect((await pedir(canal.caminho, null, '{ não é json\n')).motivo).toBe('mensagem inválida')
  })
})
