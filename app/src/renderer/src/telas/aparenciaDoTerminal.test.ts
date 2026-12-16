// P1 c: a aparência do terminal é pedida ao motor uma vez, não a cada montagem do terminal.
import { describe, expect, it } from 'vitest'
import type { AparenciaDoTerminal } from '@shared/protocolo'
import { APARENCIA_PADRAO, criarCacheDaAparencia } from './aparenciaDoTerminal'

const DO_MARCUS: AparenciaDoTerminal = { fonte: 'JetBrains Mono', tamanho: 13, tema: 'tango-dark' }

describe('criarCacheDaAparencia', () => {
  it('várias montagens, uma pergunta só ao motor; depois da resposta, a aparência está à mão sem esperar', async () => {
    let perguntas = 0
    const cache = criarCacheDaAparencia(async () => {
      perguntas += 1
      return DO_MARCUS
    })
    expect(cache.agora()).toBeNull()
    const [a, b] = await Promise.all([cache.obter(), cache.obter()])
    expect(a).toEqual(DO_MARCUS)
    expect(b).toEqual(DO_MARCUS)
    expect(await cache.obter()).toEqual(DO_MARCUS)
    expect(cache.agora()).toEqual(DO_MARCUS)
    expect(perguntas).toBe(1)
  })

  it('o motor falhou: esta montagem usa a padrão, como antes, e a próxima pergunta de novo', async () => {
    let perguntas = 0
    const cache = criarCacheDaAparencia(async () => {
      perguntas += 1
      if (perguntas === 1) throw new Error('main ocupado')
      return DO_MARCUS
    })
    expect(await cache.obter()).toEqual(APARENCIA_PADRAO)
    expect(cache.agora()).toBeNull()
    expect(await cache.obter()).toEqual(DO_MARCUS)
    expect(perguntas).toBe(2)
  })
})
