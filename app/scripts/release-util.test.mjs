// node --test "scripts/*.test.mjs" (parte do npm test). A API do GitHub é falsa: nada sai da máquina.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  compararVersoes,
  conferirCondicoes,
  conferirRascunho,
  criarApiDoGitHub,
  lerArgumentos,
  lerLatestYml,
  lerPublish,
  nomesDaRelease,
  proximaVersao,
  rodarRelease
} from './release-util.mjs'
import * as util from './release-util.mjs'

describe('versão (Decisão 103, M2)', () => {
  it('patch é o padrão; minor e major zeram o que vem depois; um número explícito tem de ser maior', () => {
    assert.equal(proximaVersao('0.1.0'), '0.1.1')
    assert.equal(proximaVersao('0.1.9', 'minor'), '0.2.0')
    assert.equal(proximaVersao('0.2.3', 'major'), '1.0.0')
    assert.equal(proximaVersao('0.2.0', '0.10.0'), '0.10.0')
    assert.throws(() => proximaVersao('0.2.0', '0.2.0'), /tem de ser maior/)
    assert.throws(() => proximaVersao('0.2.0', '0.1.9'), /tem de ser maior/)
    assert.throws(() => proximaVersao('0.2.0', '0.3.0-beta'), /inválida/)
    assert.throws(() => proximaVersao('0.2', 'patch'), /MAIOR\.MENOR\.CORREÇÃO/)
  })

  it('compara por número, não por texto', () => {
    assert.equal(compararVersoes('0.10.0', '0.9.9'), 1)
    assert.equal(compararVersoes('1.0.0', '1.0.0'), 0)
    assert.equal(compararVersoes('0.2.0', '0.2.1'), -1)
  })

  it('argumentos: versão, --ensaio e --retomar', () => {
    assert.deepEqual(lerArgumentos([]), { pedido: 'patch', ensaio: false, retomar: false, sim: false })
    assert.deepEqual(lerArgumentos(['minor', '--ensaio']), { pedido: 'minor', ensaio: true, retomar: false, sim: false })
    assert.throws(() => lerArgumentos(['--ensaio', '--retomar']), /não andam juntos/)
    assert.throws(() => lerArgumentos(['--publicar']), /opção desconhecida/)
    assert.throws(() => lerArgumentos(['--retomar', '0.3.0']), /já está no package.json/)
  })
})

describe('condições do passo 1 (Decisão 112; D-017, D-018)', () => {
  const tudoCerto = { arvoreLimpa: true, branch: 'main', temRemoto: true, igualAoRemoto: true, dono: 'marcusbalbinojna-crypto', repo: 'houdini', temTokenDeEscrita: true, tagLocal: false, tagRemota: false, nova: '0.2.0', ensaio: false }

  it('tudo certo: nenhuma recusa; cada condição que falta é dita', () => {
    assert.deepEqual(conferirCondicoes(tudoCerto), [])
    const recusas = conferirCondicoes({ ...tudoCerto, arvoreLimpa: false, branch: 'feat/x', igualAoRemoto: false, temTokenDeEscrita: false, tagRemota: true, tagLocal: true, dono: 'DONO-A-DEFINIR' })
    for (const re of [/não commitadas/, /só da main/, /igual a origin\/main/, /token de escrita/, /já existe no remoto/, /já existe no repositório local/, /dono e repositório/]) {
      assert.ok(recusas.some((r) => re.test(r)), `faltou ${re}`)
    }
    assert.match(conferirCondicoes({ ...tudoCerto, temRemoto: false }).join(), /não há remote "origin"/)
  })

  it('ensaio: sem exigir main, remoto nem token de escrita; árvore suja continua recusada (AT-A17)', () => {
    const ensaio = { ...tudoCerto, ensaio: true, branch: 'orq/x', temRemoto: false, igualAoRemoto: false, temTokenDeEscrita: false }
    assert.deepEqual(conferirCondicoes(ensaio), [])
    assert.match(conferirCondicoes({ ...ensaio, arvoreLimpa: false }).join(), /não commitadas/)
  })

  it('lê o publish do electron-builder.yml', () => {
    const yml = 'appId: x\npublish:\n  provider: github\n  owner: marcusbalbinojna-crypto\n  repo: houdini\n  releaseType: draft\nwin:\n  target: nsis\n'
    assert.deepEqual(lerPublish(yml), { provider: 'github', dono: 'marcusbalbinojna-crypto', repo: 'houdini', releaseType: 'draft' })
  })
})

