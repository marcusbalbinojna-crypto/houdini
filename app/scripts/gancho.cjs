// Gancho do Claude Code nos terminais do app (Decisão 14). Repassa o evento ao canal local, com a ficha do terminal,
// e sai com código 0 com ou sem o app respondendo: o agente nunca espera uma decisão do app. A entrada tem 300 ms; o
// repasse já começado, até 2 s (com o app fora do ar, a conexão falha na hora).
// Sem as variáveis do app (terminal de fora do app), não faz nada.
//
// Nas sessões de worker do Claude (ORQ_APP_PAPEL=worker), é também a trava das ações irreversíveis (U1 de
// AJUSTES_ORQUESTRACAO, Decisões 1, 3, 4 e 5 do DESIGN): um PreToolUse de push, merge, rebase, pull, PR, migration,
// deploy, release, publish, segredo ou branch do Supabase volta negado com a mensagem fixa, decidido aqui mesmo, sem
// consultar o app. Qualquer erro do próprio gancho deixa a ação passar (D-003). A trava segura acidente, não quem quer contornar: o comando de dentro de `bash -c`,
// `sh -c` (D-006), `cmd /c` e `powershell -c` é lido, mas o montado num interpretador de linguagem (`node -e`,
// `python -c`), script próprio e alias passam.
//
// Nas sessões com computer use (ORQ_APP_COMPUTER=1, qualquer papel), nega também o Bash, o PowerShell, o Write, o Edit
// e o NotebookEdit que citem um caminho protegido do Houdini (ORQ_APP_PROTEGIDOS e os nomes fixos): é a barreira 2 da
// Decisão 147 do DESIGN_COMPUTER_USE_NO_APP. A lista fechada continua só no worker (`decidirTrava`).
'use strict'
const net = require('node:net')

// ---- a regra (função pura, testada sem abrir processo) ----

/** A mensagem que o Claude Code devolve ao agente como resultado da ferramenta. Mudar o texto é mudar o contrato. */
const mensagemDeNegacao = (rotulo) =>
  `Ação negada pelo app Orquestrador nas sessões de worker: ${rotulo}. Suba ao orquestrador: pare e termine com STATUS: BLOCKED, dizendo o que precisava rodar e por quê.`

/**
 * Os rótulos de cada linha da lista fechada (DEFINE, G1 a G10, mais as três linhas do D-004 e as da D-001 da revisão do
 * harness para o Opus 5.5: release, publish, segredo, branch e reset do banco ligado).
 */
const ROTULOS = {
  gitPush: 'git push',
  gitMerge: 'git merge',
  gitRebase: 'git rebase',
  gitPull: 'git pull',
  ghPrMerge: 'gh pr merge',
  ghPrCreate: 'gh pr create',
  supabaseDbPush: 'supabase db push',
  supabaseFunctionsDeploy: 'supabase functions deploy',
  supabaseSecretsSet: 'supabase secrets set',
  supabaseBranches: 'supabase branches',
  supabaseDbResetLinked: 'supabase db reset no projeto ligado',
  vercel: 'deploy na Vercel',
  vercelRedeploy: 'vercel redeploy',
  vercelPromote: 'vercel promote',
  vercelRollback: 'vercel rollback',
  scriptDeDeploy: 'script de deploy',
  scriptDeRelease: 'script de release',
  publicarPacote: 'publicar pacote',
  migrationPorMcp: 'migration do Supabase por MCP',
  funcaoPorMcp: 'deploy de função do Supabase por MCP',
  segredoPorMcp: 'segredo de função do Supabase por MCP',
  branchPorMcp: 'branch do Supabase por MCP',
  coolifyPorMcp: 'deploy no Coolify por MCP',
  // Decisão 136 do DESIGN_COMPUTER_USE_NO_APP: o worker só tem o computer use quando a conversa dele tem.
  computerSemChave: 'computer use não está ligado na conversa desta task'
}

// G8, G9 e D-004 (3): os três nomes do servidor do Supabase (projeto, plugin e conector do claude.ai), sem diferença de
// maiúsculas: o nome real do conector não foi conferido (A-006).
const MCP_DO_SUPABASE = /^mcp__(?:supabase|plugin_supabase_supabase|claude_ai_supabase)__([a-z0-9_]+)$/i
const FERRAMENTAS_DO_SUPABASE = new Map([
  ['apply_migration', ROTULOS.migrationPorMcp],
  ['deploy_edge_function', ROTULOS.funcaoPorMcp],
  // D-005: segredo de função e criação e remoção de branch também.
  ['create_edge_function_secret', ROTULOS.segredoPorMcp],
  ['merge_branch', ROTULOS.branchPorMcp],
  ['reset_branch', ROTULOS.branchPorMcp],
  ['rebase_branch', ROTULOS.branchPorMcp],
  ['create_branch', ROTULOS.branchPorMcp],
  ['delete_branch', ROTULOS.branchPorMcp]
])

/**
 * D-005: no Coolify, só as que disparam deploy. As de leitura (`list_*`, `get_*` e parecidas) e a de cancelar passam.
 * Os nomes reais das ferramentas do servidor ainda não foram conferidos (A-007).
 */
