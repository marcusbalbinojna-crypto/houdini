// Aceite das Tarefas programadas (U3) contra o Claude Code real, no projeto de rascunho registrado no Orca (padrão
// "orq-probe"), com o relógio injetado: a hora "de agora" é a do teste, e o resto (sessão, ganchos, leitura do
// RESULTADO, encerramento, tempo máximo) é o de verdade. O tarefas.json e o catálogo ficam numa pasta temporária;
// nada do app instalado nem dos dados do Marcus é tocado. Gasta cota (Ultra Econômico) e leva uns 8 minutos, por
// causa do tempo máximo de 5 min do AT-T13.
// Rodar: npm run aceite -- tarefas
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as pty from 'node-pty'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Projeto } from '@shared/protocolo'
import { MENSAGEM_DOS_CAMPOS_DO_CRON, MENSAGEM_SEM_COMPUTER_USE, type Disparo, type ProgramadaNaTela } from '@shared/tarefas'
import { type Motor, criarMotor } from '../../src/main/estado'
import { criarCli } from '../../src/main/orca/cli'
import type { AvisoDaTarefa } from '../../src/main/tarefas/relogio'
import { type Tarefas, criarTarefas } from '../../src/main/tarefas/servico'
import { criarCatalogo } from '../../src/main/terminais/catalogo'
import { gravarSettings, localizarNode } from '../../src/main/terminais/ganchos'
import type { Spawn } from '../../src/main/terminais/gerente'
import { type SessoesDoApp, criarSessoesDoApp } from '../../src/main/terminais/sessoesDoApp'

const NOME_DO_PROJETO = process.env.ORQ_ACEITE_PROJETO || 'orq-probe'
const RAIZ = resolve(__dirname, '..', '..', '..')
const dados = mkdtempSync(join(tmpdir(), 'orq-aceite-tarefas-'))
let guardados: Projeto[] = []
let terminais: SessoesDoApp | null = null
let motor: Motor
let projeto: Projeto
/** A hora "de agora" para as Tarefas. */
let agora = 0
const avisos: AvisoDaTarefa[] = []
const abertas: Tarefas[] = []

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Hoje (ou `dias` depois) na hora local h:m. */
function dia(dias: number, h: number, m = 0): number {
  const d = new Date()
  d.setDate(d.getDate() + dias)
  d.setHours(h, m, 0, 0)
  return d.getTime()
}

async function ate<T>(descricao: string, condicao: () => T | null | undefined | false, limiteMs: number): Promise<T> {
  const inicio = Date.now()
  while (Date.now() - inicio < limiteMs) {
    await motor.ciclo()
    const valor = condicao()
    if (valor) return valor
    await pausa(250)
  }
  throw new Error(`não aconteceu em ${limiteMs / 1000} s: ${descricao}`)
}

/** Uma instância das Tarefas como o index.ts monta, com o relógio do teste e o mesmo tarefas.json. */
function abrirTarefas(iniciadoEm: number, ligadoEm: number): Tarefas {
  let t: Tarefas | null = null
  t = criarTarefas({
    arquivo: join(dados, 'tarefas.json'),
    agora: () => agora,
    iniciadoEm,
    ligadoEm,
    sessoes: () => {
      const s = terminais
      return s ? { abrir: (p, d) => s.abrirTarefa(p, d), situacao: (id) => s.situacaoDaTarefa(id), encerrar: (id) => s.encerrarTarefa(id) } : null
    },
    projetos: () => motor.projetos().map((p) => p.id),
    login: { api: { setLoginItemSettings: () => undefined, getLoginItemSettings: () => ({ openAtLogin: false }) }, empacotado: false, caminho: process.execPath, preferencia: () => null },
    notificar: (a) => avisos.push(a),
    aoMudar: () => motor.marcarApp(),
    log: (m) => console.log(`[tarefas] ${m}`)
  })
  abertas.push(t)
  return t
}

const dadosDaTarefa = (extra: Record<string, unknown> = {}) => ({
  nome: 'Aceite',
  pedido: 'Teste de aceite das Tarefas do Houdini. Não crie nem edite arquivos. Responda só com a linha pedida abaixo, com o resumo "teste de aceite".',
  projetoId: projeto.id,
  horario: '0 8 * * *',
  gasto: 'ultra-economico',
  ativa: true,
  computerUse: false,
  apps: [],
  atalhosDeSistema: false,
  tempoMaximoMin: 5,
  ...extra
})