const SHA = 'c2hhNTEyLWRvLWluc3RhbGFkb3I='
const yml = (versao, sha = SHA) => `version: ${versao}\nfiles:\n  - url: Houdini-Setup-${versao}.exe\n    sha512: ${sha}\n    size: 300\npath: Houdini-Setup-${versao}.exe\nsha512: ${sha}\nreleaseDate: '2026-11-25T00:00:00.000Z'\n`
const locais = (versao) => nomesDaRelease(versao).map((nome, i) => ({ nome, tamanho: [300, 20, yml(versao).length][i] }))

describe('conferência do rascunho (passo 4, SC8)', () => {
  const release = (versao, assets) => ({ id: 7, draft: true, tag_name: `v${versao}`, assets })
  const completos = (versao) => locais(versao).map((l, i) => ({ id: i + 1, name: l.nome, size: l.tamanho, state: 'uploaded' }))

  it('três arquivos enviados com o tamanho dos locais e o latest.yml com a versão e o sha512: confere', () => {
    assert.deepEqual(conferirRascunho({ release: release('0.2.0', completos('0.2.0')), nova: '0.2.0', locais: locais('0.2.0'), latestYmlRemoto: yml('0.2.0'), sha512Local: SHA }), [])
    assert.deepEqual(lerLatestYml(yml('0.2.0')), { version: '0.2.0', path: 'Houdini-Setup-0.2.0.exe', sha512: SHA })
  })

  it('falta, tamanho diferente, envio pela metade, versão ou sha512 errados, já publicada: recusa', () => {
    const [exe, blockmap] = completos('0.2.0')
    const p = conferirRascunho({ release: { ...release('0.2.0', [{ ...exe, size: 1 }, { ...blockmap, state: 'starter' }]), draft: false }, nova: '0.2.0', locais: locais('0.2.0'), latestYmlRemoto: yml('0.1.9', 'outro'), sha512Local: SHA })
    for (const re of [/já não é rascunho/, /Houdini-Setup-0\.2\.0\.exe tem 1 bytes/, /não terminou de subir/, /falta latest\.yml/, /diz 0\.1\.9/, /sha512/]) assert.ok(p.some((x) => re.test(x)), `faltou ${re}`)
    assert.deepEqual(conferirRascunho({ release: null, nova: '0.2.0', locais: [], latestYmlRemoto: null, sha512Local: null }), ['não há release v0.2.0 no GitHub'])
  })
})

/** O GitHub falso: releases em memória, com rascunho, envio de arquivos e promoção. */
function githubFalso() {
  const estado = { releases: [], pedidos: [], proximoId: 100 }
  async function buscar(url, init = {}) {
    const metodo = init.method ?? 'GET'
    estado.pedidos.push(`${metodo} ${url.replace('https://api.github.com/repos/marcusbalbinojna-crypto/houdini', '')}`)
    assert.match(init.headers.authorization, /^Bearer /)
    const resposta = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo, text: async () => (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) })
    if (metodo === 'GET' && url.endsWith('/releases?per_page=100')) return resposta(200, structuredClone(estado.releases))
    const asset = /\/releases\/assets\/(\d+)$/.exec(url)
    if (metodo === 'GET' && asset) {
      const a = estado.releases.flatMap((r) => r.assets).find((x) => x.id === Number(asset[1]))
      return a ? resposta(200, a.conteudo) : resposta(404, {})
    }
    if (metodo === 'POST' && url.endsWith('/releases')) {
      const corpo = JSON.parse(init.body)
      const r = { id: estado.proximoId++, tag_name: corpo.tag_name, draft: corpo.draft, assets: [] }
      estado.releases.push(r)
      return resposta(201, structuredClone(r))
    }
    const promover = /\/releases\/(\d+)$/.exec(url)
    if (metodo === 'PATCH' && promover) {
      const r = estado.releases.find((x) => x.id === Number(promover[1]))
      Object.assign(r, JSON.parse(init.body).draft === false ? { draft: false } : {})
      return resposta(200, { ...r, html_url: `https://github.com/marcusbalbinojna-crypto/houdini/releases/tag/${r.tag_name}` })
    }
    return resposta(404, {})
  }
  /** O que o electron-builder faz com --publish always: rascunho da tag (reaproveitado) e um envio por arquivo. */
  function publicar(versao, { falharNo } = {}) {
    let r = estado.releases.find((x) => x.tag_name === `v${versao}`)
    if (!r) {
      r = { id: estado.proximoId++, tag_name: `v${versao}`, draft: true, assets: [] }
      estado.releases.push(r)
    }
    locais(versao).forEach((l, i) => {
      if (falharNo === i + 1) throw new Error(`falha ao enviar ${l.nome}: ECONNRESET`)
      r.assets = r.assets.filter((a) => a.name !== l.nome)
      r.assets.push({ id: estado.proximoId++, name: l.nome, size: l.tamanho, state: 'uploaded', conteudo: l.nome === 'latest.yml' ? yml(versao) : 'binario' })
    })
  }
  return { estado, buscar, publicar }
}

