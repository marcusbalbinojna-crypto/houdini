#!/usr/bin/env node
// Comando que o agente orquestrador usa para gravar no registro do projeto.
// Uso: node orq.mjs <comando> --projeto <caminho> [opções]. Imprime JSON; em erro, sai com código 1.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  CATEGORIAS,
  ESTRATEGIAS,
  ErroRegistro,
  FASES,
  TIPOS_DO_ORQUESTRADOR,
  MODOS,
  acrescentarEvento,
  ajustarTask,
  analisarWorktrees,
  branchesDaTask,
  cancelarTask,
  concluirTask,
  confirmarTask,
  criarDecisao,
  criarTask,
  deduzirFase,
  fecharConfirmacaoDaCancelada,
  filaDe,
  iniciarTask,
  LIMITE_DO_AGORA,
  LIMITE_DO_MOTIVO_HUMANO,
  LIMITE_DO_TRECHO,
  definirAgora,
  definirEstrategia,
  definirFase,
  consumoPorEstrategia,
  lerConversa,
  lerEventos,
  lerTask,
  lerTempoHumano,
  listarDecisoes,
  listarTasks,
  moverNaFila,
  pastaTask,
  proporTask,
  proximaDaFila,
  recusaDeConcluir,
  removerWorktrees,
  situacaoNaFila,
  tasksDaConversa,
  textoDoAgora
} from './registro.mjs'
import { noApp, pedir } from './canal.mjs'

const AJUDA = `orq: registro de tasks do orquestrador

  task criar      --titulo T --pedido P --criterio C [--criterio C]... --conversa C-xxxx
                  --trecho "<as palavras do Marcus, até ${LIMITE_DO_TRECHO} caracteres>" [--sdd FEATURE] [--modo <${MODOS.join('|')}> --motivo M]
                  (pedido claro do Marcus: a task já entra confirmada, sem cartão; exige ao menos um critério.
                   Com outra task em andamento ou pendente na conversa, --modo e --motivo são obrigatórios.
                   Sem --trecho, o trecho sai do --pedido)
  task criar      --conversa C-xxxx --titulo T --pedido P --trecho "..." --rapida --resposta "<a resposta em uma linha>"
                  (task rápida: pergunta respondida no mesmo turno, já concluída; critério opcional)
  task propor     --titulo T --pedido P [--criterio C]... [--sdd FEATURE] [--conversa C-xxxx]
                  (escopo ambíguo, task inventada por você ou divisão de uma task: com o cartão de confirmação)
  task ajustar    --task ID [--titulo T] [--pedido P] [--criterio C]...
                  (task proposta: pede nova confirmação; task criada já confirmada: corrige sem cartão)
  task confirmar  --task ID [--modo <${MODOS.join('|')}> --motivo M]   (só task proposta, depois da resposta do Marcus)
  task iniciar    --task ID [--motivo M]   (começa uma pendente; outra que não a primeira da fila exige --motivo)
  task cancelar   --task ID --motivo M     (em andamento: encerre antes os workers dela; a confirmar: fecha o cartão)
  task concluir   --task ID [--tempo-humano <horas> --tempo-humano-motivo "<uma linha, até ${LIMITE_DO_MOTIVO_HUMANO} caracteres>"]
                  (devolve "proxima": a primeira pendente da conversa. --tempo-humano: quanto uma pessoa desenvolvedora
                   experiente no projeto levaria sem IA, em horas maiores que zero, decimal aceito (1.5); vai com o
                   motivo para o evento task-concluida e para a seção ## Consumo do registro.md)
  fila            --conversa C-xxxx        (tasks da conversa na ordem, com a situação de cada uma)
  fila mover      --task ID (--antes-de ID | --depois-de ID) --motivo M
  fila junto      --task ID [--branch B --base BASE]
                  (antes do merge da branch da conversa na branchBase: as outras tasks da conversa em andamento ou
                   pendentes que já têm commits nesse merge, pelas branches dos workers delas. Vazio em "junto":
                   nenhuma vai junto. Branch e base saem do registro da conversa; --branch e --base trocam)
  fila arquivos   --conversa C-xxxx [--base BASE]
                  (antes de --modo paralelo: para cada task em andamento da conversa, os arquivos que as branches dos
                   workers dela mudaram e o que está sem commit nas worktrees delas. Só informa. Lista vazia vem com
                   o motivo: sem worker, ou worker sem branch própria (aberto sem --worktree), que o comando não vê)
  consumo                                  (custo e tokens médios das tasks concluídas por estratégia e por modo de gasto;
                                           parciais, sem preço e sem consumo gravado ficam em "foraDaMedia")
  estrategia      --task ID --nome <${Object.keys(ESTRATEGIAS).join('|')}> --motivo M
  fase            --task ID --fase <${FASES.join('|')}>
  agora           --task ID --texto "<1 a 3 linhas, até ${LIMITE_DO_AGORA} caracteres: quem faz o quê agora e o que vem depois>"
  decisao         --task ID --categoria <${CATEGORIAS.join('|')}> --pergunta P [--opcao O]... [--origem X]
  evento          --task ID --tipo <tipo> [--resumo R] [--chave valor]...
                  (merge local feito: --tipo integracao --resumo R --branch B --base BASE --commits "..." --arquivos "...")
  listar          [--task ID]
  worktrees       [--json] [--remover]
                  (cada item de .claude/worktrees do repositório, com "remover" ou "fica" e o motivo. Worktree do app
                   (orq/conversa/C-xxx ou orq/<task>/<nome>) sai com a branch contida na base (branchBase da conversa;
                   no worker, a branch da conversa da task; sem registro, main), nada sem commit, nenhuma task da
                   conversa ou a própria task do worker em andamento, pendente ou a confirmar, e não sendo a pasta de
                   onde o comando roda. Branch que não é orq/... sempre fica. Pasta solta vazia sai; com conteúdo, fica.
                   Sem --remover só lista. Com --remover tira só os "remover": desfaz as junções node_modules, git
                   worktree remove sem --force, rmdir da pasta vazia, git worktree prune no fim. Nunca apaga branch)

  --agora "<texto>" em evento, estrategia, decisao, task concluir, worker abrir e worker encerrar (este com --task ID):
                  grava o resumo do agora na mesma chamada, depois da ação e com a mesma regra do comando agora.
                  Se a ação falha, o agora não é gravado.

Workers no Houdini (só num terminal do app; fora dele, "worker" é recusado):
  worker abrir    --task ID --papel P --brief ARQUIVO.md [--agente claude|codex|agy|opencode] [--worktree NOME] [--pasta CAMINHO]
                  [--modelo <id>] [--effort <nível>] [--motivo-modelo "<uma linha, até 300 caracteres>"]
                  (Claude: claude-opus-5-6|claude-sonnet-5-6|claude-haiku-5-5|claude-fable-5-2, effort low..max;
                   Codex: ids gpt-* do codex instalado, effort low..max ou ultra;
                   agy: ids do "agy models"; id com o nível no fim não leva --effort;
                   OpenCode: provedor/modelo do "opencode models", obrigatório e sem --effort; gratuitos e Contributor recusados.
                   Sem eles, o padrão do agente; o motivo vai com um dos dois)
  worker esperar  --id W [--limite SEGUNDOS]
  worker ler      --id W
  worker enviar   --id W --texto T
  worker encerrar --id W [--remover-worktree]
  worker listar   --task ID
  worker mover    --worker W --de TASK --para TASK
                  (mesmo terminal, modelo, effort e worktree; as duas tasks são suas, confirmadas e iniciadas)

Tarefas programadas do Houdini (só num terminal do app):
  tarefa propor   --task ID --nome N --pedido P --horario "<cron de 5 campos: minuto hora dia-do-mês mês dia-da-semana>"
                  [--computer-use] [--app <executável>[=<nome>]]...
                  (pedido recorrente do Marcus, como "todo dia às 9h faça X": abre o cartão "Confirmar a Tarefa" na task;
                   nada é criado até ele confirmar. A Tarefa fica no projeto da task, ativa, com gasto, tempo máximo e
                   atalhos no padrão. A resposta chega como a de uma decisão: só "Confirmada: ... (P-xxxxxx)" criou a Tarefa)

Toda chamada aceita --projeto <caminho da raiz do projeto>; sem ela, usa a pasta atual.
Tipos de evento: ${TIPOS_DO_ORQUESTRADOR.join(', ')}`