const daTela = (t: Tarefas, id: string): ProgramadaNaTela => t.retrato().programadas.find((p) => p.id === id) as ProgramadaNaTela
const ultimo = (t: Tarefas, id: string): Disparo => daTela(t, id).disparos[0]

beforeAll(async () => {
  const node = localizarNode()
  if (!node) throw new Error('node não está no PATH')
  const settings = gravarSettings(join(dados, 'ganchos.json'), node, join(RAIZ, 'app', 'scripts', 'gancho.cjs'))
  motor = criarMotor({
    orca: criarCli(),
    raizDoRepo: RAIZ,
    app: () => terminais,
    janelaVisivel: () => true,
    janelaEmFoco: () => false,
    emitirEstado: () => undefined,
    emitirConversa: () => undefined,
    notificar: () => undefined,
    projetosGuardados: { ler: () => guardados, gravar: (p) => (guardados = p) },
    log: (m) => console.log(`[motor] ${m}`)
  })
  terminais = await criarSessoesDoApp({
    spawn: pty.spawn as unknown as Spawn,
    catalogo: criarCatalogo(join(dados, 'sessoes.json')),
    settings,
    emitirDados: () => undefined,
    aoMudar: () => {
      motor.marcarApp()
      for (const t of abertas) t.aoMudarSessoes()
    },
    projeto: (id) => motor.projetos().find((p) => p.id === id),
    vinculoDoTerminal: (t, k) => motor.vinculoDoTerminal(t, k),
    registrarEvento: (c, k, e) => motor.registrarEvento(c, k, e),
    argumentosExtras: () => [],
    limiteDeWorkers: () => 8,
    log: (m) => console.log(`[app] ${m}`)
  })
  await motor.ciclo()
  const achado = motor.projetos().find((p) => p.nome === NOME_DO_PROJETO)
  if (!achado) throw new Error(`projeto "${NOME_DO_PROJETO}" não está registrado no Orca`)
  projeto = achado
}, 60_000)

afterAll(async () => {
  for (const t of abertas) t.parar()
  terminais?.encerrarTodos()
  await pausa(1500)
  terminais?.fechar()
  console.log('avisos:', JSON.stringify(avisos.map((a) => [a.titulo, a.corpo])))
})