function depsFalsas(gh, opcoes = {}) {
  const passos = []
  let versao = opcoes.versao ?? '0.1.0'
  const deps = {
    versaoAtual: () => versao,
    fatos: async () => ({ arvoreLimpa: true, branch: 'main', temRemoto: true, igualAoRemoto: true, dono: 'marcusbalbinojna-crypto', repo: 'houdini', temTokenDeEscrita: true, tagLocal: false, tagRemota: false, ...opcoes.fatos }),
    fatosDaRetomada: async () => ({ branch: 'main', temTokenDeEscrita: true, commitFeito: false, sujos: ['app/package.json', 'app/package-lock.json'], ...opcoes.retomada }),
    check: async () => passos.push('check'),
    subirVersao: async (nova) => {
      passos.push(`subir ${nova}`)
      versao = nova
    },
    devolverVersao: async () => {
      passos.push('devolver')
      versao = opcoes.versao ?? '0.1.0'
    },
    gerar: async (nova, publicar) => {
      passos.push(`gerar ${nova}${publicar ? ' publicando' : ''}`)
      if (publicar) gh.publicar(nova, { falharNo: opcoes.falharNo?.shift() })
    },
    locais,
    locaisExistem: () => true,
    sha512Local: () => SHA,
    api: criarApiDoGitHub({ dono: 'marcusbalbinojna-crypto', repo: 'houdini', token: 'token-de-escrita-falso', buscar: gh.buscar }),
    git: {
      commitETag: async (nova) => passos.push(`commit e tag v${nova}`),
      enviar: async (nova) => passos.push(`push main e v${nova}`),
      commitDaFonte: async () => opcoes.head ?? 'c1'
    },
    // O commit gravado ao gerar (revisão da U3, achado 5) e a confirmação digitada (achado 2).
    commitDoBuild: () => opcoes.commitDoBuild ?? 'c1',
    confirmar: async (nova) => {
      passos.push(`confirmar ${nova}`)
      return opcoes.confirma ?? true
    },
    marcarEnsaio: async (de, para) => passos.push(`marcar ensaio ${de}->${para}`),
    desmarcarEnsaio: async () => passos.push('desmarcar ensaio'),
    restaurarEnsaioInterrompido: async () => {
      if (opcoes.ensaioInterrompido) passos.push('restaurar ensaio interrompido')
      return opcoes.ensaioInterrompido ? { restaurou: true, de: '0.1.0', para: '0.1.1' } : null
    }
  }
  return { deps, passos }
}

