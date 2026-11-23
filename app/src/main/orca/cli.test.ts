import { describe, expect, it } from 'vitest'
import { ErroDoOrca, type Execucao, criarCli, orcaIndisponivel } from './cli'

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('criarCli', () => {
  it('acrescenta --json e devolve result', async () => {
    const vistos: string[][] = []
    const orca = criarCli(async (args) => {
      vistos.push(args)
      return { stdout: JSON.stringify({ ok: true, result: { agents: [] } }), falha: null, estourou: false }
    })
    await expect(orca(['agent', 'list'])).resolves.toEqual({ agents: [] })
    expect(vistos).toEqual([['agent', 'list', '--json']])
  })

  it('roda uma chamada por vez, na ordem', async () => {
    const ordem: string[] = []
    let emCurso = 0
    let maximo = 0
    const orca = criarCli(async (args): Promise<Execucao> => {
      emCurso += 1
      maximo = Math.max(maximo, emCurso)
      ordem.push(`inicio ${args[0]}`)
      await pausa(args[0] === 'a' ? 30 : 5)
      ordem.push(`fim ${args[0]}`)
      emCurso -= 1
      return { stdout: '{"ok":true,"result":1}', falha: null, estourou: false }
    })
    await Promise.all([orca(['a']), orca(['b']), orca(['c'])])
    expect(maximo).toBe(1)
    expect(ordem).toEqual(['inicio a', 'fim a', 'inicio b', 'fim b', 'inicio c', 'fim c'])
  })

  it('uma chamada que falha não trava as seguintes', async () => {
    let n = 0
    const orca = criarCli(async () => {
      n += 1
      return n === 1
        ? { stdout: '{"ok":false,"error":{"code":"not_found","message":"sem terminal"}}', falha: 'exit 1', estourou: false }
        : { stdout: '{"ok":true,"result":"ok"}', falha: null, estourou: false }
    })
    await expect(orca(['x'])).rejects.toMatchObject({ codigo: 'not_found', message: 'sem terminal' })
    await expect(orca(['y'])).resolves.toBe('ok')
  })

  it('saída que não é JSON e tempo esgotado viram erro de Orca indisponível', async () => {
    const semResposta = criarCli(async () => ({ stdout: '', falha: 'spawn orca.exe ENOENT', estourou: false }))
    const erro1 = await semResposta(['x']).catch((e) => e)
    expect(erro1).toBeInstanceOf(ErroDoOrca)
    expect(orcaIndisponivel(erro1)).toBe(true)

    const lento = criarCli(async () => ({ stdout: '', falha: 'killed', estourou: true }))
    const erro2 = (await lento(['x'], 50).catch((e) => e)) as ErroDoOrca
    expect(erro2.codigo).toBe('tempo-esgotado')
    expect(orcaIndisponivel(erro2)).toBe(true)
  })

  it('recusa de um pedido não é Orca indisponível', () => {
    expect(orcaIndisponivel(new ErroDoOrca('not_found', 'terminal não encontrado'))).toBe(false)
    expect(orcaIndisponivel(new Error('qualquer'))).toBe(false)
  })
})
