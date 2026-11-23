#!/usr/bin/env node
// Comando que o agente orquestrador usa para gravar no registro do projeto.
// Uso: node orq.mjs <comando> --projeto <caminho> [opções]. Imprime JSON; em erro, sai com código 1.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  CATEGORIAS,
  ESTRATEGIAS,
  ErroRegistro,
  FASES,
  TIPOS_DO_ORQUESTRADOR,
  acrescentarEvento,
  ajustarTask,
  concluirTask,
  confirmarTask,
  criarDecisao,
  deduzirFase,
  definirEstrategia,
  definirFase,
  lerEventos,
  lerTask,
  listarDecisoes,
  listarTasks,
  pastaTask,
  proporTask
} from './registro.mjs'

const AJUDA = `orq: registro de tasks do orquestrador

  task propor     --titulo T --pedido P [--criterio C]... [--sdd FEATURE] [--conversa C-xxxx]
  task ajustar    --task ID [--titulo T] [--pedido P] [--criterio C]...
  task confirmar  --task ID
  task concluir   --task ID
  estrategia      --task ID --nome <${Object.keys(ESTRATEGIAS).join('|')}> --motivo M
  fase            --task ID --fase <${FASES.join('|')}>
  decisao         --task ID --categoria <${CATEGORIAS.join('|')}> --pergunta P [--opcao O]... [--origem X]
  evento          --task ID --tipo <tipo> [--resumo R] [--chave valor]...
  listar          [--task ID]

Toda chamada aceita --projeto <caminho da raiz do projeto>; sem ela, usa a pasta atual.
Tipos de evento: ${TIPOS_DO_ORQUESTRADOR.join(', ')}`

const REPETIVEIS = new Set(['criterio', 'opcao'])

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
    const valor = argv[i + 1]
    if (valor === undefined || valor.startsWith('--')) throw new ErroRegistro(`--${chave} exige um valor`)
    i += 1
    if (REPETIVEIS.has(chave)) opcoes[chave] = [...(opcoes[chave] ?? []), valor]
    else opcoes[chave] = valor
  }
  return { posicionais, opcoes }
}

function exigir(opcoes, ...chaves) {
  for (const chave of chaves) if (!opcoes[chave]) throw new ErroRegistro(`falta --${chave}`)
}

function executar(posicionais, opcoes) {
  const projeto = resolve(opcoes.projeto ?? process.cwd())
  if (!existsSync(projeto)) throw new ErroRegistro(`projeto não encontrado: ${projeto}`)
  const [comando, acao] = posicionais

  if (comando === 'task' && acao === 'propor') {
    return proporTask(projeto, {
      titulo: opcoes.titulo,
      pedido: opcoes.pedido,
      criterios: opcoes.criterio ?? [],
      sdd: opcoes.sdd ?? null,
      conversa: opcoes.conversa ?? null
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
    return confirmarTask(projeto, opcoes.task)
  }
  if (comando === 'task' && acao === 'concluir') {
    exigir(opcoes, 'task')
    return concluirTask(projeto, opcoes.task)
  }
  if (comando === 'estrategia') {
    exigir(opcoes, 'task', 'nome', 'motivo')
    return definirEstrategia(projeto, opcoes.task, opcoes.nome, opcoes.motivo)
  }
  if (comando === 'fase') {
    exigir(opcoes, 'task', 'fase')
    return definirFase(projeto, opcoes.task, opcoes.fase)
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

try {
  const { posicionais, opcoes } = lerArgumentos(process.argv.slice(2))
  const saida = executar(posicionais, opcoes)
  process.stdout.write(typeof saida === 'string' ? `${saida}\n` : `${JSON.stringify(saida, null, 2)}\n`)
} catch (erro) {
  if (!(erro instanceof ErroRegistro)) throw erro
  process.stderr.write(`orq: ${erro.message}\n`)
  process.exitCode = 1
}