describe('o comando de release com a API falsa (Decisão 112, M12)', () => {
  it('caminho inteiro: confere, sobe, gera o rascunho, confere, commit e tag, envia, e só então promove', async () => {
    const gh = githubFalso()
    const { deps, passos } = depsFalsas(gh)
    const r = await rodarRelease({ pedido: 'minor', ensaio: false, retomar: false }, deps)
    assert.equal(r.ok, true, r.mensagem)
    assert.equal(r.versao, '0.2.0')
    assert.deepEqual(passos, ['check', 'confirmar 0.2.0', 'subir 0.2.0', 'gerar 0.2.0 publicando', 'commit e tag v0.2.0', 'push main e v0.2.0'])
    assert.equal(gh.estado.pedidos.at(-1), 'PATCH /releases/100')
    assert.equal(gh.estado.releases[0].draft, false)
    assert.match(r.mensagem, /releases\/tag\/v0\.2\.0/)
  })

  it('o envio do segundo arquivo falha: a release segue rascunho, nada é promovido, a mensagem diz onde parou e como retomar (AT-A18)', async () => {
    const gh = githubFalso()
    const { deps, passos } = depsFalsas(gh, { falharNo: [2] })
    const r = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false }, deps)
    assert.equal(r.ok, false)
    assert.equal(r.parouEm, 3)
    assert.match(r.mensagem, /Parou no passo 3: falha ao enviar Houdini-Setup-0\.1\.1\.exe\.blockmap/)
    assert.match(r.mensagem, /npm run release -- --retomar/)
    assert.equal(gh.estado.releases[0].draft, true)
    assert.deepEqual(gh.estado.releases[0].assets.map((a) => a.name), ['Houdini-Setup-0.1.1.exe'])
    assert.ok(!gh.estado.pedidos.some((p) => p.startsWith('PATCH')))
    assert.ok(!passos.some((p) => p.startsWith('commit') || p.startsWith('push')))

    // Retomar: reenvia o que falta (o rascunho é reaproveitado), confere e promove.
    const retomada = depsFalsas(gh, { versao: '0.1.1' })
    const r2 = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: true }, retomada.deps)
    assert.equal(r2.ok, true, r2.mensagem)
    assert.deepEqual(retomada.passos, ['confirmar 0.1.1', 'gerar 0.1.1 publicando', 'commit e tag v0.1.1', 'push main e v0.1.1'])
    assert.equal(gh.estado.releases.length, 1)
    assert.equal(gh.estado.releases[0].assets.length, 3)
    assert.equal(gh.estado.releases[0].draft, false)
  })

  it('um arquivo some do rascunho sem erro do envio: a conferência do passo 4 pega e nada é promovido (SC8)', async () => {
    const gh = githubFalso()
    const { deps } = depsFalsas(gh)
    const gerar = deps.gerar
    deps.gerar = async (nova, publicar) => {
      await gerar(nova, publicar)
      gh.estado.releases[0].assets = gh.estado.releases[0].assets.filter((a) => a.name !== 'latest.yml')
    }
    const r = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false }, deps)
    assert.equal(r.parouEm, 4)
    assert.match(r.mensagem, /falta latest\.yml/)
    assert.match(r.mensagem, /Nada foi promovido/)
    assert.equal(gh.estado.releases[0].draft, true)
  })

  it('condição que falta (árvore suja): para no passo 1 sem mudar nada (AT-A17)', async () => {
    const gh = githubFalso()
    const { deps, passos } = depsFalsas(gh, { fatos: { arvoreLimpa: false } })
    const r = await rodarRelease({ pedido: 'patch', ensaio: true, retomar: false }, deps)
    assert.equal(r.parouEm, 1)
    assert.match(r.mensagem, /não commitadas/)
    assert.deepEqual(passos, [])
  })

  it('ensaio: gera sem publicar, nenhum pedido à API, nenhum commit, tag ou push, e o package.json volta (AT-A17)', async () => {
    const gh = githubFalso()
    const { deps, passos } = depsFalsas(gh, { fatos: { branch: 'orq/x', temRemoto: false, temTokenDeEscrita: false } })
    const r = await rodarRelease({ pedido: 'patch', ensaio: true, retomar: false }, deps)
    assert.equal(r.ok, true, r.mensagem)
    assert.deepEqual(passos, ['check', 'marcar ensaio 0.1.0->0.1.1', 'subir 0.1.1', 'gerar 0.1.1', 'devolver', 'desmarcar ensaio'])
    assert.equal(deps.versaoAtual(), '0.1.0')
    assert.deepEqual(gh.estado.pedidos, [])
    assert.match(r.mensagem, /Nada foi publicado/)
    // Ensaio que falha ao gerar também devolve a versão.
    const falha = depsFalsas(gh)
    falha.deps.gerar = async () => {
      throw new Error('electron-builder saiu com 1')
    }
    const r2 = await rodarRelease({ pedido: 'patch', ensaio: true, retomar: false }, falha.deps)
    assert.equal(r2.parouEm, 3)
    assert.deepEqual(falha.passos.slice(-2), ['devolver', 'desmarcar ensaio'])
  })

  it('a promoção falha depois da tag: para no passo 6 e a retomada só promove', async () => {
    const gh = githubFalso()
    const { deps } = depsFalsas(gh)
    const promover = deps.api.promover
    deps.api.promover = async () => {
      throw new Error('GitHub respondeu 502 em PATCH /releases/100')
    }
    const r = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false }, deps)
    assert.equal(r.parouEm, 6)
    assert.match(r.mensagem, /falta só promover/)
    deps.api.promover = promover
    const retomada = depsFalsas(gh, { versao: '0.1.1', retomada: { commitFeito: true, sujos: [] } })
    const r2 = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: true }, retomada.deps)
    assert.equal(r2.ok, true, r2.mensagem)
    assert.ok(!retomada.passos.some((p) => p.startsWith('gerar')))
    assert.equal(gh.estado.releases[0].draft, false)
  })
})

