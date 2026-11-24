// Chip de cota de um provedor (tracker de uso): o mesmo na faixa de status e na janela Nova conversa (Decisão 84).
import { ALERTA_DE_COTA, type Provedor, cotaNaTela, curtoDaJanela, idade, textoDaJanela } from '@shared/uso'
import { useAgora, useOrq } from '../estado'

/**
 * Chip de cota de um provedor (tracker de uso, Q2 a): 5 h e semana, por extenso quando não há dado (Decisão 57); a
 * dica traz reset, idade da leitura, conta e plano. Alerta a partir de 80% em qualquer janela.
 */
export function ChipDeCota({ provedor, nome }: { provedor: Provedor; nome: string }) {
  const { estado } = useOrq()
  const agora = useAgora()
  const uso = estado?.uso
  if (!uso) return null
  const cota = cotaNaTela(uso.cotas, provedor, agora, uso.semNode)
  const alerta = [cota.cincoHoras, cota.semana].some((j) => j.tipo === 'valor' && j.usadoPct >= ALERTA_DE_COTA)
  const dica = [
    `${nome}${cota.plano ? ` · plano ${cota.plano}` : ''}`,
    `5 horas: ${textoDaJanela(cota.cincoHoras, agora, provedor)}`,
    `semana: ${textoDaJanela(cota.semana, agora, provedor)}`,
    cota.lidaEm ? `última leitura ${idade(cota.lidaEm, agora)}${cota.conta ? ` · conta ${cota.conta}` : ''}` : 'nenhuma leitura ainda'
  ].join('\n')
  const iguais = cota.cincoHoras.tipo === 'semDado' && cota.semana.tipo === 'semDado' && curtoDaJanela(cota.cincoHoras) === curtoDaJanela(cota.semana)
  return (
    <span className={`chip-cota${alerta ? ' alerta' : ''}`} title={dica} aria-label={dica.replace(/\n/g, '; ')} data-provedor={provedor}>
      {nome}
      {iguais ? (
        <b className="sem-dado">{curtoDaJanela(cota.semana)}</b>
      ) : (
        <>
          <span>
            5h <b className={cota.cincoHoras.tipo === 'semDado' ? 'sem-dado' : undefined}>{curtoDaJanela(cota.cincoHoras)}</b>
          </span>
          <span>
            sem. <b className={cota.semana.tipo === 'semDado' ? 'sem-dado' : undefined}>{curtoDaJanela(cota.semana)}</b>
          </span>
        </>
      )}
    </span>
  )
}
