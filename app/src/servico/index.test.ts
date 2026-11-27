// Entrada do serviço (onda 2): o pipe do canal sobe junto, e a regra de sair sozinho conta o que o canal ainda tem
// por entregar (a fila e os comandos esperando o app).
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { conectar } from '../main/terminais/servico/cliente'
import { arquivosDoServico, chaveDosDados, nomeDoPipe } from './endereco'
import { iniciarServico, lerArgumentos } from './index'
import { PROTOCOLO } from './protocolo'
import type { ProcessoPty, PtySpawn } from './terminais'

const limpar: (() => unknown)[] = []
afterEach(async () => {
  for (const f of limpar.splice(0).reverse()) await f()
})

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

function ptyFalso() {
  const controles: { sair(c: number): void }[] = []
  const spawn: PtySpawn = () => {
    let aoSair: (s: { exitCode: number }) => void = () => undefined
    controles.push({ sair: (n) => aoSair({ exitCode: n }) })
    const p: ProcessoPty = { pid: 5000 + controles.length, onData: () => undefined, onExit: (o) => (aoSair = o), write: () => undefined, resize: () => undefined, kill: () => undefined }
    return p
  }
  return { spawn, controles }
}

function mandar(caminho: string, mensagem: Record<string, unknown>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const s = connect(caminho, () => s.write(`${JSON.stringify(mensagem)}\n`))
    let resto = ''
    s.setEncoding('utf8')
    s.on('data', (c: string) => (resto += c))
    s.on('end', () => resolve(JSON.parse(resto)))
    s.on('error', reject)
  })
}

describe('entrada do serviço (onda 2)', () => {
  it('argumentos: --espera-comum-ms só encurta o relógio quando vem um número positivo', () => {
    expect(lerArgumentos(['--dados', 'C:/d', '--geracao', 'g'])).toEqual({ dados: expect.any(String), geracao: 'g', ociosoMs: undefined })
    expect(lerArgumentos(['--dados', 'C:/d', '--geracao', 'g', '--espera-comum-ms', '2000', '--ocioso-ms', '500'])).toMatchObject({ esperaComumMs: 2_000, ociosoMs: 500 })
    expect(lerArgumentos(['--dados', 'C:/d', '--geracao', 'g', '--espera-comum-ms', '-1'])).not.toHaveProperty('esperaComumMs')
  })

  it('sem terminal vivo e sem cliente, a fila do canal segura o serviço; confirmada a entrega, ele sai sozinho', async () => {
    const dados = mkdtempSync(join(tmpdir(), 'houdini-servico-index-'))
    limpar.push(() => rmSync(dados, { recursive: true, force: true }))
    const pty = ptyFalso()
    const saidas: number[] = []
    const s = await iniciarServico({ dados, geracao: 'g', ociosoMs: 200 }, pty.spawn, dados, (c) => saidas.push(c))
    if (!s) throw new Error('o serviço não subiu')
    limpar.push(() => s.encerrar('teste'))
    expect(s.canal.caminho).toMatch(new RegExp(`houdini-canal-${chaveDosDados(dados)}-[0-9a-f]{12}$`))
    const token = readFileSync(arquivosDoServico(dados, PROTOCOLO).token, 'utf8')

    const a = await conectar(nomeDoPipe(dados, PROTOCOLO), token)
    expect(a.ola.capacidades).toEqual(['terminais', 'canal', 'digitar-linha'])
    const { canal } = await a.pedir<{ canal: { caminho: string; ficha: string } }>('abrir', { id: 'T-00000001', arquivo: 'C:/x.exe', argumentos: [], pasta: dados, env: {}, cols: 80, rows: 24, canal: true })
    expect(await mandar(canal.caminho, { tipo: 'gancho', terminal: 'T-00000001', ficha: canal.ficha, evento: { hook_event_name: 'Stop' } })).toEqual({ ok: true })
    pty.controles[0].sair(0)
    await a.pedir('esquecer', { id: 'T-00000001' })
    a.fechar()
    // A fila ainda tem o Stop: bem mais que a ociosidade de 200 ms, e o serviço segue esperando o app.
    await pausa(1_500)
    expect(saidas).toEqual([])

    const b = await conectar(nomeDoPipe(dados, PROTOCOLO), token)
    const eventos: Record<string, unknown>[] = []
    b.aoEvento((e) => void eventos.push(e))
    const entrega = await b.pedir<{ ate: number }>('canalEntregar')
    expect(eventos).toEqual([expect.objectContaining({ t: 'canal', seq: 1, terminal: 'T-00000001', tipo: 'gancho' })])
    b.enviar('canalRecebido', { ate: entrega.ate })
    await pausa(100)
    b.fechar()
    for (let i = 0; i < 40 && !saidas.length; i += 1) await pausa(100)
    expect(saidas).toEqual([0])
  }, 15_000)
})