describe('revisão da U3: npm sem "--", confirmação, token vazio, HEAD e ensaio interrompido', () => {
  it('o npm engoliu --ensaio ou --retomar (achado 2): recusa com o jeito certo de chamar', () => {
    assert.equal(util.recusaDoNpm({}), null)
    assert.equal(util.recusaDoNpm({ npm_config_cache: 'x' }), null)
    for (const nome of ['ensaio', 'retomar', 'sim']) {
      const r = util.recusaDoNpm({ [`npm_config_${nome}`]: 'true' })
      assert.match(r, new RegExp(`--${nome}`))
      assert.match(r, /faltou o "--"/)
      assert.match(r, /npm run release -- --ensaio/)
      assert.match(r, /npm run release:ensaio/)
    }
  })

  it('--sim é aceito; com --ensaio, não faz diferença', () => {
    assert.deepEqual(lerArgumentos(['--sim']), { pedido: 'patch', ensaio: false, retomar: false, sim: true })
    assert.deepEqual(lerArgumentos(['minor']), { pedido: 'minor', ensaio: false, retomar: false, sim: false })
  })

  it('repo público: o passo 1 e a retomada não pedem token de leitura nem olham MAIN_VITE_ATUALIZACAO_TOKEN', async () => {
    const base = { arvoreLimpa: true, branch: 'main', temRemoto: true, igualAoRemoto: true, dono: 'd', repo: 'r', temTokenDeEscrita: true, tagLocal: false, tagRemota: false, nova: '0.2.0', ensaio: false }
    for (const ensaio of [false, true]) {
      assert.deepEqual(conferirCondicoes({ ...base, ensaio }), [])
      // Campos antigos, se alguém ainda os mandar, não mudam nada.
      for (const tokenNoAmbiente of [undefined, '', '   ']) assert.deepEqual(conferirCondicoes({ ...base, ensaio, temTokenDeLeitura: false, tokenNoAmbiente }), [])
    }
    const tudoRecusado = conferirCondicoes({ ...base, arvoreLimpa: false, branch: 'x', temRemoto: false, temTokenDeEscrita: false, tagLocal: true, dono: null }).join('\n')
    assert.doesNotMatch(tudoRecusado, /MAIN_VITE_ATUALIZACAO_TOKEN|token de leitura|\.env\.local/)
    const retomada = depsFalsas(githubFalso(), { retomada: { temTokenDeLeitura: false, tokenNoAmbiente: '' } })
    const r = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: true, sim: true }, retomada.deps)
    assert.doesNotMatch(r.mensagem ?? '', /MAIN_VITE_ATUALIZACAO_TOKEN|token de leitura/)
  })

  it('a confirmação digitada é pedida antes de mudar qualquer coisa; recusada, nada muda; --sim a pula; o ensaio não pergunta (achado 2)', async () => {
    const gh = githubFalso()
    const recusa = depsFalsas(gh, { confirma: false })
    const r = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false, sim: false }, recusa.deps)
    assert.equal(r.parouEm, 1)
    assert.match(r.mensagem, /não foi confirmada/)
    assert.deepEqual(recusa.passos, ['check', 'confirmar 0.1.1'])
    assert.deepEqual(gh.estado.pedidos, [])
    const sim = depsFalsas(githubFalso())
    assert.equal((await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false, sim: true }, sim.deps)).ok, true)
    assert.ok(!sim.passos.some((p) => p.startsWith('confirmar')))
    const ensaio = depsFalsas(githubFalso(), { fatos: { temTokenDeEscrita: false } })
    assert.equal((await rodarRelease({ pedido: 'patch', ensaio: true, retomar: false, sim: false }, ensaio.deps)).ok, true)
    assert.ok(!ensaio.passos.some((p) => p.startsWith('confirmar')))
    // A retomada também publica: pergunta antes de reenviar.
    const retomada = depsFalsas(githubFalso(), { versao: '0.1.1', confirma: false })
    const r2 = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: true, sim: false }, retomada.deps)
    assert.equal(r2.ok, false)
    assert.deepEqual(retomada.passos, ['confirmar 0.1.1'])
  })

  it('o HEAD mudou durante a release (achado 5): para no passo 5, sem commit, tag, push nem promoção; a retomada gera de novo do HEAD de agora', async () => {
    const gh = githubFalso()
    const { deps, passos } = depsFalsas(gh, { commitDoBuild: 'c1', head: 'c2' })
    const r = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false, sim: true }, deps)
    assert.equal(r.parouEm, 5)
    assert.match(r.mensagem, /o HEAD mudou durante a release/)
    assert.match(r.mensagem, /npm run release -- --retomar/)
    assert.ok(!passos.some((p) => p.startsWith('commit') || p.startsWith('push')))
    assert.ok(!gh.estado.pedidos.some((p) => p.startsWith('PATCH')))
    assert.equal(gh.estado.releases[0].draft, true)
    // Retomar: o rascunho está completo, mas saiu de outro commit; gera de novo (o commit do build passa a ser o HEAD).
    let doBuild = 'c1'
    const retomada = depsFalsas(gh, { versao: '0.1.1', head: 'c2' })
    retomada.deps.commitDoBuild = () => doBuild
    const gerar = retomada.deps.gerar
    retomada.deps.gerar = async (nova, publicar) => {
      await gerar(nova, publicar)
      doBuild = 'c2'
    }
    const r2 = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: true, sim: true }, retomada.deps)
    assert.equal(r2.ok, true, r2.mensagem)
    assert.deepEqual(retomada.passos, ['gerar 0.1.1 publicando', 'commit e tag v0.1.1', 'push main e v0.1.1'])
    assert.equal(gh.estado.releases[0].draft, false)
  })

  it('o ensaio marca antes de subir a versão e desmarca no fim; um ensaio interrompido antes é desfeito no começo (achado 6)', async () => {
    const { deps, passos } = depsFalsas(githubFalso(), { ensaioInterrompido: true, fatos: { temTokenDeEscrita: false } })
    const r = await rodarRelease({ pedido: 'patch', ensaio: true, retomar: false, sim: false }, deps)
    assert.equal(r.ok, true, r.mensagem)
    assert.deepEqual(passos, ['restaurar ensaio interrompido', 'check', 'marcar ensaio 0.1.0->0.1.1', 'subir 0.1.1', 'gerar 0.1.1', 'devolver', 'desmarcar ensaio'])
  })
})

