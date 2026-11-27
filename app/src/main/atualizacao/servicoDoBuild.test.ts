// A conta da geração do lado da release (`scripts/servico-do-build.mjs`, que grava o serviço da versão no latest.yml)
// e a do app (`geracaoDe`, que decide se o serviço vivo é "anterior") têm de dar o mesmo resultado: senão o aviso antes
// de atualizar diria "serviço novo" para uma versão que não troca o serviço, ou o contrário.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { geracaoDoBuild, protocoloDoCodigo, servicoDoBuild } from '../../../scripts/servico-do-build.mjs'
import { PROTOCOLO } from '../../servico/protocolo'
import { geracaoDe } from '../terminais/servico/lancador'
import { lerServicoDaVersao } from './antes'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function appFalso(servico: string): string {
  const app = mkdtempSync(join(tmpdir(), 'geracao-'))
  pastas.push(app)
  const escrever = (relativo: string, conteudo: string) => {
    mkdirSync(dirname(join(app, relativo)), { recursive: true })
    writeFileSync(join(app, relativo), conteudo)
  }
  escrever('src/servico/protocolo.ts', `export const PROTOCOLO = ${PROTOCOLO}\n`)
  escrever('out/servico/servico.cjs', servico)
  escrever('scripts/gancho.cjs', 'gancho()\n')
  escrever('scripts/statusline.cjs', 'statusline()\n')
  escrever('node_modules/node-pty/package.json', '{"version":"1.1.0"}')
  escrever('node_modules/electron/package.json', '{"version":"45.4.1"}')
  return app
}

describe('a geração do build, do lado da release e do lado do app', () => {
  it('dão o mesmo valor para os mesmos arquivos', () => {
    for (const conteudo of ['um\n', 'dois\r\n', '']) {
      const app = appFalso(conteudo)
      const doApp = geracaoDe({
        executavel: join(app, 'qualquer.exe'),
        servico: join(app, 'out', 'servico', 'servico.cjs'),
        nodePty: join(app, 'node_modules', 'node-pty'),
        scripts: join(app, 'scripts'),
        versaoDoElectron: '45.4.1'
      })
      expect(geracaoDoBuild(app)).toBe(doApp)
      expect(lerServicoDaVersao({ servicoDeTerminais: servicoDoBuild(app).valor })).toEqual({ protocolo: PROTOCOLO, geracao: doApp })
    }
  })

  it('o protocolo lido do código é o do serviço', () => {
    expect(protocoloDoCodigo(resolve(__dirname, '..', '..', '..'))).toBe(PROTOCOLO)
  })
})
