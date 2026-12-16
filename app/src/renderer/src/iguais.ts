// Igualdade de conteúdo para o que vem do motor. O retrato chega inteiro a cada evento, com objetos novos mesmo onde
// nada mudou: comparar por referência fazia os `memo` e `useMemo` refazerem tudo (S3). Puro.

/**
 * Mesmo conteúdo: textos, números, booleanos, nulo e indefinido por valor; listas e objetos simples campo a campo.
 * Qualquer outra coisa (função, Set, Map, Date, instância de classe) só é igual a si mesma, e NaN nunca é igual:
 * na dúvida diz "diferente", e quem usa refaz como antes.
 */
export function iguais(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i += 1) if (!iguais(a[i], b[i])) return false
    return true
  }
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false
  const ca = Object.keys(a)
  if (ca.length !== Object.keys(b).length) return false
  const oa = a as Record<string, unknown>
  const ob = b as Record<string, unknown>
  for (const chave of ca) if (!Object.hasOwn(ob, chave) || !iguais(oa[chave], ob[chave])) return false
  return true
}
