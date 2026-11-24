// O texto que o Marcus lê depois de trocar o modo (M20): uma mensagem só, sem repetir quando o aviso sai.
import { describe, expect, it } from 'vitest'
import { MOTIVO_AVISO_NA_FILA, MOTIVO_SEM_ORQUESTRADOR } from '../../../main/registro/gasto'
import { textoDaTroca } from './Gasto'

describe('textoDaTroca', () => {
  it('entregue: avisado agora', () => {
    expect(textoDaTroca('economico', { gravada: true, aviso: 'entregue', motivo: null })).toBe('Modo de gasto trocado para Econômico; o orquestrador foi avisado.')
  })

  it('orquestrador fechado: diz uma vez só que o aviso sai quando ele for retomado e parar', () => {
    const texto = textoDaTroca('all-in', { gravada: true, aviso: 'pendente', motivo: MOTIVO_SEM_ORQUESTRADOR })
    expect(texto).toBe('Modo de gasto trocado para All In; o orquestrador não está aberto no app; o aviso sai quando ele for retomado e parar.')
    expect(texto.match(/o aviso sai/g)).toHaveLength(1)
  })

  it('orquestrador trabalhando: o aviso sai quando ele parar, sem repetir', () => {
    expect(textoDaTroca('padrao', { gravada: true, aviso: 'pendente', motivo: `o orquestrador está trabalhando; ${MOTIVO_AVISO_NA_FILA}` })).toBe(
      'Modo de gasto trocado para Padrão; o aviso sai quando ele parar.'
    )
  })

  it('outro motivo: entre parênteses', () => {
    expect(textoDaTroca('padrao', { gravada: true, aviso: 'pendente', motivo: 'terminal fechou' })).toBe('Modo de gasto trocado para Padrão; o aviso sai quando ele parar (terminal fechou).')
  })
})
