// O que a tela mostra do serviço de terminais (S1, Decisão 102; U4, D-009 a, D-020): o chip da faixa de status do topo
// e o aviso largo de quando os terminais seguem num serviço que não é o desta versão. Funções puras, testadas sem
// navegador; a tela só desenha e chama a ação.
import type { EstadoDaAtualizacao, EstadoDoServico } from './protocolo'

/**
 * O chip (só leitura). `alerta` quando o Marcus precisa saber (o serviço não responde, é de outra versão, não subiu).
 */
export function textoDoServico(s: EstadoDoServico): { texto: string; alerta: boolean; dica: string } {
  const detalhes = [s.motivo, s.vivos ? `${s.vivos} ${s.vivos === 1 ? 'terminal' : 'terminais'} no serviço` : null, s.orfaos ? `${s.orfaos} sem sessão no catálogo` : null]
  const dica = detalhes.filter(Boolean).join('\n')
  if (s.situacao === 'inalcancavel') return { texto: 'serviço de terminais sem resposta', alerta: true, dica }
  if (s.situacao === 'outra-versao') return { texto: 'serviço de terminais de outra versão', alerta: true, dica }
  if (s.situacao === 'trocando') return { texto: 'trocando o serviço de terminais…', alerta: false, dica }
  if (s.modo === 'app') return { texto: 'terminais no app', alerta: false, dica: dica || 'Os terminais novos rodam dentro do app e morrem com ele.' }
  if (s.situacao === 'indisponivel') return { texto: 'serviço de terminais indisponível', alerta: true, dica }
  if (s.situacao === 'subindo') return { texto: 'serviço de terminais subindo…', alerta: false, dica }
  if (s.anterior) {
    return {
      texto: 'serviço de terminais de uma versão anterior',
      alerta: false,
      dica: dica || 'Os terminais seguem no serviço que já estava vivo, e os novos também abrem nele, até "Trocar para o serviço novo".'
    }
  }
  return { texto: 'terminais no serviço', alerta: false, dica: dica || 'Os terminais sobrevivem a reiniciar o app.' }
}

export type AvisoDoServico = {
  /** `info`: nada se perdeu, há o que fazer quando quiser; `atencao`: terminais fora do app, ou a troca em andamento. */
  tom: 'info' | 'atencao'
  texto: string
  /** O botão que chama "Trocar para o serviço novo" (ou encerra os do serviço antigo); nulo sem ação. */
  acao: string | null
  /** Identifica o aviso: "Depois" o esconde só até a situação mudar. */
  chave: string
}

const n = (k: number, um: string, varios: string) => `${k} ${k === 1 ? um : varios}`

/**
 * O aviso largo abaixo do topo (D-009 a, D-020). `emOutroServico`: sessões vivas num serviço de outro protocolo (o app
 * não as tem como terminais dele). Nulo quando não há o que dizer.
 */
export function avisoDoServico(s: EstadoDoServico | null | undefined, a: EstadoDaAtualizacao | null | undefined, emOutroServico: number): AvisoDoServico | null {
  if (!s) return null
  const depois = a?.atualizadaDe ? `Atualizado da v${a.atualizadaDe} para a v${a.versao}. ` : ''
  // Com a preferência "app" (Terminais no serviço desligado), as sessões encerradas voltam dentro do app (revisão, achado 9).
  const dentroDoApp = s.modo === 'app'
  const voltam = dentroDoApp ? 'voltam por --resume, parados, dentro do app (a preferência "Terminais no serviço" está desligada)' : 'voltam por --resume, parados'
  if (s.situacao === 'trocando') {
    return {
      tom: 'atencao',
      chave: 'trocando',
      acao: null,
      texto: `Trocando para o serviço de terminais desta versão: os terminais do serviço anterior estão sendo encerrados e ${voltam}.${dentroDoApp ? '' : ' Os terminais novos esperam o serviço novo subir.'}`
    }
  }
  if (s.situacao === 'outra-versao') {
    return {
      tom: 'atencao',
      chave: `outra-versao:${s.geracao ?? ''}`,
      acao: 'Encerrar os terminais do serviço antigo',
      texto: `${depois}${emOutroServico ? `${n(emOutroServico, 'sessão segue viva', 'sessões seguem vivas')} num serviço de terminais de outra versão` : 'Há um serviço de terminais de outra versão vivo'}: o app só consegue listar e encerrar os terminais dele (sem a tela, sem digitar).${dentroDoApp ? '' : ' Terminais novos só abrem no serviço depois que você os encerrar.'} Encerrados, eles ${voltam}.`
    }
  }
  if (s.situacao === 'ligado' && s.anterior && s.vivos > 0) {
    return {
      tom: 'info',
      chave: `anterior:${s.geracao ?? ''}`,
      acao: 'Trocar para o serviço novo',
      texto: `${depois}${s.vivos === 1 ? 'O terminal aberto segue vivo' : `Os ${s.vivos} terminais abertos seguem vivos`} no serviço de terminais de uma versão anterior do Houdini${dentroDoApp ? '' : ', e os novos também abrem nele'}. Para passar ao serviço desta versão, use "Trocar para o serviço novo": os terminais do anterior são encerrados e ${voltam}. Quando não houver nenhum terminal aberto, a troca é feita sozinha.`
    }
  }
  return null
}
