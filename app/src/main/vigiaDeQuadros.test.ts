import { describe, expect, it, vi } from 'vitest'
import type { RelatoDaTela } from './desempenho'
import { AVISO_DA_TELA_PARADA, type DepsDoUltimoRecurso, type ModoDoUltimoRecurso, criarUltimoRecurso, criarVigiaDeQuadros } from './vigiaDeQuadros'

/** Relato da tela parada: visível, estados chegando, nenhum quadro. */
const parada = (extra: Partial<RelatoDaTela> = {}): RelatoDaTela => ({
  longtasks: 0,
  msLongtasks: 0,
  maiorLongtask: 0,
  estados: 5,
  conversas: 0,
  msAteOQuadro: 0,
  visibilidade: 'visible',
  quadros: 0,
  ...extra
})
const pintando = (extra: Partial<RelatoDaTela> = {}): RelatoDaTela => parada({ msAteOQuadro: 40, quadros: 5, ...extra })

/** Vigia com relógio falso: `relatar` avança 10 s (a cadência da tela) e entrega o relato. */
function montar(opcoes: { janelaVisivel?: () => boolean } = {}) {
  let t = Date.parse('2026-12-17T15:55:00Z')
  const acoes: string[] = []
  const diario: Record<string, unknown>[] = []
  const vigia = criarVigiaDeQuadros({
    janelaVisivel: opcoes.janelaVisivel ?? (() => true),
    invalidar: () => acoes.push('invalidar'),
    recriarJanela: () => acoes.push('recriar-janela'),
    ultimoRecurso: () => acoes.push('ultimo-recurso'),
    registrar: (tipo, dados) => diario.push({ tipo, ...dados }),
    agora: () => t
  })
  const relatar = (relato: RelatoDaTela, passoMs = 10_000) => {
    t += passoMs
    vigia.aoRelato(relato)
  }
  const varios = (n: number, relato: RelatoDaTela, passoMs = 10_000) => {
    for (let i = 0; i < n; i += 1) relatar(relato, passoMs)
  }
  return { vigia, acoes, diario, relatar, varios }
}

