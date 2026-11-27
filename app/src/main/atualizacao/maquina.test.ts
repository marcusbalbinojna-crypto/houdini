import { describe, expect, it } from 'vitest'
import { type EventoDaMaquina, type Maquina, desligada, inicial, nascidaEmErro, reduzir } from './maquina'

const passar = (m: Maquina, ...eventos: EventoDaMaquina[]): Maquina => eventos.reduce(reduzir, m)
const situacao = (m: Maquina) => m.estado.situacao

describe('máquina de estados da atualização (Decisão 109)', () => {
  it('nasce sem-novidade com a versão e a origem; desligada com o motivo, sem consulta', () => {
    expect(inicial('0.2.0', 'github').estado).toMatchObject({ versao: '0.2.0', situacao: 'sem-novidade', origem: 'github', nova: null, consultadaEm: null })
    const d = desligada('0.1.0', 'atualização desligada em desenvolvimento')
    expect(d.estado).toMatchObject({ situacao: 'desligada', motivo: 'atualização desligada em desenvolvimento', origem: null })
    expect(reduzir(d, { tipo: 'consulta-comecou' })).toBe(d)
    expect(reduzir(d, { tipo: 'falha', etapa: 'consulta', motivo: 'x' })).toBe(d)
  })

  it('consulta começa de sem-novidade, disponivel, pronta e erro; não de consultando, baixando nem instalando', () => {
    const base = inicial('0.2.0', 'github')
    for (const de of [base, passar(base, { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.0', em: 1 })]) {
      expect(situacao(reduzir(de, { tipo: 'consulta-comecou' }))).toBe('consultando')
    }
    const consultando = reduzir(base, { tipo: 'consulta-comecou' })
    expect(reduzir(consultando, { tipo: 'consulta-comecou' })).toBe(consultando)
    const baixando = passar(base, { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.0', em: 1 }, { tipo: 'baixar' })
    expect(reduzir(baixando, { tipo: 'consulta-comecou' })).toBe(baixando)
    const instalando = passar(baixando, { tipo: 'baixada', versao: '0.3.0' }, { tipo: 'instalando' })
    expect(situacao(instalando)).toBe('instalando')
    expect(reduzir(instalando, { tipo: 'consulta-comecou' })).toBe(instalando)
    const erro = reduzir(base, { tipo: 'falha', etapa: 'consulta', motivo: 'sem conexão' })
    expect(situacao(reduzir(erro, { tipo: 'consulta-comecou' }))).toBe('consultando')
  })

  it('consultando: sem versão maior vai a sem-novidade com a hora; com a versão N vai a disponivel com N', () => {
    const c = reduzir(inicial('0.2.0', 'github'), { tipo: 'consulta-comecou' })
    expect(reduzir(c, { tipo: 'sem-versao-maior', em: 500 }).estado).toMatchObject({ situacao: 'sem-novidade', consultadaEm: 500, nova: null })
    expect(reduzir(c, { tipo: 'versao-achada', versao: '0.3.0', em: 600 }).estado).toMatchObject({ situacao: 'disponivel', nova: '0.3.0', consultadaEm: 600 })
  })

  it('consultando acha a versão que já estava baixada: vai direto a pronta; outra versão volta a disponivel', () => {
    const pronta = passar(inicial('0.2.0', 'github'), { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.0', em: 1 }, { tipo: 'baixar' }, { tipo: 'baixada', versao: '0.3.0' })
    expect(situacao(pronta)).toBe('pronta')
    expect(passar(pronta, { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.0', em: 2 }).estado).toMatchObject({ situacao: 'pronta', nova: '0.3.0' })
    expect(passar(pronta, { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.1', em: 2 }).estado).toMatchObject({ situacao: 'disponivel', nova: '0.3.1' })
  })

  it('baixar: de disponivel ou de erro na etapa de download vai a baixando, 0%; de outro erro não', () => {
    const disponivel = passar(inicial('0.2.0', 'github'), { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.0', em: 1 })
    expect(reduzir(disponivel, { tipo: 'baixar' }).estado).toMatchObject({ situacao: 'baixando', progresso: 0, nova: '0.3.0' })
    const erroNoDownload = passar(disponivel, { tipo: 'baixar' }, { tipo: 'falha', etapa: 'download', motivo: 'sem conexão' })
    expect(erroNoDownload.estado).toMatchObject({ situacao: 'erro', etapa: 'download', nova: '0.3.0' })
    expect(reduzir(erroNoDownload, { tipo: 'baixar' }).estado).toMatchObject({ situacao: 'baixando', progresso: 0 })
    const erroNaConsulta = reduzir(inicial('0.2.0', 'github'), { tipo: 'falha', etapa: 'consulta', motivo: 'x' })
    expect(reduzir(erroNaConsulta, { tipo: 'baixar' })).toBe(erroNaConsulta)
  })

  it('baixando: o progresso é inteiro e só muda quando sobe (no máximo 100 retratos); ao terminar, pronta', () => {
    const b = passar(inicial('0.2.0', 'github'), { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.0', em: 1 }, { tipo: 'baixar' })
    const p42 = reduzir(b, { tipo: 'progresso', percentual: 42.7 })
    expect(p42.estado.progresso).toBe(42)
    expect(reduzir(p42, { tipo: 'progresso', percentual: 42.9 })).toBe(p42)
    expect(reduzir(p42, { tipo: 'progresso', percentual: 10 })).toBe(p42)
    expect(reduzir(p42, { tipo: 'progresso', percentual: 250 }).estado.progresso).toBe(100)
    const pronta = reduzir(p42, { tipo: 'baixada', versao: '0.3.0' })
    expect(pronta.estado).toMatchObject({ situacao: 'pronta', nova: '0.3.0', progresso: null })
    expect(pronta.baixada).toBe('0.3.0')
    // Outra versão terminando não é a deste download.
    expect(reduzir(p42, { tipo: 'baixada', versao: '0.9.0' })).toBe(p42)
  })

  it('pronta → instalando no clique confirmado; o instalador não disparou → erro na etapa instalacao', () => {
    const pronta = passar(inicial('0.2.0', 'github'), { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.0', em: 1 }, { tipo: 'baixar' }, { tipo: 'baixada', versao: '0.3.0' })
    const instalando = reduzir(pronta, { tipo: 'instalando' })
    expect(instalando.estado).toMatchObject({ situacao: 'instalando', nova: '0.3.0' })
    expect(reduzir(inicial('0.2.0', 'github'), { tipo: 'instalando' }).estado.situacao).toBe('sem-novidade')
    expect(reduzir(instalando, { tipo: 'instalador-nao-disparou', motivo: 'o instalador não iniciou' }).estado).toMatchObject({
      situacao: 'erro',
      etapa: 'instalacao',
      nova: '0.3.0',
      motivo: 'o instalador não iniciou'
    })
  })

  it('qualquer falha vira erro com o motivo e a etapa; numa consulta, sem versão nova', () => {
    const c = reduzir(inicial('0.2.0', 'github'), { tipo: 'consulta-comecou' })
    expect(reduzir(c, { tipo: 'falha', etapa: 'consulta', motivo: 'token recusado', em: 9 }).estado).toMatchObject({
      situacao: 'erro',
      etapa: 'consulta',
      motivo: 'token recusado',
      nova: null,
      consultadaEm: 9
    })
  })

  it('falha de rede quieta numa consulta automática: volta ao estado guardado, que pode ser disponivel', () => {
    const disponivel = passar(inicial('0.2.0', 'github'), { tipo: 'consulta-comecou' }, { tipo: 'versao-achada', versao: '0.3.0', em: 1 })
    const volta = passar(disponivel, { tipo: 'consulta-comecou' }, { tipo: 'falha-quieta' })
    expect(volta.estado).toEqual(disponivel.estado)
    const semNovidade = inicial('0.2.0', 'github')
    expect(passar(semNovidade, { tipo: 'consulta-comecou' }, { tipo: 'falha-quieta' }).estado).toEqual(semNovidade.estado)
    expect(reduzir(semNovidade, { tipo: 'falha-quieta' })).toBe(semNovidade)
  })

  it('a agenda só muda a próxima consulta; nasce em erro com a etapa nula (configuração) ou na instalação', () => {
    const m = reduzir(inicial('0.2.0', 'local'), { tipo: 'agenda', proxima: 123 })
    expect(m.estado.proximaConsultaEm).toBe(123)
    expect(reduzir(m, { tipo: 'agenda', proxima: 123 })).toBe(m)
    expect(nascidaEmErro('0.2.0', 'este build não tem o token de leitura das releases').estado).toMatchObject({ situacao: 'erro', etapa: null, origem: null })
    expect(nascidaEmErro('0.2.0', 'não terminou', { etapa: 'instalacao', nova: '0.3.0', origem: 'github' }).estado).toMatchObject({ etapa: 'instalacao', nova: '0.3.0' })
  })
})