const REPETIVEIS = new Set(['criterio', 'opcao', 'app'])
const SEM_VALOR = new Set(['remover-worktree', 'rapida', 'json', 'remover', 'computer-use'])
const ACOES_DE_WORKER = new Set(['abrir', 'esperar', 'ler', 'enviar', 'encerrar', 'listar', 'mover'])

/** Comando de worker: vai ao app pelo canal local. O esperar segura a conexão até o limite. */
function worker(acao, opcoes) {
  if (!ACOES_DE_WORKER.has(acao)) throw new ErroRegistro(`worker ${acao ?? ''}: use ${[...ACOES_DE_WORKER].join(', ')}`)
  const dados = {}
  for (const [chave, campo] of [
    ['task', 'task'],
    ['papel', 'papel'],
    ['brief', 'brief'],
    ['agente', 'agente'],
    ['worktree', 'worktree'],
    ['pasta', 'pasta'],
    ['id', 'id'],
    ['texto', 'texto'],
    ['limite', 'limite'],
    ['modelo', 'modelo'],
    ['effort', 'effort'],
    ['motivo-modelo', 'motivoModelo'],
    ['worker', 'worker'],
    ['de', 'de'],
    ['para', 'para']
  ]) {
    if (opcoes[chave] !== undefined) dados[campo] = opcoes[chave]
  }
  if (opcoes['remover-worktree']) dados.removerWorktree = true
  if (dados.brief) dados.brief = resolve(opcoes.projeto ?? process.cwd(), dados.brief)
  const limite = acao === 'esperar' ? (Number(dados.limite) || 540) * 1000 + 30_000 : 60_000
  return pedir(acao, dados, limite).catch((erro) => {
    throw new ErroRegistro(erro.message)
  })
}

