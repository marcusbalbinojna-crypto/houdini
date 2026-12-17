// Mapa do congelamento, seção 4: o detector `repro/detectar-congelamento.js` da task achou no `desempenho.jsonl` real
// as duas fases de 17/12 em que a tela não pintou (17 min e 61 min, até o "Reiniciar o Houdini"). Aqui a mesma regra
// (relato a cada ~10 s, estados chegando, nenhum quadro) roda sobre um trecho sintético que imita aquele dia, e o vigia
// recebe os mesmos relatos: ele tem de agir em ~30 s dentro de cada fase que o detector marca, e em nenhum outro lugar.
import { describe, expect, it } from 'vitest'
import type { RelatoDaTela } from './desempenho'
import { criarVigiaDeQuadros } from './vigiaDeQuadros'

type Linha = { em: string; tela: RelatoDaTela; janelaVisivel: boolean }

const base: RelatoDaTela = { longtasks: 0, msLongtasks: 0, maiorLongtask: 0, estados: 4, conversas: 0, msAteOQuadro: 0 }
const pintando: Partial<RelatoDaTela> = { msAteOQuadro: 60, quadros: 4, visibilidade: 'visible' }
const parada: Partial<RelatoDaTela> = { msAteOQuadro: 0, quadros: 0, visibilidade: 'visible' }
/** Janela atrás de outra ou na bandeja: o Chromium a dá por escondida e espaça o relato para 1 por minuto. */
const escondida: Partial<RelatoDaTela> = { msAteOQuadro: 0, quadros: 0, visibilidade: 'hidden' }

/** Um relato a cada `passoS` segundos de `de` até `ate` (inclusive). */
function trecho(de: string, ate: string, passoS: number, tela: Partial<RelatoDaTela>, janelaVisivel = true): Linha[] {
  const linhas: Linha[] = []
  for (let t = Date.parse(de); t <= Date.parse(ate); t += passoS * 1000) linhas.push({ em: new Date(t).toISOString(), tela: { ...base, ...tela }, janelaVisivel })
  return linhas
}

/** O dia 17/12 em UTC, como o mapa conta (seção 2). */
const dia: Linha[] = [
  // 12:27→12:43: volta da suspensão, página escondida, relatos de 60 s e nenhum quadro.
  ...trecho('2026-12-17T12:27:00.000Z', '2026-12-17T12:43:00.000Z', 60, escondida),
  ...trecho('2026-12-17T12:43:09.851Z', '2026-12-17T13:56:29.851Z', 10, pintando),
  // Congelamento 1: 17 min visível sem quadro; depois o Marcus deixa a janela atrás de outra; às 14:21 reinicia.
  ...trecho('2026-12-17T13:56:39.851Z', '2026-12-17T14:14:04.277Z', 10, parada),
  ...trecho('2026-12-17T14:15:04.277Z', '2026-12-17T14:21:04.277Z', 60, escondida),
  ...trecho('2026-12-17T14:22:10.457Z', '2026-12-17T15:26:00.000Z', 10, pintando),
  // 15:26→15:35: o PC inteiro trava e reinicia, sem linha.
  ...trecho('2026-12-17T15:35:18.449Z', '2026-12-17T15:54:58.449Z', 10, pintando),
  // Congelamento 2: 61 min visível sem quadro, até o reinício das 16:56.
  ...trecho('2026-12-17T15:55:08.449Z', '2026-12-17T16:56:05.949Z', 10, parada),
  ...trecho('2026-12-17T16:56:33.088Z', '2026-12-17T17:10:03.088Z', 10, pintando),
  // Minimizado à noite: o main não manda estado (a janela não está na tela) e a página fica escondida; os relatos
  // seguem a 10 s por 5 min antes de o Chromium espaçá-los.
  ...trecho('2026-12-17T17:10:13.088Z', '2026-12-17T17:15:13.088Z', 10, { ...escondida, estados: 0 }, false),
  ...trecho('2026-12-17T17:16:13.088Z', '2026-12-17T17:40:13.088Z', 60, { ...escondida, estados: 0 }, false)
]

