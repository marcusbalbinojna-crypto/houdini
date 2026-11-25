import { describe, expect, it } from 'vitest'
import type { TerminalNoServico } from '../../../servico/protocolo'
import { conferir, vivosDoPlano } from './conferencia'

const t = (id: string, vivo: boolean, extra: Partial<TerminalNoServico> = {}): TerminalNoServico => ({ id, pid: 100, vivo, cols: 120, rows: 32, abertoEm: 1, saiuEm: vivo ? null : 50, codigo: vivo ? null : 0, ...extra })
const catalogo = [{ id: 'T-00000001' }, { id: 'T-00000002' }, { id: 'T-00000003' }]

describe('conferência entre o catálogo e o serviço (Decisão 94)', () => {
  it('ligado: vivo e no catálogo reanexa; saiu trata a saída; vivo sem registro é órfão; saiu sem registro é esquecido', () => {
    const plano = conferir(catalogo, [t('T-00000001', true), t('T-00000002', false, { codigo: 3, saiuEm: 900 }), t('T-0000000a', true), t('T-0000000b', false)], 'ligado')
    expect(plano).toEqual({
      reanexar: ['T-00000001'],
      saidas: [{ id: 'T-00000002', codigo: 3, em: 900 }],
      orfaos: ['T-0000000a'],
      esquecer: ['T-0000000b'],
      emOutroServico: [],
      canal: [],
      podeRetomar: true
    })
    expect(vivosDoPlano(plano)).toEqual(['T-00000001'])
  })

  it('saída sem código guardado vale -1', () => {
    expect(conferir(catalogo, [t('T-00000001', false, { codigo: null, saiuEm: null })], 'ligado').saidas).toEqual([{ id: 'T-00000001', codigo: -1, em: 0 }])
  })

  it('ausente (provado): nada a reanexar e a retomada pelo caminho de hoje fica liberada (AT-S04, M13)', () => {
    expect(conferir(catalogo, [], 'ausente')).toMatchObject({ reanexar: [], saidas: [], podeRetomar: true })
  })

  it('inalcançável: nada é retomado nem reanexado (AT-S06)', () => {
    const plano = conferir(catalogo, [t('T-00000001', true)], 'inalcancavel')
    expect(plano).toMatchObject({ reanexar: [], emOutroServico: [], podeRetomar: false })
  })

  it('outro protocolo: os vivos conhecidos ficam "em outro serviço", sem retomar; saídas não são tratadas pelo núcleo (AT-S11)', () => {
    const plano = conferir(catalogo, [t('T-00000001', true), t('T-00000002', false), t('T-0000000a', true)], 'nucleo')
    expect(plano).toEqual({ reanexar: [], saidas: [], orfaos: ['T-0000000a'], esquecer: [], emOutroServico: ['T-00000001'], canal: [], podeRetomar: false })
    expect(vivosDoPlano(plano)).toEqual(['T-00000001'])
  })

  it('catálogo de antes desta entrega, serviço ligado e vazio: nada muda, a retomada segue como hoje (AT-S14)', () => {
    expect(conferir(catalogo, [], 'ligado')).toEqual({ reanexar: [], saidas: [], orfaos: [], esquecer: [], emOutroServico: [], canal: [], podeRetomar: true })
  })

  it('onda 2: diz quais dos conhecidos têm o canal do serviço (ligação que sobreviveu ao app); os da onda 1, não (M22)', () => {
    const plano = conferir(catalogo, [t('T-00000001', true, { canal: true }), t('T-00000002', false, { canal: true }), t('T-00000003', true), t('T-0000000a', true, { canal: true })], 'ligado')
    expect(plano).toMatchObject({ reanexar: ['T-00000001', 'T-00000003'], saidas: [{ id: 'T-00000002' }], orfaos: ['T-0000000a'], canal: ['T-00000001', 'T-00000002'] })
    expect(conferir(catalogo, [t('T-00000001', true, { canal: true })], 'nucleo').canal).toEqual([])
  })
})