describe('o serviço de terminais da versão no rascunho (U4, AT-U4-09)', () => {
  const SERVICO = '1/0123456789ab'
  const release = (versao, assets) => ({ id: 7, draft: true, tag_name: `v${versao}`, assets })
  const completos = (versao) => locais(versao).map((l, i) => ({ id: i + 1, name: l.nome, size: l.tamanho, state: 'uploaded' }))
  const comVendor = (texto) => texto.replace('releaseDate:', `vendor:\n  servicoDeTerminais: ${SERVICO}\nreleaseDate:`)

  it('conferirRascunho: sem o campo (ou outro valor) no latest.yml do rascunho, um problema; com ele, nenhum', () => {
    const base = { release: release('0.2.0', completos('0.2.0')), nova: '0.2.0', locais: locais('0.2.0'), sha512Local: SHA }
    assert.deepEqual(conferirRascunho({ ...base, latestYmlRemoto: comVendor(yml('0.2.0')), servicoEsperado: SERVICO }), [])
    assert.match(conferirRascunho({ ...base, latestYmlRemoto: yml('0.2.0'), servicoEsperado: SERVICO })[0], /não leva o serviço de terminais da versão/)
    assert.match(conferirRascunho({ ...base, latestYmlRemoto: comVendor(yml('0.2.0')), servicoEsperado: '1/abcdefabcdef' })[0], /não leva o serviço de terminais/)
    // O latest.yml local também sem o campo: recusa do mesmo jeito.
    assert.equal(conferirRascunho({ ...base, latestYmlRemoto: yml('0.2.0'), servicoEsperado: null }).length, 1)
  })

  it('a release com o rascunho sem o campo para no passo 4 e não promove; com o campo, promove', async () => {
    const gh = githubFalso()
    const { deps } = depsFalsas(gh)
    deps.servicoLocal = () => SERVICO
    const r = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false }, deps)
    assert.equal(r.ok, false)
    assert.equal(r.parouEm, 4)
    assert.match(r.mensagem, /não leva o serviço de terminais da versão/)
    assert.ok(!gh.estado.pedidos.some((p) => p.startsWith('PATCH')))
    assert.equal(gh.estado.releases[0].draft, true)

    const gh2 = githubFalso()
    const d2 = depsFalsas(gh2).deps
    d2.servicoLocal = () => SERVICO
    const gerar = d2.gerar
    d2.gerar = async (nova, publicar) => {
      await gerar(nova, publicar)
      for (const a of gh2.estado.releases.flatMap((x) => x.assets)) if (a.name === 'latest.yml') a.conteudo = comVendor(a.conteudo)
    }
    const r2 = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false }, d2)
    assert.equal(r2.ok, true, r2.mensagem)
    assert.equal(gh2.estado.releases[0].draft, false)
  })
})