/** A regra do `detectar-congelamento.js`: relato a ≤ 15 s do anterior, sem quadro, por pelo menos `minimoMin`. */
function detectar(linhas: Linha[], minimoMin: number): { de: string; ate: string; estados: number }[] {
  const fases: { de: string; ate: string; relatos: number; estados: number }[] = []
  let atual: (typeof fases)[number] | null = null
  let ultimo: number | null = null
  for (const o of linhas) {
    const t = Date.parse(o.em)
    const passo = ultimo === null ? 10 : (t - ultimo) / 1000
    ultimo = t
    const semQuadro = o.tela.msAteOQuadro === 0
    if (semQuadro && passo <= 15) {
      if (!atual) atual = { de: o.em, ate: o.em, relatos: 0, estados: 0 }
      atual.ate = o.em
      atual.relatos += 1
      atual.estados += o.tela.estados
    } else if (!semQuadro) {
      if (atual) fases.push(atual)
      atual = null
    }
  }
  if (atual) fases.push(atual)
  return fases.filter((f) => f.relatos * 10 >= minimoMin * 60 && f.estados > 0).map(({ de, ate, estados }) => ({ de, ate, estados }))
}

describe('vigia de quadros contra o detector do congelamento (mapa, seção 4)', () => {
  it('o detector marca as duas fases do dia sintético, e o vigia age nos primeiros ~30 s de cada uma e em nenhum outro lugar', () => {
    const fases = detectar(dia, 3)
    // A regra do detector, rodando no trecho sintético, acha o mesmo que achou no arquivo real.
    expect(fases.map((f) => [f.de, f.ate])).toEqual([
      ['2026-12-17T13:56:39.851Z', '2026-12-17T14:13:59.851Z'],
      ['2026-12-17T15:55:08.449Z', '2026-12-17T16:55:58.449Z']
    ])

    let t = 0
    let janelaVisivel = true
    const acoes: { em: number; acao: string }[] = []
    const vigia = criarVigiaDeQuadros({
      janelaVisivel: () => janelaVisivel,
      invalidar: () => acoes.push({ em: t, acao: 'invalidar' }),
      recriarJanela: () => acoes.push({ em: t, acao: 'recriar-janela' }),
      ultimoRecurso: () => acoes.push({ em: t, acao: 'ultimo-recurso' }),
      registrar: () => undefined,
      agora: () => t
    })
    for (const linha of dia) {
      t = Date.parse(linha.em)
      janelaVisivel = linha.janelaVisivel
      vigia.aoRelato(linha.tela)
    }

    // Os três degraus em cada fase, na ordem.
    expect(acoes.map((a) => a.acao)).toEqual(['invalidar', 'recriar-janela', 'ultimo-recurso', 'invalidar', 'recriar-janela', 'ultimo-recurso'])
    for (const [i, fase] of fases.entries()) {
      const daFase = acoes.slice(i * 3, i * 3 + 3)
      const inicio = Date.parse(fase.de)
      // O primeiro degrau em até ~30 s da fase (o relato de 13:56:39 já cobre os 10 s anteriores); os três em ~90 s,
      // no lugar dos 17 e 61 min que o Marcus esperou até reiniciar à mão.
      expect(daFase[0].em - inicio).toBeLessThanOrEqual(30_000)
      expect(daFase[2].em - inicio).toBeLessThanOrEqual(90_000)
      for (const a of daFase) expect(a.em).toBeLessThanOrEqual(Date.parse(fase.ate))
    }
    // Nenhuma ação fora das fases: nem na página escondida da manhã, nem atrás de outra janela, nem minimizada.
    for (const a of acoes) expect(fases.some((f) => a.em >= Date.parse(f.de) && a.em <= Date.parse(f.ate))).toBe(true)
  })
})
