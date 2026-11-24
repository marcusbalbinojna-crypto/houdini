// O que o app fez com uma sessão que foi para o segundo plano do Claude Code, ou que não voltou numa retomada
// (D-002, D-003): a frase pronta e, quando há, a saída do comando que falhou ou as últimas linhas da tela.
import type { SituacaoDeRetomada } from '@shared/protocolo'

export function SituacaoDaRetomada({ situacao }: { situacao: SituacaoDeRetomada }) {
  return (
    <div className={`situacao-retomada${situacao.tipo === 'trazendo' ? '' : ' falha'}`} role="status">
      <span className="texto">{situacao.texto}</span>
      {situacao.saida && <pre className="saida">{situacao.saida}</pre>}
    </div>
  )
}