const OPCOES_DE_TAREFA_PROPOR = new Set(['projeto', 'task', 'nome', 'pedido', 'horario', 'computer-use', 'app'])

/**
 * Proposta de Tarefa (T14): vai ao app pelo canal, que confere e abre o cartão "Confirmar a Tarefa". Não há comando
 * que crie a Tarefa: só o Marcus, no cartão. Fora do app, recusa sem tentar (as Tarefas só existem no Houdini).
 */
function tarefa(acao, opcoes) {
  if (acao !== 'propor') throw new ErroRegistro(`tarefa ${acao ?? ''}: use tarefa propor`)
  recusarOpcoesDesconhecidas(opcoes, OPCOES_DE_TAREFA_PROPOR, 'tarefa propor')
  exigir(opcoes, 'task', 'nome', 'pedido', 'horario')
  if (!noApp()) throw new ErroRegistro('tarefa propor só num terminal do app Houdini: as Tarefas programadas existem só nele')
  const dados = { task: opcoes.task, nome: opcoes.nome, pedido: opcoes.pedido, horario: opcoes.horario, computerUse: opcoes['computer-use'] === true }
  if (opcoes.app) dados.apps = opcoes.app
  return pedir('tarefa-propor', dados, 60_000).catch((erro) => {
    throw new ErroRegistro(erro.message)
  })
}

function lerArgumentos(argv) {
  const posicionais = []
  const opcoes = {}
  for (let i = 0; i < argv.length; i += 1) {
    const atual = argv[i]
    if (!atual.startsWith('--')) {
      posicionais.push(atual)
      continue
    }
    const chave = atual.slice(2)
    if (SEM_VALOR.has(chave)) {
      opcoes[chave] = true
      continue
    }
    const valor = argv[i + 1]
    if (valor === undefined || valor.startsWith('--')) throw new ErroRegistro(`--${chave} exige um valor`)
    i += 1
    if (REPETIVEIS.has(chave)) opcoes[chave] = [...(opcoes[chave] ?? []), valor]
    else opcoes[chave] = valor
  }
  return { posicionais, opcoes }
}

/** Opções que `task criar` aceita. Qualquer outra é recusada: estado, decisão e quem confirmou não vêm da linha de comando. */
const OPCOES_DE_TASK_CRIAR = new Set([
  'projeto',
  'titulo',
  'pedido',
  'criterio',
  'sdd',
  'conversa',
  'trecho',
  'modo',
  'motivo',
  'rapida',
  'resposta'
])

function recusarOpcoesDesconhecidas(opcoes, aceitas, comando) {
  const sobra = Object.keys(opcoes).filter((chave) => !aceitas.has(chave))
  if (sobra.length) {
    throw new ErroRegistro(`${comando} não aceita ${sobra.map((c) => `--${c}`).join(', ')}. Use: ${[...aceitas].map((c) => `--${c}`).join(' ')}`)
  }
}

function exigir(opcoes, ...chaves) {
  for (const chave of chaves) if (!opcoes[chave]) throw new ErroRegistro(`falta --${chave}`)
}

/** Uma task na lista da fila: o que o orquestrador precisa para se situar, sem o registro inteiro. */
function naFila(task) {
  const fila = filaDe(task)
  return {
    id: task.id,
    titulo: task.titulo,
    situacao: situacaoNaFila(task),
    modo: fila.modo,
    motivo: fila.motivo,
    origem: fila.origem,
    iniciadaEm: fila.iniciadaEm,
    ...(fila.rapida ? { rapida: true } : {}),
    ...(fila.cancelamento ? { cancelamento: fila.cancelamento } : {})
  }
}

/**
 * Cancelar uma task em andamento é do orquestrador, que encerra os workers dela antes (M8). Num terminal do app, o
 * script confere pelo canal: com worker não encerrado, recusa. Sem conseguir conferir, segue e avisa.
 */
async function conferirWorkersAntesDeCancelar(projeto, id) {
  if (situacaoNaFila(lerTask(projeto, id)) !== 'em-andamento' || !noApp()) return null
  let workers
  try {
    workers = await pedir('listar', { task: id }, 15_000)
  } catch (erro) {
    return `não consegui conferir os workers da task pelo app (${erro.message}); confira com worker listar`
  }
  const vivos = (Array.isArray(workers) ? workers : []).filter((w) => w && w.estado !== 'encerrado').map((w) => w.id)
  if (vivos.length) {
    throw new ErroRegistro(`a task ${id} tem workers abertos (${vivos.join(', ')}): encerre cada um com worker encerrar antes de cancelar`)
  }
  return null
}

// ---- fila junto: quem iria de carona no merge da branch da conversa na branchBase (SKILL, passo 6, quinta condição) ----

