// Skills por projeto (P-4 da revisão de tokens). A listagem de skills vai em toda requisição de toda sessão; as que
// não servem ao projeto da sessão saem dela pelo `skillOverrides` do --settings (`ganchos.ts`). Funções puras: o motor
// guarda as liberadas de cada projeto, a tela Projetos edita.

/**
 * Skills que o app desliga por padrão nas sessões que ele abre (orquestrador, conversa e worker), em qualquer projeto
 * (D-001), menos as liberadas no projeto da sessão (D-002: "o app desliga a lista por padrão e cada projeto tem as suas
 * skills liberadas, editável na tela Projetos"). São skills globais do Marcus feitas para outro tipo de trabalho. Fora
 * do app nada muda: a chave vai só no --settings das sessões do app. Skill de plugin não entra: o `skillOverrides` não
 * vale para elas.
 */
export const SKILLS_DESLIGADAS_POR_PADRAO = [
  'hyperframes',
  'hyperframes-animation',
  'hyperframes-audio',
  'hyperframes-cli',
  'hyperframes-core',
  'hyperframes-creative',
  'hyperframes-keyframes',
  'hyperframes-registry',
  'hyperframes-studio',
  'dominio-db',
  'dominio-instrutor',
  'dominio-sistema',
  'escala-trabalho',
  'reforma-tributaria',
  'orcamento',
  'logo-design',
  'logo-generator',
  'image-use',
  'media-use',
  'reverse-any-video',
  'reverse-engineer-anything',
  'style-sampling'
] as const

/** Liberadas de saída num projeto do Axion (D-002): o trabalho do escritório. */
const DO_AXION = ['dominio-db', 'dominio-instrutor', 'dominio-sistema', 'reforma-tributaria', 'escala-trabalho', 'orcamento']

/** Para comparar: sem acento e sem diferenciar maiúsculas ("Vídeos" vale "videos"). */
const semAcento = (texto: string): string => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Só nomes da lista, sem repetição, na ordem da lista. O que não é lista de nomes vira nenhuma liberada. */
export function validarLiberadas(valor: unknown): string[] {
  const pedidas = new Set(Array.isArray(valor) ? valor.filter((s): s is string => typeof s === 'string') : [])
  return SKILLS_DESLIGADAS_POR_PADRAO.filter((s) => pedidas.has(s))
}

/**
 * Valor inicial das liberadas de um projeto que ainda não tem o campo gravado (D-002): pasta ou nome com "axion",
 * "Jna-Hub" ou "Inteligencia" libera as do escritório; com "Videos", as hyperframes. Depois de gravado, vale o que o
 * Marcus editar na tela Projetos.
 */
export function liberadasIniciais(nome: string, caminho: string): string[] {
  const onde = semAcento(`${nome}\n${caminho}`)
  const liberadas: string[] = []
  if (['axion', 'jna-hub', 'inteligencia'].some((marca) => onde.includes(marca))) liberadas.push(...DO_AXION)
  if (onde.includes('videos')) liberadas.push(...SKILLS_DESLIGADAS_POR_PADRAO.filter((s) => s.startsWith('hyperframes')))
  return validarLiberadas(liberadas)
}

/** As skills que uma sessão do projeto abre desligadas: a lista menos as liberadas nele. Sem projeto: a lista toda. */
export function skillsDesligadas(liberadas: readonly string[] | undefined): string[] {
  const fora = new Set(liberadas ?? [])
  return SKILLS_DESLIGADAS_POR_PADRAO.filter((s) => !fora.has(s))
}
