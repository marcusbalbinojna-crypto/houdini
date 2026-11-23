// Preferências do app (C1) e a última lista de projetos, na pasta de dados do próprio app.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Preferencias, Projeto, Tela } from '@shared/protocolo'

export type Janela = { x?: number; y?: number; width: number; height: number; maximizada: boolean }

export type Guardado = { v: 1; janela: Janela; preferencias: Preferencias; projetos: Projeto[] }

const PADRAO: Guardado = {
  v: 1,
  janela: { width: 1440, height: 900, maximizada: false },
  preferencias: { tela: 'conversas', sessao: null, task: null },
  projetos: []
}

const TELAS: Tela[] = ['conversas', 'quadro', 'fluxo']

function gravarJson(arquivo: string, valor: unknown): void {
  mkdirSync(dirname(arquivo), { recursive: true })
  const temporario = `${arquivo}.${process.pid}.tmp`
  writeFileSync(temporario, `${JSON.stringify(valor, null, 2)}\n`, 'utf8')
  renameSync(temporario, arquivo)
}

export function validarPreferencias(valor: unknown): Preferencias {
  const p = (valor ?? {}) as Record<string, unknown>
  const texto = (v: unknown) => (typeof v === 'string' && v.length <= 200 ? v : null)
  return { tela: TELAS.includes(p.tela as Tela) ? (p.tela as Tela) : 'conversas', sessao: texto(p.sessao), task: texto(p.task) }
}

export function criarGuarda(pasta: string) {
  const arquivo = join(pasta, 'orquestrador.json')
  let atual: Guardado = PADRAO
  try {
    if (existsSync(arquivo)) {
      const lido = JSON.parse(readFileSync(arquivo, 'utf8')) as Partial<Guardado>
      atual = {
        v: 1,
        janela: { ...PADRAO.janela, ...(lido.janela ?? {}) },
        preferencias: validarPreferencias(lido.preferencias),
        projetos: Array.isArray(lido.projetos) ? lido.projetos.filter((p) => p && typeof p.id === 'string' && typeof p.caminho === 'string') : []
      }
    }
  } catch {
    atual = PADRAO
  }
  const salvar = (mudanca: Partial<Guardado>) => {
    atual = { ...atual, ...mudanca }
    try {
      gravarJson(arquivo, atual)
    } catch {
      // sem gravar, o app segue com o que tem na memória
    }
  }
  return {
    janela: (): Janela => atual.janela,
    salvarJanela: (janela: Janela) => salvar({ janela }),
    preferencias: (): Preferencias => atual.preferencias,
    salvarPreferencias: (preferencias: unknown) => salvar({ preferencias: validarPreferencias(preferencias) }),
    projetos: (): Projeto[] => atual.projetos,
    salvarProjetos: (projetos: Projeto[]) => salvar({ projetos })
  }
}

export type Guarda = ReturnType<typeof criarGuarda>