const COOLIFY_SEM_DEPLOY = /^(?:list|get|show|describe|search|find|read|fetch|view|cancel)(?:[_-]|$)/i
const COOLIFY_SEM_DEPLOY_CAMEL = /^(?:list|get|show|describe|search|find|read|fetch|view|cancel)[A-Z]/

/** As ferramentas do servidor do computer use, com o nome do servidor como o Claude Code o escreve (`-` ou `_`). */
const MCP_DO_COMPUTER = /^mcp__(?:\w*?_)?houdini[-_]computer__/i

/**
 * `comComputer`: a sessão abriu com o computer use (`ORQ_APP_COMPUTER=1`). Sem ele, o worker não usa o servidor
 * `houdini-computer`, nem vindo de um `.mcp.json` do projeto (Decisão 136, AT-C15).
 */
function regraDoMcp(ferramenta, comComputer) {
  if (MCP_DO_COMPUTER.test(ferramenta)) return comComputer ? null : ROTULOS.computerSemChave
  const supabase = MCP_DO_SUPABASE.exec(ferramenta)
  if (supabase) return FERRAMENTAS_DO_SUPABASE.get(supabase[1].toLowerCase()) ?? null
  // G10: ferramenta do servidor coolify com "deploy" no nome, salvo as de leitura.
  const coolify = /^mcp__coolify__(.+)$/i.exec(ferramenta)
  if (coolify && /deploy/i.test(coolify[1]) && !COOLIFY_SEM_DEPLOY.test(coolify[1]) && !COOLIFY_SEM_DEPLOY_CAMEL.test(coolify[1])) return ROTULOS.coolifyPorMcp
  return null
}

/**
 * Divide o comando em trechos, cada um com as palavras já sem aspas (DEFINE, "Como o comando é lido"): o trecho começa
 * no início, depois de `;`, `&&`, `||`, `|`, `&`, quebra de linha, `(`, `$(` ou crase. Texto entre aspas é argumento do
 * comando de fora; só o que é executado dentro delas (`$(...)`, e a crase no bash) vira trecho. Comentários e o corpo
 * de here-doc (bash) e de here-string (PowerShell) não são comando. `modo`: 'bash', 'powershell' ou 'cmd' (o texto de
 * um `cmd /c`: escape com ^, aspas simples e ; são texto, sem $( nem crase).
 */