/** git na pasta do projeto, que vê as branches de todas as worktrees. Falha vira recusa com a primeira linha do erro. */
function git(projeto, args) {
  try {
    return execFileSync('git', ['-C', projeto, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
  } catch (erro) {
    const detalhe = String(erro.stderr || erro.message).trim().split('\n')[0]
    throw new ErroRegistro(`git ${args[0]} falhou: ${detalhe}`)
  }
}

/** Como `git`, mas devolve nulo em vez de recusar: para perguntas cujo "não" é saída do git com erro. */
function gitOuNulo(projeto, args) {
  try {
    return execFileSync('git', ['-C', projeto, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
  } catch {
    return null
  }
}

const linhasDe = (saida) => String(saida ?? '').split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.trim())

function conferirRevisao(projeto, nome, opcao) {
  // Nome que começa com "-" viraria opção do git; nenhuma branch válida começa assim.
  if (typeof nome !== 'string' || !nome.trim() || nome.startsWith('-')) throw new ErroRegistro(`${opcao} inválida: ${nome}`)
  if (gitOuNulo(projeto, ['rev-parse', '--verify', '--quiet', `${nome}^{commit}`]) === null) {
    throw new ErroRegistro(`${opcao} ${nome} não existe no repositório do projeto`)
  }
}

/**
 * Branches de worker de uma task: as que o registro guarda e as do padrão `orq/<task>/<nome>` que o app usa ao criar
 * a worktree do worker (cobre evento gravado sem a branch). Só as que existem no repositório.
 */
function branchesDeWorker(projeto, id, fora) {
  const doPadrao = linhasDe(gitOuNulo(projeto, ['for-each-ref', '--format=%(refname)', `refs/heads/orq/${id}`])).map((r) => r.replace(/^refs\/heads\//, ''))
  const todas = [...new Set([...branchesDaTask(projeto, id), ...doPadrao])]
  return todas.filter((b) => !fora.includes(b) && !b.startsWith('-') && gitOuNulo(projeto, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`]) !== null)
}

/**
 * Commit de onde a branch saiu: a entrada mais antiga do reflog dela, quando é a da criação ("branch: Created from").
 * Sem ela (reflog apagado ou expirado), nulo: os commits anteriores à saída podem entrar na conta, o que só faz a
 * condição falhar a mais, nunca a menos.
 */
function pontoDePartida(projeto, branch) {
  const entradas = linhasDe(gitOuNulo(projeto, ['reflog', 'show', '--format=%H %gs', `refs/heads/${branch}`]))
  const primeira = entradas.at(-1)
  return primeira && /^[0-9a-f]{40,64} branch: Created from /.test(primeira) ? primeira.split(' ')[0] : null
}

/**
 * As outras tasks da conversa em andamento ou pendentes cujo trabalho já está na branch da conversa e ainda não na
 * branchBase: os commits que o merge levaria e que estão nas branches dos workers delas, contados a partir de onde
 * cada branch saiu (o que a branch da conversa já tinha quando o worker abriu não é dele).
 */
function juntoNoMerge(projeto, opcoes) {
  exigir(opcoes, 'task')
  const task = lerTask(projeto, opcoes.task)
  if (!task.conversa) throw new ErroRegistro(`a task ${task.id} não está ligada a uma conversa`)
  const conversa = lerConversa(projeto, task.conversa) ?? {}
  const branch = opcoes.branch ?? conversa.branch ?? null
  const base = opcoes.base ?? conversa.branchBase ?? null
  if (!branch || !base) {
    throw new ErroRegistro(`a conversa ${task.conversa} não registra a branch dela e a branchBase: passe --branch <branch da conversa> --base <branchBase>`)
  }
  conferirRevisao(projeto, branch, '--branch')
  conferirRevisao(projeto, base, '--base')

  // O que o merge leva, do mais novo ao mais antigo: hash completo → "hash curto título".
  const entram = new Map()
  for (const linha of linhasDe(git(projeto, ['log', '--format=%H%x09%h %s', branch, '--not', base, '--']))) {
    const [hash, ...resto] = linha.split('\t')
    entram.set(hash, resto.join('\t'))
  }

  const outras = tasksDaConversa(projeto, task.conversa).filter((t) => t.id !== task.id && ['em-andamento', 'pendente'].includes(situacaoNaFila(t)))
  const junto = []
  for (const outra of outras) {
    const branches = branchesDeWorker(projeto, outra.id, [branch, base])
    const deles = new Set()
    for (const b of branches) {
      const partida = pontoDePartida(projeto, b)
      for (const hash of linhasDe(git(projeto, ['rev-list', `refs/heads/${b}`, '--not', base, ...(partida ? [partida] : []), '--']))) deles.add(hash)
    }
    const commits = [...entram].filter(([hash]) => deles.has(hash)).map(([, linha]) => linha)
    if (commits.length) junto.push({ id: outra.id, titulo: outra.titulo, situacao: situacaoNaFila(outra), branches, commits })
  }
  return { task: task.id, conversa: task.conversa, branch, base, entram: entram.size, outrasAtivas: outras.map((t) => t.id), junto }
}

// ---- fila arquivos: o que as tasks em andamento já tocaram, antes de escolher paralelo (SKILL, "Fila ou paralelo") ----

const nomesSeparadosPorNulo = (saida) => String(saida ?? '').split('\0').filter(Boolean)

/** Id do terminal do app gravado no evento do worker (o mesmo formato que o app aceita em registro/projetos.ts). */
const ID_DO_APP = /^T-[0-9a-f]{8}$/

/**
 * Workers da task pelo registro: cada `worker-iniciado` e cada `worker-movido` de chegada entra; o `worker-movido` de
 * saída tira o worker. A chave é o `workerApp`; evento sem ele (worker de antes dos terminais do app) não conta, igual
 * ao app (Decisão 160). Fica a branch que o evento trouxe, que o app só grava quando o worker tem worktree.
 */
function workersDoRegistro(projeto, id) {
  const workers = new Map()
  for (const e of lerEventos(pastaTask(projeto, id), Infinity)) {
    if (typeof e.workerApp !== 'string' || !ID_DO_APP.test(e.workerApp)) continue
    const chave = e.workerApp
    if (e.tipo === 'worker-movido' && typeof e.para === 'string') workers.delete(chave)
    else if (e.tipo === 'worker-iniciado' || (e.tipo === 'worker-movido' && typeof e.de === 'string')) {
      workers.set(chave, typeof e.branch === 'string' && e.branch.trim() ? e.branch.trim() : null)
    }
  }
  return workers
}

/** Pasta de cada branch que está aberta numa worktree do repositório. */
function pastasDasWorktrees(projeto) {
  const pastas = new Map()
  let pasta = null
  for (const linha of linhasDe(gitOuNulo(projeto, ['worktree', 'list', '--porcelain']))) {
    if (linha.startsWith('worktree ')) pasta = linha.slice('worktree '.length)
    else if (linha.startsWith('branch refs/heads/') && pasta) pastas.set(linha.slice('branch refs/heads/'.length), pasta)
  }
  return pastas
}

/** Arquivos com mudança ainda sem commit numa worktree (rastreados ou novos). Na troca de nome, fica o nome novo. */
function semCommitNa(pasta) {
  const entradas = nomesSeparadosPorNulo(gitOuNulo(pasta, ['status', '--porcelain=v1', '-z', '--untracked-files=all']))
  const arquivos = []
  for (let i = 0; i < entradas.length; i += 1) {
    const entrada = entradas[i]
    arquivos.push(entrada.slice(3))
    if (entrada[0] === 'R' || entrada[0] === 'C') i += 1 // o próximo campo é o nome antigo
  }
  return arquivos
}

/**
 * Para cada task em andamento da conversa, os arquivos que as branches dos workers dela mudaram desde que saíram
 * (o ponto de partida do reflog; sem ele, desde a base, o que pode trazer arquivos a mais, nunca a menos), mais o que
 * está sem commit na worktree de cada uma. Só informa: quem decide entre fila e paralelo é o orquestrador.
 */
function arquivosEmAndamento(projeto, opcoes) {
  exigir(opcoes, 'conversa')
  if (opcoes.base !== undefined) conferirRevisao(projeto, opcoes.base, '--base')
  const conversa = lerConversa(projeto, opcoes.conversa) ?? {}
  const base = opcoes.base ?? conversa.branchBase ?? null
  const fora = [conversa.branch, base].filter(Boolean)
  const pastas = pastasDasWorktrees(projeto)

  const tasks = tasksDaConversa(projeto, opcoes.conversa)
    .filter((t) => situacaoNaFila(t) === 'em-andamento')
    .map((task) => {
      const workers = workersDoRegistro(projeto, task.id)
      const doRegistro = [...new Set([...workers.values()].filter(Boolean))]
      const branches = branchesDeWorker(projeto, task.id, fora).map((branch) => {
        let partida = pontoDePartida(projeto, branch)
        if (!partida) {
          if (!base) throw new ErroRegistro(`a branch ${branch} não guarda de onde saiu e a conversa ${opcoes.conversa} não registra a branchBase: passe --base <branchBase>`)
          conferirRevisao(projeto, base, '--base')
          partida = git(projeto, ['merge-base', base, `refs/heads/${branch}`]).trim()
        }
        const arquivos = nomesSeparadosPorNulo(git(projeto, ['diff', '--name-only', '-z', partida, `refs/heads/${branch}`, '--']))
        const pasta = pastas.get(branch)
        const semCommit = pasta && existsSync(pasta) ? semCommitNa(pasta) : []
        return { branch, arquivos, ...(semCommit.length ? { semCommit } : {}) }
      })
      const semBranch = [...workers].filter(([, branch]) => !branch).map(([chave]) => chave)
      const sumidas = doRegistro.filter((b) => !branches.some((x) => x.branch === b) && !fora.includes(b))
      // Branch orq/<task>/<nome> fora do registro: pode ser de um worker cujo evento veio sem a branch.
      const soDoPadrao = branches.filter((b) => !doRegistro.includes(b.branch)).length
      const arquivos = [...new Set(branches.flatMap((b) => [...b.arquivos, ...(b.semCommit ?? [])]))].sort()

      const avisos = []
      if (semBranch.length > soDoPadrao) {
        avisos.push(
          `${semBranch.length === 1 ? '1 worker sem branch própria' : `${semBranch.length} workers sem branch própria`} no registro (${semBranch.join(', ')})` +
            (soDoPadrao ? ` e só ${soDoPadrao} branch orq/${task.id}/* fora dele` : '') +
            ': aberto sem --worktree, o worker grava na branch da conversa e os arquivos dele não aparecem aqui'
        )
      }
      if (sumidas.length) avisos.push(`branch do registro que não existe mais no repositório: ${sumidas.join(', ')}`)

      let motivo = null
      if (!arquivos.length) {
        if (!workers.size && !branches.length) motivo = 'sem worker: a task ainda não abriu worker'
        else if (!branches.length) motivo = 'worker sem branch própria: o que ele mudou está na branch da conversa, sem como separar desta task'
        else motivo = 'os workers ainda não mudaram arquivo'
      }
      return {
        id: task.id,
        titulo: task.titulo,
        workers: workers.size,
        branches,
        arquivos,
        ...(motivo ? { motivo } : {}),
        ...(avisos.length ? { aviso: avisos.join('; ') } : {})
      }
    })
  return { conversa: opcoes.conversa, base, tasks }
}

/** O app respondeu um consumo que dá para gravar? Protege o registro de uma resposta torta. */
const consumoLegivel = (c) =>
  Boolean(c) &&
  typeof c === 'object' &&
  typeof c.linha === 'string' &&
  typeof c.lidoEm === 'string' &&
  typeof c.parcial === 'boolean' &&
  typeof c.tokens === 'object' &&
  c.tokens !== null

/**
 * Consumo da task para gravar na conclusão (U2, Decisão 6): num terminal do app, pergunta ao tracker pelo canal.
 * Nunca impede a conclusão: sem resposta, recusa ou app antigo, volta um aviso. Fora do app, nem pergunta.
 */
async function consumoParaConclusao(task) {
  if (!noApp()) return { consumo: null, aviso: null }
  try {
    const consumo = await pedir('consumo', { task }, 15_000)
    if (!consumo) return { consumo: null, aviso: 'consumo não gravado: o tracker não tem consumo desta task' }
    if (!consumoLegivel(consumo)) return { consumo: null, aviso: 'consumo não gravado: a resposta do app não trouxe um consumo legível' }
    return { consumo, aviso: null }
  } catch (erro) {
    return { consumo: null, aviso: `consumo não gravado: ${erro.message}` }
  }
}

/** Saída de `worktrees` para ler no terminal: uma linha por item, primeiro os que saem. */
function textoDasWorktrees(r) {
  const linha = (i) => `  ${i.nome}${i.branch ? ` [${i.branch}]` : ''}: ${i.feito ?? i.motivo}`
  const bloco = (titulo, itens) => (itens.length ? [`${titulo} (${itens.length}):`, ...itens.map(linha)] : [`${titulo}: nenhum`])
  const cabeca = `worktrees em ${r.pasta}`
  if (r.saiu) return [cabeca, ...bloco('saiu', r.saiu), ...bloco('ficou', r.ficou), ...(r.aviso ? [`aviso: ${r.aviso}`] : [])].join('\n')
  return [
    cabeca,
    ...bloco('remover', r.itens.filter((i) => i.acao === 'remover')),
    ...bloco('fica', r.itens.filter((i) => i.acao === 'fica')),
    'só a lista: nada foi removido (com --remover, sai o que está em "remover")'
  ].join('\n')
}

const OPCOES_DE_WORKTREES = new Set(['projeto', 'json', 'remover'])

async function executar(posicionais, opcoes) {
  const [comando, acao] = posicionais
  if (comando === 'worker') return worker(acao, opcoes)
  if (comando === 'tarefa') return tarefa(acao, opcoes)
  const projeto = resolve(opcoes.projeto ?? process.cwd())
  if (!existsSync(projeto)) throw new ErroRegistro(`projeto não encontrado: ${projeto}`)

  if (comando === 'task' && acao === 'propor') {
    return proporTask(projeto, {
      titulo: opcoes.titulo,
      pedido: opcoes.pedido,
      criterios: opcoes.criterio ?? [],
      sdd: opcoes.sdd ?? null,
      conversa: opcoes.conversa ?? null
    })
  }
  if (comando === 'task' && acao === 'criar') {
    recusarOpcoesDesconhecidas(opcoes, OPCOES_DE_TASK_CRIAR, 'task criar')
    exigir(opcoes, 'titulo', 'pedido')
    // Critério só a task rápida dispensa (pergunta respondida no mesmo turno).
    if (opcoes.rapida !== true) exigir(opcoes, 'criterio')
    return criarTask(projeto, {
      titulo: opcoes.titulo,
      pedido: opcoes.pedido,
      criterios: opcoes.criterio ?? [],
      sdd: opcoes.sdd ?? null,
      conversa: opcoes.conversa ?? null,
      trecho: opcoes.trecho ?? null,
      modo: opcoes.modo ?? null,
      motivo: opcoes.motivo ?? null,
      rapida: opcoes.rapida === true,
      resposta: opcoes.resposta ?? null
    })
  }
  if (comando === 'task' && acao === 'ajustar') {
    exigir(opcoes, 'task')
    return ajustarTask(projeto, opcoes.task, {
      titulo: opcoes.titulo,
      pedido: opcoes.pedido,
      criterios: opcoes.criterio
    })
  }
  if (comando === 'task' && acao === 'confirmar') {
    exigir(opcoes, 'task')
    const pendente = listarDecisoes(pastaTask(projeto, opcoes.task)).find(
      (d) => d.tipo === 'confirmar-task' && !d.resposta
    )
    if (pendente) {
      throw new ErroRegistro(`o Marcus ainda não respondeu ${pendente.id}; não confirme a task por conta própria`)
    }
    const atual = lerTask(projeto, opcoes.task)
    if (atual.estado !== 'proposta') throw new ErroRegistro(`a task ${opcoes.task} não está proposta (${situacaoNaFila(atual)})`)
    const task = confirmarTask(projeto, opcoes.task, { modo: opcoes.modo ?? null, motivo: opcoes.motivo ?? null })
    return { ...task, situacao: situacaoNaFila(task) }
  }
  if (comando === 'task' && acao === 'iniciar') {
    exigir(opcoes, 'task')
    const task = iniciarTask(projeto, opcoes.task, { motivo: opcoes.motivo ?? '' })
    return { ...task, situacao: situacaoNaFila(task) }
  }
  if (comando === 'task' && acao === 'cancelar') {
    exigir(opcoes, 'task', 'motivo')
    const aviso = await conferirWorkersAntesDeCancelar(projeto, opcoes.task)
    const task = cancelarTask(projeto, opcoes.task, { motivo: opcoes.motivo })
    // A confirmar: o cartão aberto é respondido "Cancelada pelo orquestrador", como o painel faz (Decisão 68).
    const cartoesFechados = fecharConfirmacaoDaCancelada(projeto, task.id).map((d) => d.id)
    return {
      ...task,
      situacao: situacaoNaFila(task),
      proxima: proximaDaFila(projeto, task.conversa),
      ...(cartoesFechados.length ? { cartoesFechados } : {}),
      ...(aviso ? { aviso } : {})
    }
  }
  if (comando === 'task' && acao === 'concluir') {
    exigir(opcoes, 'task')
    // A recusa sai antes de qualquer pedido ao app (Decisão 7).
    const recusa = recusaDeConcluir(projeto, opcoes.task)
    if (recusa) throw new ErroRegistro(recusa)
    // Estimativa inválida também recusa antes do app: nada é gravado.
    const tempoHumano = lerTempoHumano(opcoes['tempo-humano'], opcoes['tempo-humano-motivo'])
    const { consumo, aviso } = await consumoParaConclusao(opcoes.task)
    const { aviso: avisoDoRegistro, ...task } = concluirTask(projeto, opcoes.task, consumo, tempoHumano)
    const avisos = [aviso, avisoDoRegistro].filter(Boolean)
    return {
      ...task,
      situacao: situacaoNaFila(task),
      proxima: proximaDaFila(projeto, task.conversa),
      ...(avisos.length ? { aviso: avisos.join('; ') } : {})
    }
  }
  if (comando === 'fila' && acao === 'mover') {
    exigir(opcoes, 'task', 'motivo')
    const task = moverNaFila(projeto, opcoes.task, { antesDe: opcoes['antes-de'] ?? null, depoisDe: opcoes['depois-de'] ?? null }, { motivo: opcoes.motivo })
    return { conversa: task.conversa, movida: task.id, tasks: tasksDaConversa(projeto, task.conversa).map(naFila) }
  }
  if (comando === 'fila' && acao === 'junto') return juntoNoMerge(projeto, opcoes)
  if (comando === 'fila' && acao === 'arquivos') return arquivosEmAndamento(projeto, opcoes)
  if (comando === 'fila' && !acao) {
    exigir(opcoes, 'conversa')
    return { conversa: opcoes.conversa, tasks: tasksDaConversa(projeto, opcoes.conversa).map(naFila), proxima: proximaDaFila(projeto, opcoes.conversa) }
  }
  if (comando === 'consumo') return consumoPorEstrategia(projeto)
  if (comando === 'worktrees' && !acao) {
    recusarOpcoesDesconhecidas(opcoes, OPCOES_DE_WORKTREES, 'worktrees')
    const resultado = opcoes.remover ? removerWorktrees(projeto) : analisarWorktrees(projeto)
    return opcoes.json ? resultado : textoDasWorktrees(resultado)
  }
  if (comando === 'estrategia') {
    exigir(opcoes, 'task', 'nome', 'motivo')
    return definirEstrategia(projeto, opcoes.task, opcoes.nome, opcoes.motivo)
  }
  if (comando === 'fase') {
    exigir(opcoes, 'task', 'fase')
    return definirFase(projeto, opcoes.task, opcoes.fase)
  }
  if (comando === 'agora') {
    exigir(opcoes, 'task')
    return definirAgora(projeto, opcoes.task, opcoes.texto)
  }
  if (comando === 'decisao') {
    exigir(opcoes, 'task', 'categoria', 'pergunta')
    return criarDecisao(projeto, opcoes.task, {
      categoria: opcoes.categoria,
      pergunta: opcoes.pergunta,
      opcoes: opcoes.opcao ?? [],
      origem: opcoes.origem ?? null
    })
  }
  if (comando === 'evento') {
    exigir(opcoes, 'task', 'tipo')
    // Quem decidiu e quando não vêm da linha de comando: o registro não pode ser forjado por quem o escreve.
    const { task, tipo, projeto: _projeto, ator: _ator, v: _v, em: _em, ...resto } = opcoes
    if (!TIPOS_DO_ORQUESTRADOR.includes(tipo)) {
      throw new ErroRegistro(`evento ${tipo} não pode ser gravado pelo script. Use: ${TIPOS_DO_ORQUESTRADOR.join(', ')}`)
    }
    // Sem o id do terminal do app, o worker não aparece no app nem na fila: quem grava o `worker-iniciado` é o `worker abrir`.
    if (tipo === 'worker-iniciado' && !(typeof resto.workerApp === 'string' && ID_DO_APP.test(resto.workerApp))) {
      throw new ErroRegistro(
        'evento worker-iniciado exige --workerApp T-xxxxxxxx (o id do terminal do app). Abra o worker com orq.mjs worker abrir: o app grava o worker-iniciado sozinho'
      )
    }
    lerTask(projeto, task)
    acrescentarEvento(pastaTask(projeto, task), { ...resto, tipo, ator: 'orquestrador' })
    return { gravado: true, tipo }
  }
  if (comando === 'listar') {
    const ids = opcoes.task ? [opcoes.task] : listarTasks(projeto).map((t) => t.id)
    return ids.map((id) => {
      try {
        const task = lerTask(projeto, id)
        const pasta = pastaTask(projeto, id)
        return {
          ...task,
          situacao: situacaoNaFila(task),
          fila: filaDe(task),
          faseAtual: deduzirFase(projeto, task),
          decisoes: listarDecisoes(pasta),
          ultimosEventos: lerEventos(pasta, 8)
        }
      } catch (erro) {
        return { id, erro: String(erro.message) }
      }
    })
  }
  if (!comando || comando === 'ajuda' || comando === 'help') return AJUDA
  throw new ErroRegistro(`comando desconhecido: ${posicionais.join(' ')}\n\n${AJUDA}`)
}

/** Comandos de marco que aceitam --agora: o registro vai na mesma chamada da ação que ele registra. */
const MARCOS_COM_AGORA = ['evento', 'estrategia', 'decisao', 'task concluir', 'worker abrir', 'worker encerrar']

function juntarNaSaida(saida, extra) {
  return saida && typeof saida === 'object' && !Array.isArray(saida) ? { ...saida, ...extra } : saida
}

/**
 * Roda o comando e, com --agora, grava o resumo do agora depois dele. Texto e task são conferidos antes da ação:
 * um agora recusado não deixa a ação feita pela metade. O texto não vai para os campos do comando (o evento grava o resto).
 */
async function executarComAgora(posicionais, opcoes) {
  if (opcoes.agora === undefined) return executar(posicionais, opcoes)
  const [comando, acao] = posicionais
  const nome = comando === 'task' || comando === 'worker' ? `${comando} ${acao ?? ''}` : comando
  if (!MARCOS_COM_AGORA.includes(nome)) {
    throw new ErroRegistro(`--agora só vale em ${MARCOS_COM_AGORA.join(', ')}; aqui, use orq.mjs agora --task ID --texto "..."`)
  }
  const { agora: bruto, ...resto } = opcoes
  if (!resto.task) throw new ErroRegistro(`--agora exige --task${nome === 'worker encerrar' ? ' (a task do worker)' : ''}`)
  const texto = textoDoAgora(bruto)
  const projeto = resolve(resto.projeto ?? process.cwd())
  lerTask(projeto, resto.task)
  const saida = await executar(posicionais, resto)
  try {
    return juntarNaSaida(saida, { agora: definirAgora(projeto, resto.task, texto).agora })
  } catch (erro) {
    if (!(erro instanceof ErroRegistro)) throw erro
    const aviso = [saida?.aviso, `agora não gravado: ${erro.message}`].filter(Boolean).join('; ')
    return juntarNaSaida(saida, { aviso })
  }
}

try {
  const { posicionais, opcoes } = lerArgumentos(process.argv.slice(2))
  const saida = await executarComAgora(posicionais, opcoes)
  process.stdout.write(typeof saida === 'string' ? `${saida}\n` : `${JSON.stringify(saida, null, 2)}\n`)
} catch (erro) {
  if (!(erro instanceof ErroRegistro)) throw erro
  process.stderr.write(`orq: ${erro.message}\n`)
  process.exitCode = 1
}