describe('o rascunho nasce antes do electron-builder (release 0.2.0: dois rascunhos da mesma tag)', () => {
  it('a release cria o rascunho da tag antes de gerar, e o electron-builder o reaproveita: um rascunho só', async () => {
    const gh = githubFalso()
    const { deps } = depsFalsas(gh)
    let rascunhosAoGerar = null
    const gerar = deps.gerar
    deps.gerar = async (nova, publicar) => {
      rascunhosAoGerar = gh.estado.releases.filter((x) => x.tag_name === `v${nova}`).length
      await gerar(nova, publicar)
    }
    await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false }, deps)
    assert.equal(rascunhosAoGerar, 1)
    assert.equal(gh.estado.releases.filter((x) => x.tag_name === 'v0.1.1').length, 1)
    assert.ok(gh.estado.pedidos.indexOf('POST /releases') >= 0)
  })

  it('dois rascunhos da mesma tag: a conferência recusa e diz para apagar os que sobram, sem promover', async () => {
    const gh = githubFalso()
    const { deps } = depsFalsas(gh)
    const gerar = deps.gerar
    deps.gerar = async (nova, publicar) => {
      await gerar(nova, publicar)
      gh.estado.releases.push({ id: 999, tag_name: `v${nova}`, draft: true, assets: [] })
    }
    const r = await rodarRelease({ pedido: 'patch', ensaio: false, retomar: false }, deps)
    assert.equal(r.ok, false)
    assert.match(r.mensagem, /rascunhos duplicados/)
    assert.ok(!gh.estado.pedidos.some((p) => p.startsWith('PATCH')))
  })
})
