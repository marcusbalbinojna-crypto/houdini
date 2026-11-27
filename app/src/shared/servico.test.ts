import { describe, expect, it } from 'vitest'
import type { EstadoDaAtualizacao, EstadoDoServico } from './protocolo'
import { avisoDoServico, textoDoServico } from './servico'

const servico = (m: Partial<EstadoDoServico> = {}): EstadoDoServico => ({ modo: 'servico', situacao: 'ligado', motivo: null, geracao: 'aaaaaaaaaaaa', geracaoDoApp: 'bbbbbbbbbbbb', anterior: false, vivos: 2, orfaos: 0, ...m })
const atualizacao = (m: Partial<EstadoDaAtualizacao> = {}): EstadoDaAtualizacao => ({
  versao: '0.3.0',
  situacao: 'sem-novidade',
  nova: null,
  progresso: null,
  motivo: null,
  etapa: null,
  consultadaEm: null,
  proximaConsultaEm: null,
  origem: 'github',
  atualizadaDe: null,
  ...m
})

describe('o chip do serviço de terminais', () => {
  it('cada situação, com a troca (U4)', () => {
    expect(textoDoServico(servico())).toMatchObject({ texto: 'terminais no serviço', alerta: false })
    expect(textoDoServico(servico({ anterior: true })).texto).toBe('serviço de terminais de uma versão anterior')
    expect(textoDoServico(servico({ anterior: true, vivos: 0, motivo: null })).dica).toContain('Trocar para o serviço novo')
    expect(textoDoServico(servico({ situacao: 'trocando' }))).toMatchObject({ texto: 'trocando o serviço de terminais…', alerta: false })
    expect(textoDoServico(servico({ situacao: 'outra-versao' }))).toMatchObject({ alerta: true })
    expect(textoDoServico(servico({ situacao: 'inalcancavel' }))).toMatchObject({ alerta: true })
    expect(textoDoServico(servico({ modo: 'app' })).texto).toBe('terminais no app')
  })
})

describe('o aviso depois de uma atualização que traz um serviço de terminais novo (D-009 a, D-020)', () => {
  it('serviço anterior com terminais: seguem nele, os novos também; o que fazer e a ação; diz de qual versão veio', () => {
    const a = avisoDoServico(servico({ anterior: true }), atualizacao({ atualizadaDe: '0.2.0' }), 0)
    expect(a).toMatchObject({ tom: 'info', acao: 'Trocar para o serviço novo', chave: 'anterior:aaaaaaaaaaaa' })
    expect(a?.texto).toMatch(/^Atualizado da v0\.2\.0 para a v0\.3\.0\. Os 2 terminais abertos seguem vivos no serviço de terminais de uma versão anterior/)
    expect(a?.texto).toContain('voltam por --resume, parados')
    expect(a?.texto).toContain('a troca é feita sozinha')
    expect(avisoDoServico(servico({ anterior: true, vivos: 1 }), null, 0)?.texto).toMatch(/^O terminal aberto segue vivo no serviço/)
  })

  it('serviço anterior sem terminal deste app: nada a dizer (a troca é sozinha)', () => {
    expect(avisoDoServico(servico({ anterior: true, vivos: 0 }), null, 0)).toBeNull()
  })

  it('serviço desta versão, ou o app sem serviço: nada', () => {
    expect(avisoDoServico(servico(), atualizacao({ atualizadaDe: '0.2.0' }), 0)).toBeNull()
    expect(avisoDoServico(null, null, 0)).toBeNull()
    expect(avisoDoServico(servico({ situacao: 'ausente', vivos: 0 }), null, 0)).toBeNull()
  })

  it('serviço de outro protocolo: as sessões seguem vivas fora do app; a ação encerra os terminais do antigo', () => {
    const a = avisoDoServico(servico({ situacao: 'outra-versao', vivos: 0 }), null, 3)
    expect(a).toMatchObject({ tom: 'atencao', acao: 'Encerrar os terminais do serviço antigo' })
    expect(a?.texto).toMatch(/^3 sessões seguem vivas num serviço de terminais de outra versão: o app só consegue listar e encerrar/)
    expect(avisoDoServico(servico({ situacao: 'outra-versao', vivos: 0 }), null, 1)?.texto).toMatch(/^1 sessão segue viva/)
  })

  it('com a preferência "app": as sessões voltam dentro do app, e o texto não promete o serviço novo (revisão, achado 9)', () => {
    const anterior = avisoDoServico(servico({ modo: 'app', anterior: true }), null, 0)
    expect(anterior?.texto).toContain('voltam por --resume, parados, dentro do app')
    expect(anterior?.texto).not.toContain('os novos também abrem nele')
    expect(anterior?.texto).not.toMatch(/\s{2}|, ,|,\./)
    const outra = avisoDoServico(servico({ modo: 'app', situacao: 'outra-versao', vivos: 0 }), null, 2)
    expect(outra?.texto).toContain('dentro do app')
    expect(outra?.texto).not.toContain('Terminais novos só abrem no serviço')
    expect(outra?.texto).not.toMatch(/\s{2}/)
    expect(avisoDoServico(servico({ modo: 'app', situacao: 'trocando' }), null, 0)?.texto).not.toContain('esperam o serviço novo subir')
    // No serviço, o texto de sempre, sem espaço sobrando.
    expect(avisoDoServico(servico({ situacao: 'outra-versao', vivos: 0 }), null, 2)?.texto).not.toMatch(/\s{2}/)
    expect(avisoDoServico(servico({ anterior: true }), null, 0)?.texto).toContain('do Houdini, e os novos também abrem nele.')
  })

  it('durante a troca: sem ação, os novos esperam', () => {
    expect(avisoDoServico(servico({ situacao: 'trocando' }), null, 0)).toMatchObject({ tom: 'atencao', acao: null, texto: expect.stringMatching(/esperam o serviço novo subir/) })
  })
})