describe('vigia de quadros (mapa do congelamento, seção 5 B)', () => {
  it('sobe um degrau a cada ~30 s sem quadro, na ordem: invalidar, recriar a janela, último recurso', () => {
    const { vigia, acoes, diario, relatar, varios } = montar()
    relatar(pintando())
    // 2 relatos parados = 20 s: ainda não.
    varios(2, parada())
    expect(acoes).toEqual([])
    relatar(parada())
    expect(acoes).toEqual(['invalidar'])
    expect(vigia.degrau()).toBe(1)
    // Espera outros 30 s antes do próximo.
    varios(2, parada())
    expect(acoes).toEqual(['invalidar'])
    relatar(parada())
    expect(acoes).toEqual(['invalidar', 'recriar-janela'])
    varios(3, parada())
    expect(acoes).toEqual(['invalidar', 'recriar-janela', 'ultimo-recurso'])
    // Depois do último, não repete: a tela parada por mais uma hora não empilha avisos nem reinícios.
    varios(360, parada())
    expect(acoes).toEqual(['invalidar', 'recriar-janela', 'ultimo-recurso'])
    // Cada degrau vai ao diário, com o tempo sem quadro e os estados que chegaram.
    expect(diario).toEqual([
      { tipo: 'vigia', degrau: 1, acao: 'invalidar', semQuadroMs: 30_000, estados: 15 },
      { tipo: 'vigia', degrau: 2, acao: 'recriar-janela', semQuadroMs: 30_000, estados: 15 },
      { tipo: 'vigia', degrau: 3, acao: 'ultimo-recurso', semQuadroMs: 30_000, estados: 15 }
    ])
  })

  it('para de subir quando os quadros voltam, e grava a volta', () => {
    const { vigia, acoes, diario, relatar, varios } = montar()
    relatar(pintando())
    varios(3, parada())
    expect(acoes).toEqual(['invalidar'])
    // O invalidate resolveu: o quadro saiu.
    relatar(pintando())
    expect(vigia.degrau()).toBe(0)
    varios(2, parada())
    relatar(pintando())
    varios(2, parada())
    expect(acoes).toEqual(['invalidar'])
    expect(diario.at(-1)).toEqual({ tipo: 'vigia', acao: 'quadros-voltaram', depoisDoDegrau: 1, quadros: 5 })
    // Um congelamento novo começa do degrau 1 outra vez.
    varios(3, parada())
    expect(acoes).toEqual(['invalidar', 'invalidar'])
  })

  it('volta dos quadros depois de recriar a janela também zera', () => {
    const { vigia, acoes, relatar, varios } = montar()
    relatar(pintando())
    varios(6, parada())
    expect(acoes).toEqual(['invalidar', 'recriar-janela'])
    // A janela nova demora a carregar: o primeiro relato dela vem 25 s depois e já pinta.
    relatar(pintando(), 25_000)
    expect(vigia.degrau()).toBe(0)
    varios(2, parada())
    expect(acoes).toEqual(['invalidar', 'recriar-janela'])
  })

  it('nenhum disparo com a página escondida (hidden)', () => {
    const { acoes, relatar, varios } = montar()
    relatar(pintando())
    varios(400, parada({ visibilidade: 'hidden' }))
    expect(acoes).toEqual([])
  })

  it('nenhum disparo com a janela minimizada ou escondida pelo main, mesmo com a tela dizendo visible', () => {
    let visivel = false
    const { acoes, relatar, varios } = montar({ janelaVisivel: () => visivel })
    relatar(pintando())
    varios(400, parada())
    expect(acoes).toEqual([])
    // Restaurada e parada: aí sim, a sequência começa da restauração.
    visivel = true
    varios(2, parada())
    expect(acoes).toEqual([])
    relatar(parada())
    expect(acoes).toEqual(['invalidar'])
  })

  it('nenhum disparo sem estado chegando: nenhum quadro foi pedido', () => {
    const { acoes, relatar, varios } = montar()
    relatar(pintando())
    varios(400, parada({ estados: 0 }))
    expect(acoes).toEqual([])
  })

  it('janelas sem estado no meio não quebram nem somam a sequência', () => {
    const { acoes, relatar, varios } = montar()
    relatar(pintando())
    varios(2, parada())
    varios(5, parada({ estados: 0 }))
    expect(acoes).toEqual([])
    relatar(parada())
    expect(acoes).toEqual(['invalidar'])
  })

  it('a página escondida no meio quebra a sequência; o degrau já dado fica', () => {
    const { vigia, acoes, relatar, varios } = montar()
    relatar(pintando())
    varios(3, parada())
    expect(acoes).toEqual(['invalidar'])
    varios(2, parada())
    relatar(parada({ visibilidade: 'hidden' }))
    varios(2, parada())
    expect(acoes).toEqual(['invalidar'])
    expect(vigia.degrau()).toBe(1)
    relatar(parada())
    expect(acoes).toEqual(['invalidar', 'recriar-janela'])
  })

  it('relato fora da cadência de 10 s (página espaçada pelo Chromium) não conta', () => {
    const { acoes, relatar, varios } = montar()
    relatar(pintando())
    // Um por minuto: a página está escondida para o Chromium, mesmo que o relato diga outra coisa.
    varios(60, parada(), 60_000)
    expect(acoes).toEqual([])
  })

  it('o relato antigo (sem visibilidade nem quadros) nunca dispara, e o tempo até o quadro dele ainda zera o degrau', () => {
    const { vigia, acoes, relatar, varios } = montar()
    const antigo = (msAteOQuadro: number): RelatoDaTela => ({ longtasks: 0, msLongtasks: 0, maiorLongtask: 0, estados: 5, conversas: 0, msAteOQuadro })
    relatar(pintando())
    varios(3, parada())
    expect(vigia.degrau()).toBe(1)
    varios(100, antigo(0))
    expect(acoes).toEqual(['invalidar'])
    relatar(antigo(30))
    expect(vigia.degrau()).toBe(0)
  })

  it('uma ação que lança vai ao diário e não derruba o vigia', () => {
    const diario: Record<string, unknown>[] = []
    let t = 0
    const vigia = criarVigiaDeQuadros({
      janelaVisivel: () => true,
      invalidar: () => {
        throw new Error('janela destruída')
      },
      recriarJanela: () => undefined,
      ultimoRecurso: () => undefined,
      registrar: (tipo, dados) => diario.push({ tipo, ...dados }),
      agora: () => t
    })
    for (let i = 0; i < 4; i += 1) {
      t += 10_000
      vigia.aoRelato(i === 0 ? pintando() : parada())
    }
    expect(diario.at(-1)).toEqual({ tipo: 'vigia', degrau: 1, acao: 'invalidar', erro: 'janela destruída' })
    expect(vigia.degrau()).toBe(1)
  })
})

