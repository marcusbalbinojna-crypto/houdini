import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SEGREDOS_DO_WORKER } from '../terminais/ganchos'
import {
  ASK_DO_CMD,
  ASK_POR_CONTEUDO,
  CHAVES_PROIBIDAS,
  CONTEUDO_DA_TRAVA,
  INCLUIR_ASK_DO_CMD,
  MODELO_DE_TRAVA,
  REGRAS_DE_CERTIFICADO,
  TEXTO_DO_LIMITE,
  VERSAO_DA_TRAVA,
  canonico,
  hashDaTrava
} from './trava'

/** Todas as chaves de um valor JSON, em qualquer nível. */
function chavesEmTodoNivel(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.flatMap(chavesEmTodoNivel)
  if (valor && typeof valor === 'object') return Object.entries(valor).flatMap(([k, v]) => [k, ...chavesEmTodoNivel(v)])
  return []
}

describe('conteúdo do modelo de trava (M7, AT-U2-9)', () => {
  it('nenhuma das chaves proibidas, em nível nenhum', () => {
    const chaves = chavesEmTodoNivel(CONTEUDO_DA_TRAVA)
    for (const proibida of CHAVES_PROIBIDAS) expect(chaves).not.toContain(proibida)
    // O mesmo no texto que vai para o disco.
    for (const proibida of CHAVES_PROIBIDAS) expect(MODELO_DE_TRAVA.texto).not.toContain(`"${proibida}"`)
  })

  it('as três chaves de cerca, dentro de permissions', () => {
    expect(CONTEUDO_DA_TRAVA.permissions.disableBypassPermissionsMode).toBe('disable')
    expect(CONTEUDO_DA_TRAVA.permissions.blockWritesOutsideWorkingDirectories).toBe(true)
    expect(Object.keys(CONTEUDO_DA_TRAVA)).toEqual(['permissions'])
  })

  it('S2: os segredos do deny são a mesma lista dos workers, na mesma ordem', () => {
    const deny = CONTEUDO_DA_TRAVA.permissions.deny
    expect(deny.slice(0, SEGREDOS_DO_WORKER.length)).toEqual([...SEGREDOS_DO_WORKER])
    expect(deny.slice(0, 8)).toEqual([...SEGREDOS_DO_WORKER])
    expect(deny.slice(SEGREDOS_DO_WORKER.length)).toEqual(REGRAS_DE_CERTIFICADO)
  })

  it('certificados: 8 regras por extensão, na unidade da pasta base sugerida, sem nome de pasta (Decisão 134)', () => {
    expect(REGRAS_DE_CERTIFICADO).toHaveLength(8)
    for (const regra of REGRAS_DE_CERTIFICADO) expect(regra).toMatch(/^(Read|Edit)\(\/\/z\/\*\*\/\*\.(pfx|p12|pem|key)\)$/)
    expect(REGRAS_DE_CERTIFICADO).toContain('Read(//z/**/*.pfx)')
    expect(REGRAS_DE_CERTIFICADO).toContain('Edit(//z/**/*.key)')
  })

  it('ask só por conteúdo: nada de PowerShell ou Bash nus (A2)', () => {
    const ask = CONTEUDO_DA_TRAVA.permissions.ask
    for (const regra of ask) expect(regra).toMatch(/^(PowerShell|Bash)\([A-Za-z][^()*]* \*\)$/)
    expect(ask).not.toContain('PowerShell')
    expect(ask).not.toContain('Bash')
    expect(ask.slice(0, ASK_POR_CONTEUDO.length)).toEqual([...ASK_POR_CONTEUDO])
    // P-U6: as três do cmd entram enquanto a constante estiver ligada.
    expect(INCLUIR_ASK_DO_CMD).toBe(true)
    expect(ask.slice(ASK_POR_CONTEUDO.length)).toEqual([...ASK_DO_CMD])
  })
})

