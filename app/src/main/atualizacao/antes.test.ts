import { describe, expect, it } from 'vitest'
import { lerServicoDaVersao, oQueFecha, perguntaAntesDeAtualizar } from './antes'

const G1 = '0123456789ab'
const G2 = 'abcdefabcdef'
const t = (titulo: string, trabalhando = false) => ({ titulo, trabalhando })

describe('o serviço que a versão nova traz (latest.yml)', () => {
  it('lê <protocolo>/<geração> de vendor.servicoDeTerminais', () => {
    expect(lerServicoDaVersao({ servicoDeTerminais: `1/${G1}` })).toEqual({ protocolo: 1, geracao: G1 })
    expect(lerServicoDaVersao({ servicoDeTerminais: ` 2/${G2} ` })).toEqual({ protocolo: 2, geracao: G2 })
  })
  it('release sem o campo, ou com outro formato: nulo (o aviso não supõe nada do serviço)', () => {
    for (const v of [undefined, null, 'x', {}, { servicoDeTerminais: 1 }, { servicoDeTerminais: '1/xyz' }, { servicoDeTerminais: `1/${G1}0` }]) expect(lerServicoDaVersao(v)).toBeNull()
  })
})

describe('o que fecha mesmo assim ao atualizar', () => {
  const servico = { protocolo: 1, geracao: G1, terminais: [t('orquestrador', true), t('worker')] }

  it('só terminais do serviço, mesmo protocolo e mesma geração: nada fecha e não pergunta', () => {
    const o = oQueFecha({ dentroDoApp: [], servico, daNova: { protocolo: 1, geracao: G1 } })
    expect(o).toEqual({ dentroDoApp: [], foraDoApp: [], protocoloNovo: null, servicoNovo: false })
    expect(perguntaAntesDeAtualizar(o, '0.3.0')).toBeNull()
  })

  it('serviço novo do mesmo protocolo: nada fecha e não pergunta (D-020: os terminais seguem no de agora)', () => {
    const o = oQueFecha({ dentroDoApp: [], servico, daNova: { protocolo: 1, geracao: G2 } })
    expect(o.servicoNovo).toBe(true)
    expect(perguntaAntesDeAtualizar(o, '0.3.0')).toBeNull()
  })

  it('terminal de dentro do app, mesmo parado: pergunta (D-020, sempre que algo fecha), dizendo quais', () => {
    const o = oQueFecha({ dentroDoApp: [t('Conversa A')], servico, daNova: null })
    const p = perguntaAntesDeAtualizar(o, '0.3.0')
    expect(p?.mensagem).toBe('A atualização fecha 1 terminal de dentro do app.')
    expect(p?.detalhe).toContain('• Conversa A')
    expect(p?.detalhe).toContain('voltam por --resume, parados')
    expect(p?.detalhe).toContain('Os terminais do serviço de terminais seguem trabalhando durante a atualização.')
    expect(p?.botoes).toEqual(['Atualizar mesmo assim', 'Cancelar'])
  })

  it('com agente trabalhando dentro do app, a frase diz quantos', () => {
    const p = perguntaAntesDeAtualizar(oQueFecha({ dentroDoApp: [t('A', true), t('B', true), t('C')], servico: null, daNova: null }), '0.3.0')
    expect(p?.mensagem).toBe('A atualização fecha 3 terminais de dentro do app (2 com agente trabalhando).')
    expect(p?.detalhe).toContain('• A (trabalhando)\n• B (trabalhando)\n• C')
  })

  it('versão nova de outro protocolo de serviço: os terminais do serviço ficam fora do app, e pergunta', () => {
    const o = oQueFecha({ dentroDoApp: [], servico, daNova: { protocolo: 2, geracao: G2 } })
    expect(o.foraDoApp).toHaveLength(2)
    expect(o.protocoloNovo).toBe(2)
    expect(o.servicoNovo).toBe(false)
    const p = perguntaAntesDeAtualizar(o, '0.3.0')
    expect(p?.mensagem).toBe('Depois da atualização, 2 terminais do serviço ficam fora do app (1 com agente trabalhando).')
    expect(p?.detalhe).toContain('A v0.3.0 traz o serviço de terminais de outro protocolo (2)')
    expect(p?.detalhe).toContain('• orquestrador (trabalhando)')
    expect(p?.detalhe).toContain('Encerrar os terminais do serviço antigo')
  })

  it('outro protocolo, mas sem terminal no serviço: nada fica fora e não pergunta', () => {
    expect(perguntaAntesDeAtualizar(oQueFecha({ dentroDoApp: [], servico: { ...servico, terminais: [] }, daNova: { protocolo: 2, geracao: G2 } }), '0.3.0')).toBeNull()
  })

  it('as duas coisas juntas numa pergunta só; e o serviço novo entra como informação quando ela sai', () => {
    const juntas = perguntaAntesDeAtualizar(oQueFecha({ dentroDoApp: [t('A')], servico, daNova: { protocolo: 2, geracao: G2 } }), '0.3.0')
    expect(juntas?.mensagem).toBe('A atualização fecha 1 terminal de dentro do app. Depois da atualização, 2 terminais do serviço ficam fora do app (1 com agente trabalhando).')
    const comInfo = perguntaAntesDeAtualizar(oQueFecha({ dentroDoApp: [t('A')], servico, daNova: { protocolo: 1, geracao: G2 } }), '0.3.0')
    expect(comInfo?.detalhe).toContain('"Trocar para o serviço novo"')
  })

  it('sem serviço ligado (ausente, de outra versão ou sem resposta), só os de dentro do app contam', () => {
    const o = oQueFecha({ dentroDoApp: [], servico: null, daNova: { protocolo: 2, geracao: G2 } })
    expect(o.foraDoApp).toEqual([])
    expect(perguntaAntesDeAtualizar(o, '0.3.0')).toBeNull()
  })

  it('lista longa: até 12 e "e mais N"', () => {
    const muitos = Array.from({ length: 15 }, (_, i) => t(`T${i}`))
    const p = perguntaAntesDeAtualizar(oQueFecha({ dentroDoApp: muitos, servico: null, daNova: null }), '0.3.0')
    expect(p?.detalhe).toContain('• T11\n• e mais 3')
    expect(p?.detalhe).not.toContain('T12')
  })
})
