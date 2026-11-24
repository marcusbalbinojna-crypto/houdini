// Aceite ao vivo do tracker de uso, opcional porque gasta cota: ORQ_ACEITE_SESSAO=1 npm run aceite -- uso-sessao
// Abre UMA sessão do Claude Code em Haiku 5.5 numa pasta temporária, com as peças reais do app (o --settings gerado
// por gravarSettings com ganchos e statusline, o statusline.cjs, o canal com ficha e o serviço de uso), manda uma
// mensagem curta e confere:
// - AT-U09 / SC5: a cota chega ao serviço pela statusline em até 3 s depois da resposta;
// - SC2: a leitura contra o /usage da mesma sessão (diferença de no máximo 1 ponto);
// - AT-U11: a statusline não imprime nada (a tela não ganha linha) e o Stop chega pelo gancho como antes.
// Apaga a pasta temporária e as transcrições dela no fim.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as pty from 'node-pty'
import { afterAll, describe, expect, it } from 'vitest'
import { cotaNaTela } from '@shared/uso'
import { criarCanal } from '../../src/main/canal/servidor'
import { criarEspelho } from '../../src/main/terminais/espelho'
import { gravarSettings, localizarNode } from '../../src/main/terminais/ganchos'
import { ambienteLimpo, localizarAgente } from '../../src/main/terminais/gerente'
import { criarServicoDeUso } from '../../src/main/uso/servico'
import { executarPedidos } from '../../src/main/uso/varredura'

const APP = resolve(__dirname, '..', '..')
const ligado = process.env.ORQ_ACEITE_SESSAO === '1'
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))
const limpar: (() => void)[] = []
afterAll(async () => {
  // O processo do Claude Code leva um instante para soltar a pasta depois do kill.
  for (const f of limpar.reverse()) {
    try {
      f()
    } catch (erro) {
      console.log(`[aceite sessao] limpeza: ${(erro as Error).message}`)
    }
    await pausa(300)
  }
})

describe.skipIf(!ligado)('aceite ao vivo do tracker de uso (gasta uma mensagem em Haiku)', () => {
  it('cota pela statusline em até 3 s, contra o /usage, sem linha nova na tela', async () => {
    const dados = mkdtempSync(join(tmpdir(), 'orq-aceite-sessao-'))
    const projeto = join(dados, 'projeto')
    mkdirSync(projeto)
    const pastaDasTranscricoes = join(homedir(), '.claude', 'projects', projeto.replace(/[^a-zA-Z0-9]/g, '-'))
    limpar.push(() => rmSync(dados, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }))
    limpar.push(() => rmSync(pastaDasTranscricoes, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }))

    const servico = criarServicoDeUso({ arquivo: join(dados, 'uso.json'), projetos: () => [], catalogo: () => [], ler: async (p) => executarPedidos(p), casaDoCodex: join(dados, 'sem-codex') })
    const ganchos: { evento: string; em: number }[] = []
    const statuslines: { em: number; comCota: boolean }[] = []
    const canal = criarCanal({
      aoGancho: (_t, e) => ganchos.push({ evento: String(e.hook_event_name), em: Date.now() }),
      aoComando: async () => null,
      aoStatusline: (t, conta, d) => {
        statuslines.push({ em: Date.now(), comCota: Boolean(d.rate_limits) })
        servico.lerStatusline(conta, d, t)
      }
    })
    await canal.iniciar()
    limpar.push(() => canal.fechar())
    const terminal = 'T-5e550001'
    const ficha = canal.novaFicha(terminal)
    const node = localizarNode()
    expect(node).toBeTruthy()
    const settings = gravarSettings(join(dados, 'ganchos.json'), node as string, join(APP, 'scripts', 'gancho.cjs'), join(APP, 'scripts', 'statusline.cjs'))
    const claude = localizarAgente('claude')
    expect(claude).toBeTruthy()
    const env = ambienteLimpo(process.env, { ORQ_APP_CANAL: canal.caminho, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha })
    const espelho = criarEspelho(120, 32)
    let tela = ''
    const p = pty.spawn(claude as string, ['--settings', settings, '--model', 'claude-haiku-5-5', 'responda só: ok'], { name: 'xterm-256color', cols: 120, rows: 32, cwd: projeto, env })
    limpar.push(() => p.kill())
    let confiou = false
    p.onData((d) => {
      espelho.escrever(d)
      tela += d
      // Pasta nova: o Claude Code pergunta se confia nela (o padrão é "não").
      if (!confiou && /Enter\s*to\s*confirm/i.test(tela.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, ''))) {
        confiou = true
        setTimeout(() => p.write('\x1b[B'), 500)
        setTimeout(() => p.write('\r'), 1000)
      }
    })

    const inicio = Date.now()
    while (Date.now() - inicio < 90_000 && !ganchos.some((g) => g.evento === 'Stop')) await pausa(200)
    const stop = ganchos.find((g) => g.evento === 'Stop')
    expect(stop, 'o Stop chegou pelo gancho').toBeTruthy()
    while (Date.now() - (stop as { em: number }).em < 5_000 && !statuslines.some((s) => s.comCota)) await pausa(100)
    const comCota = statuslines.find((s) => s.comCota)
    expect(comCota, 'a statusline trouxe rate_limits').toBeTruthy()
    const atraso = (comCota as { em: number }).em - (stop as { em: number }).em
    const cota = cotaNaTela(servico.retrato().cotas, 'claude', Date.now())
    const linhasDepois = (await espelho.linhas()).filter((l) => l.trim())
    console.log(`[aceite sessao] statusline com cota ${atraso} ms depois do Stop (negativo: antes); ${statuslines.length} chamadas`)
    console.log(`[aceite sessao] app: 5 h ${JSON.stringify(cota.cincoHoras)} · semana ${JSON.stringify(cota.semana)}`)
    console.log(`[aceite sessao] rodapé da tela:\n${linhasDepois.slice(-6).join('\n')}`)
    expect(atraso).toBeLessThanOrEqual(3_000)
    // A statusline não imprime: nenhum texto dela na tela.
    expect(linhasDepois.join('\n')).not.toMatch(/rate_limits|T-5e550001|five_hour|seven_day/)

    // SC2: o /usage da mesma sessão.
    p.write('/usage')
    await pausa(600)
    p.write('\r')
    await pausa(5_000)
    const usage = (await espelho.linhas()).join('\n')
    console.log(`[aceite sessao] /usage:\n${usage}`)
    const porcentagens = [...usage.matchAll(/(\d{1,3})\s*%/g)].map((m) => Number(m[1]))
    console.log(`[aceite sessao] porcentagens no /usage: ${porcentagens.join(', ')}`)
    const doApp = [cota.cincoHoras, cota.semana].filter((j) => j.tipo === 'valor').map((j) => Math.round((j as { usadoPct: number }).usadoPct))
    for (const v of doApp) expect(porcentagens.some((u) => Math.abs(u - v) <= 1), `${v}% do app aparece no /usage`).toBe(true)
    p.write('\x1b')
    await pausa(300)
    p.write('/exit\r')
    await pausa(1_500)
  }, 180_000)
})
