// Chips de cota (tracker de uso): o mesmo chip na faixa do rodapé e na janela Nova conversa (Decisão 84). E o aviso
// de formato não reconhecido (U4), no mesmo desenho de chip, à esquerda do rodapé. E a soma do tempo humano estimado
// das tasks concluídas, ao lado da cota.
import { TriangleAlert } from 'lucide-react'
import { dicaDosAvisos } from '@shared/formatos'
import {
  ALERTA_DE_COTA,
  PERIODOS_DO_TEMPO_HUMANO,
  type Provedor,
  cotaDoAgyNaTela,
  cotaNaTela,
  curtoDaJanela,
  dicaDoFable,
  fableNaTela,
  formatarHoras,
  idade,
  semDadoNaTela,
  tempoHumanoPorPeriodo,
  textoDaJanela,
  textoDaSomaDoTempoHumano
} from '@shared/uso'
import { useAgora, useOrq } from '../estado'

/**
 * Chip de cota de um provedor (tracker de uso, Q2 a): 5 h e semana, por extenso quando não há dado (Decisão 57); a
 * dica traz reset, idade da leitura, conta e plano. Alerta a partir de 80% em qualquer janela. Janela vencida do
 * Codex aparece como 0% (sem uso desde o reset) e não alerta. Antigravity (`agy`): lido do `agy -p /usage` a cada
 * 15 min; sem agy, versão velha ou sem login, o motivo aparece no lugar do número.
 */
export function ChipDeCota({ provedor, nome }: { provedor: Provedor; nome: string }) {
  const { estado } = useOrq()
  const agora = useAgora()
  const uso = estado?.uso
  if (!uso) return null
  const cota = provedor === 'agy' ? cotaDoAgyNaTela(uso.cotas, uso.agy, agora) : cotaNaTela(uso.cotas, provedor, agora, uso.semNode)
  const alerta = [cota.cincoHoras, cota.semana].some((j) => j.tipo === 'valor' && j.usadoPct >= ALERTA_DE_COTA)
  const dica = [
    `${nome}${cota.plano ? ` · plano ${cota.plano}` : ''}`,
    `5 horas: ${textoDaJanela(cota.cincoHoras, agora, provedor)}`,
    `semana: ${textoDaJanela(cota.semana, agora, provedor)}`,
    cota.lidaEm ? `última leitura ${idade(cota.lidaEm, agora)}${cota.conta ? ` · conta ${cota.conta}` : ''}` : 'nenhuma leitura ainda',
    ...(provedor === 'agy' && uso.agy ? [`última consulta ao agy ${idade(uso.agy.tentadaEm, agora)}${uso.agy.versao ? ` · agy ${uso.agy.versao}` : ''}`] : [])
  ].join('\n')
  const semDado5h = semDadoNaTela(cota.cincoHoras, provedor)
  const semDadoSemana = semDadoNaTela(cota.semana, provedor)
  const iguais = semDado5h && semDadoSemana && curtoDaJanela(cota.cincoHoras, provedor) === curtoDaJanela(cota.semana, provedor)
  return (
    <span className={`chip-cota${alerta ? ' alerta' : ''}`} title={dica} aria-label={dica.replace(/\n/g, '; ')} data-provedor={provedor}>
      {nome}
      {iguais ? (
        <b className="sem-dado">{curtoDaJanela(cota.semana, provedor)}</b>
      ) : (
        <>
          <span>
            5h <b className={semDado5h ? 'sem-dado' : undefined}>{curtoDaJanela(cota.cincoHoras, provedor)}</b>
          </span>
          <span>
            semana <b className={semDadoSemana ? 'sem-dado' : undefined}>{curtoDaJanela(cota.semana, provedor)}</b>
          </span>
        </>
      )}
    </span>
  )
}

/**
 * Aviso de formato não reconhecido (U4, P7): o Claude Code ou o Codex mudou um arquivo que o app lê, e os números que
 * saem dele podem estar errados (consumo menor, cota sem dado). Some quando nada foi estranhado desde que o app abriu.
 */
export function AvisoDeFormato() {
  const { estado } = useOrq()
  const avisos = estado?.uso?.formatos ?? []
  if (!avisos.length) return null
  const dica = dicaDosAvisos(avisos)
  return (
    <span className="chip-cota alerta aviso-formato" role="status" title={dica} aria-label={dica.replace(/\n/g, '; ')}>
      <TriangleAlert size={11} aria-hidden />
      {avisos.length === 1 ? 'formato desconhecido' : `${avisos.length} formatos desconhecidos`}
    </span>
  )
}

/**
 * Chip da semana do Fable (D-003): lida de /api/oauth/usage a cada 15 min, só a janela semanal. Janela vencida segue
 * a regra do Claude ("zerou"); alerta a partir de 80%, como os outros.
 */
export function ChipDoFable() {
  const { estado } = useOrq()
  const agora = useAgora()
  const uso = estado?.uso
  if (!uso) return null
  const semana = fableNaTela(uso.fable, agora)
  const alerta = semana.tipo === 'valor' && semana.usadoPct >= ALERTA_DE_COTA
  const dica = dicaDoFable(uso.fable, agora)
  return (
    <span className={`chip-cota${alerta ? ' alerta' : ''}`} title={dica} aria-label={dica.replace(/\n/g, '; ')} data-provedor="fable">
      Fable
      <span>
        semana <b className={semDadoNaTela(semana, 'claude') ? 'sem-dado' : undefined}>{curtoDaJanela(semana, 'claude')}</b>
      </span>
    </span>
  )
}

/**
 * Tempo humano estimado das tasks concluídas (task tempo-humano-estimado-por-task): a soma dos últimos 7 dias, o
 * período da semana da cota, no chip; hoje, 30 dias e tudo na dica. Some enquanto nenhuma task tem estimativa.
 */
export function ChipDoTempoHumano() {
  const { estado } = useOrq()
  const agora = useAgora()
  const tasks = estado?.tasks
  if (!tasks) return null
  const somas = tempoHumanoPorPeriodo(tasks, agora)
  if (!somas.tudo.tasks) return null
  const dica = [
    'Tempo humano estimado das tasks concluídas (uma pessoa desenvolvedora experiente no projeto, sem IA)',
    ...PERIODOS_DO_TEMPO_HUMANO.map((p) => `${p.rotulo}: ${textoDaSomaDoTempoHumano(somas[p.chave])}`)
  ].join('\n')
  return (
    <span className="chip-cota" title={dica} aria-label={dica.replace(/\n/g, '; ')} data-provedor="humano">
      Humano
      <span>
        7 dias <b className={somas.semana.tasks ? undefined : 'sem-dado'}>{somas.semana.tasks ? `~${formatarHoras(somas.semana.horas)}` : 'nada'}</b>
      </span>
    </span>
  )
}
