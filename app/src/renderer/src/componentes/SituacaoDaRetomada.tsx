// O que o app fez com uma sessão que foi para o segundo plano do Claude Code, ou que não voltou numa retomada
// (D-002, D-003): a frase pronta e, quando há, a saída do comando que falhou ou as últimas linhas da tela. As duas
// situações do serviço de terminais (sessão sem ligação, sessão em outro serviço) são aviso, não falha.
import type { SituacaoDeRetomada } from '@shared/protocolo'

const SEM_FALHA: SituacaoDeRetomada['tipo'][] = ['trazendo', 'sem-ligacao', 'em-outro-servico']

export function SituacaoDaRetomada({ situacao }: { situacao: SituacaoDeRetomada }) {
  return (
    <div className={`situacao-retomada${SEM_FALHA.includes(situacao.tipo) ? '' : ' falha'}`} role="status">
      <span className="texto">{situacao.texto}</span>
      {situacao.saida && <pre className="saida">{situacao.saida}</pre>}
    </div>
  )
}
