import { describe, expect, it } from 'vitest'
import { motivoCurto, textoDaAtualizacao } from './atualizacao'
import type { EstadoDaAtualizacao } from './protocolo'

const base: EstadoDaAtualizacao = {
  versao: '0.2.0',
  situacao: 'sem-novidade',
  nova: null,
  progresso: null,
  motivo: null,
  etapa: null,
  consultadaEm: 1,
  proximaConsultaEm: 2,
  origem: 'github',
  atualizadaDe: null
}
const hora = (ms: number) => (ms === 1 ? '14:05' : '20:05')
const texto = (mudanca: Partial<EstadoDaAtualizacao>) => textoDaAtualizacao({ ...base, ...mudanca }, hora)

describe('o item da versão na faixa de cima (Decisão 111, M1, M4, AT-A01 a AT-A03)', () => {
  it('sem novidade: a versão, clicável para procurar agora; a dica diz quando foi a consulta e quando é a próxima', () => {
    const t = texto({})
    expect(t).toMatchObject({ texto: 'v0.2.0', procurarNoClique: true, acao: null, tom: 'normal', feedLocal: false })
    expect(t.dica).toMatch(/Última consulta às 14:05; próxima às 20:05/)
  })

  it('consultando, disponível com Baixar, baixando com o percentual, pronta com o botão em destaque, instalando', () => {
    expect(texto({ situacao: 'consultando' }).texto).toBe('v0.2.0 · procurando…')
    expect(texto({ situacao: 'disponivel', nova: '9.9.9' })).toMatchObject({ texto: 'v9.9.9 disponível', acao: { rotulo: 'Baixar', faz: 'baixar' } })
    expect(texto({ situacao: 'baixando', nova: '0.3.0', progresso: 42 }).texto).toBe('baixando v0.3.0 · 42%')
    const pronta = texto({ situacao: 'pronta', nova: '0.3.0' })
    expect(pronta).toMatchObject({ texto: '', tom: 'destaque', acao: { rotulo: 'Reiniciar para atualizar', faz: 'instalar' } })
    expect(pronta.dica).toMatch(/Instala a v0\.3\.0.*reabre o Houdini/)
    expect(pronta.dica).toMatch(/terminais do serviço seguem.*de dentro do app voltam parados.*pergunta antes de seguir/s)
    expect(texto({ situacao: 'instalando', nova: '0.3.0' }).texto).toBe('reiniciando para instalar a v0.3.0…')
  })

  it('erro: em alerta, o motivo curto no item e o inteiro na dica; Tentar de novo refaz a etapa; sem etapa, sem botão', () => {
    const recusado = texto({ situacao: 'erro', etapa: 'consulta', motivo: 'O GitHub recusou o token de leitura (vencido ou revogado). Gere outro e grave em atualizacao.local.json, na pasta de dados' })
    expect(recusado).toMatchObject({ tom: 'alerta', texto: 'atualização: O GitHub recusou o token de leitura', textoCurto: 'atualização com erro', acao: { rotulo: 'Tentar de novo', faz: 'procurar' } })
    expect(texto({}).textoCurto).toBeNull()
    expect(recusado.dica).toMatch(/Gere outro e grave em atualizacao\.local\.json/)
    expect(texto({ situacao: 'erro', etapa: 'download', nova: '0.3.0', motivo: 'Sem conexão com o GitHub' }).acao).toEqual({ rotulo: 'Tentar de novo', faz: 'baixar' })
    const naoTerminou = texto({ situacao: 'erro', etapa: 'instalacao', nova: '9.9.9', motivo: 'A instalação da versão 9.9.9 não terminou; o Houdini segue na 0.2.0' })
    expect(naoTerminou).toMatchObject({ texto: 'atualização: A instalação da versão 9.9.9 não terminou', acao: { faz: 'procurar' } })
    expect(naoTerminou.dica).toMatch(/o Houdini segue na 0\.2\.0/)
    expect(texto({ situacao: 'erro', etapa: null, origem: null, motivo: 'este build não tem o token de leitura das releases' })).toMatchObject({
      texto: 'atualização: este build não tem o token de leitura das releases',
      acao: null
    })
  })

  it('desligada: só a versão, com o motivo na dica (AT-A15); feed local: marcado (Decisão 111); atualizada: dita (S4)', () => {
    expect(texto({ situacao: 'desligada', origem: null, motivo: 'atualização desligada em desenvolvimento', consultadaEm: null, proximaConsultaEm: null })).toMatchObject({
      texto: 'v0.2.0',
      procurarNoClique: false,
      dica: 'Houdini v0.2.0\natualização desligada em desenvolvimento'
    })
    expect(texto({ origem: 'local' }).feedLocal).toBe(true)
    expect(texto({ atualizadaDe: '0.1.0' }).dica).toMatch(/Atualizado da v0\.1\.0 para a v0\.2\.0/)
  })

  it('motivo curto corta na primeira pausa e em 56 caracteres', () => {
    expect(motivoCurto('Sem conexão com o GitHub')).toBe('Sem conexão com o GitHub')
    expect(motivoCurto('Falha na atualização: algo')).toBe('Falha na atualização')
    expect(motivoCurto('x'.repeat(80))).toHaveLength(56)
  })
})
