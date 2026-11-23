// Abre o documento .orqboard só para leitura: a aba nunca altera o arquivo.
// Se o arquivo mudar no disco, vale o que veio de fora.
export function abrirDocumento() {
  const documento = orca.document
  if (!documento) throw new Error('este arquivo roda como editor do Orca')
  return documento.session<string>({ merge: (_base, deFora) => deFora })
}

export type IdentidadeDoQuadro = { projectId: string; nome: string }

export function lerIdentidade(texto: string): IdentidadeDoQuadro {
  const dados = JSON.parse(texto) as Partial<IdentidadeDoQuadro>
  if (typeof dados.projectId !== 'string' || !dados.projectId) throw new Error('falta "projectId"')
  return { projectId: dados.projectId, nome: typeof dados.nome === 'string' ? dados.nome : 'projeto' }
}
