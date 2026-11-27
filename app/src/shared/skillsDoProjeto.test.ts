import { describe, expect, it } from 'vitest'
import { SKILLS_DESLIGADAS_POR_PADRAO, liberadasIniciais, skillsDesligadas, validarLiberadas } from './skillsDoProjeto'

const DO_AXION = ['dominio-db', 'dominio-instrutor', 'dominio-sistema', 'escala-trabalho', 'reforma-tributaria', 'orcamento']
const HYPERFRAMES = ['hyperframes', 'hyperframes-animation', 'hyperframes-audio', 'hyperframes-cli', 'hyperframes-core', 'hyperframes-creative', 'hyperframes-keyframes', 'hyperframes-registry', 'hyperframes-studio']

describe('skills por projeto (P-4 da revisão de tokens)', () => {
  it('a lista que o app desliga por padrão é a da decisão do Marcus (D-001, D-002)', () => {
    expect(SKILLS_DESLIGADAS_POR_PADRAO).toEqual([...HYPERFRAMES, ...DO_AXION, 'logo-design', 'logo-generator', 'image-use', 'media-use', 'reverse-any-video', 'reverse-engineer-anything', 'style-sampling'])
    expect(new Set(SKILLS_DESLIGADAS_POR_PADRAO).size).toBe(22)
    // Nenhuma skill de plugin (`plugin:skill`): o skillOverrides não vale para elas.
    for (const s of SKILLS_DESLIGADAS_POR_PADRAO) expect(s).toMatch(/^[a-z][a-z0-9-]*$/)
  })

  it('valor inicial: projeto do Axion libera as do escritório, pelo nome ou pela pasta, sem diferenciar maiúsculas', () => {
    expect(liberadasIniciais('axion-hub', 'C:\\Users\\<usuario>\\Documents\\Projetos\\axion-hub')).toEqual(DO_AXION)
    expect(liberadasIniciais('Hub', 'C:\\Projetos\\AXION-FLOW')).toEqual(DO_AXION)
    expect(liberadasIniciais('Jna-Hub', 'D:\\x')).toEqual(DO_AXION)
    expect(liberadasIniciais('hub', 'd:\\clientes\\JNA-HUB')).toEqual(DO_AXION)
    expect(liberadasIniciais('Inteligencia V2', 'D:\\x')).toEqual(DO_AXION)
    expect(liberadasIniciais('V2', 'C:\\Users\\<usuario>\\Documents\\Projetos\\Axion\\Inteligência V2')).toEqual(DO_AXION)
  })

  it('valor inicial: "Videos" no nome ou na pasta libera as hyperframes; os outros projetos, nenhuma', () => {
    expect(liberadasIniciais('Videos', 'D:\\x')).toEqual(HYPERFRAMES)
    expect(liberadasIniciais('cortes', 'C:\\Users\\<usuario>\\Vídeos\\cortes')).toEqual(HYPERFRAMES)
    expect(liberadasIniciais('orquestrador', 'C:\\Users\\<usuario>\\Documents\\Projetos\\orquestrador')).toEqual([])
    // Os dois casos juntos somam, na ordem da lista.
    expect(liberadasIniciais('videos do axion', 'D:\\x')).toEqual([...HYPERFRAMES, ...DO_AXION])
  })

  it('validar: só nomes da lista, sem repetição, na ordem da lista; o que não é lista vira nenhuma', () => {
    expect(validarLiberadas(['orcamento', 'dominio-db', 'orcamento', 'frota-ia', 7, null, 'toString'])).toEqual(['dominio-db', 'orcamento'])
    for (const valor of [undefined, null, 'dominio-db', { 0: 'dominio-db' }, 3]) expect(validarLiberadas(valor)).toEqual([])
  })

  it('desligadas numa sessão: a lista menos as liberadas no projeto; sem projeto, a lista toda', () => {
    expect(skillsDesligadas(undefined)).toEqual([...SKILLS_DESLIGADAS_POR_PADRAO])
    expect(skillsDesligadas([])).toEqual([...SKILLS_DESLIGADAS_POR_PADRAO])
    const noAxion = skillsDesligadas(DO_AXION)
    expect(noAxion).toHaveLength(16)
    for (const s of DO_AXION) expect(noAxion).not.toContain(s)
    expect(skillsDesligadas([...SKILLS_DESLIGADAS_POR_PADRAO])).toEqual([])
  })
})
