// Regra de versão e procedimento de release (Decisões 103 e 112), sem efeito nenhum: o que toca git, npm, disco e
// rede chega por `deps`, e os testes (`release-util.test.mjs`) rodam com uma API do GitHub falsa. Quem roda de
// verdade é `release.mjs`, e só o Marcus o roda sem `--ensaio`.

import { servicoNoLatest } from './servico-do-build.mjs'

const VERSAO = /^(\d+)\.(\d+)\.(\d+)$/

export const ehVersao = (v) => typeof v === 'string' && VERSAO.test(v)

/** -1, 0 ou 1, por MAIOR.MENOR.CORREÇÃO. */
export function compararVersoes(a, b) {
  const pa = VERSAO.exec(a)
  const pb = VERSAO.exec(b)
  if (!pa || !pb) throw new Error(`versão inválida: ${pa ? b : a}`)
  for (let i = 1; i <= 3; i += 1) {
    const d = Number(pa[i]) - Number(pb[i])
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

/** `patch` (padrão), `minor`, `major` ou um número explícito, sempre maior que o atual e sem sufixo. */
export function proximaVersao(atual, pedido = 'patch') {
  const m = VERSAO.exec(atual)
  if (!m) throw new Error(`a versão atual do package.json não é MAIOR.MENOR.CORREÇÃO: ${atual}`)
  const [maior, menor, correcao] = [Number(m[1]), Number(m[2]), Number(m[3])]
  let nova
  if (pedido === 'patch') nova = `${maior}.${menor}.${correcao + 1}`
  else if (pedido === 'minor') nova = `${maior}.${menor + 1}.0`
  else if (pedido === 'major') nova = `${maior + 1}.0.0`
  else if (ehVersao(pedido)) nova = pedido
  else throw new Error(`versão pedida inválida: "${pedido}". Use patch, minor, major ou MAIOR.MENOR.CORREÇÃO`)
  if (compararVersoes(nova, atual) <= 0) throw new Error(`a versão nova (${nova}) tem de ser maior que a atual (${atual})`)
  return nova
}

/** `npm run release -- [patch|minor|major|X.Y.Z] [--ensaio | --retomar] [--sim]`. `--sim` pula a confirmação digitada. */
export function lerArgumentos(argv) {
  let pedido = null
  let ensaio = false
  let retomar = false
  let sim = false
  for (const a of argv) {
    if (a === '--ensaio') ensaio = true
    else if (a === '--retomar') retomar = true
    else if (a === '--sim') sim = true
    else if (a.startsWith('-')) throw new Error(`opção desconhecida: ${a}`)
    else if (pedido) throw new Error(`mais de uma versão pedida: ${pedido} e ${a}`)
    else pedido = a
  }
  if (ensaio && retomar) throw new Error('--ensaio e --retomar não andam juntos')
  if (retomar && pedido) throw new Error('--retomar usa a versão que já está no package.json; não peça outra')
  return { pedido: pedido ?? 'patch', ensaio, retomar, sim }
}

/**
 * `npm run release --ensaio`, sem o "--": o npm engole a opção (vira `npm_config_ensaio` no ambiente) e o script
 * receberia uma release de verdade (revisão da U3, achado 2). Devolve a recusa, ou nulo.
 */
export function recusaDoNpm(env) {
  const engolidas = ['ensaio', 'retomar', 'sim'].filter((o) => env[`npm_config_${o}`] !== undefined)
  if (!engolidas.length) return null
  return `o npm ficou com ${engolidas.map((o) => `--${o}`).join(' e ')} (faltou o "--" antes da opção), e o comando não recebeu nada; nada foi feito. Use "npm run release -- --ensaio" (com o "--") ou "npm run release:ensaio"; para retomar, "npm run release -- --retomar"`
}

/**
 * Um `--ensaio` interrompido deixou a versão subida? 'restaurar' quando o marcador existe, a versão é a do ensaio e
 * só os dois arquivos da versão estão mudados; 'apagar-marcador' quando já não há o que devolver; 'manter' quando há
 * outras mudanças (a árvore suja recusa a release, e nada é tocado); nulo sem marcador.
 */
export function deveRestaurarEnsaio({ marcador, sujos, versaoAtual, pastaDoApp = 'app' }) {
  if (!marcador || !ehVersao(marcador.de) || !ehVersao(marcador.para)) return marcador === null ? null : 'apagar-marcador'
  const daVersao = new Set([`${pastaDoApp}/package.json`, `${pastaDoApp}/package-lock.json`])
  if (versaoAtual === marcador.de && sujos.every((s) => !daVersao.has(s))) return 'apagar-marcador'
  if (versaoAtual === marcador.para && sujos.length > 0 && sujos.every((s) => daVersao.has(s))) return 'restaurar'
  return 'manter'
}

/** Dono, repositório e tipo do `publish` do electron-builder.yml (o bloco de nível zero). */
export function lerPublish(yml) {
  const bloco = /^publish:\r?\n((?:[ \t]+.*(?:\r?\n|$))+)/m.exec(yml)?.[1] ?? ''
  const campo = (nome) => new RegExp(`^\\s+${nome}:\\s*(\\S+)\\s*$`, 'm').exec(bloco)?.[1] ?? null
  return { provider: campo('provider'), dono: campo('owner'), repo: campo('repo'), releaseType: campo('releaseType') }
}

/** O token de leitura de app/.env.local, ou nulo. */
export function tokenDoEnvLocal(texto) {
  const m = /^\s*MAIN_VITE_ATUALIZACAO_TOKEN\s*=\s*(.*?)\s*$/m.exec(texto ?? '')
  const valor = m?.[1]?.replace(/^["']|["']$/g, '') ?? ''
  return valor || null
}

/** A variável do processo vale mais que o app/.env.local: definida e vazia, o build sairia sem token (achado 7). */
const tokenVazioNoAmbiente = (valor) => typeof valor === 'string' && !valor.trim()
const TOKEN_VAZIO =
  'MAIN_VITE_ATUALIZACAO_TOKEN está vazia neste terminal e vale mais que o app/.env.local: o build sairia sem o token de leitura. Tire a variável (PowerShell: Remove-Item Env:MAIN_VITE_ATUALIZACAO_TOKEN)'

/**
 * Passo 1: o que impede a release, sem mudar nada. Uma lista vazia: pode seguir. No ensaio, branch, remoto, token de
 * escrita e tag remota não contam (Decisão 112); a árvore limpa e o token de leitura, sim.
 */
export function conferirCondicoes(f) {
  const p = []
  if (!f.arvoreLimpa) p.push('a árvore de trabalho tem mudanças não commitadas (git status): commit ou descarte antes')
  if (!f.ensaio) {
    if (f.branch !== 'main') p.push(`a release sai só da main (D-017); a branch atual é ${f.branch}`)
    if (!f.temRemoto) p.push('não há remote "origin": crie o repositório e envie o código (ações 1 e 2 do Marcus)')
    else if (!f.igualAoRemoto) p.push('a main local não é igual a origin/main: faça pull ou push antes')
    if (!f.temTokenDeEscrita) p.push('sem token de escrita: rode "gh auth login" ou defina GITHUB_RELEASE_TOKEN neste terminal (D-018)')
    if (f.tagRemota) p.push(`a tag v${f.nova} já existe no remoto`)
  }
  if (!f.dono || f.dono === 'DONO-A-DEFINIR' || !f.repo) p.push('o publish do electron-builder.yml não tem dono e repositório')
  if (tokenVazioNoAmbiente(f.tokenNoAmbiente)) p.push(TOKEN_VAZIO)
  if (!f.temTokenDeLeitura) p.push('app/.env.local não tem MAIN_VITE_ATUALIZACAO_TOKEN: o build não conseguiria se atualizar (Decisão 106)')
  if (f.tagLocal) p.push(`a tag v${f.nova} já existe no repositório local`)
  return p
}

export const nomesDaRelease = (versao) => [`Houdini-Setup-${versao}.exe`, `Houdini-Setup-${versao}.exe.blockmap`, 'latest.yml']

/** O `latest.yml` que o electron-builder gera: versão, caminho e sha512 do instalador. */
export function lerLatestYml(texto) {
  const linha = (re) => re.exec(texto)?.[1]?.trim().replace(/^'|'$/g, '') ?? null
  return { version: linha(/^version:\s*(.+)$/m), path: linha(/^path:\s*(.+)$/m), sha512: linha(/^sha512:\s*(.+)$/m) }
}

/**
 * Passo 4: o rascunho tem os três arquivos, enviados e com o tamanho dos locais, e o `latest.yml` dele traz a versão
 * nova e o sha512 do instalador local. Uma lista vazia: pode promover.
 */
export function conferirRascunho({ release, nova, locais, latestYmlRemoto, sha512Local, servicoEsperado }) {
  const p = []
  if (!release) return [`não há release v${nova} no GitHub`]
  if (!release.draft) p.push(`a release v${nova} já não é rascunho`)
  if (release.tag_name !== `v${nova}`) p.push(`a release tem a tag ${release.tag_name}, não v${nova}`)
  for (const local of locais) {
    const a = (release.assets ?? []).find((x) => x.name === local.nome)
    if (!a) p.push(`falta ${local.nome} no rascunho`)
    else if (a.state && a.state !== 'uploaded') p.push(`${local.nome} não terminou de subir (${a.state})`)
    else if (a.size !== local.tamanho) p.push(`${local.nome} tem ${a.size} bytes no GitHub e ${local.tamanho} aqui`)
  }
  if (latestYmlRemoto !== null && latestYmlRemoto !== undefined) {
    const y = lerLatestYml(latestYmlRemoto)
    if (y.version !== nova) p.push(`o latest.yml do rascunho diz ${y.version ?? '(nada)'}, não ${nova}`)
    if (y.path !== `Houdini-Setup-${nova}.exe`) p.push(`o latest.yml do rascunho aponta para ${y.path ?? '(nada)'}`)
    if (y.sha512 !== sha512Local) p.push('o sha512 do latest.yml do rascunho não é o do instalador gerado aqui')
    // U4: o serviço de terminais da versão (o Houdini instalado avisa antes de instalar uma versão de outro protocolo).
    if (servicoEsperado !== undefined) {
      const servico = servicoNoLatest(latestYmlRemoto)
      if (!servicoEsperado || servico !== servicoEsperado) p.push(`o latest.yml do rascunho não leva o serviço de terminais da versão (vendor.servicoDeTerminais: ${servico ?? 'nada'}; esperado ${servicoEsperado ?? 'o do build'})`)
    }
  }
  return p
}

/** A API de releases do GitHub, só o que o comando usa. `buscar` é o fetch (trocável nos testes). */
export function criarApiDoGitHub({ dono, repo, token, buscar = fetch }) {
  const base = `https://api.github.com/repos/${dono}/${repo}`
  const cabecalhos = (aceita = 'application/vnd.github+json') => ({
    accept: aceita,
    authorization: `Bearer ${token}`,
    'x-github-api-version': '2022-11-28',
    'user-agent': 'houdini-release'
  })
  async function pedir(url, init = {}) {
    const r = await buscar(url, { ...init, headers: { ...cabecalhos(init.aceita), ...(init.body ? { 'content-type': 'application/json' } : {}) } })
    if (!r.ok) throw new Error(`GitHub respondeu ${r.status} em ${init.method ?? 'GET'} ${url.replace(base, '')}`)
    return r
  }
  return {
    url: (release) => release?.html_url ?? `https://github.com/${dono}/${repo}/releases`,
    /** Rascunhos só aparecem na lista (com o token de escrita); não há busca de rascunho pela tag. */
    async releasePorTag(tag) {
      const lista = await (await pedir(`${base}/releases?per_page=100`)).json()
      const daTag = lista.filter((r) => r.tag_name === tag)
      if (daTag.length > 1) throw new Error(`há ${daTag.length} releases ${tag} no GitHub (rascunhos duplicados); apague as que sobram e rode de novo`)
      return daTag[0] ?? null
    },
    /**
     * O rascunho da tag antes do electron-builder: sem ele, os envios em paralelo criam um rascunho cada (visto na
     * release 0.2.0). Com ele, o electron-builder reaproveita o rascunho da mesma tag.
     */
    async garantirRascunho(tag) {
      const existente = await this.releasePorTag(tag)
      if (existente) return existente
      return (await pedir(`${base}/releases`, { method: 'POST', body: JSON.stringify({ tag_name: tag, name: tag.replace(/^v/, ''), draft: true }) })).json()
    },
    async textoDoAsset(asset) {
      return (await pedir(`${base}/releases/assets/${asset.id}`, { aceita: 'application/octet-stream' })).text()
    },
    /** A partir daqui o app enxerga a versão (Decisão 112, passo 6). */
    async promover(id) {
      return (await pedir(`${base}/releases/${id}`, { method: 'PATCH', body: JSON.stringify({ draft: false, make_latest: 'true' }) })).json()
    }
  }
}

const RETOMAR = 'Rode "npm run release -- --retomar" para continuar daqui.'

/**
 * O comando inteiro (Decisão 112). `deps` traz os efeitos (git, npm, electron-builder, disco, API). Devolve
 * `{ ok, versao, parouEm, mensagem }`; em qualquer falha para e diz onde parou e o que fazer. No ensaio, faz os passos
 * 1 a 3 sem publicar e devolve o package.json à versão anterior, dê certo ou não.
 */
export async function rodarRelease(opcoes, deps) {
  const log = deps.log ?? (() => undefined)
  const parar = (passo, erro, oQueFazer) => ({ ok: false, versao: null, parouEm: passo, mensagem: `Parou no passo ${passo}: ${erro instanceof Error ? erro.message : erro}. ${oQueFazer}`.trim() })
  // Um --ensaio interrompido (Ctrl+C, terminal fechado) deixou a versão subida: devolve antes de conferir (achado 6).
  const restaurado = await deps.restaurarEnsaioInterrompido?.()
  if (restaurado?.restaurou) log(`um ensaio anterior parou no meio: package.json e package-lock.json de volta da ${restaurado.para} à ${restaurado.de}`)
  const atual = deps.versaoAtual()

  if (opcoes.retomar) return retomar(atual, opcoes, deps, log, parar)

  // 1. Confere, sem mudar nada.
  let nova
  try {
    nova = proximaVersao(atual, opcoes.pedido)
  } catch (erro) {
    return parar(1, erro, 'Nada mudou.')
  }
  log(`release${opcoes.ensaio ? ' (ensaio)' : ''}: ${atual} → ${nova}`)
  const problemas = conferirCondicoes({ ...(await deps.fatos(nova, opcoes)), nova, ensaio: opcoes.ensaio })
  if (problemas.length) return parar(1, `as condições não valem:\n  - ${problemas.join('\n  - ')}`, 'Nada mudou.')
  try {
    await deps.check()
  } catch (erro) {
    return parar(1, `npm run check falhou (${erro.message})`, 'Nada mudou.')
  }
  // Publicar de verdade pede a versão digitada (achado 2); `--sim` pula. O ensaio não publica e não pergunta.
  if (!opcoes.ensaio && !opcoes.sim && !(await deps.confirmar(nova))) return parar(1, 'a publicação não foi confirmada (a versão digitada não confere)', 'Nada mudou.')

  // 2. Sobe a versão (package.json e package-lock.json).
  if (opcoes.ensaio) await deps.marcarEnsaio?.(atual, nova)
  try {
    await deps.subirVersao(nova)
  } catch (erro) {
    await deps.devolverVersao().catch(() => undefined)
    if (opcoes.ensaio) await deps.desmarcarEnsaio?.()
    return parar(2, erro, 'O package.json voltou à versão anterior; nada mais mudou.')
  }

  // 3. Gera e, fora do ensaio, envia o rascunho.
  if (opcoes.ensaio) {
    try {
      await deps.gerar(nova, false)
      const gerados = deps.locais(nova)
      return { ok: true, versao: nova, parouEm: null, mensagem: `Ensaio: gerado ${gerados.map((g) => `${g.nome} (${g.tamanho} bytes)`).join(', ')}. Nada foi publicado, nenhuma tag, nenhum push.` }
    } catch (erro) {
      return parar(3, erro, 'Ensaio: nada foi publicado.')
    } finally {
      await deps.devolverVersao()
      await deps.desmarcarEnsaio?.()
      log(`ensaio: package.json e package-lock.json de volta à ${atual}`)
    }
  }
  try {
    await deps.api.garantirRascunho(`v${nova}`)
    await deps.gerar(nova, true)
  } catch (erro) {
    return parar(3, erro, `O rascunho v${nova} pode ter ficado no GitHub, invisível para o app, e o package.json está na ${nova}. ${RETOMAR}`)
  }
  return depoisDoRascunho(nova, deps, log, parar)
}

/** Passos 4 a 7, comuns à release e à retomada. */
async function depoisDoRascunho(nova, deps, log, parar) {
  // 4. Confere o rascunho pela API.
  let release
  try {
    release = await deps.api.releasePorTag(`v${nova}`)
    const yml = release?.assets?.find((a) => a.name === 'latest.yml')
    const problemas = conferirRascunho({ release, nova, locais: deps.locais(nova), latestYmlRemoto: yml ? await deps.api.textoDoAsset(yml) : null, sha512Local: deps.sha512Local(nova), servicoEsperado: deps.servicoLocal?.(nova) })
    if (problemas.length) throw new Error(`o rascunho não confere:\n  - ${problemas.join('\n  - ')}`)
  } catch (erro) {
    return parar(4, erro, `Nada foi promovido: o rascunho segue invisível para o app. ${RETOMAR}`)
  }
  // 5. Commit da versão, tag e envio dos dois (a tag aponta para o commit que gerou o instalador). Antes, o HEAD tem de
  // ser o commit de onde o instalador saiu: outra sessão pode ter integrado algo na main durante o build (achado 5).
  try {
    const doBuild = deps.commitDoBuild(nova)
    const fonte = await deps.git.commitDaFonte(nova)
    if (!doBuild || doBuild !== fonte) {
      return parar(
        5,
        `o HEAD mudou durante a release: o instalador saiu de ${doBuild ?? '(commit desconhecido)'} e a main está em ${fonte}`,
        `Nada foi publicado: sem commit, sem tag, sem push, e o rascunho segue invisível para o app. Rode "npm run release -- --retomar": ele gera o instalador de novo a partir do HEAD de agora e substitui os arquivos do rascunho.`
      )
    }
  } catch (erro) {
    return parar(5, erro, `Nada foi publicado. ${RETOMAR}`)
  }
  try {
    await deps.git.commitETag(nova)
    await deps.git.enviar(nova)
  } catch (erro) {
    return parar(5, erro, `Nada foi promovido. ${RETOMAR}`)
  }
  // 6. Promove: a partir daqui o app enxerga a versão.
  try {
    release = await deps.api.promover(release.id)
  } catch (erro) {
    return parar(6, erro, `A tag já está no remoto; falta só promover o rascunho. ${RETOMAR}`)
  }
  // 7. Pronto.
  log(`release v${nova} publicada`)
  return {
    ok: true,
    versao: nova,
    parouEm: null,
    mensagem: `Release v${nova} publicada: ${deps.api.url(release)}. O Houdini instalado a acha em até 6 h, ou em "Procurar atualização agora" (clique na versão, na faixa de cima).`
  }
}

/** `--retomar`: a versão é a do package.json; reenvia o rascunho se ele está incompleto e segue do passo 4. */
async function retomar(versao, opcoes, deps, log, parar) {
  const f = await deps.fatosDaRetomada(versao)
  const problemas = []
  if (f.branch !== 'main') problemas.push(`a release sai só da main; a branch atual é ${f.branch}`)
  if (!f.temTokenDeEscrita) problemas.push('sem token de escrita: rode "gh auth login" ou defina GITHUB_RELEASE_TOKEN neste terminal')
  if (!f.temTokenDeLeitura) problemas.push('app/.env.local não tem MAIN_VITE_ATUALIZACAO_TOKEN')
  if (tokenVazioNoAmbiente(f.tokenNoAmbiente)) problemas.push(TOKEN_VAZIO)
  if (!f.commitFeito && f.sujos.some((s) => s !== 'app/package.json' && s !== 'app/package-lock.json')) problemas.push(`há mudanças além da versão: ${f.sujos.join(', ')}`)
  if (f.commitFeito && f.sujos.length) problemas.push(`há mudanças não commitadas: ${f.sujos.join(', ')}`)
  if (problemas.length) return parar(1, `não dá para retomar:\n  - ${problemas.join('\n  - ')}`, 'Nada mudou.')
  let release
  try {
    release = await deps.api.releasePorTag(`v${versao}`)
  } catch (erro) {
    return parar(4, erro, RETOMAR)
  }
  if (release && !release.draft) return { ok: true, versao, parouEm: null, mensagem: `A release v${versao} já está publicada: ${deps.api.url(release)}. Nada a retomar.` }
  if (!opcoes.sim && !(await deps.confirmar(versao))) return parar(1, 'a publicação não foi confirmada (a versão digitada não confere)', 'Nada mudou.')
  log(`retomando a release v${versao}`)
  const locais = deps.locaisExistem(versao) ? deps.locais(versao) : null
  const completo = locais && release && conferirRascunho({ release, nova: versao, locais, latestYmlRemoto: null, sha512Local: null }).length === 0
  // O instalador de dist/ tem de ter saído do commit de agora; senão, gera de novo e substitui o rascunho (achado 5).
  const doMesmoCommit = deps.commitDoBuild(versao) === (await deps.git.commitDaFonte(versao))
  if (!completo || !doMesmoCommit) {
    try {
      // O electron-builder reaproveita o rascunho da mesma tag e substitui os arquivos que já existem.
      await deps.api.garantirRascunho(`v${versao}`)
      await deps.gerar(versao, true)
    } catch (erro) {
      return parar(3, erro, RETOMAR)
    }
  }
  return depoisDoRascunho(versao, deps, log, parar)
}
