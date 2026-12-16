// Estado das telas: o retrato que o motor empurra, a conversa aberta, a navegação e os avisos rápidos.
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { type RetratoDasFerramentas, pedeFerramentas } from '@shared/ferramentas'
import { type EstadoNaTela, juntarMudanca } from '@shared/partesDoEstado'
import {
  type Conversa,
  type Estado,
  LISTA_PADRAO,
  type Navegacao,
  PAINEL_PADRAO,
  type PreferenciasDaLista,
  type PreferenciasDoPainel,
  type SecaoDoPainel,
  type Tela,
  VISTA_PADRAO,
  type VistaDaConversa
} from '@shared/protocolo'
import { chatAVista, leituraDaConversa } from './leituraDaConversa'
import { alternarSecaoDoPainel } from './util'

/** `acao`: o aviso leva um botão; "ferramentas" abre o painel Ferramentas (recusa por CLI ausente). */
export type Toast = { id: number; tom: 'ok' | 'erro' | 'atencao' | 'neutro'; texto: string; acao?: 'ferramentas' }

/**
 * Como a janela Nova conversa abre (Decisão 122). Sem nada, como sempre: seletor livre e pedido vazio. O kanban passa
 * o projeto (travado no seletor), o pedido montado do cartão (editável) e quem avisar depois que a conversa abriu.
 */
export type InicioDaNovaConversa = {
  /** Projeto escolhido e travado no seletor. */
  projetoId?: string
  /** Texto inicial do pedido, editável. */
  pedido?: string
  /** Chamado depois que `window.orq.novaConversa` respondeu, antes de fechar a janela. Fechar sem abrir não chama. */
  aoAbrir?: (conversa: string) => void
}

type Contexto = {
  estado: Estado | null
  conversa: Conversa | null
  nav: Navegacao
  irPara(mudanca: Partial<Navegacao>): void
  avisar(texto: string, tom?: Toast['tom']): void
  toasts: Toast[]
  fecharToast(id: number): void
  novaConversaAberta: boolean
  /** O `inicio` vale só para esta abertura; sem ele a janela abre como sempre. */
  abrirNovaConversa(aberta: boolean, inicio?: InicioDaNovaConversa): void
  /** Com o que a janela aberta começou; nulo com ela fechada. */
  novaConversaInicio: InicioDaNovaConversa | null
  /** Lista lateral: projetos e orquestradores recolhidos e sessões fixadas. Guardado nas preferências. */
  lista: PreferenciasDaLista
  mudarLista(mudanca: (atual: PreferenciasDaLista) => PreferenciasDaLista): void
  projetosAbertos: boolean
  abrirProjetos(abertos: boolean): void
  /** Tela Histórico (botão no topo da lista lateral): as sessões encerradas, fechadas e adormecidas. */
  historicoAberto: boolean
  abrirHistorico(aberto: boolean): void
  /** Painel da task: seções abertas ou recolhidas, iguais para todas as tasks. Guardado nas preferências. */
  painel: PreferenciasDoPainel
  alternarSecao(secao: SecaoDoPainel): void
  /** Vista do centro (chat ou terminal) escolhida por sessão do app. Guardado nas preferências. */
  vistas: Record<string, VistaDaConversa>
  mudarVista(sessao: string, vista: VistaDaConversa): void
  /** Vista com que abre a sessão com chat que não tem escolha própria (Ajustes). Guardado nas preferências. */
  vistaPadrao: VistaDaConversa
  mudarVistaPadrao(vista: VistaDaConversa): void
  /** Painel lateral da tela Conversas: aberto ou recolhido numa faixa fina. Guardado nas preferências. */
  painelAberto: boolean
  abrirPainel(aberto: boolean): void
  /** Diálogo Ajustes (engrenagem do topo). */
  ajustesAbertos: boolean
  abrirAjustes(abertos: boolean): void
  /** Painel Ferramentas: o que está instalado e o terminal do instalador. Nulo antes da primeira resposta. */
  ferramentas: RetratoDasFerramentas | null
  ferramentasAbertas: boolean
  abrirFerramentas(abertas: boolean): void
  /** Aba Kanban: caminho da pasta do último projeto escolhido (Decisão 117). Guardado nas preferências. */
  kanbanProjeto: string | null
  escolherProjetoDoKanban(caminho: string): void
}

const Ctx = createContext<Contexto | null>(null)