describe('último recurso do vigia (degrau 3)', () => {
  function montar(modo: ModoDoUltimoRecurso, dentro: number, opcoes: { notificacao?: boolean; reinicioDa?: boolean } = {}) {
    const avisos: { titulo: string; corpo: string }[] = []
    const cliques: (() => void)[] = []
    const reinicios: boolean[] = []
    const diario: Record<string, unknown>[] = []
    const deps: DepsDoUltimoRecurso = {
      modo: () => modo,
      trabalhandoDentroDoApp: () => dentro,
      avisar: (aviso, aoClicar) => {
        avisos.push(aviso)
        cliques.push(aoClicar)
        return opcoes.notificacao ?? true
      },
      reiniciar: vi.fn(async (jaConfirmado: boolean) => {
        reinicios.push(jaConfirmado)
        return opcoes.reinicioDa ?? true
      }),
      registrar: (tipo, dados) => diario.push({ tipo, ...dados })
    }
    return { recurso: criarUltimoRecurso(deps), avisos, cliques, reinicios, diario }
  }

  it('modo aviso: mostra a notificação e não reinicia sozinho; o clique chama o reiniciar da bandeja, com a pergunta', async () => {
    const { recurso, avisos, cliques, reinicios, diario } = montar('aviso', 0)
    expect(recurso()).toBe('aviso')
    expect(avisos).toEqual([AVISO_DA_TELA_PARADA])
    expect(AVISO_DA_TELA_PARADA.corpo).toBe('A tela do Houdini parou de desenhar. Clique para reiniciar.')
    expect(reinicios).toEqual([])
    cliques[0]()
    await Promise.resolve()
    // jaConfirmado falso: o mesmo caminho do menu, que pergunta se houver agente dentro do app.
    expect(reinicios).toEqual([false])
    expect(diario).toContainEqual({ tipo: 'vigia', acao: 'aviso', modo: 'aviso', trabalhandoDentroDoApp: 0, mostrou: true })
    expect(diario).toContainEqual({ tipo: 'vigia', acao: 'reiniciar', origem: 'clique-no-aviso' })
  })

  it('modo aviso com agente trabalhando também só avisa', () => {
    const { recurso, avisos, reinicios } = montar('aviso', 2)
    expect(recurso()).toBe('aviso')
    expect(avisos).toHaveLength(1)
    expect(reinicios).toEqual([])
  })

  it('modo automático sem agente dentro do app: reinicia sem a pergunta e sem aviso', async () => {
    const { recurso, avisos, reinicios, diario } = montar('automatico', 0)
    expect(recurso()).toBe('reinicio')
    expect(avisos).toEqual([])
    expect(reinicios).toEqual([true])
    expect(diario).toContainEqual({ tipo: 'vigia', acao: 'reiniciar', origem: 'automatico' })
  })

  it('modo automático com agente trabalhando dentro do app: avisa em vez de reiniciar; o clique reinicia com a pergunta', () => {
    const { recurso, avisos, cliques, reinicios, diario } = montar('automatico', 1)
    expect(recurso()).toBe('aviso')
    expect(avisos).toEqual([AVISO_DA_TELA_PARADA])
    expect(reinicios).toEqual([])
    expect(diario).toContainEqual({ tipo: 'vigia', acao: 'aviso', modo: 'automatico', trabalhandoDentroDoApp: 1, mostrou: true })
    // O clique segue o "Reiniciar o Houdini" da bandeja, que pergunta antes de derrubar os agentes de dentro do app.
    cliques[0]()
    expect(reinicios).toEqual([false])
  })

  it('o reinício desistido (Cancelar na pergunta) vai ao diário', async () => {
    const { recurso, cliques, diario } = montar('aviso', 1, { reinicioDa: false })
    recurso()
    cliques[0]()
    await new Promise((r) => setTimeout(r, 0))
    expect(diario.at(-1)).toEqual({ tipo: 'vigia', acao: 'reinicio-desistido', origem: 'clique-no-aviso' })
  })

  it('sem notificação neste Windows, o diário diz que não mostrou', () => {
    const { recurso, diario } = montar('aviso', 0, { notificacao: false })
    recurso()
    expect(diario).toContainEqual({ tipo: 'vigia', acao: 'aviso', modo: 'aviso', trabalhandoDentroDoApp: 0, mostrou: false })
  })
})