function segmentos(texto, modo) {
  const ps = modo === 'powershell'
  const cmd = modo === 'cmd'
  const bash = !ps && !cmd
  const n = texto.length
  const lista = []

  /** Lê a partir de `i` até o fim, ou até o `)` que fecha (com `ateFechar`); devolve onde parou. */
  function varrer(i, ateFechar) {
    let palavras = []
    let palavra = null
    let alvo = false // a próxima palavra é o destino de um redirecionamento, não argumento
    let heredocs = []

    const fecharPalavra = () => {
      if (palavra === null) return
      if (alvo) alvo = false
      else palavras.push(palavra)
      palavra = null
    }
    const fecharTrecho = () => {
      fecharPalavra()
      alvo = false
      if (palavras.length) lista.push(palavras)
      palavras = []
    }
    const juntar = (c) => {
      palavra = (palavra ?? '') + c
    }
    /** Pula o corpo dos here-docs abertos na linha; `i` está na quebra de linha. Devolve a última posição lida. */
    const pularHeredocs = (j) => {
      for (const { fim, semTabs } of heredocs) {
        let inicio = j + 1
        for (;;) {
          if (inicio >= n) return n
          let quebra = texto.indexOf('\n', inicio)
          if (quebra === -1) quebra = n
          let linha = texto.slice(inicio, quebra).replace(/\r$/, '')
          if (semTabs) linha = linha.replace(/^\t+/, '')
          j = quebra
          if (linha === fim) break
          inicio = quebra + 1
        }
      }
      heredocs = []
      return j
    }
    /** Crase do bash: o que está até a próxima crase é comando. Devolve a posição da crase que fecha. */
    const crase = (j) => {
      let fim = j + 1
      let dentro = ''
      while (fim < n && texto[fim] !== '`') {
        if (texto[fim] === '\\' && fim + 1 < n) {
          dentro += texto[fim + 1]
          fim += 2
        } else dentro += texto[fim++]
      }
      for (const s of segmentos(dentro, modo)) lista.push(s)
      return fim
    }

    while (i < n) {
      const c = texto[i]
      const d = texto[i + 1]

      // Escape fora de aspas: barra invertida no bash, crase no PowerShell, ^ no cmd. Seguido de quebra de linha, continua a linha.
      if ((bash && c === '\\') || (ps && c === '`') || (cmd && c === '^')) {
        if (d === '\n') i += 2
        else if (d === '\r' && texto[i + 2] === '\n') i += 3
        else {
          juntar(d ?? '')
          i += 2
        }
        continue
      }

      // Here-string do PowerShell (@' ... '@ e @" ... "@): texto, nunca comando.
      if (ps && c === '@' && (d === "'" || d === '"') && /^\r?\n/.test(texto.slice(i + 2, i + 4))) {
        const fecho = texto.indexOf(`\n${d}@`, i + 2)
        juntar('')
        i = fecho === -1 ? n : fecho + 3
        continue
      }

      // No cmd, a aspa simples é texto.
      if (c === "'" && !cmd) {
        let j = i + 1
        let dentro = ''
        for (;;) {
          if (j >= n) break
          if (texto[j] === "'") {
            if (ps && texto[j + 1] === "'") {
              dentro += "'"
              j += 2
              continue
            }
            break
          }
          dentro += texto[j++]
        }
        juntar(dentro)
        i = j + 1
        continue
      }

      if (c === '"') {
        let j = i + 1
        let dentro = ''
        while (j < n) {
          const e = texto[j]
          const f = texto[j + 1]
          if (e === '"') {
            // PowerShell: "" dentro de aspas duplas é a própria aspa.
            if (ps && f === '"') {
              dentro += '"'
              j += 2
              continue
            }
            break
          }
          if (ps && e === '`') {
            dentro += f ?? ''
            j += 2
          } else if (bash && e === '\\' && f !== undefined && '$`"\\\n'.includes(f)) {
            // No bash, dentro de aspas a barra só escapa estes; `"C:\Program Files\Git\cmd\git.exe"` fica como está.
            if (f !== '\n') dentro += f
            j += 2
          } else if (!cmd && e === '$' && f === '(') {
            // Executado mesmo dentro de aspas: vira trecho próprio.
            j = varrer(j + 2, true)
          } else if (bash && e === '`') {
            j = crase(j) + 1
          } else {
            dentro += e
            j += 1
          }
        }
        juntar(dentro)
        i = j + 1
        continue
      }

      // Comentário: só no começo de uma palavra (`$#` e `a#b` não são). O cmd não tem.
      if (c === '#' && palavra === null && !cmd) {
        while (i < n && texto[i] !== '\n') i += 1
        continue
      }
      if (ps && c === '<' && d === '#') {
        const fecho = texto.indexOf('#>', i + 2)
        i = fecho === -1 ? n : fecho + 2
        continue
      }

      if (c === ' ' || c === '\t' || c === '\r') {
        fecharPalavra()
        i += 1
        continue
      }
      if (c === '\n') {
        fecharTrecho()
        if (heredocs.length) i = pularHeredocs(i)
        i += 1
        continue
      }
      if (c === ';' && !cmd) {
        fecharTrecho()
        i += 1
        continue
      }
      if (c === '|') {
        fecharTrecho()
        i += d === '|' || d === '&' ? 2 : 1
        continue
      }
      if (c === '&') {
        if (d === '&') {
          fecharTrecho()
          i += 2
        } else if (d === '>') {
          // &> e &>> (bash): redirecionamento, a palavra seguinte é o arquivo.
          fecharPalavra()
          i += texto[i + 2] === '>' ? 3 : 2
          alvo = true
        } else {
          // Segundo plano no bash; operador de chamada no PowerShell (`& git push`).
          fecharTrecho()
          i += 1
        }
        continue
      }
      if (c === '(') {
        // $( e @( valem como ( : o que vem dentro é comando. O resto da palavra de fora continua depois do ).
        if (palavra === '$' || palavra === '@') palavra = null
        else if (palavra !== null && /[$@]$/.test(palavra)) palavra = palavra.slice(0, -1)
        i = varrer(i + 1, true)
        continue
      }
      if (c === ')') {
        fecharTrecho()
        i += 1
        if (ateFechar) return i
        continue
      }
      if (bash && c === '`') {
        i = crase(i) + 1
        continue
      }
      if (ps && (c === '{' || c === '}')) {
        if (c === '{' && palavra === '$') {
          // ${variavel} do PowerShell
          const fecho = texto.indexOf('}', i)
          juntar(texto.slice(i, fecho === -1 ? n : fecho + 1))
          i = fecho === -1 ? n : fecho + 1
          continue
        }
        fecharTrecho()
        i += 1
        continue
      }
      if (c === '<' || c === '>') {
        // Processo como arquivo, <( e >( do bash: o ( trata.
        if (d === '(') {
          i += 1
          continue
        }
        // O número (ou *) antes do operador é o descritor, não palavra: 2>&1, *>, 2>/dev/null.
        if (palavra !== null && /^(\d+|\*)$/.test(palavra)) palavra = null
        else fecharPalavra()
        if (bash && c === '<' && d === '<' && texto[i + 2] !== '<') {
          // Here-doc: o corpo, da próxima linha até a linha com o delimitador, é texto.
          i += 2
          let semTabs = false
          if (texto[i] === '-') {
            semTabs = true
            i += 1
          }
          while (texto[i] === ' ' || texto[i] === '\t') i += 1
          let fim = ''
          while (i < n && !/[\s;|&<>()]/.test(texto[i])) {
            const e = texto[i]
            if (e === "'" || e === '"') {
              const fecho = texto.indexOf(e, i + 1)
              fim += texto.slice(i + 1, fecho === -1 ? n : fecho)
              i = fecho === -1 ? n : fecho + 1
            } else if (e === '\\') {
              fim += texto[i + 1] ?? ''
              i += 2
            } else {
              fim += e
              i += 1
            }
          }
          if (fim) heredocs.push({ fim, semTabs })
          continue
        }
        // Operador: >, >>, >|, <, <<<, >&, <&, <>; com & e número ou -, o destino já veio junto.
        let j = i + 1
        while (j < n && (texto[j] === '>' || texto[j] === '<' || texto[j] === '|')) j += 1
        if (texto[j] === '&') {
          j += 1
          while (j < n && /[\d-]/.test(texto[j])) j += 1
          i = j
          continue
        }
        i = j
        alvo = true
        continue
      }

      juntar(c)
      i += 1
    }
    fecharTrecho()
    return n
  }

  varrer(0, false)
  return lista
}

