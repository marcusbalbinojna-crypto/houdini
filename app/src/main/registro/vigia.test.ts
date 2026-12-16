import { describe, expect, it } from 'vitest'
import { alvoDoVigia } from './vigia'

describe('o vigia de .claude/orq só acorda a releitura pelo que o motor lê (S1)', () => {
  it('task.json, eventos, decisões, avisos e a pasta da task apontam a task, com \\ ou /', () => {
    expect(alvoDoVigia('change', 'tasks\\minha-task\\task.json')).toEqual({ tipo: 'task', id: 'minha-task' })
    expect(alvoDoVigia('change', 'tasks/minha-task/task.json.1234.tmp')).toEqual({ tipo: 'task', id: 'minha-task' })
    expect(alvoDoVigia('change', 'tasks\\minha-task\\eventos.jsonl')).toEqual({ tipo: 'task', id: 'minha-task' })
    expect(alvoDoVigia('change', 'tasks\\minha-task\\decisoes')).toEqual({ tipo: 'task', id: 'minha-task' })
    expect(alvoDoVigia('change', 'tasks\\minha-task\\decisoes\\D-001.json')).toEqual({ tipo: 'task', id: 'minha-task' })
    expect(alvoDoVigia('change', 'tasks\\minha-task\\decisoes\\D-001.json.99.tmp')).toEqual({ tipo: 'task', id: 'minha-task' })
    expect(alvoDoVigia('change', 'tasks\\minha-task\\avisos\\A-002.json')).toEqual({ tipo: 'task', id: 'minha-task' })
    expect(alvoDoVigia('rename', 'tasks\\minha-task')).toEqual({ tipo: 'task', id: 'minha-task' })
  })

  it('as conversas apontam as conversas; a pasta tasks inteira e o evento sem nome relêem o projeto', () => {
    expect(alvoDoVigia('change', 'conversas\\C-abc123.json')).toEqual({ tipo: 'conversas' })
    expect(alvoDoVigia('change', 'conversas/C-abc123.md')).toEqual({ tipo: 'conversas' })
    expect(alvoDoVigia('change', 'conversas')).toEqual({ tipo: 'conversas' })
    expect(alvoDoVigia('rename', 'tasks')).toEqual({ tipo: 'tudo' })
    expect(alvoDoVigia('change', null)).toEqual({ tipo: 'tudo' })
    expect(alvoDoVigia('change', undefined)).toEqual({ tipo: 'tudo' })
    expect(alvoDoVigia('change', '')).toEqual({ tipo: 'tudo' })
  })

  it('no Windows, criar um arquivo manda um change da pasta que o contém: na pasta da task e em tasks, só o rename conta', () => {
    expect(alvoDoVigia('change', 'tasks\\minha-task')).toEqual({ tipo: 'nada' })
    expect(alvoDoVigia('change', 'tasks')).toEqual({ tipo: 'nada' })
    // A pasta de decisões mudou: entrou ou saiu uma decisão.
    expect(alvoDoVigia('change', 'tasks\\minha-task\\decisoes')).toEqual({ tipo: 'task', id: 'minha-task' })
    expect(alvoDoVigia('rename', 'tasks\\minha-task\\task.json')).toEqual({ tipo: 'task', id: 'minha-task' })
  })

  it('artefatos dos workers dentro da task, o histórico com .git, o kanban e o resto da pasta não relêem nada', () => {
    for (const nome of [
      'tasks\\minha-task\\registro.md',
      'tasks\\minha-task\\brief-autor.md',
      'tasks\\minha-task\\depois.png',
      'tasks\\minha-task\\check.log',
      'tasks\\minha-task\\bench\\07-escala-por-workers.mjs',
      'tasks\\minha-task\\bench',
      'tasks\\minha-task\\capturas\\tela-1.png',
      'tasks\\minha-task\\historico\\.git\\objects\\ab\\cdef',
      'tasks\\minha-task\\historico\\repo\\task.json',
      'tasks\\minha-task\\scripts\\eventos.jsonl',
      'kanban\\kanban.json',
      'kanban',
      'quadro.orqboard'
    ]) {
      for (const evento of ['rename', 'change']) expect(alvoDoVigia(evento, nome), `${evento} ${nome}`).toEqual({ tipo: 'nada' })
    }
  })
})