describe('versão, hash canônico e texto', () => {
  it('o texto é o JSON do conteúdo com 2 espaços, sem BOM, com fim de linha; o hash é o do conteúdo', () => {
    expect(MODELO_DE_TRAVA.versao).toBe(VERSAO_DA_TRAVA)
    expect(VERSAO_DA_TRAVA).toBeGreaterThanOrEqual(1)
    expect(MODELO_DE_TRAVA.texto.charCodeAt(0)).not.toBe(0xfeff)
    expect(MODELO_DE_TRAVA.texto.endsWith('}\n')).toBe(true)
    expect(JSON.parse(MODELO_DE_TRAVA.texto)).toEqual(CONTEUDO_DA_TRAVA)
    expect(MODELO_DE_TRAVA.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hashDaTrava(JSON.parse(MODELO_DE_TRAVA.texto))).toBe(MODELO_DE_TRAVA.hash)
  })

  it('o hash não muda com outra ordem de chaves, outra indentação ou CRLF; muda com outro conteúdo', () => {
    const p = CONTEUDO_DA_TRAVA.permissions
    const reordenado = { permissions: { ask: p.ask, deny: p.deny, blockWritesOutsideWorkingDirectories: p.blockWritesOutsideWorkingDirectories, disableBypassPermissionsMode: p.disableBypassPermissionsMode } }
    expect(hashDaTrava(reordenado)).toBe(MODELO_DE_TRAVA.hash)
    const comCrlf = JSON.stringify(reordenado, null, 4).replace(/\n/g, '\r\n')
    expect(hashDaTrava(JSON.parse(comCrlf))).toBe(MODELO_DE_TRAVA.hash)
    // A ordem das listas conta: é a ordem em que o Claude Code lê as regras.
    expect(hashDaTrava({ permissions: { ...p, deny: [...p.deny].reverse() } })).not.toBe(MODELO_DE_TRAVA.hash)
    expect(hashDaTrava({ permissions: { ...p, blockWritesOutsideWorkingDirectories: false } })).not.toBe(MODELO_DE_TRAVA.hash)
  })

  it('canonico ordena as chaves em todo nível e não põe espaço', () => {
    expect(canonico({ b: 1, a: { d: [2, { z: 1, y: 'x' }], c: null } })).toBe('{"a":{"c":null,"d":[2,{"y":"x","z":1}]},"b":1}')
  })
})

describe('o texto do limite (M10, AT-U2-5)', () => {
  it('diz o que a cerca não segura e quem pode desfazer', () => {
    for (const palavra of ['shell', 'script', 'Explorer', 'administrador', 'classificador']) expect(TEXTO_DO_LIMITE).toContain(palavra)
  })

  it('não chama a cerca de proteção completa', () => {
    expect(TEXTO_DO_LIMITE).not.toMatch(/protegid[oa] por completo|totalmente|100%|garant/i)
  })
})

/**
 * Caminho UNC no texto de um arquivo-fonte: depois de começo de linha, espaço, aspas, crase, parêntese, `=` ou `,`,
 * duas barras invertidas (ou quatro, a forma escapada numa string), um nome de máquina, outra barra e o
 * compartilhamento. `C:\\Program Files` (depois de dois-pontos) e `System32\\Windows` (depois de letra) não contam.
 */
const UNC = /(^|[\s'"`(=,])(\\\\|\\\\\\\\)[A-Za-z0-9][\w.$-]*\\{1,2}[\w$]/m

describe('nenhuma string que identifique o escritório (Decisão 134)', () => {
  it('o detector pega um caminho UNC escrito como texto ou como string escapada', () => {
    const b = '\\'
    expect(UNC.test(`// fica em ${b}${b}maquina${b}pasta`)).toBe(true)
    expect(UNC.test(`const x = '${b}${b}${b}${b}maquina${b}${b}pasta'`)).toBe(true)
    expect(UNC.test(`const x = 'C:${b}${b}Program Files${b}${b}ClaudeCode'`)).toBe(false)
    expect(UNC.test(`'System32${b}${b}WindowsPowerShell'`)).toBe(false)
  })

  it('nenhum arquivo do modo escritório tem caminho UNC', () => {
    const aqui = fileURLToPath(new URL('.', import.meta.url))
    const shared = join(aqui, '..', '..', 'shared')
    const componentes = join(aqui, '..', '..', 'renderer', 'src', 'componentes')
    const arquivos = [
      ...readdirSync(aqui).map((nome) => join(aqui, nome)),
      join(shared, 'escritorio.ts'),
      join(shared, 'faixaDoEscritorio.ts'),
      join(shared, 'nomeDaPessoa.ts'),
      join(componentes, 'PrepararEstePc.tsx'),
      join(componentes, 'PrimeiroUso.tsx')
    ].filter((caminho) => existsSync(caminho) && /\.(ts|tsx)$/.test(caminho))
    expect(arquivos.length).toBeGreaterThanOrEqual(8)
    const comUnc = arquivos.filter((caminho) => UNC.test(readFileSync(caminho, 'utf8')))
    expect(comUnc).toEqual([])
  })

  it('o que vai para o disco e para a tela não tem barra invertida dupla', () => {
    expect(MODELO_DE_TRAVA.texto).not.toMatch(/\\\\/)
    expect(TEXTO_DO_LIMITE).not.toMatch(/\\\\/)
  })
})