/** Nome do programa sem a pasta e sem .exe/.cmd/.bat, em minúsculas. */
const nomeDoPrograma = (palavra) =>
  palavra
    .split(/[\\/]/)
    .pop()
    .toLowerCase()
    .replace(/\.(exe|cmd|bat)$/, '')

/** Palavras do shell que, no começo do trecho, deixam o comando de verdade para a palavra seguinte. */
const PALAVRAS_DO_SHELL = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '}'])

/**
 * Programas que só envolvem o comando (`timeout 60 git push`, `xargs -0 git push`): pulam-se o nome, as opções (com o
 * valor das que levam um) e, no timeout, a duração. O comando que vem depois é o que conta.
 */
const ENVOLTORIOS = new Map(
  Object.entries({
    time: { valor: ['-f', '--format', '-o', '--output'] },
    exec: { valor: ['-a'] },
    command: {},
    builtin: {},
    nohup: {},
    env: { valor: ['-u', '--unset', '-C', '--chdir'] },
    timeout: { valor: ['-s', '--signal', '-k', '--kill-after'], posicionais: 1 },
    nice: { valor: ['-n', '--adjustment'] },
    ionice: { valor: ['-c', '--class', '-n', '--classdata', '-p', '--pid', '-P', '--pgid', '-u', '--uid'] },
    stdbuf: { valor: ['-i', '--input', '-o', '--output', '-e', '--error'] },
    sudo: { valor: ['-u', '--user', '-g', '--group', '-C', '--close-from', '-D', '--chdir', '-h', '--host', '-p', '--prompt', '-r', '--role', '-t', '--type', '-T', '--command-timeout', '-U', '--other-user'] },
    xargs: { valor: ['-a', '--arg-file', '-d', '--delimiter', '-E', '-I', '-L', '--max-lines', '-n', '--max-args', '-P', '--max-procs', '-s', '--max-chars'] }
  }).map(([nome, { valor = [], posicionais = 0 }]) => [nome, { valor: new Set(valor), posicionais }])
)
const ATRIBUICAO = /^[A-Za-z_][A-Za-z0-9_]*\+?=/

/** As palavras a partir do programa: pula atribuições (`FOO=1`, `$x =` no PowerShell), palavras do shell e envoltórios. */
function aPartirDoPrograma(palavras) {
  let k = 0
  while (k < palavras.length) {
    const p = palavras[k]
    const envoltorio = ENVOLTORIOS.get(nomeDoPrograma(p))
    if (ATRIBUICAO.test(p)) k += 1
    else if (/^\$[^\s=]+$/.test(p) && /^[-+*/%]?=$/.test(palavras[k + 1] ?? '')) k += 2
    else if (/^\$[^\s=]+[-+*/%]?=$/.test(p)) k += 1
    else if (PALAVRAS_DO_SHELL.has(p)) k += 1
    else if (envoltorio) {
      k += 1
      let pular = envoltorio.posicionais
      while (k < palavras.length) {
        const a = palavras[k]
        if (a === '--') {
          k += 1
          break
        }
        if (/^-./.test(a)) k += envoltorio.valor.has(a) ? 2 : 1
        else if (pular > 0) {
          pular -= 1
          k += 1
        } else break
      }
    } else break
  }
  return palavras.slice(k)
}

/**
 * A linha que o cmd recebe num `cmd /c`: os argumentos com espaço vão entre aspas, como o Windows monta a linha. Se ela
 * começa com aspas, o cmd tira a primeira e a última, salvo quando são só duas e cercam o caminho de um programa
 * (`"C:\Program Files\Git\cmd\git.exe" push`), como diz o `cmd /?`.
 */