describe('aceite das Tarefas programadas', () => {
  it('AT-T01 / AT-T02: cria com atalho; cron inválido e computer use são recusados com a mensagem do campo', () => {
    agora = dia(0, 7)
    const t = abrirTarefas(agora, agora - 3_600_000)
    t.iniciar()
    const r = t.salvar(null, dadosDaTarefa())
    expect(r.ok).toBe(true)
    expect(daTela(t, r.programada as string).proximo).toBe(new Date(dia(0, 8)).toISOString())
    expect(t.salvar(null, dadosDaTarefa({ horario: '8 * *' })).erros?.horario).toBe(MENSAGEM_DOS_CAMPOS_DO_CRON)
    expect(t.salvar(null, dadosDaTarefa({ computerUse: true })).erros?.computerUse).toBe(MENSAGEM_SEM_COMPUTER_USE)
    t.apagar(r.programada as string)
    t.parar()
  })

  it('AT-T03: no horário, abre a sessão, lê o RESULTADO, encerra a sessão e avisa "feito"', async () => {
    agora = dia(0, 7, 59)
    const t = abrirTarefas(agora, agora - 3_600_000)
    t.iniciar()
    const id = t.salvar(null, dadosDaTarefa({ nome: 'Aceite T03' })).programada as string
    agora = dia(0, 8, 0) + 20_000
    t.conferir()
    const d = ultimo(t, id)
    expect(d).toMatchObject({ estado: 'rodando', atrasoMin: 0, previstoPara: new Date(dia(0, 8)).toISOString() })
    expect(d.sessao).toMatch(/^T-[0-9a-f]{8}$/)
    expect(motor.estado().sessoes.find((s) => s.id === d.sessao)).toMatchObject({ papelNoApp: 'tarefa', titulo: 'Tarefa: Aceite T03' })
    const fim = await ate('o resultado', () => (ultimo(t, id).estado !== 'rodando' ? ultimo(t, id) : null), 180_000)
    expect(fim).toMatchObject({ estado: 'feito' })
    expect(fim.resumo).toContain('teste de aceite')
    await ate('a sessão encerrada', () => motor.estado().sessoes.find((s) => s.id === d.sessao)?.encerrada, 20_000)
    expect(avisos.filter((a) => a.disparo === d.id).map((a) => a.corpo)).toEqual(['feito'])
    t.apagar(id)
    t.parar()
  }, 240_000)

  it('AT-T07: aberto só no dia seguinte, antes do horário: o de ontem fica "pulado (o Houdini estava fechado)" e nada roda', () => {
    agora = dia(-1, 7)
    const a = abrirTarefas(agora, agora - 3_600_000)
    a.iniciar()
    const id = a.salvar(null, dadosDaTarefa({ nome: 'Aceite T07' })).programada as string
    a.parar()
    agora = dia(0, 7, 30)
    const b = abrirTarefas(agora, agora - 600_000)
    b.iniciar()
    expect(daTela(b, id).disparos.map((d) => [d.estado, d.motivo])).toEqual([['pulado', 'o Houdini estava fechado']])
    expect(avisos.at(-1)).toMatchObject({ titulo: 'Aceite T07', corpo: 'pulada (o Houdini estava fechado)', programada: id })
    b.apagar(id)
    b.parar()
  })

  it('AT-T06: fechado no horário de hoje e aberto 2 h depois: roda atrasada, com o atraso e o motivo', async () => {
    agora = dia(0, 7)
    const a = abrirTarefas(agora, agora - 3_600_000)
    a.iniciar()
    const id = a.salvar(null, dadosDaTarefa({ nome: 'Aceite T06' })).programada as string
    a.parar()
    agora = dia(0, 10)
    const b = abrirTarefas(agora, dia(0, 6))
    b.iniciar()
    expect(ultimo(b, id)).toMatchObject({ estado: 'rodando', atrasoMin: 120, motivo: 'o Houdini estava fechado' })
    const fim = await ate('o resultado', () => (ultimo(b, id).estado !== 'rodando' ? ultimo(b, id) : null), 180_000)
    expect(fim.estado).toBe('feito')
    expect(avisos.at(-1)?.corpo).toBe('atrasada e feita (2h00 de atraso: o Houdini estava fechado)')
    b.apagar(id)
    b.parar()
  }, 240_000)

  it('AT-T13 / AT-T15: sem ninguém para responder, "precisa de você"; o horário seguinte espera; no tempo máximo, encerra', async () => {
    agora = dia(0, 7, 59)
    const t = abrirTarefas(agora, agora - 3_600_000)
    t.iniciar()
    const pedido = 'Teste de aceite. Use a ferramenta AskUserQuestion para perguntar qual cor o usuário prefere (azul ou verde) e espere a resposta. Não faça mais nada.'
    const id = t.salvar(null, dadosDaTarefa({ nome: 'Aceite T13', pedido, horario: '* * * * *' })).programada as string
    agora = dia(0, 8, 0) + 5_000
    t.conferir()
    const d = ultimo(t, id)
    expect(d.estado).toBe('rodando')
    await ate('precisa de você', () => ultimo(t, id).estado === 'precisa-de-voce', 180_000)
    expect(avisos.some((a) => a.disparo === d.id && a.corpo === 'precisa de você')).toBe(true)
    // AT-T15: o horário seguinte (08:01, 08:02) espera a execução em curso; nenhum disparo novo.
    agora = dia(0, 8, 2) + 5_000
    t.conferir()
    expect(daTela(t, id).disparos).toHaveLength(1)
    // R5: no tempo máximo (5 min de verdade desde a abertura), a sessão é encerrada.
    const fim = await ate('parada pelo tempo', () => (ultimo(t, id).estado === 'parado-pelo-tempo' ? ultimo(t, id) : null), 6 * 60_000)
    expect(fim.fim).not.toBeNull()
    await ate('a sessão encerrada', () => motor.estado().sessoes.find((s) => s.id === d.sessao)?.encerrada, 20_000)
    expect(avisos.filter((a) => a.disparo === d.id).map((a) => a.corpo)).toEqual(['precisa de você', 'parada pelo tempo máximo'])
    t.pausar(id, false)
    t.apagar(id)
    t.parar()
  }, 9 * 60_000)
})
