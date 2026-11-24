import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ErroDoOrca } from './cli'
import { SEM_CONVERSA, identificar } from './identificar'
import { MARCA_DE_CORTE, pastaDasTranscricoes } from './transcricao'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const ids = {
  certa: 'c415ec89-a637-4c9d-9da9-aead5530c835',
  outra: '62504849-0000-4000-8000-000000000001',
  citacao: '7ad952b4-0000-4000-8000-000000000002',
  irma: '87bb493c-0000-4000-8000-000000000003'
}

const usuario = (texto: string, extra: Record<string, unknown> = {}) => JSON.stringify({ type: 'user', message: { role: 'user', content: texto }, ...extra })
const agente = (texto: string, extra: Record<string, unknown> = {}) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: texto }] }, ...extra })
const ferramenta = () => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: {} }] } })
const resultado = () => JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } })
const sistema = () => JSON.stringify({ type: 'system', subtype: 'turn_duration', durationMs: 10 })

const PEDIDO = 'Teste descartável do passo 0. Não use nenhuma ferramenta e não edite nada. Responda apenas: PASSO0-SAIR-ORCA-7341'
const RESPOSTA = 'PASSO0-SAIR-ORCA-7341'

function montar(arquivos: Record<string, string[]>, entradas: { kind: string; role: string; text: string }[] | 'sem-transcricao' = [
  { kind: 'message', role: 'user', text: PEDIDO },
  { kind: 'message', role: 'assistant', text: '' },
  { kind: 'message', role: 'assistant', text: RESPOSTA }
]) {
  const casa = mkdtempSync(join(tmpdir(), 'orq-identificar-'))
  pastas.push(casa)
  const workspace = 'C:/Users/<usuario>/Documents/Projetos/orquestrador'
  const pasta = pastaDasTranscricoes(workspace, casa)
  mkdirSync(pasta, { recursive: true })
  let tempo = 1_700_000_000
  for (const [id, linhas] of Object.entries(arquivos)) {
    const arquivo = join(pasta, `${id}.jsonl`)
    writeFileSync(arquivo, `${linhas.join('\n')}\n`)
    tempo += 10
    utimesSync(arquivo, tempo, tempo)
  }
  const chamadas: string[][] = []
  const orca = async <T,>(args: string[]): Promise<T> => {
    chamadas.push(args)
    if (entradas === 'sem-transcricao') throw new ErroDoOrca('agent_no_transcript', 'no transcript yet')
    return { entries: entradas } as T
  }
  const sessao = { id: '3d36d0f0-4c8c-43eb-baeb-5a9c5ffa4407', worktreeId: `r1::${workspace}` }
  return { casa, orca, sessao, chamadas }
}

describe('identificar a sessão do Claude Code de uma sessão do Orca (Decisão 26)', () => {
  it('acha a única transcrição que tem o pedido e termina com a resposta, mesmo com registros de sistema no fim', async () => {
    const m = montar({
      [ids.certa]: [usuario(PEDIDO), ferramenta(), resultado(), agente(RESPOSTA), sistema()],
      [ids.outra]: [usuario('outro pedido'), agente('outra resposta')]
    })
    const candidatas = await identificar(m.orca, m.sessao, null, { casa: m.casa })
    expect(candidatas.map((c) => c.claudeSessionId)).toEqual([ids.certa])
    expect(candidatas[0]).toMatchObject({ primeira: PEDIDO, ultima: RESPOSTA })
    expect(m.chamadas[0]).toEqual(['agent', 'read', `orca_session_id:${m.sessao.id}`, '--limit', '100'])
  })

  it('a transcrição que só cita o texto (outra sessão falando dele) não conta (passo 0)', async () => {
    const m = montar({
      [ids.certa]: [usuario(PEDIDO), agente(RESPOSTA)],
      [ids.citacao]: [usuario(`Veja: "${PEDIDO}"`), agente(`Ela respondeu ${RESPOSTA} e terminou.`), usuario(PEDIDO), agente('Achei.')]
    })
    expect((await identificar(m.orca, m.sessao, null, { casa: m.casa })).map((c) => c.claudeSessionId)).toEqual([ids.certa])
  })

  it('nenhuma candidata: lista vazia, para o motor recusar antes de fechar (AT-S15)', async () => {
    const m = montar({ [ids.outra]: [usuario('outro pedido'), agente(RESPOSTA)] })
    expect(await identificar(m.orca, m.sessao, null, { casa: m.casa })).toEqual([])
  })

  it('duas candidatas iguais: devolve as duas, da mais nova para a mais antiga; nunca escolhe (S2)', async () => {
    const m = montar({
      [ids.certa]: [usuario(PEDIDO), agente(RESPOSTA)],
      [ids.irma]: [usuario(PEDIDO), agente(RESPOSTA)]
    })
    expect((await identificar(m.orca, m.sessao, null, { casa: m.casa })).map((c) => c.claudeSessionId)).toEqual([ids.irma, ids.certa])
    // A pista do plugin só ordena: a dela vem primeiro, as outras continuam.
    expect((await identificar(m.orca, m.sessao, ids.certa, { casa: m.casa })).map((c) => c.claudeSessionId)).toEqual([ids.certa, ids.irma])
  })

  it('pista que não passa nos filtros não entra', async () => {
    const m = montar({ [ids.certa]: [usuario(PEDIDO), agente(RESPOSTA)], [ids.outra]: [usuario('x'), agente('y')] })
    expect((await identificar(m.orca, m.sessao, ids.outra, { casa: m.casa })).map((c) => c.claudeSessionId)).toEqual([ids.certa])
  })

  it('mensagem cortada pelo Orca casa pelo começo', async () => {
    const longa = `${'Relatório do fechamento com acentuação e "aspas": '.repeat(40)}fim`
    const m = montar({ [ids.certa]: [usuario(PEDIDO), agente(longa)] }, [
      { kind: 'message', role: 'user', text: PEDIDO },
      { kind: 'message', role: 'assistant', text: `${longa.slice(0, 1200)}${MARCA_DE_CORTE}` }
    ])
    expect((await identificar(m.orca, m.sessao, null, { casa: m.casa })).map((c) => c.claudeSessionId)).toEqual([ids.certa])
  })

  it('subagente (sidechain) com a mesma última mensagem não engana', async () => {
    const m = montar({ [ids.certa]: [usuario(PEDIDO), agente(RESPOSTA), agente('resposta do subagente', { isSidechain: true })] })
    expect((await identificar(m.orca, m.sessao, null, { casa: m.casa })).map((c) => c.claudeSessionId)).toEqual([ids.certa])
  })

  it('sessão sem conversa no Orca recusa (AT-S15)', async () => {
    const sem = montar({}, 'sem-transcricao')
    await expect(identificar(sem.orca, sem.sessao, null, { casa: sem.casa })).rejects.toThrow(SEM_CONVERSA)
    const vazia = montar({}, [{ kind: 'message', role: 'assistant', text: 'oi' }])
    await expect(identificar(vazia.orca, vazia.sessao, null, { casa: vazia.casa })).rejects.toThrow(SEM_CONVERSA)
  })

  it('pasta de transcrições inexistente: nenhuma candidata', async () => {
    const m = montar({})
    rmSync(pastaDasTranscricoes('C:/Users/<usuario>/Documents/Projetos/orquestrador', m.casa), { recursive: true })
    expect(await identificar(m.orca, m.sessao, null, { casa: m.casa })).toEqual([])
  })
})