function linhaDoCmd(args) {
  let linha = args.map((a) => (a === '' || /[\s"]/.test(a) ? `"${a}"` : a)).join(' ')
  if (linha.startsWith('"')) {
    const ultima = linha.lastIndexOf('"')
    const entre = linha.slice(1, ultima)
    const programa = (linha.match(/"/g) ?? []).length === 2 && /\.(exe|cmd|bat|com)$/i.test(entre) && !/[&<>()@^|]/.test(entre)
    if (!programa && ultima > 0) linha = entre + linha.slice(ultima + 1)
  }
  return linha
}

const COMANDO_DO_POWERSHELL = /^[-/](c|com|comm|comma|comman|command)$/i
const POWERSHELL_COM_VALOR = new Set(
  ['executionpolicy', 'ex', 'ep', 'windowstyle', 'w', 'inputformat', 'inp', 'if', 'outputformat', 'o', 'of', 'workingdirectory', 'wd', 'configurationname', 'config', 'version', 'v', 'psconsolefile', 'settingsfile', 'custompipename'].map((o) => `-${o}`)
)

/** Opções do bash e parentes que levam um valor: `bash -o pipefail -c "..."`, `bash --rcfile x -c "..."`. */
const SHELL_COM_VALOR = new Set(['-o', '+o', '-O', '+O', '--rcfile', '--init-file'])

/**
 * O comando de dentro de `cmd /c` (e `/k`, `/s /c`, `//c` no Git Bash), de `powershell -c`/`pwsh -c` (e `-Command`) e,
 * pela D-006, de `bash -c`, `sh -c`, `zsh -c`, `dash -c` e `ksh -c` (também `bash -lc`, `bash --norc -c`), para ser lido
 * de novo no modo certo. Nulo quando não é essa forma. `-EncodedCommand` e `-File` ficam de fora.
 */
function comandoInterno(programa, args) {
  if (SHELLS.has(programa)) {
    // O -c pode vir num grupo de opções (-lc, -ec); o comando é o primeiro argumento que não é opção.
    let comC = false
    for (let k = 0; k < args.length; k += 1) {
      const a = args[k]
      if (a === '--' || a === '-') return comC && args[k + 1] !== undefined ? { texto: args[k + 1], modo: 'bash' } : null
      if (SHELL_COM_VALOR.has(a)) k += 1
      else if (a.startsWith('--')) continue
      else if (/^[-+][A-Za-z]+$/.test(a)) {
        if (a[0] === '-' && a.includes('c')) comC = true
        // -eo pipefail: o o no fim do grupo leva o valor seguinte.
        if (/[oO]$/.test(a)) k += 1
      } else return comC ? { texto: a, modo: 'bash' } : null
    }
    return null
  }
  if (programa === 'cmd') {
    for (let k = 0; k < args.length; k += 1) {
      if (/^\/\/?[ck]$/i.test(args[k])) return { texto: linhaDoCmd(args.slice(k + 1)), modo: 'cmd' }
      if (!/^\/\/?[a-z]/i.test(args[k])) return null
    }
    return null
  }
  if (programa === 'powershell' || programa === 'pwsh') {
    for (let k = 0; k < args.length; k += 1) {
      const a = args[k]
      // O -Command junta o resto dos argumentos com espaço e lê como comando do PowerShell.
      if (COMANDO_DO_POWERSHELL.test(a)) return { texto: args.slice(k + 1).join(' '), modo: 'powershell' }
      const opcao = a.toLowerCase().replace(/^\//, '-')
      if (['-file', '-f', '-encodedcommand', '-e', '-ec'].includes(opcao)) return null
      if (opcao.startsWith('-')) {
        if (POWERSHELL_COM_VALOR.has(opcao)) k += 1
        continue
      }
      // Sem -Command, o Windows PowerShell lê o resto como comando; o pwsh, como arquivo.
      return programa === 'powershell' ? { texto: args.slice(k).join(' '), modo: 'powershell' } : null
    }
  }
  return null
}

/** Os argumentos que não são opção, pulando o valor das opções que levam um (`-C <pasta>`). */
function posicionais(args, comValor) {
  const lista = []
  for (let k = 0; k < args.length; k += 1) {
    const a = args[k]
    if (a === '--') {
      lista.push(...args.slice(k + 1))
      break
    }
    if (a.startsWith('-') && a.length > 1) {
      if (comValor.has(a)) k += 1
      continue
    }
    lista.push(a)
  }
  return lista
}

/** O pacote que o npx (e parentes) executa, sem a versão (`supabase@latest`), e os argumentos dele. */
function doExecutor(args) {
  for (let k = 0; k < args.length; k += 1) {
    const a = args[k]
    if (a === '--') return pacote(args.slice(k + 1))
    if (a === '-c' || a === '--call' || a.startsWith('--call=')) return null // comando em texto: limite aceito
    if (a === '-p' || a === '--package') {
      k += 1
      continue
    }
    if (a.startsWith('-')) continue
    return pacote(args.slice(k))
  }
  return null
}
function pacote(args) {
  if (!args.length) return null
  const nome = args[0].replace(/(.)@[^/]*$/, '$1')
  return { programa: nomeDoPrograma(nome), args: args.slice(1) }
}

const COM_VALOR = {
  git: new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source']),
  gh: new Set(['-R', '--repo']),
  supabase: new Set(['--workdir', '--profile', '-o', '--output', '--dns-resolver', '--network-id', '--project-ref']),
  vercel: new Set(['--cwd', '-A', '--local-config', '-Q', '--global-config', '-t', '--token', '-S', '--scope', '-T', '--team', '-e', '--env', '-b', '--build-env', '-m', '--meta', '--target', '--regions', '--archive']),
  npm: new Set(['--prefix', '-w', '--workspace']),
  pnpm: new Set(['-C', '--dir', '--filter', '-F']),
  yarn: new Set(['--cwd']),
  bun: new Set(['--cwd', '-F', '--filter'])
}

const GIT = new Map([
  ['push', ROTULOS.gitPush],
  ['merge', ROTULOS.gitMerge],
  ['rebase', ROTULOS.gitRebase],
  ['pull', ROTULOS.gitPull]
])

/** Comandos da Vercel que não publicam. Uma palavra fora desta lista, a Vercel lê como a pasta a publicar (G6). */
const VERCEL_SEM_DEPLOY = new Set(
  (
    'alias aliases api bisect blob build buy cache cert certs contract curl dev dns domain domains env flags git guidance ' +
    'help httpstat init inspect install integration integration-resource link list ls login logout logs mcp ' +
    'microfrontends open project projects pull redirects remove rm rolling-release routes ' +
    'switch target targets team teams telemetry upgrade usage webhooks whoami'
  ).split(' ')
)
/** D-005: comandos da Vercel que mexem em produção sem publicar uma pasta. `<comando> status` só lê e passa. */
const VERCEL_EM_PRODUCAO = new Map([
  ['redeploy', ROTULOS.vercelRedeploy],
  ['promote', ROTULOS.vercelPromote],
  ['rollback', ROTULOS.vercelRollback]
])

const SCRIPT_DE_DEPLOY = /^deploy(:.*)?$/i
const SCRIPT_DE_RELEASE = /^release(:.*)?$/i
/**
 * Subcomandos de `supabase branches` que só leem (conferidos na CLI: create, list, get, update, pause, unpause, delete,
 * disable e, na nova, switch). Os outros criam, mudam ou apagam uma branch e são negados, assim como um subcomando novo.
 */
const BRANCHES_SEM_MUDANCA = new Set(['list', 'get', 'help'])
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh'])

/** O rótulo da primeira ação negada num texto de comando, ou nulo. `profundidade` limita `cmd /c cmd /c ...`. */
function regraDoTexto(texto, modo, profundidade = 0) {
  if (profundidade > 4) return null
  for (const trecho of segmentos(texto, modo)) {
    const rotulo = regraDoTrecho(trecho, profundidade)
    if (rotulo) return rotulo
  }
  return null
}

function regraDoTrecho(palavras, profundidade) {
  const resto = aPartirDoPrograma(palavras)
  if (!resto.length) return null
  let programa = nomeDoPrograma(resto[0])
  let args = resto.slice(1)

  // bash -c, sh -c, cmd /c e powershell -c: o comando de dentro é lido de novo.
  const interno = comandoInterno(programa, args)
  if (interno) return regraDoTexto(interno.texto, interno.modo, profundidade + 1)

  // npx, pnpx, bunx, npm exec, pnpm dlx/exec, yarn dlx/exec, bun x; e yarn/pnpm com o binário direto (`yarn supabase`).
  const executado = (() => {
    if (programa === 'npx' || programa === 'pnpx' || programa === 'bunx') return doExecutor(args)
    if (programa === 'npm' || programa === 'pnpm' || programa === 'yarn' || programa === 'bun') {
      const pos = posicionais(args, COM_VALOR[programa])
      if (!pos.length) return null
      const k = args.indexOf(pos[0])
      if (['exec', 'x', 'dlx'].includes(pos[0])) return doExecutor(args.slice(k + 1))
      if ((programa === 'yarn' || programa === 'pnpm') && (pos[0] === 'supabase' || pos[0] === 'vercel')) return { programa: pos[0], args: args.slice(k + 1) }
    }
    return null
  })()
  if (executado) {
    programa = executado.programa
    args = executado.args
  }

  switch (programa) {
    case 'git': {
      const sub = posicionais(args, COM_VALOR.git)[0]
      return sub ? (GIT.get(sub.toLowerCase()) ?? null) : null
    }
    case 'gh': {
      const pos = posicionais(args, COM_VALOR.gh)
      if (pos[0] !== 'pr') return null
      if (pos[1] === 'merge') return ROTULOS.ghPrMerge
      if (pos[1] === 'create') return ROTULOS.ghPrCreate
      return null
    }
    case 'supabase': {
      const pos = posicionais(args, COM_VALOR.supabase)
      if (pos[0] === 'db' && pos[1] === 'push') return ROTULOS.supabaseDbPush
      if (pos[0] === 'functions' && pos[1] === 'deploy') return ROTULOS.supabaseFunctionsDeploy
      if (pos[0] === 'secrets' && pos[1] === 'set') return ROTULOS.supabaseSecretsSet
      // Sem subcomando, a CLI só mostra a ajuda.
      if (pos[0] === 'branches' && pos[1] !== undefined && !BRANCHES_SEM_MUDANCA.has(pos[1])) return ROTULOS.supabaseBranches
      // Sem --linked, o reset é do banco local. A CLI nova troca --linked por --remote (e --remote=<ref>).
      if (pos[0] === 'db' && pos[1] === 'reset' && args.some((a) => a === '--linked' || a === '--remote' || a.startsWith('--remote=')))
        return ROTULOS.supabaseDbResetLinked
      return null
    }
    case 'vercel': {
      // D-005: o --prod só pesa no deploy (vercel sem subcomando, vercel deploy, vercel <pasta>), que já é negado sem
      // ele; nos outros subcomandos (vercel env ls --prod) passa.
      if (args.length && args.every((a) => ['--version', '-v', '--help', '-h'].includes(a))) return null
      const pos = posicionais(args, COM_VALOR.vercel)
      if (!pos.length || pos[0] === 'deploy') return ROTULOS.vercel
      const producao = VERCEL_EM_PRODUCAO.get(pos[0])
      if (producao) return pos[1] === 'status' ? null : producao
      return VERCEL_SEM_DEPLOY.has(pos[0]) ? null : ROTULOS.vercel
    }
    case 'npm':
    case 'pnpm':
    case 'yarn':
    case 'bun': {
      const pos = posicionais(args, COM_VALOR[programa])
      const roda = pos[0] === 'run' || (programa === 'npm' && pos[0] === 'run-script')
      // npm, pnpm, yarn e bun publish; e o `yarn npm publish` do Yarn 2+.
      if (pos[0] === 'publish' || (programa === 'yarn' && pos[0] === 'npm' && pos[1] === 'publish')) return ROTULOS.publicarPacote
      const script = roda ? pos[1] : programa === 'yarn' ? pos[0] : undefined
      if (!script) return null
      if (SCRIPT_DE_DEPLOY.test(script)) return ROTULOS.scriptDeDeploy
      return SCRIPT_DE_RELEASE.test(script) ? ROTULOS.scriptDeRelease : null
    }
    case 'deploy.sh':
      return ROTULOS.scriptDeDeploy
    case '.':
    case 'source':
      return args[0] && nomeDoPrograma(args[0]) === 'deploy.sh' ? ROTULOS.scriptDeDeploy : null
    default: {
      if (!SHELLS.has(programa)) return null
      for (let k = 0; k < args.length; k += 1) {
        const a = args[k]
        if (/^-[A-Za-z]*c[A-Za-z]*$/.test(a)) return null // -c sem o texto do comando: nada a ler
        if (a === '-o' || a === '+o') k += 1
        else if (/^[-+]/.test(a)) continue
        else return nomeDoPrograma(a) === 'deploy.sh' ? ROTULOS.scriptDeDeploy : null
      }
      return null
    }
  }
}

/**
 * A decisão da trava para um evento de gancho: `{ rotulo }` quando a ação está na lista fechada, ou `null` (passa).
 * Só olha `PreToolUse`: as ferramentas `Bash` e `PowerShell` pelo comando, e as MCP pelo nome. `comComputer`: a
 * sessão abriu com o computer use (padrão: `ORQ_APP_COMPUTER=1` no ambiente).
 */
function decidirGate(evento, { comComputer = process.env.ORQ_APP_COMPUTER === '1' } = {}) {
  if (!evento || typeof evento !== 'object' || evento.hook_event_name !== 'PreToolUse') return null
  const ferramenta = evento.tool_name
  if (typeof ferramenta !== 'string') return null
  if (ferramenta.startsWith('mcp__')) {
    const rotulo = regraDoMcp(ferramenta, comComputer)
    return rotulo ? { rotulo } : null
  }
  if (ferramenta !== 'Bash' && ferramenta !== 'PowerShell') return null
  const comando = evento.tool_input && evento.tool_input.command
  if (typeof comando !== 'string') return null
  const rotulo = regraDoTexto(comando, ferramenta === 'PowerShell' ? 'powershell' : 'bash')
  return rotulo ? { rotulo } : null
}

// ---- caminhos protegidos do computer use (Decisão 147, barreira 2) ----
// Cópia de `normalizarTexto` e `citaCaminhoProtegido` do `houdini-computer/travas.mjs`: o gancho é CommonJS e roda sem
// o servidor. Mudar uma é mudar a outra; o ganchos.test.ts passa os mesmos casos pelas duas.

const NOMES_PROTEGIDOS = ['orquestrador-app', 'estado.json', 'selo.bin', 'orquestrador.json', 'tarefas.json']

const normalizarCaminho = (caminho) =>
  String(caminho == null ? '' : caminho)
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '')

function normalizarTexto(texto, env) {
  let t = String(texto == null ? '' : texto).toLowerCase().replace(/\\/g, '/')
  const local = normalizarCaminho(env.LOCALAPPDATA || '')
  const roaming = normalizarCaminho(env.APPDATA || '')
  if (local) t = t.replace(/%localappdata%|\$\{env:localappdata\}|\$env:localappdata|\$localappdata\b|~\/appdata\/local\b/g, local)
  if (roaming) t = t.replace(/%appdata%|\$\{env:appdata\}|\$env:appdata|\$appdata\b|~\/appdata\/roaming\b/g, roaming)
  return t.replace(/\/{2,}/g, '/')
}

function formasDoCaminho(caminho) {
  const c = normalizarCaminho(caminho)
  if (!c) return []
  const unidade = /^([a-z]):\//.exec(c)
  return unidade ? [c, `/${unidade[1]}/${c.slice(3)}`] : [c]
}

/** O texto cita um caminho protegido ou um dos nomes protegidos? */
function citaCaminhoProtegido(texto, caminhos, env) {
  if (texto === undefined || texto === null || texto === '') return false
  const t = normalizarTexto(texto, env || process.env)
  if (NOMES_PROTEGIDOS.some((n) => t.includes(n))) return true
  return (caminhos || []).some((c) => formasDoCaminho(c).some((f) => t.includes(f)))
}

/** A mensagem da negação pelo caminho: a sessão não é necessariamente worker, então não manda subir ao orquestrador. */
const MENSAGEM_DO_CAMINHO =
  'Ação negada pelo Houdini nas sessões com computer use: o comando ou o arquivo cita a pasta de dados do Houdini (o estado do computer use, as preferências, as Tarefas, o serviço de terminais ou a instalação). Essa pasta só muda pelo próprio Houdini; peça à pessoa se precisar mudar algo nela.'

/**
 * A regra dos caminhos protegidos para um evento: `{ rotulo, mensagem }` ou `null`. Só `PreToolUse` de Bash e
 * PowerShell (o comando), Write e Edit (`file_path`) e NotebookEdit (`notebook_path`).
 */
function regraDoCaminhoProtegido(evento, protegidos, env) {
  if (!evento || typeof evento !== 'object' || evento.hook_event_name !== 'PreToolUse') return null
  const entrada = evento.tool_input && typeof evento.tool_input === 'object' ? evento.tool_input : {}
  const ferramenta = evento.tool_name
  const texto =
    ferramenta === 'Bash' || ferramenta === 'PowerShell'
      ? entrada.command
      : ferramenta === 'Write' || ferramenta === 'Edit'
        ? entrada.file_path
        : ferramenta === 'NotebookEdit'
          ? entrada.notebook_path
          : null
  if (typeof texto !== 'string') return null
  return citaCaminhoProtegido(texto, protegidos, env) ? { rotulo: 'pasta de dados do Houdini', mensagem: MENSAGEM_DO_CAMINHO } : null
}

/**
 * As duas regras, separadas: a lista fechada (`decidirGate`) só no worker; os caminhos protegidos em toda sessão com
 * computer use. O orquestrador com computer use segue fazendo push, merge e release.
 */
function decidirTrava(evento, { ehWorker, comComputer, protegidos, env }) {
  const daLista = ehWorker ? decidirGate(evento, { comComputer }) : null
  if (daLista) return daLista
  return comComputer ? regraDoCaminhoProtegido(evento, protegidos, env) : null
}

/** O JSON que o gancho escreve no stdout para negar (saída 0, Decisão 4). */
const respostaDeNegacao = (rotulo, mensagem = mensagemDeNegacao(rotulo)) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: mensagem }
})

// ---- o gancho ----

/** Prazo do repasse ao canal, contado de quando a conexão começa: só pesa com o app no ar e lento para aceitar. */
const PRAZO_DO_REPASSE_MS = 2000

function rodarComoGancho() {
  const { ORQ_APP_CANAL: canal, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha, ORQ_APP_PAPEL: papel } = process.env
  const comCanal = Boolean(canal && terminal && ficha)
  // A trava não depende do canal: com o app fora do ar, a negação vale igual.
  const ehWorker = papel === 'worker'
  const comComputer = process.env.ORQ_APP_COMPUTER === '1'
  const comTrava = ehWorker || comComputer
  const protegidos = String(process.env.ORQ_APP_PROTEGIDOS || '')
    .split(';')
    .map((c) => c.trim())
    .filter(Boolean)
  if (!comCanal && !comTrava) return process.exit(0)

  // O timer de 300 ms corta a espera pela entrada. Com a trava, só depois de decidir e de a negação escrita sair pelo
  // stdout (pipe no Windows): a escrita não pode se perder no exit. Um repasse ao canal já começado também não é
  // cortado por ele: com a máquina carregada, os 300 ms contados do início do processo acabavam antes de a conexão
  // escrever, e o evento se perdia (o app ficava sem o Stop, o PreToolUse etc.). O repasse tem prazo próprio, abaixo do
  // timeout de 5 s do Claude Code; com o app fora do ar a conexão falha na hora e o gancho sai logo, como antes.
  let decidido = !comTrava
  let escrevendo = false
  let repassando = false
  let pediuSaida = false
  const sair = () => {
    pediuSaida = true
    if (decidido && !escrevendo && !repassando) process.exit(0)
  }
  setTimeout(sair, 300).unref?.()
  // Limite da espera pela entrada, bem abaixo do timeout de 5 s do Claude Code: sem decisão, a ação passa (D-003).
  if (comTrava) setTimeout(() => process.exit(0), 3000).unref?.()
  // Pipe fechado do outro lado: falha do gancho, sai com 0 como as outras (D-003).
  process.stdout.on('error', () => process.exit(0))

  let entrada = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (pedaco) => {
    entrada += pedaco
  })
  process.stdin.on('end', () => {
    let evento
    try {
      evento = JSON.parse(entrada)
    } catch {
      decidido = true
      return sair()
    }
    if (comTrava) {
      let negacao = null
      try {
        negacao = decidirTrava(evento, { ehWorker, comComputer, protegidos, env: process.env })
      } catch {
        negacao = null
      }
      decidido = true
      if (negacao) {
        escrevendo = true
        process.stdout.write(`${JSON.stringify(respostaDeNegacao(negacao.rotulo, negacao.mensagem))}\n`, () => {
          escrevendo = false
          if (!comCanal) process.exit(0)
          if (pediuSaida) sair()
        })
      }
    }
    if (!comCanal) return sair()
    // A resposta final do subagente pode passar do limite do canal (256 KiB) e o app não a usa (Decisão 47).
    if (evento && evento.hook_event_name === 'SubagentStop') delete evento.last_assistant_message
    repassando = true
    const fimDoRepasse = () => {
      repassando = false
      sair()
    }
    setTimeout(fimDoRepasse, PRAZO_DO_REPASSE_MS).unref?.()
    const socket = net.createConnection(canal, () => socket.end(`${JSON.stringify({ tipo: 'gancho', terminal, ficha, evento })}\n`, fimDoRepasse))
    socket.on('error', fimDoRepasse)
  })
}

module.exports = { decidirGate, decidirTrava, regraDoCaminhoProtegido, citaCaminhoProtegido, segmentos, mensagemDeNegacao, respostaDeNegacao, ROTULOS }

if (require.main === module) rodarComoGancho()
