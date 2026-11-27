// Endereço do serviço de terminais (Decisão 89): tudo deriva da pasta de dados do app. Uma pasta de dados, um
// catálogo, um serviço. Um app com outra pasta de dados (teste, `--user-data-dir`) nunca enxerga o serviço de outra.
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'

/**
 * 12 primeiros hex do SHA-256 da pasta de dados, em minúsculas. Nunca derive a chave de outra coisa: dois serviços
 * para o mesmo catálogo fariam o app retomar por cima de um processo vivo no outro. A pasta é normalizada (barras,
 * barra final) para o mesmo lugar sempre dar a mesma chave.
 */
export const chaveDosDados = (dados: string): string => createHash('sha256').update(resolve(dados).toLowerCase()).digest('hex').slice(0, 12)

/** Pipe de controle: a versão do protocolo vai no nome. */
export const nomeDoPipe = (dados: string, protocolo: number): string => `\\\\.\\pipe\\houdini-terminais-v${protocolo}-${chaveDosDados(dados)}`

/** Arquivos do serviço na pasta de dados: `vivo.json` (congelado), o token desta versão e o diário. */
export function arquivosDoServico(dados: string, protocolo: number) {
  const pasta = join(resolve(dados), 'servico')
  return { pasta, vivo: join(pasta, 'vivo.json'), token: join(pasta, `servico-v${protocolo}.token`), diario: join(pasta, 'servico.log') }
}

/** Base das cópias: fora da pasta instalada e do perfil móvel (`%LOCALAPPDATA%`, Decisão 88). */
export const pastaBaseDoServico = (localAppData: string, dados: string): string => join(localAppData, 'Houdini', 'servico', chaveDosDados(dados))

/** Pasta de uma geração dentro da base. */
export const pastaDaGeracao = (base: string, geracao: string): string => join(base, geracao)

/** Pipes a tentar sem `vivo.json`: o do protocolo atual e os das versões menores, nessa ordem. */
export const pipesConhecidos = (dados: string, protocolo: number): { protocolo: number; pipe: string; token: string }[] =>
  Array.from({ length: Math.max(1, protocolo) }, (_, i) => protocolo - i).map((p) => ({ protocolo: p, pipe: nomeDoPipe(dados, p), token: arquivosDoServico(dados, p).token }))