export const mensagemDeErro = (erro: unknown): string =>
  String((erro as Error)?.message ?? erro).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export function ProvedorDeEstado({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [conversa, setConversa] = useState<Conversa | null>(null)
  const [nav, setNav] = useState<Navegacao>({ tela: 'conversas', sessao: null, task: null })
  const [toasts, setToasts] = useState<Toast[]>([])
  const [novaConversaInicio, setNovaConversaInicio] = useState<InicioDaNovaConversa | null>(null)
  const novaConversaAberta = novaConversaInicio !== null
  // Com a janela já aberta (Ctrl+N de novo), o início dela fica: o projeto travado e o `aoAbrir` não se perdem.
  const abrirNovaConversa = useCallback(
    (aberta: boolean, inicio?: InicioDaNovaConversa) => setNovaConversaInicio((atual) => (aberta ? (atual ?? inicio ?? {}) : null)),
    []
  )
  const [lista, setLista] = useState<PreferenciasDaLista>(LISTA_PADRAO)
  const mudarLista = useCallback((mudanca: (atual: PreferenciasDaLista) => PreferenciasDaLista) => setLista(mudanca), [])
  const [projetosAbertos, abrirProjetos] = useState(false)
  const [historicoAberto, abrirHistorico] = useState(false)
  const [ferramentas, setFerramentas] = useState<RetratoDasFerramentas | null>(null)
  const [ferramentasAbertas, abrirFerramentas] = useState(false)
  const [painel, setPainel] = useState<PreferenciasDoPainel>(PAINEL_PADRAO)
  const alternarSecao = useCallback((secao: SecaoDoPainel) => setPainel((atual) => alternarSecaoDoPainel(atual, secao)), [])
  const [vistas, setVistas] = useState<Record<string, VistaDaConversa>>({})
  // A escolhida agora vai para o fim: ao passar do limite, saem as escolhidas há mais tempo.
  const mudarVista = useCallback((sessao: string, vista: VistaDaConversa) => {
    setVistas((atual) => {
      const { [sessao]: _antes, ...resto } = atual
      return { ...resto, [sessao]: vista }
    })
  }, [])
  const [vistaPadrao, mudarVistaPadrao] = useState<VistaDaConversa>(VISTA_PADRAO)
  const [painelAberto, abrirPainel] = useState(true)
  const [ajustesAbertos, abrirAjustes] = useState(false)
  const [kanbanProjeto, escolherProjetoDoKanban] = useState<string | null>(null)
  const carregouPreferencias = useRef(false)
  /** O estado com a versão a que corresponde: os envios do motor trazem só o que mudou e são juntados nele (S2 b). */
  const naTela = useRef<EstadoNaTela | null>(null)
  /** Um pedido do estado inteiro por vez. */
  const pedindoInteiro = useRef(false)
  const proximoToast = useRef(1)
  const sessaoAtual = useRef<string | null>(null)

  const avisar = useCallback((texto: string, tom: Toast['tom'] = 'neutro') => {
    const id = proximoToast.current++
    // A recusa por CLI ausente leva o botão "Abrir Ferramentas" e fica mais tempo, para dar tempo de clicar.
    const acao = pedeFerramentas(texto) ? ('ferramentas' as const) : undefined
    setToasts((lista) => [...lista.slice(-3), { id, tom, texto, ...(acao ? { acao } : {}) }])
    window.setTimeout(() => setToasts((lista) => lista.filter((t) => t.id !== id)), acao ? 15000 : tom === 'erro' ? 9000 : 5500)
  }, [])
  const fecharToast = useCallback((id: number) => setToasts((lista) => lista.filter((t) => t.id !== id)), [])

  const navegou = useRef(false)
  const irPara = useCallback((mudanca: Partial<Navegacao>) => {
    navegou.current = true
    setNav((atual) => ({ ...atual, ...mudanca }))
  }, [])

  useEffect(() => {
    // O estado inteiro chega na abertura e quando falta uma versão no meio dos envios; um mais velho que o que a tela já
    // tem (pedido que demorou) não volta atrás.
    const pedirInteiro = () => {
      if (pedindoInteiro.current) return
      pedindoInteiro.current = true
      window.orq
        .estado()
        .then((inteiro) => {
          if (naTela.current && inteiro.versao <= naTela.current.versao) return
          naTela.current = inteiro
          setEstado(inteiro.estado)
        })
        .catch(() => undefined)
        .finally(() => {
          pedindoInteiro.current = false
        })
    }
    pedirInteiro()
    void window.orq.preferencias().then((p) => {
      carregouPreferencias.current = true
      setLista(p.lista)
      setPainel(p.painel)
      setVistas(p.vistas ?? {})
      // Preferências de antes destes campos: terminal e painel aberto, como era.
      mudarVistaPadrao(p.vistaPadrao ?? VISTA_PADRAO)
      abrirPainel(p.painelAberto ?? true)
      escolherProjetoDoKanban(p.kanbanProjeto ?? null)
      // A última tela só volta se nada navegou antes (uma notificação clicada, por exemplo).
      if (!navegou.current) setNav({ tela: p.tela, sessao: p.sessao, task: p.task })
    })
    const pararEstado = window.orq.aoMudar((mudanca) => {
      const junta = juntarMudanca(naTela.current, mudanca)
      if (junta === 'ignorar') return
      if (junta === 'pedir-inteiro') return pedirInteiro()
      naTela.current = junta
      setEstado(junta.estado)
    })
    void window.orq.ferramentas().then(setFerramentas)
    const pararFerramentas = window.orq.aoMudarFerramentas(setFerramentas)
    const pararConversa = window.orq.aoMudarConversa((c) => {
      if (c.sessao === sessaoAtual.current) setConversa(c)
    })
    const pararNavegacao = window.orq.aoNavegar((n) => {
      navegou.current = true
      setNav((atual) => ({ tela: n.tela, sessao: n.sessao ?? atual.sessao, task: n.task ?? atual.task, programada: n.programada ?? null, disparo: n.disparo ?? null }))
    })
    return () => {
      pararEstado()
      pararFerramentas()
      pararConversa()
      pararNavegacao()
    }
  }, [])

  const sessaoAberta = nav.sessao ? estado?.sessoes.find((s) => s.id === nav.sessao) : undefined
  const sessaoConhecida = Boolean(sessaoAberta)
  const comChat = sessaoAberta ? chatAVista(sessaoAberta, vistas, vistaPadrao) : false
  // Cada pedido novo invalida o anterior: o "marcar" que ainda não voltou não fecha a conversa que o chat abriu depois.
  const pedidoDaConversa = useRef(0)

  // A conversa só é lida (com a releitura de 1,5 s do motor) enquanto o chat está à vista na tela de Conversas, numa
  // sessão que o motor conhece. Na vista Terminal, só abre e fecha: é o que dá a sessão como vista (leituraDaConversa).
  useEffect(() => {
    const leitura = leituraDaConversa({ tela: nav.tela, sessao: nav.sessao, conhecida: sessaoConhecida, comChat })
    if (leitura.acao === 'esperar') return
    const vez = ++pedidoDaConversa.current
    if (leitura.acao === 'fechar') {
      sessaoAtual.current = null
      setConversa(null)
      void window.orq.fecharConversa()
      return
    }
    const alvo = leitura.sessao
    // A conversa desta sessão já lida fica: voltar ao chat mostra ela na hora, enquanto a leitura nova não chega.
    setConversa((atual) => (atual?.sessao === alvo ? atual : null))
    if (leitura.acao === 'marcar') {
      sessaoAtual.current = null
      window.orq
        .abrirConversa(alvo)
        .then((c) => {
          if (pedidoDaConversa.current === vez) setConversa(c)
        })
        .catch(() => undefined)
        .finally(() => {
          if (pedidoDaConversa.current === vez) void window.orq.fecharConversa()
        })
      return
    }
    sessaoAtual.current = alvo
    window.orq
      .abrirConversa(alvo)
      .then((c) => {
        if (sessaoAtual.current === alvo) setConversa(c)
      })
      .catch((erro) => {
        if (sessaoAtual.current === alvo) setConversa({ sessao: alvo, entradas: [], estado: null, lidaEm: Date.now(), erro: mensagemDeErro(erro) })
      })
  }, [nav.tela, nav.sessao, sessaoConhecida, comChat])

  useEffect(() => {
    if (!carregouPreferencias.current) return
    const espera = window.setTimeout(
      () => void window.orq.salvarPreferencias({ tela: nav.tela, sessao: nav.sessao, task: nav.task, lista, painel, vistas, vistaPadrao, painelAberto, kanbanProjeto }),
      400
    )
    return () => window.clearTimeout(espera)
  }, [nav, lista, painel, vistas, vistaPadrao, painelAberto, kanbanProjeto])

  const valor = useMemo(
    () => ({
      estado,
      conversa,
      nav,
      irPara,
      avisar,
      toasts,
      fecharToast,
      novaConversaAberta,
      abrirNovaConversa,
      novaConversaInicio,
      lista,
      mudarLista,
      projetosAbertos,
      abrirProjetos,
      historicoAberto,
      abrirHistorico,
      painel,
      alternarSecao,
      vistas,
      mudarVista,
      vistaPadrao,
      mudarVistaPadrao,
      painelAberto,
      abrirPainel,
      ajustesAbertos,
      abrirAjustes,
      ferramentas,
      ferramentasAbertas,
      abrirFerramentas,
      kanbanProjeto,
      escolherProjetoDoKanban
    }),
    [estado, conversa, nav, irPara, avisar, toasts, fecharToast, novaConversaAberta, abrirNovaConversa, novaConversaInicio, lista, mudarLista, projetosAbertos, historicoAberto, painel, alternarSecao, vistas, mudarVista, vistaPadrao, painelAberto, ajustesAbertos, ferramentas, ferramentasAbertas, kanbanProjeto]
  )
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export function useOrq(): Contexto {
  const valor = useContext(Ctx)
  if (!valor) throw new Error('useOrq fora do ProvedorDeEstado')
  return valor
}

/** Relógio que avança a cada 20 s, para os "há 3 min" andarem sozinhos. */
export function useAgora(): number {
  const [agora, setAgora] = useState(Date.now())
  useEffect(() => {
    const relogio = window.setInterval(() => setAgora(Date.now()), 20_000)
    return () => window.clearInterval(relogio)
  }, [])
  return agora
}

export const TELAS: { tela: Tela; titulo: string; tecla: string }[] = [
  { tela: 'conversas', titulo: 'Conversas', tecla: '1' },
  { tela: 'quadro', titulo: 'Quadro', tecla: '2' },
  { tela: 'fluxo', titulo: 'Fluxo', tecla: '3' },
  { tela: 'kanban', titulo: 'Kanban', tecla: '4' },
  { tela: 'tarefas', titulo: 'Tarefas', tecla: '5' }
]
